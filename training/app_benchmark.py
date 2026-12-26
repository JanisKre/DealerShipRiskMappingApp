"""The one number that decides: vehicle counts of the app's own pipeline on whole sites.

    python app_benchmark.py export/dealer_vehicles.onnx               # validation sites, every threshold
    python app_benchmark.py model.onnx --json out.json --thresholds 0.3,0.4

Runs `npm run benchmark:detection` in desktop-app/ (detection-sweep.run.test.ts): the tiles
of a site are stitched, cut into the app's overlapping windows and merged with its NMS. The
model runs once for all thresholds. train_candidates.py picks a seed with it,
release_candidate.py the base confidence. evaluate.py counts single tiles instead; its
numbers are a diagnostic and must not be compared with these.

Threshold rule (docs/detection-benchmark.md): among the thresholds whose WAPE is within 5 %
of the lowest, the one with the lowest |bias|.

The test sites are sealed. Only release_candidate.py asks for them (`open_test`), after its
checks and with an entry in the test ledger; this command line cannot.
"""

from __future__ import annotations

import argparse
import json
import os
import shutil
import subprocess
import tempfile
from pathlib import Path

import stats
from common import DATA, ROOT, dataset_record, sha256_file, write_json_atomic

DESKTOP_APP = ROOT.parent / "desktop-app"
FLAT_OPTIMUM = 1.05  # thresholds within 5 % of the lowest validation WAPE count as equally good


def available() -> bool:
    """False on a rented GPU machine: there is no app there."""
    return shutil.which("npm") is not None and (DESKTOP_APP / "node_modules").exists()


def app_benchmark(onnx: Path, split: str, out: Path, thresholds: list[float] | None, run: str, *, weights: Path | None = None, open_test: bool = False) -> dict:
    """Scores one ONNX file (its manifest next to it) and writes the report to `out`."""
    if split != "val" and not open_test:
        raise SystemExit("the test sites are sealed: only release_candidate.py scores them")
    if not available():
        raise SystemExit("npm or desktop-app/node_modules missing — the app benchmark runs in desktop-app/ (npm ci)")
    env = {
        **os.environ,
        "DETECTION_SWEEP_MODEL": str(onnx.resolve()),
        "DETECTION_SWEEP_TILES": str(DATA / "dataset"),
        "DETECTION_SWEEP_JSON": str(out.resolve()),
        "DETECTION_SWEEP_RUN": run,
        "DETECTION_SWEEP_SPLIT": split,
        "DETECTION_SWEEP_OPEN_TEST": "1" if split == "test" else "",
    }
    if thresholds:
        env["DETECTION_SWEEP_THRESHOLDS"] = ",".join(f"{t:g}" for t in thresholds)
    out.parent.mkdir(parents=True, exist_ok=True)
    print(f"→ app benchmark on {split} ({onnx.name})", flush=True)
    subprocess.run([shutil.which("npm"), "run", "benchmark:detection"], cwd=DESKTOP_APP, env=env, check=True, stdout=subprocess.DEVNULL)
    report = {**json.loads(out.read_text()), "weightsSha256": sha256_file(weights) if weights else None, **dataset_record()}
    write_json_atomic(out, report, indent=2)
    return report


def per_site(report: dict, conf: float) -> tuple[dict[str, int], dict[str, int]]:
    rows = report["mosaic"]["perSite"]
    key = next(k for k in next(iter(rows.values()))["predicted"] if abs(float(k) - conf) < 1e-9)
    return {s: v["expected"] for s, v in rows.items()}, {s: v["predicted"][key] for s, v in rows.items()}


def choose_threshold(val: dict) -> tuple[float, list[dict]]:
    """(threshold the rule picks, WAPE, bias and MAE at every threshold)."""
    rows = []
    for t in val["thresholds"]:
        expected, predicted = per_site(val, t["conf"])
        m = stats.metrics([(expected[s], predicted[s]) for s in sorted(expected)])
        rows.append({"conf": t["conf"], "wape": round(m["wape"], 4), "bias": round(m["bias"], 4), "mae": round(m["mae"], 2)})
    best = min(r["wape"] for r in rows)
    flat = [r for r in rows if r["wape"] <= best * FLAT_OPTIMUM + 1e-9]
    pick = min(flat, key=lambda r: (abs(r["bias"]), r["conf"]))
    return pick["conf"], rows


def held_out_wape(val: dict) -> float:
    """WAPE when every site is counted at the threshold the rule picks on the other sites.
    `choose_threshold` picks and scores on the same sites, which flatters every model a little."""
    sites = sorted(val["mosaic"]["perSite"])
    counts = [(t["conf"], *per_site(val, t["conf"])) for t in val["thresholds"]]
    off = 0
    for left_out in sites:
        others = [s for s in sites if s != left_out]
        rows = [(conf, m["wape"], m["bias"]) for conf, expected, predicted in counts for m in [stats.metrics([(expected[s], predicted[s]) for s in others])]]
        limit = min(w for _, w, _ in rows) * FLAT_OPTIMUM + 1e-9
        pick = min((r for r in rows if r[1] <= limit), key=lambda r: (abs(r[2]), r[0]))[0]
        off += next(abs(predicted[left_out] - expected[left_out]) for conf, expected, predicted in counts if conf == pick)
    return round(off / (sum(counts[0][1].values()) or 1), 4)


def print_table(rows: list[dict], picked: float) -> None:
    print(f"{'conf':>6} {'WAPE':>7} {'bias':>7} {'MAE':>6}")
    for r in rows:
        print(f"{r['conf']:6.2f} {r['wape']:7.2%} {r['bias']:+7.2%} {r['mae']:6.2f}{'  ← picked by the rule' if r['conf'] == picked else ''}")


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("onnx", type=Path, help="ONNX file with its manifest (.json) next to it")
    ap.add_argument("--json", type=Path, help="write the report here")
    ap.add_argument("--thresholds", help="comma-separated base confidences")
    ap.add_argument("--run", default="", help="name of the run, written into the report")
    args = ap.parse_args()
    thresholds = [float(t) for t in args.thresholds.split(",")] if args.thresholds else None
    with tempfile.TemporaryDirectory() as tmp:
        report = app_benchmark(args.onnx, "val", args.json or Path(tmp) / "app-val.json", thresholds, args.run or args.onnx.stem)
    picked, rows = choose_threshold(report)
    print(f"{report['sites']} validation sites, {report['vehicles']} vehicles")
    print_table(rows, picked)


if __name__ == "__main__":
    main()
