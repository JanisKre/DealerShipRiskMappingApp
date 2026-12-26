"""Export the trained model to ONNX and write the app's model manifest.

    python export.py                 # runs/dealer-obb/weights/best.pt → export/
    python export.py --install       # …and copy into the app's userData/models

The manifest (`dealer_vehicles.json`) tells the app how to decode the output
and at which resolution to feed imagery; schema in
desktop-app/src/shared/model-manifest.ts. The output layout is read from the
exported graph itself, so raw and NMS-free (end2end) exports both work.

Provenance: the manifest's `trainingData` comes from the run's passport
(passport.py), i.e. from everything the weights inherited through their start
weights — a fine-tune of a model trained with DLR 3K lists DLR 3K. A run without
a passport is exported with "Unknown ancestry (no passport)" next to what its
dataset folder holds; `--training-data` overrides both. The passport is copied
next to the ONNX (`dealer_vehicles.passport.json`). `--out-dir` writes somewhere
other than export/ (release_candidate.py uses one folder per candidate).
"""

from __future__ import annotations

import argparse
import datetime as dt
import hashlib
import json
import shutil
from pathlib import Path

import onnxruntime as ort

import passport
from checkpoints import load_model
from common import APP_MODELS_DIR, DATA, EXPORT, RUNS, TARGET_GSD_M, TILE_PX

NAME = "dealer_vehicles"
# Model class name → the app's vehicle class
APP_CLASS = {"vehicle": "car", "car": "car", "large_vehicle": "truck"}
# Added to the user's base confidence threshold, per model class name
CLASS_OFFSETS = {"large_vehicle": 0.05}
DEFAULT_INSTALL_DIR = APP_MODELS_DIR


