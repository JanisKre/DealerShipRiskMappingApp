"""Package a training job for a rented GPU, and bring its result back.

    python package_job.py pack --tag 2026-12 --seeds 0 1 2          # → export/jobs/job-2026-12.tar.gz
    # on the GPU machine (Linux, NVIDIA, Python 3.11/3.12):
    #   tar xzf job-2026-12.tar.gz && cd job-2026-12 && ./run.sh   → results-2026-12.tar.gz
    python package_job.py import results-2026-12.tar.gz             # runs/cand-2026-12-s* with passports

What leaves the machine: the train and validation tiles and labels of the current
dataset (open state orthophotos of OSM dealership sites; tile names carry state and
OSM id), the start weights and the training code. Never the test sites, never
data/raw, sites.csv, the app database, app-harvested sites or any key. The package
lists every file in MANIFEST.txt; `pack` prints its size first. Delete the copy on
the rented machine afterwards.

The job runs train_candidates.py there (release recipe, several seeds, validation
sweep per seed). `import` copies the runs back and completes their passports with
what only this machine knows: the label snapshot, the code commit and the split hashes.
Nothing is imported until everything passed: a checkpoint may hold only what one of our
models needs (checkpoints.py), and no run or evaluation file is overwritten. last.pt stays
behind; it is only good for resuming a run, with paths of the other machine.
"""

from __future__ import annotations

import argparse
import json
import re
import shutil
import tarfile
import tempfile
from pathlib import Path

import checkpoints
import passport
import snapshot
from common import DATA, EXPORT, ROOT, RUNS, VAL_SITES, find_base_weights, sha256_file, write_json_atomic

CODE = [
    "common.py", "train.py", "train_candidates.py", "evaluate.py", "stats.py", "test_ledger.py",
    "passport.py", "snapshot.py", "licences.py", "fetch_tiles.py", "checkpoints.py",
    "requirements.lock.txt", "requirements.lock-py311.txt",
]
RUN_NAME = re.compile(r"[a-z0-9][a-z0-9-]{0,40}")  # as studio.py accepts it
RUN_FILES = (".csv", ".jpg", ".json", ".png", ".yaml")
RUN_SH = """#!/usr/bin/env bash
# Training job for a rented GPU. Creates a venv, trains the seeds, packs the runs.
set -euo pipefail
cd "$(dirname "$0")"
python3 -m venv .venv
# Python 3.11 has its own lock. Only the listed files are accepted, as built packages.
lock=code/requirements.lock.txt
.venv/bin/python -c 'import sys; sys.exit(sys.version_info[:2] != (3, 11))' && lock=code/requirements.lock-py311.txt
.venv/bin/pip install --quiet --require-hashes --only-binary :all: -r "$lock"
export TRAINING_DATA_DIR="$PWD/data" TRAINING_NO_SNAPSHOT=1 YOLO_OFFLINE=1
printf 'path: %s\\ntrain: images/train\\nval: images/val\\nnames:\\n  0: vehicle\\n' "$PWD/data/dataset" > data/dataset.yaml
cd code
../.venv/bin/python train_candidates.py --tag {tag} --seeds {seeds} --model "$TRAINING_DATA_DIR/{weights}" --imgsz {imgsz} --device auto{extra}
cd ..
tar czf results-{tag}.tar.gz -C data runs studio/evals
echo "done: results-{tag}.tar.gz (bring it back with: python package_job.py import results-{tag}.tar.gz)"
"""


def cmd_pack(args) -> None:
    if not all(RUN_NAME.fullmatch(f"cand-{args.tag}-s{seed}") for seed in args.seeds):
        raise SystemExit(f"--tag {args.tag!r}: lower-case letters, digits and - only")
    dataset = DATA / "dataset"
    if not (dataset / "images" / "train").exists():
        raise SystemExit("no data/dataset — run make_dataset.py first")
    weights = find_base_weights(args.model) or (Path(args.model) if Path(args.model).is_file() else None)
    if weights is None:
        raise SystemExit(f"start weights {args.model} not found")
    if weights.name in checkpoints.START_WEIGHTS:
        checkpoints.verified(weights)
    name = f"job-{args.tag}"
    out_dir = EXPORT / "jobs"
    out_dir.mkdir(parents=True, exist_ok=True)
    target = out_dir / f"{name}.tar.gz"
    sid = snapshot.take_or_warn(f"package_job.py: job {args.tag}")
    with tempfile.TemporaryDirectory() as tmp:
        root = Path(tmp) / name
        (root / "code").mkdir(parents=True)
        for f in CODE:
            shutil.copy2(ROOT / f, root / "code" / f)
        for split in ("train", "val"):  # never test
            for kind in ("images", "labels"):
                src = dataset / kind / split
                if src.exists():
                    shutil.copytree(src, root / "data" / "dataset" / kind / split, ignore=shutil.ignore_patterns("*.npy", "*.cache"))
        shutil.copy2(weights, root / "data" / weights.name)
        extra = f" --epochs {args.epochs}" if args.epochs else ""
        script = RUN_SH.format(tag=args.tag, seeds=" ".join(map(str, args.seeds)), weights=weights.name, imgsz=args.imgsz, extra=extra)
        (root / "run.sh").write_text(script)
        (root / "run.sh").chmod(0o755)
        job = {
            "tag": args.tag,
            "labelSnapshot": sid,
            "code": passport.git_state(),
            "valSitesSha256": sha256_file(VAL_SITES) if VAL_SITES.exists() else None,
            "startWeights": {"name": weights.name, "sha256": sha256_file(weights)},
            "seeds": args.seeds,
        }
        write_json_atomic(root / "job.json", job, indent=2)
        files = sorted(str(p.relative_to(root)) for p in root.rglob("*") if p.is_file())
        assert not any("/test/" in f for f in files), "test split in the package"
        (root / "MANIFEST.txt").write_text("\n".join(files) + "\n")
        size = sum((root / f).stat().st_size for f in files)
        with tarfile.open(target, "w:gz") as tar:
            tar.add(root, arcname=name)
    write_json_atomic(out_dir / f"{name}.json", job, indent=2)
    print(f"{len(files)} files, {size / 1e6:.0f} MB uncompressed → {target}")
    print("leaves the machine: train + val tiles and labels (no test sites), start weights, training code")


