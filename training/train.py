"""Fine-tune a DOTA-pretrained oriented-box YOLO on dealership tiles — locally on Apple silicon.

    caffeinate -i python train.py                 # ~2–4 h on a MacBook Air M4 (16 GB)
    caffeinate -i python train.py --resume        # continue after an interruption
    python train.py --smoke --name smoke          # smoke test (3 epochs on a tenth of the tiles)
    python train.py --name dealer-obb-pseudo      # experiment next to the current run, not over it
    python train.py --recipe release --seed 1 --name cand-2026-12-s1   # a release candidate (see train_candidates.py)

Recipes: `default` is the fine-tuning used for labelling rounds. `release` is how
a model meant for publication is trained: from the DOTA start weights on all
labelled data (never chained from an earlier round, whose checkpoint was picked on
the same validation sites every round), 120 epochs with a cosine schedule and a
longer patience. Every recipe but `default` needs an open entry in the experiment log
(experiment.py): what the run should show is written down before it starts. Train several
seeds (train_candidates.py): one run says nothing about how much a result moves by chance.

Recipes under test (December 2026); a recipe names all its settings, and `release` stays the
one for publication until another passes its rule in the experiment log:

* `steady`: 60 epochs, never stopped early. In `release` the early stop usually comes
  before the last ten epochs, in which mosaic is off and whole tiles are seen as the app
  sees them: of the two runs so far one had one such epoch, the other none. The optimizer
  is named, because `auto` would switch to another one at about five times today's data.
* `release-full`: `steady` with the 120 epochs of `release`, so `release` without the early stop.
* `steady-photo`: `steady`, and augment.py's shadow, contrast and sharpness changes.
* `steady-960`: `steady` at 960 px, a tile enlarged 1.5 times. The app then resamples
  imagery to 0.067 m per pixel (export.py writes that into the manifest).
* `steady-m`: `steady` from YOLO11m, about three times the computing in the app.

`runs/<name>/passport.json` records the weights' lineage, data, label snapshot, code
commit, arguments and package versions (passport.py). It is written before the first
epoch and completed at the end; an aborted run keeps it, marked as failed.

MacBook Air notes: it has no fan and throttles on long runs — keep it on the
charger, close other heavy apps, and don't use it for other work meanwhile.
batch 8 at 640 px fits comfortably in 16 GB unified memory. Ops missing on
MPS fall back to the CPU (PYTORCH_ENABLE_MPS_FALLBACK); if training still
fails on MPS, try `--model yolo11n-obb.pt` or `--device cpu` for a smoke test.
On a rented GPU (package_job.py) `--device auto` picks CUDA.
"""

from __future__ import annotations

import argparse
import contextlib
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
# AdamW with these values is what `optimizer=auto` has chosen for our data so far.
STEADY = {"epochs": 60, "patience": 0, "cos_lr": True, "optimizer": "AdamW", "lr0": 0.002, "momentum": 0.9, "warmup_bias_lr": 0.0}
RECIPES |= {
    "release-full": {**STEADY, "epochs": 120},
    "steady": STEADY,
    "steady-photo": {**STEADY, "photo": True},
    "steady-960": {**STEADY, "imgsz": 960},
    "steady-m": {**STEADY, "model": "yolo11m-obb.pt"},
}
COMMON = {"model": "yolo11s-obb.pt", "imgsz": 640, "batch": 8, "photo": False}


def recipe_settings(name: str, **chosen) -> dict:
    """Everything a recipe sets, with the options given on the command line on top."""
    return {**COMMON, **RECIPES[name], **{k: v for k, v in chosen.items() if v is not None}}


def pick_device(requested: str) -> str:
    if requested != "auto":
        return requested
    import torch

    if torch.cuda.is_available():
        return "0"
    if torch.backends.mps.is_available():
        return "mps"
    return "cpu"


def dataset_folder(dataset_yaml: Path) -> Path:
    """The folder a dataset YAML points at."""
    for line in dataset_yaml.read_text().splitlines():
        if line.startswith("path:"):
            dataset = Path(line.split(":", 1)[1].strip())
            return dataset if dataset.is_absolute() else dataset_yaml.parent / dataset
    return DATA / "dataset"


def start_passport(run: str, start: str, train_args: dict, dataset_yaml: Path, experiment: str | None) -> None:
    import passport
    import snapshot

    sid = snapshot.current_id() if not os.environ.get("TRAINING_NO_SNAPSHOT") else None
    path = passport.start(run, passport.build(run, start, train_args, sid, dataset_folder(dataset_yaml), experiment))
    print(f"passport → {path}")