def sha256(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def dataset_training_data() -> list[str]:
    """Sources in the dataset folder now — only a fallback for runs without a passport."""
    train = sorted((DATA / "dataset" / "images" / "train").glob("*.jpg"))
    if not train:
        raise SystemExit("no data/dataset/images/train — run make_dataset.py, or pass --training-data")
    sources = []
    if any(not p.name.startswith("DLR-") for p in train):
        sources.append("Dealership orthophoto tiles (state DOPs)")
    if any(p.name.startswith("DLR-") for p in train):
        sources.append("DLR 3K Munich Vehicle")
    return sources


def run_of(weights: Path) -> str | None:
    """The run a weights file belongs to (runs/<run>/weights/*.pt), if any."""
    if weights.parent.name == "weights" and weights.parent.parent.parent.resolve() == RUNS.resolve():
        return weights.parent.parent.name
    return None


def training_data(weights: Path) -> tuple[list[str], Path | None]:
    """(manifest trainingData, passport file) from the run's passport lineage."""
    run = run_of(weights)
    if run and passport.load(run):
        return passport.manifest_training_data(passport.lineage(run)), passport.path_of(run)
    print("warning: no passport for these weights — their ancestry is unknown (passport.py backfill)")
    return ["Unknown ancestry (no passport)", *dataset_training_data()], None


def model_gsd(imgsz: int) -> float:
    """Ground resolution (m per input pixel) at which a model trained at `imgsz` saw the tiles.

    Ultralytics scales the TILE_PX tiles to `imgsz`: at 960 a tile still covers 64 m, but in
    960 pixels, so the app has to resample imagery to 0.067 m per pixel for that model."""
    return round(TARGET_GSD_M * TILE_PX / imgsz, 4)


def output_format(onnx_path: Path, task: str, nc: int) -> str:
    shape = ort.InferenceSession(str(onnx_path), providers=["CPUExecutionProvider"]).get_outputs()[0].shape
    raw_channels = 4 + nc + (1 if task == "obb" else 0)
    if shape[1] == raw_channels:
        return "raw"
    if shape[2] == (7 if task == "obb" else 6):
        return "end2end"
    raise SystemExit(f"unrecognised output shape {shape} for {task} with {nc} classes")


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--weights", default=str(RUNS / "dealer-obb" / "weights" / "best.pt"))
    ap.add_argument("--version", default=dt.date.today().isoformat())
    ap.add_argument("--training-data", nargs="*", default=None, help="provenance for the manifest (default: read from data/dataset)")
    ap.add_argument(
        "--default-conf",
        type=float,
        default=None,
        help="base confidence the counts were calibrated at on held-out sites (manifest defaultConfidence); "
        "the app uses it while its detection-confidence parameter is still the global default",
    )
    ap.add_argument("--out-dir", default=str(EXPORT), help="folder for the ONNX, manifest and passport")
    ap.add_argument("--install", action="store_true")
    ap.add_argument("--install-dir", default=str(DEFAULT_INSTALL_DIR))
    args = ap.parse_args()

    run = run_of(Path(args.weights))
    if run and passport.unfinished(passport.load(run)):
        print(f"warning: the training of {run} did not finish (its passport says so)")
    model = load_model(args.weights)
    task = model.task
    if task not in ("obb", "detect"):
        raise SystemExit(f"unsupported task {task}")
    names: dict[int, str] = model.names
    imgsz = int(model.overrides.get("imgsz", 640))

    exported = Path(model.export(format="onnx", opset=17, imgsz=imgsz, simplify=True, dynamic=False))
    out_dir = Path(args.out_dir)
    out_dir.mkdir(parents=True, exist_ok=True)
    lineage_data, passport_file = training_data(Path(args.weights))
    onnx_path = out_dir / f"{NAME}.onnx"
    shutil.copy2(exported, onnx_path)

    manifest = {
        "schemaVersion": 1,
        "name": NAME,
        "version": args.version,
        "task": task,
        "outputFormat": output_format(onnx_path, task, len(names)),
        "imgsz": imgsz,
        "gsdM": model_gsd(imgsz),
        "classes": {str(i): n for i, n in names.items()},
        "vehicleClasses": {str(i): APP_CLASS[n] for i, n in names.items() if n in APP_CLASS},
        "classOffsets": {str(i): CLASS_OFFSETS[n] for i, n in names.items() if n in CLASS_OFFSETS},
        "sha256": sha256(onnx_path),
        "trainingData": args.training_data if args.training_data is not None else lineage_data,
        "license": "AGPL-3.0 (Ultralytics); training data licences apply",
        "limitations": [
            "Fine-tuned on a limited set of German dealership sites; validate on new regions before relying on counts",
        ],
    }
    if args.default_conf is not None:
        if not 0.05 <= args.default_conf <= 0.95:
            raise SystemExit("--default-conf must be between 0.05 and 0.95")
        manifest["defaultConfidence"] = args.default_conf
    if not manifest["vehicleClasses"]:
        raise SystemExit(f"no class in {names} maps to an app vehicle class ({APP_CLASS})")
    manifest_path = out_dir / f"{NAME}.json"
    manifest_path.write_text(json.dumps(manifest, indent=2) + "\n")
    passport_copy = out_dir / f"{NAME}.passport.json"
    if passport_file is not None:
        shutil.copy2(passport_file, passport_copy)
    elif passport_copy.exists():
        passport_copy.unlink()  # never leave another model's passport next to this one
    print(f"wrote {onnx_path} and {manifest_path} ({manifest['task']}, {manifest['outputFormat']})")

    if args.install:
        dst = Path(args.install_dir)
        dst.mkdir(parents=True, exist_ok=True)
        if (dst / onnx_path.name).exists():
            # Keep the model being replaced, so a worse retrain is one copy away from undone.
            backup = dst / f"backup-{dt.datetime.now():%Y-%m-%d-%H%M%S}"
            backup.mkdir()
            for name in (onnx_path.name, manifest_path.name):
                if (dst / name).exists():
                    shutil.copy2(dst / name, backup / name)
            print(f"previous model kept in {backup}")
        shutil.copy2(onnx_path, dst / onnx_path.name)
        shutil.copy2(manifest_path, dst / manifest_path.name)
        print(f"installed into {dst} — restart the app to pick it up")


if __name__ == "__main__":
    main()
