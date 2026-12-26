"""Scores every stored model again on the current validation labels: one command, no training.

    python make_dataset.py                    # after the labels changed
    python rescore.py                         # all models and variants, and which conclusions changed
    python rescore.py cand-2026-12-s0 --views r0,r0-shift --method fuse    # measure a way of counting
    python rescore.py --list

The app's pipeline (`npm run benchmark:detection:boxes`) writes the boxes it finds on the
validation sites once per model, to data/studio/predictions/<run>.json. They depend on the
weights, the images and the pipeline's code; a file that fits all three is used again. The
scores (site_score.py) are arithmetic on boxes and labels: seconds, whatever changed in the
labels. A model without boxes needs about 40 s of computing on a MacBook Air M4.

What is scored: every finished run below runs/ that never saw one of today's validation
sites, and every variant measured before (several looks at a site, several models). Other
runs are named and left out: on sites a model learned, it looks better than it is.

The reports go to data/studio/evals/app-<name>-val.json, the form experiment.py reads. Then
every closed experiment is decided again by its numbers, and the summary names the ones that
now come out differently, next to the threshold each model would get. With `--ignore`,
places the owner could not tell (data/site-check) are left out of labels and boxes.

Nothing here changes a model, a manifest or the app. The test sites are refused.
"""

from __future__ import annotations

import argparse
import datetime as dt
import hashlib
import json
import os
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

import app_benchmark
import experiment
import passport
import site_score
from common import DATA, EXPORT, ROOT, RUNS, sha256_file, site_of, test_sites, write_json_atomic

EVALS = DATA / "studio" / "evals"
PREDICTIONS = DATA / "studio" / "predictions"
PIPELINE = [app_benchmark.DESKTOP_APP / "src/main/services/imagery/detection" / f for f in ("yolo.ts", "onnx-infer.ts", "count-views.ts", "detection-boxes.run.test.ts")]
# Runs from before passports whose training sites are known (data/studio/val_sites-<run>.txt
# lists what they held out).
HELD_OUT = "val_sites-{run}.txt"


def combined(paths: list[Path]) -> str:
    return hashlib.sha256("".join(sha256_file(p) for p in paths).encode()).hexdigest()


def val_images(dataset: Path) -> list[Path]:
    images = sorted((dataset / "images" / "val").glob("*.jpg"))
    if not images:
        raise SystemExit(f"no validation tiles in {dataset}: run make_dataset.py")
    if sealed := {site_of(p) for p in images} & test_sites():
        raise SystemExit(f"{len(sealed)} test sites among the validation tiles: stopped")
    return images


def boxes_of(run: str, views: list[str], dataset: Path) -> dict:
    """The stored boxes of a run for these views; missing ones are computed."""
    weights = RUNS / run / "weights" / "best.pt"
    if not weights.exists():
        raise SystemExit(f"no weights for run {run}")
    images = val_images(dataset)
    want = {"weightsSha256": sha256_file(weights), "imagesSha256": combined(images), "pipelineSha256": combined(PIPELINE)}
    path = PREDICTIONS / f"{run}.json"
    stored = json.loads(path.read_text()) if path.exists() else {}
    if any(stored.get(k) != v for k, v in want.items()):
        stored = {}
    missing = [v for v in views if v not in stored.get("views", {})]
    if missing:
        if not app_benchmark.available():
            raise SystemExit(f"no stored boxes for {run} ({', '.join(missing)}), and no app here to compute them (npm ci in desktop-app/)")
        print(f"→ {run}: boxes for {', '.join(missing)}", flush=True)
        folder = EXPORT / "seeds" / run
        subprocess.run([sys.executable, str(ROOT / "export.py"), "--weights", str(weights), "--version", run, "--out-dir", str(folder)], check=True, cwd=ROOT, stdout=subprocess.DEVNULL)
        with tempfile.TemporaryDirectory() as tmp:
            out = Path(tmp) / "boxes.json"
            env = {
                **os.environ,
                "DETECTION_BOXES_MODEL": str((folder / "dealer_vehicles.onnx").resolve()),
                "DETECTION_BOXES_TILES": str((dataset / "images" / "val").resolve()),
                "DETECTION_BOXES_JSON": str(out),
                "DETECTION_BOXES_VIEWS": ",".join(missing),
                "DETECTION_BOXES_SEALED": ",".join(sorted(test_sites())),
            }
            subprocess.run([shutil.which("npm"), "run", "benchmark:detection:boxes"], cwd=app_benchmark.DESKTOP_APP, env=env, check=True, stdout=subprocess.DEVNULL)
            new = json.loads(out.read_text())
        stored = {**new, **want, "run": run, "timing": {**stored.get("timing", {}), **new["timing"]}, "views": {**stored.get("views", {}), **new["views"]}}
        PREDICTIONS.mkdir(parents=True, exist_ok=True)
        write_json_atomic(path, stored)
    return stored


