"""Train a release candidate several times (seeds), measure each on val, pick one.

    caffeinate -i python train_candidates.py --tag 2026-12 --seeds 0 1 2
    caffeinate -i python train_candidates.py --tag 2027-01 --recipe steady-photo      # another recipe of train.py

Write down first what the training should show: experiment.py open. Every seed trains
the `release` recipe of train.py (or --recipe) from the start weights on the current dataset (runs
`cand-<tag>-s<seed>`), is exported to ONNX and measured on the validation sites with
the app's own pipeline (rescore.py), at the threshold the release rule picks. The
summary (data/studio/evals/candidates-<tag>.json) gives the spread over seeds — a
difference between two recipes smaller than this spread is noise — and names the seed
with the lowest WAPE. That run goes to release_candidate.py. The test sites are not
touched here.

evaluate.py also counts single tiles (recall and precision; column `tiles`). That number
chooses nothing. On a rented GPU there is no app, so nothing is picked there: import the
runs (package_job.py) and measure them here with `--skip-trained`.

About 1–1.5 h per seed on a MacBook Air M4 for 80 sites; on a rented GPU
(package_job.py) a few minutes.
"""

from __future__ import annotations

import argparse
import json
import statistics
import subprocess
import sys

import app_benchmark
import experiment
import rescore
import site_score
from common import DATA, ROOT, RUNS, dataset_record, write_json_atomic
from train import RECIPES, pick_device, recipe_settings

EVALS = DATA / "studio" / "evals"


def best_threshold(report: dict) -> dict:
    return min(report["thresholds"], key=lambda t: t["counts"]["wape"])


def measure_app(run: str) -> dict:
    """WAPE, bias, missed and spurious of a run through the app's pipeline on the validation
    sites (rescore.py): boxes found before are used again, the score is always a fresh one."""
    dataset = DATA / "dataset"
    report = rescore.measure([run], ["r0"], "single", dataset, site_score.site_truth(dataset))
    write_json_atomic(EVALS / f"app-{run}-val.json", report)
    return rescore.line(report)


def summarise(rows: list[dict]) -> dict:
    """The seed to go on with: lowest WAPE in the app's pipeline. Without that measurement for
    every seed nothing is picked."""
    complete = all(r["app"] for r in rows)
    wapes = [r["app"]["wape"] for r in rows] if complete else []
    return {
        "metric": "app-mosaic",
        "wapeMean": round(statistics.mean(wapes), 4) if wapes else None,
        "wapeSd": round(statistics.stdev(wapes), 4) if len(wapes) > 1 else None,
        "picked": min(rows, key=lambda r: r["app"]["wape"])["run"] if complete else None,
    }


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--tag", required=True, help="name part of the runs, e.g. 2026-12")
    ap.add_argument("--seeds", type=int, nargs="+", default=[0, 1, 2])
    ap.add_argument("--recipe", choices=sorted(set(RECIPES) - {"default"}), default="release", help="see train.py")
    ap.add_argument("--model", help="default from the recipe")
    ap.add_argument("--imgsz", type=int, help="default from the recipe")
    ap.add_argument("--epochs", type=int)
    ap.add_argument("--device", default="auto")
    ap.add_argument("--hsv-h", type=float)
    ap.add_argument("--skip-trained", action="store_true", help="only evaluate seeds whose run already has weights")
    ap.add_argument("--experiment", help="entry in the experiment log (default: the only open one)")
    args = ap.parse_args()
    recipe = recipe_settings(args.recipe, model=args.model, imgsz=args.imgsz, epochs=args.epochs)

    to_train = [s for s in args.seeds if not (args.skip_trained and (RUNS / f"cand-{args.tag}-s{s}" / "weights" / "best.pt").exists())]
    experiment_id = experiment.require_open(args.experiment) if to_train else args.experiment
    in_app = app_benchmark.available()
    if not in_app:
        print("no app here (npm, desktop-app/node_modules): no seed is picked on this machine")
    rows = []
    for seed in args.seeds:
        run = f"cand-{args.tag}-s{seed}"
        weights = RUNS / run / "weights" / "best.pt"
        if seed in to_train:
            cmd = [sys.executable, str(ROOT / "train.py"), "--recipe", args.recipe, "--seed", str(seed), "--name", run, "--model", recipe["model"], "--imgsz", str(recipe["imgsz"]), "--device", args.device, "--experiment", experiment_id]
            if args.epochs:
                cmd += ["--epochs", str(args.epochs)]
            if args.hsv_h is not None:
                cmd += ["--hsv-h", str(args.hsv_h)]
            print(f"→ training {run}", flush=True)
            subprocess.run(cmd, check=True, cwd=ROOT)
        out = EVALS / f"ultralytics-{run}-val.json"
        device = pick_device(args.device)
        subprocess.run([sys.executable, str(ROOT / "evaluate.py"), "--weights", str(weights), "--sweep", "--imgsz", str(recipe["imgsz"]), "--device", device, "--json", str(out)], check=True, cwd=ROOT, stdout=subprocess.DEVNULL)
        best = best_threshold(json.loads(out.read_text()))
        tiles = {"conf": best["conf"], "wape": best["counts"]["wape"], "recall": best["recall"], "precision": best["precision"]}
        rows.append({"run": run, "seed": seed, "app": measure_app(run) if in_app else None, "tiles": tiles})

    summary = {
        "tag": args.tag,
        "recipe": args.recipe,
        "model": recipe["model"],
        "imgsz": recipe["imgsz"],
        "experiment": experiment_id,
        **dataset_record(),
        "seeds": rows,
        **summarise(rows),
        "note": "picked on validation WAPE; validation numbers of the picked seed are optimistic, the test score in release_candidate.py is not",
    }
    write_json_atomic(EVALS / f"candidates-{args.tag}.json", summary, indent=1)
    print(f"\n{'run':28} {'conf':>5} {'WAPE':>7} {'MAE':>6} {'bias':>7}   tiles: recall precision")
    for r in rows:
        a = r["app"]
        head = f"{a['conf']:5.2f} {a['wape']:7.2%} {a['mae']:6.1f} {a['bias']:+7.2%}" if a else f"{'not measured':>28}"
        print(f"{r['run']:28} {head}          {r['tiles']['recall']:6.1%} {r['tiles']['precision']:9.1%}")
    if not summary["picked"]:
        print("\nno seed picked: measure the runs where the app is (train_candidates.py --skip-trained)")
        return
    sd = f" ± {summary['wapeSd']:.2%} (SD over seeds)" if summary["wapeSd"] is not None else ""
    print(f"\nvalidation WAPE {summary['wapeMean']:.2%}{sd}; picked {summary['picked']} → python release_candidate.py {summary['picked']}")


if __name__ == "__main__":
    main()