def safe_members(tar: tarfile.TarFile, prefix: tuple[str, ...]):
    for m in tar.getmembers():
        p = Path(m.name)
        if p.is_absolute() or ".." in p.parts or not m.name.startswith(prefix) or not (m.isfile() or m.isdir()):
            continue
        yield m


def import_problems(runs: list[Path], evals: list[Path]) -> list[str]:
    """Why results must not be imported; empty when they may. Loads no checkpoint."""
    found = []
    for run in runs:
        if not run.is_dir() or not RUN_NAME.fullmatch(run.name):
            found.append(f"not a run folder: {run.name!r}")
            continue
        if (RUNS / run.name).exists():
            found.append(f"{RUNS / run.name} exists — not overwritten (move it away first)")
        if not (run / "weights" / "best.pt").is_file():
            found.append(f"{run.name} has no weights/best.pt")
        for best in sorted(run.rglob("best.pt")):
            found += [f"{best.relative_to(run.parent)}: {p}" for p in checkpoints.problems(best)]
    for f in evals:
        if (DATA / "studio" / "evals" / f.name).exists():
            found.append(f"{DATA / 'studio' / 'evals' / f.name} exists — not overwritten (move it away first)")
    return found


def left_out(folder: str, names: list[str]) -> set[str]:
    """What copying a run leaves out: everything but best.pt, plots, tables and settings."""
    return {n for n in names if (Path(folder) / n).is_file() and n != "best.pt" and Path(n).suffix.lower() not in RUN_FILES}


def cmd_import(args) -> None:
    src = Path(args.results)
    tag = src.name.removeprefix("results-").removesuffix(".tar.gz")
    job_file = EXPORT / "jobs" / f"job-{tag}.json"
    job = json.loads(job_file.read_text()) if job_file.exists() else {}
    with tempfile.TemporaryDirectory() as tmp:
        with tarfile.open(src) as tar:
            tar.extractall(tmp, members=list(safe_members(tar, ("runs", "studio"))), filter="data")
        runs = sorted((Path(tmp) / "runs").iterdir()) if (Path(tmp) / "runs").exists() else []
        evals = sorted((Path(tmp) / "studio" / "evals").glob("*.json"))
        if found := import_problems(runs, evals):
            raise SystemExit("nothing imported:\n" + "\n".join(f"  {p}" for p in found))
        for run_dir in runs:
            dest = RUNS / run_dir.name
            shutil.copytree(run_dir, dest, ignore=left_out)
            p = passport.load(run_dir.name)
            if p:
                p.setdefault("dataset", {})
                p["dataset"]["labelSnapshot"] = job.get("labelSnapshot")
                p["dataset"]["valSitesSha256"] = job.get("valSitesSha256")
                p["code"] = job.get("code")
                p["parent"]["sha256"] = p["parent"].get("sha256") or (job.get("startWeights") or {}).get("sha256")
                p["trainedOn"] = "rented GPU (package_job.py)"
                passport.write(run_dir.name, p)
            print(f"imported {dest}")
        for f in evals:
            (DATA / "studio" / "evals").mkdir(parents=True, exist_ok=True)
            shutil.copy2(f, DATA / "studio" / "evals" / f.name)


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = ap.add_subparsers(dest="cmd", required=True)
    p = sub.add_parser("pack")
    p.add_argument("--tag", required=True)
    p.add_argument("--seeds", type=int, nargs="+", default=[0, 1, 2])
    p.add_argument("--model", default="yolo11s-obb.pt")
    p.add_argument("--imgsz", type=int, default=640)
    p.add_argument("--epochs", type=int)
    i = sub.add_parser("import")
    i.add_argument("results")
    args = ap.parse_args()
    {"pack": cmd_pack, "import": cmd_import}[args.cmd](args)


if __name__ == "__main__":
    main()