def variant_name(runs: list[str], views: list[str], method: str) -> str:
    if method == "single" and views == ["r0"]:
        return runs[0]
    return "--".join(["+".join(runs), method, "+".join(views)])


def record_of(dataset: Path) -> dict:
    manifest = dataset / "manifest.json"
    if not manifest.exists():
        raise SystemExit(f"{dataset} has no manifest.json: run make_dataset.py")
    return {"datasetSha256": sha256_file(manifest), "labelSnapshot": json.loads(manifest.read_text()).get("labelSnapshot")}


def measure(runs: list[str], views: list[str], method: str, dataset: Path, truth: dict, ignore: dict | None = None) -> dict:
    """The report of a model or a variant on the current labels."""
    stored = [boxes_of(run, views, dataset) for run in runs]
    looks = [s["views"][v] for s in stored for v in views]
    report = site_score.score(truth, looks, method, ignore=ignore)
    return {
        **report,
        "run": variant_name(runs, views, method),
        "variant": {"runs": runs, "views": views, "method": method},
        "weightsSha256": stored[0]["weightsSha256"] if len(runs) == 1 else None,
        **record_of(dataset),
        "ignoredRegions": sum(map(len, (ignore or {}).values())),
        "date": dt.datetime.now().isoformat(timespec="seconds"),
    }


def trained_on_val(run: str, dataset: Path) -> bool | None:
    """Whether a run learned from one of today's validation sites; None when nobody knows."""
    now = {site_of(p) for p in val_images(dataset)}
    listed = DATA / "studio" / HELD_OUT.format(run=run)
    if listed.exists():
        # Sites that came later cannot have been in it.
        held = set(listed.read_text().split())
        later = set().union(*(set(p.read_text().split()) for p in DATA.glob("sites-added-*.txt")), set())
        return not now <= held | later
    p = passport.load(run)
    recorded = ((p or {}).get("dataset") or {}).get("valSitesSha256")
    if recorded is None:
        return None
    return recorded != sha256_file(dataset / "val_sites.txt")


def stored_models(dataset: Path) -> tuple[list[str], dict[str, str]]:
    """(runs that may be scored, reason per run left out)."""
    use, out = [], {}
    for weights in sorted(RUNS.glob("*/weights/best.pt")):
        run = weights.parent.parent.name
        p = passport.load(run)
        seen = trained_on_val(run, dataset)
        if p and (passport.unfinished(p) or p.get("smoke")):
            out[run] = "its training did not finish, or was a test run"
        elif seen is None:
            out[run] = "nobody recorded which sites it learned"
        elif seen:
            out[run] = "it learned some of today's validation sites, or the split changed since"
        else:
            use.append(run)
    return use, out


def stored_variants() -> list[dict]:
    found = {}
    for path in sorted(EVALS.glob("app-*--*-val.json")):
        if v := json.loads(path.read_text()).get("variant"):
            found[variant_name(v["runs"], v["views"], v["method"])] = v
    return list(found.values())


def line(report: dict) -> dict:
    conf, rows = app_benchmark.choose_threshold(report)
    row = next(r for r in rows if r["conf"] == conf)
    full = next(t for t in report["thresholds"] if t["conf"] == conf)
    return {**row, "missed": full.get("missed"), "spurious": full.get("spurious"), "heldOutWape": app_benchmark.held_out_wape(report)}


def show(name: str, row: dict, before: dict | None) -> None:
    pct = lambda v, sign="": f"{v:{sign}.2%}" if v is not None else "–"  # noqa: E731
    old = f"   before: {before['conf']:.2f} {before['wape']:.2%} {before['bias']:+.2%}" if before else ""
    print(f"{name:52} {row['conf']:5.2f} {pct(row['wape']):>7} {pct(row['heldOutWape']):>8} {pct(row['bias'], '+'):>8} {pct(row['missed']):>7} {pct(row['spurious']):>8}{old}")