def chosen_optimizer(model) -> dict | None:
    """What `optimizer=auto` became: Ultralytics picks it from the number of steps."""
    optimizer = getattr(getattr(model, "trainer", None), "optimizer", None)
    if optimizer is None:
        return None
    group = optimizer.param_groups[0]
    return {"name": type(optimizer).__name__, **{k: group[k] for k in ("initial_lr", "momentum", "betas", "weight_decay") if k in group}}


@contextlib.contextmanager
def recorded(run: str):
    """Completes the passport when the training inside ends, or records why it did not."""
    import passport

    details: dict = {}
    try:
        yield details
    except BaseException as err:  # an interruption counts too
        passport.fail(run, f"{type(err).__name__}: {err}")
        raise
    passport.finish(run, details)


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--model", help="DOTA-pretrained start weights (e.g. yolo26s-obb.pt) or an earlier run's best.pt (default from the recipe, yolo11s-obb.pt)")
    ap.add_argument("--recipe", choices=sorted(RECIPES), default="default")
    ap.add_argument("--epochs", type=int, help="default from the recipe")
    ap.add_argument("--batch", type=int, help="default from the recipe, 8")
    ap.add_argument("--imgsz", type=int, help="default from the recipe, 640")
    ap.add_argument("--device", default="mps", help="mps, cpu, a CUDA index, or auto")
    ap.add_argument("--seed", type=int, default=0)
    ap.add_argument("--hsv-h", type=float, default=0.015, help="hue jitter (Ultralytics default 0.015; try 0.05 against colour-specific misses like yellow vans)")
    ap.add_argument("--fraction", type=float, default=1.0, help="share of the training set, for smoke tests")
    ap.add_argument("--name", default=RUN_NAME, help="run folder under runs/ (default overwrites the current model's run)")
    ap.add_argument("--data", default=str(DATASET_YAML), help="dataset YAML (package_job.py passes its own)")
    ap.add_argument("--workers", type=int, default=2)
    ap.add_argument("--resume", action="store_true")
    ap.add_argument("--experiment", help="entry in the experiment log this run belongs to (default: the only open one)")
    ap.add_argument("--smoke", action="store_true", help="short test run: no experiment entry, never released")
    args = ap.parse_args()

    if args.resume:
        import passport

        last = RUN_DIR / args.name / "weights" / "last.pt"
        model = load_model(last)
        if passport.load(args.name):
            passport.resume(args.name)
        else:  # started before passports were written at the start
            start_passport(args.name, str(model.overrides.get("model", "unknown")), {"resumed": True}, Path(args.data), None)
        with recorded(args.name) as details:
            if ((passport.load(args.name) or {}).get("train") or {}).get("photo"):
                from photo_trainer import PhotoTrainer

                model.train(resume=True, trainer=PhotoTrainer)
            else:
                model.train(resume=True)
            details["optimizer"] = chosen_optimizer(model)
        return

    experiment_id = None
    if args.smoke:
        args.epochs, args.fraction = args.epochs or 3, min(args.fraction, 0.1)
    elif args.recipe != "default" or args.experiment:
        import experiment

        experiment_id = experiment.require_open(args.experiment)
        print(f"experiment {experiment_id}: {experiment.entries()[experiment_id]['question']}")

    recipe = recipe_settings(args.recipe, model=args.model, imgsz=args.imgsz, batch=args.batch, epochs=args.epochs)
    start, photo = recipe.pop("model"), recipe.pop("photo")
    train_args = {
        **recipe,
        "data": args.data,
        "device": pick_device(args.device),
        "fraction": args.fraction,
        "workers": args.workers,
        "cache": "disk",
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
    model = load_model(start)
    start_passport(args.name, start, {**train_args, "recipe": args.recipe, "model": start, "photo": photo}, Path(args.data), experiment_id)
    trainer = {}
    if photo:
        from photo_trainer import PhotoTrainer

        trainer = {"trainer": PhotoTrainer}
    with recorded(args.name) as details:
        if args.smoke:
            details["smoke"] = True
        model.train(**trainer, **train_args, project=str(RUN_DIR), name=args.name, exist_ok=True)
        details["optimizer"] = chosen_optimizer(model)


if __name__ == "__main__":
    main()
