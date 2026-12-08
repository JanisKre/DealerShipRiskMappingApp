"""Train a release candidate several times (seeds), measure each on val, pick one.

    caffeinate -i python train_candidates.py --tag 2026-12 --seeds 0 1 2
    caffeinate -i python train_candidates.py --tag 2026-12 --seeds 0 1 2 --model yolo26s-obb.pt --imgsz 960

Every seed trains the `release` recipe of train.py from the start weights on the
current dataset (runs `cand-<tag>-s<seed>`), then evaluate.py sweeps it on the
validation sites. The summary (data/studio/evals/candidates-<tag>.json) gives the
spread over seeds — a difference between two recipes smaller than this spread is
noise — and names the seed with the lowest validation WAPE at its best threshold.
That run goes to release_candidate.py. The test sites are not touched here.

About 1–1.5 h per seed on a MacBook Air M4 for 80 sites; on a rented GPU
(package_job.py) a few minutes.
"""

from __future__ import annotations

import argparse
import json
import statistics
import subprocess
import sys

from common import DATA, ROOT, RUNS, write_json_atomic

EVALS = DATA / "studio" / "evals"


def best_threshold(report: dict) -> dict:
    return min(report["thresholds"], key=lambda t: t["counts"]["wape"])


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--tag", required=True, help="name part of the runs, e.g. 2026-12")
    ap.add_argument("--seeds", type=int, nargs="+", default=[0, 1, 2])
    ap.add_argument("--model", default="yolo11s-obb.pt")
    ap.add_argument("--imgsz", type=int, default=640)
    ap.add_argument("--epochs", type=int)
    ap.add_argument("--device", default="auto")
    ap.add_argument("--hsv-h", type=float)
    ap.add_argument("--skip-trained", action="store_true", help="only evaluate seeds whose run already has weights")
    args = ap.parse_args()

    rows = []
    for seed in args.seeds:
        run = f"cand-{args.tag}-s{seed}"
        weights = RUNS / run / "weights" / "best.pt"
        if not (args.skip_trained and weights.exists()):
            cmd = [sys.executable, str(ROOT / "train.py"), "--recipe", "release", "--seed", str(seed), "--name", run, "--model", args.model, "--imgsz", str(args.imgsz), "--device", args.device]
            if args.epochs:
                cmd += ["--epochs", str(args.epochs)]
            if args.hsv_h is not None:
                cmd += ["--hsv-h", str(args.hsv_h)]
            print(f"→ training {run}", flush=True)
            subprocess.run(cmd, check=True, cwd=ROOT)
        out = EVALS / f"ultralytics-{run}-val.json"
        from train import pick_device

        device = pick_device(args.device)
        subprocess.run([sys.executable, str(ROOT / "evaluate.py"), "--weights", str(weights), "--sweep", "--imgsz", str(args.imgsz), "--device", device, "--json", str(out)], check=True, cwd=ROOT, stdout=subprocess.DEVNULL)
        best = best_threshold(json.loads(out.read_text()))
        rows.append({"run": run, "seed": seed, "conf": best["conf"], "wape": best["counts"]["wape"], "mae": best["counts"]["mae"], "bias": best["counts"]["bias"], "recall": best["recall"], "precision": best["precision"]})

    wapes = [r["wape"] for r in rows]
    pick = min(rows, key=lambda r: r["wape"])
    summary = {
        "tag": args.tag,
        "model": args.model,
        "imgsz": args.imgsz,
        "seeds": rows,
        "wapeMean": round(statistics.mean(wapes), 4),
        "wapeSd": round(statistics.stdev(wapes), 4) if len(wapes) > 1 else None,
        "picked": pick["run"],
        "note": "picked on validation WAPE; validation numbers of the picked seed are optimistic, the test score in release_candidate.py is not",
    }
    write_json_atomic(EVALS / f"candidates-{args.tag}.json", summary, indent=1)
    print(f"\n{'run':28} {'conf':>5} {'WAPE':>7} {'MAE':>6} {'bias':>7}")
    for r in rows:
        print(f"{r['run']:28} {r['conf']:5.2f} {r['wape']:7.2%} {r['mae']:6.1f} {r['bias']:+7.2%}")
    sd = f" ± {summary['wapeSd']:.2%} (SD over seeds)" if summary["wapeSd"] is not None else ""
    print(f"\nvalidation WAPE {summary['wapeMean']:.2%}{sd}; picked {pick['run']} → python release_candidate.py {pick['run']}")


if __name__ == "__main__":
    main()
