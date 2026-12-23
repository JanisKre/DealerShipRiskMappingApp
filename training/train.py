"""Fine-tune a DOTA-pretrained oriented-box YOLO on dealership tiles — locally on Apple silicon.

    caffeinate -i python train.py                 # ~2–4 h on a MacBook Air M4 (16 GB)
    caffeinate -i python train.py --resume        # continue after an interruption
    python train.py --epochs 3 --fraction 0.1     # smoke test (minutes)
    python train.py --name dealer-obb-pseudo      # experiment next to the current run, not over it
    python train.py --recipe release --seed 1 --name cand-2026-12-s1   # a release candidate (see train_candidates.py)

Recipes: `default` is the fine-tuning used for labelling rounds. `release` is how
a model meant for publication is trained: from the DOTA start weights on all
labelled data (never chained from an earlier round, whose checkpoint was picked on
the same validation sites every round), 120 epochs with a cosine schedule and a
longer patience. Train several seeds of it (train_candidates.py): one run says
nothing about how much a result moves by chance.

After training, `runs/<name>/passport.json` records the weights' lineage, data,
label snapshot, code commit, arguments and package versions (passport.py).

MacBook Air notes: it has no fan and throttles on long runs — keep it on the
charger, close other heavy apps, and don't use it for other work meanwhile.
batch 8 at 640 px fits comfortably in 16 GB unified memory. Ops missing on
MPS fall back to the CPU (PYTORCH_ENABLE_MPS_FALLBACK); if training still
fails on MPS, try `--model yolo11n-obb.pt` or `--device cpu` for a smoke test.
On a rented GPU (package_job.py) `--device auto` picks CUDA.
"""

from __future__ import annotations

import argparse
import os
from pathlib import Path

os.environ.setdefault("PYTORCH_ENABLE_MPS_FALLBACK", "1")

from checkpoints import load_model  # noqa: E402
from common import DATA, DATASET_YAML, RUNS  # noqa: E402

RUN_DIR = RUNS
RUN_NAME = "dealer-obb"  # the run export.py and evaluate.py read by default

RECIPES = {
    "default": {"epochs": 60, "patience": 15, "cos_lr": False},
    "release": {"epochs": 120, "patience": 30, "cos_lr": True},
}


def pick_device(requested: str) -> str:
    if requested != "auto":
        return requested
    import torch

    if torch.cuda.is_available():
        return "0"
    if torch.backends.mps.is_available():
        return "mps"
    return "cpu"


def write_passport(run: str, start: str, train_args: dict, dataset_yaml) -> None:
    import passport
    import snapshot

    sid = snapshot.current_id() if not os.environ.get("TRAINING_NO_SNAPSHOT") else None
    dataset = DATA / "dataset"
    for line in dataset_yaml.read_text().splitlines():
        if line.startswith("path:"):
            dataset = Path(line.split(":", 1)[1].strip())
            if not dataset.is_absolute():
                dataset = dataset_yaml.parent / dataset
    path = passport.write(run, passport.build(run, start, train_args, sid, dataset))
    print(f"passport → {path}")


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--model", default="yolo11s-obb.pt", help="DOTA-pretrained start weights (e.g. yolo26s-obb.pt) or an earlier run's best.pt")
    ap.add_argument("--recipe", choices=sorted(RECIPES), default="default")
    ap.add_argument("--epochs", type=int, help="default from the recipe (60 default, 120 release)")
    ap.add_argument("--batch", type=int, default=8)
    ap.add_argument("--imgsz", type=int, default=640)
    ap.add_argument("--device", default="mps", help="mps, cpu, a CUDA index, or auto")
    ap.add_argument("--seed", type=int, default=0)
    ap.add_argument("--hsv-h", type=float, default=0.015, help="hue jitter (Ultralytics default 0.015; try 0.05 against colour-specific misses like yellow vans)")
    ap.add_argument("--fraction", type=float, default=1.0, help="share of the training set, for smoke tests")
    ap.add_argument("--name", default=RUN_NAME, help="run folder under runs/ (default overwrites the current model's run)")
    ap.add_argument("--data", default=str(DATASET_YAML), help="dataset YAML (package_job.py passes its own)")
    ap.add_argument("--workers", type=int, default=2)
    ap.add_argument("--resume", action="store_true")
    args = ap.parse_args()

    if args.resume:
        last = RUN_DIR / args.name / "weights" / "last.pt"
        load_model(last).train(resume=True)
        start = load_model(last).overrides.get("model", "unknown")
        write_passport(args.name, str(start), {"resumed": True}, Path(args.data))
        return

    recipe = RECIPES[args.recipe]
    train_args = {
        "data": args.data,
        "imgsz": args.imgsz,
        "batch": args.batch,
        "epochs": args.epochs or recipe["epochs"],
        "device": pick_device(args.device),
        "fraction": args.fraction,
        "workers": args.workers,
        "cache": "disk",
        "patience": recipe["patience"],
        "cos_lr": recipe["cos_lr"],
        "close_mosaic": 10,
        "seed": args.seed,
        "deterministic": True,
        # Nadir imagery has no "up": any rotation and flip is a valid sample.
        "degrees": 180,
        "flipud": 0.5,
        "fliplr": 0.5,
        # Keep scale jitter moderate — the app feeds the model a fixed 0.10 m/px.
        "scale": 0.3,
        "hsv_h": args.hsv_h,
    }
    load_model(args.model).train(**train_args, project=str(RUN_DIR), name=args.name, exist_ok=True)
    write_passport(args.name, args.model, {**train_args, "recipe": args.recipe, "model": args.model}, Path(args.data))


if __name__ == "__main__":
    main()