HEAD = f"{'model':52} {'conf':>5} {'WAPE':>7} {'held out':>8} {'bias':>8} {'missed':>7} {'spurious':>8}"


def decide_again() -> list[dict]:
    """Every closed experiment with its verdict when it was closed and now."""
    out = []
    for key, entry in experiment.entries().items():
        stored = entry.get("result") or {}
        if entry["state"] != "closed" or not stored.get("comparison"):
            continue
        try:
            now = experiment.result(entry["runs"], experiment.baseline_runs(entry))
        except SystemExit as err:
            out.append({"id": key, "question": entry["question"], "problem": str(err)})
            continue
        out.append({
            "id": key,
            "question": entry["question"],
            "decision": entry["decision"],
            "before": stored["comparison"],
            "now": now["comparison"],
            "changed": stored["comparison"]["verdict"] != now["comparison"]["verdict"],
        })
    return out


def rescore(dataset: Path, ignore: dict | None) -> dict:
    truth = site_score.site_truth(dataset)
    models, left_out = stored_models(dataset)
    todo = [{"runs": [run], "views": ["r0"], "method": "single"} for run in models]
    todo += [v for v in stored_variants() if all(r in models for r in v["runs"])]
    print(f"{len(truth)} validation sites, {sum(map(len, truth.values()))} vehicles\n{HEAD}")
    rows = {}
    for v in todo:
        name = variant_name(**v)
        path = experiment.eval_path(name)
        old = json.loads(path.read_text()) if path.exists() else None
        report = measure(**v, dataset=dataset, truth=truth, ignore=ignore)
        fresh = old is None or old.get("datasetSha256") != report["datasetSha256"] or old.get("ignoredRegions", 0) != report["ignoredRegions"]
        before = line(old) if old and old.get("thresholds") and fresh else (old or {}).get("before")
        rows[name] = {**line(report), "before": before}
        write_json_atomic(path, {**report, "before": before})
        show(name, rows[name], before)
    for run, why in left_out.items():
        print(f"left out: {run}: {why}")
    decisions = decide_again()
    print("\nexperiments, decided again on these labels:")
    for d in decisions:
        if "problem" in d:
            print(f"  {d['id']}  not decided again: {d['problem']}")
            continue
        was, now = d["before"], d["now"]
        print(f"  {d['id']}  {'CHANGED' if d['changed'] else 'same   '}  {was['verdict']} → {now['verdict']}   {now['points']:+.2f} points ({now['interval'][0]:+.2f} … {now['interval'][1]:+.2f})   {d['question']}")
    if not decisions:
        print("  none with a comparison yet")
    summary = {"date": dt.datetime.now().isoformat(timespec="seconds"), **record_of(dataset), "sites": len(truth), "vehicles": sum(map(len, truth.values())), "models": rows, "leftOut": left_out, "experiments": decisions}
    write_json_atomic(EVALS / "rescore.json", summary)
    print(f"\n→ {EVALS / 'rescore.json'}")
    return summary


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("runs", nargs="*", help="measure only these runs together (default: everything stored)")
    ap.add_argument("--views", default="r0", help="looks per site, comma-separated: r0, r90, r180, r270, with flip- before and -shift behind")
    ap.add_argument("--method", choices=("single", "mean", "fuse"), default="single")
    ap.add_argument("--dataset", type=Path, default=DATA / "dataset", help="folder built by make_dataset.py (default: the current one)")
    ap.add_argument("--ignore", action="store_true", help="leave out the places the owner could not tell (data/site-check)")
    ap.add_argument("--list", action="store_true", help="name the models and stop")
    args = ap.parse_args()
    if args.list:
        models, left_out = stored_models(args.dataset)
        for run in models:
            print(run)
        for run, why in left_out.items():
            print(f"left out: {run}: {why}")
        return
    ignore = site_score.ignore_regions() if args.ignore else None
    if not args.runs:
        rescore(args.dataset, ignore)
        return
    truth = site_score.site_truth(args.dataset)
    report = measure(args.runs, args.views.split(","), args.method, args.dataset, truth, ignore)
    write_json_atomic(experiment.eval_path(report["run"]), report)
    print(HEAD)
    show(report["run"], line(report), None)


if __name__ == "__main__":
    main()
