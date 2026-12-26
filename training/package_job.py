"""Package a training job for a rented GPU, and bring its result back.

    python package_job.py pack --tag 2026-12 --seeds 0 1 2          # → export/jobs/job-2026-12.tar.gz
    # on the GPU machine (Linux, NVIDIA, Python 3.11/3.12):
    #   tar xzf job-2026-12.tar.gz && cd job-2026-12 && ./run.sh   → results-2026-12.tar.gz
    python package_job.py import results-2026-12.tar.gz             # runs/cand-2026-12-s* with passports

What leaves the machine: the train and validation tiles and labels of the current
dataset (open state orthophotos of OSM dealership sites; tile names carry state and
OSM id), its manifest, the start weights, the training code and the one entry of the
experiment log the job belongs to. Never the test sites, never data/raw, sites.csv, the
app database or any key. A dataset with sites from the app (harvest_app.py) is not
packed at all; there is no option for it. The package lists every file in MANIFEST.txt;
`pack` prints its size first. Delete the copy on the rented machine afterwards.

The job runs train_candidates.py there (one recipe, several seeds). `import` copies
the runs back. What decides later whether a model may be published (start weights,
training data, dataset, code) is taken from the job file `pack` left on this machine,
never from the archive. Nothing is imported until everything passed: the runs must be the
seeds of this job, trained from its start weights on its dataset, their best.pt the file
their passport names and holding only what one of our models needs (checkpoints.py), and
no run or evaluation file is overwritten. Scores from the other machine go to
data/studio/evals/remote/<tag>/, marked `remote`; they choose nothing. Measure the seeds
here: train_candidates.py --skip-trained. last.pt stays behind; it is only good for
resuming a run, with paths of the other machine.
"""

from __future__ import annotations

import argparse
import json
import re
import shutil
import tarfile
import tempfile
import xml.etree.ElementTree as ElementTree
from pathlib import Path

import checkpoints
import experiment
import passport
import snapshot
from common import DATA, EXPORT, ROOT, RUNS, SEALED_KEY, find_base_weights, is_app_site, sha256_file, site_of, write_json_atomic
from train import RECIPES, recipe_settings

CODE = [
    "common.py", "train.py", "train_candidates.py", "evaluate.py", "stats.py", "test_ledger.py",
    "passport.py", "snapshot.py", "licences.py", "fetch_tiles.py", "checkpoints.py", "geometry.py",
    "app_benchmark.py", "experiment.py", "sealed.py", "select_sites.py",
    "site_score.py", "rescore.py", "augment.py", "photo_trainer.py",
    "requirements.lock.txt", "requirements.lock-py311.txt",
]
RUN_NAME = re.compile(r"[a-z0-9][a-z0-9-]{0,40}")  # as studio.py accepts it
RUN_FILES = (".csv", ".jpg", ".json", ".png", ".yaml")
# Ultralytics draws its plots as SVG since 8.4.244. An SVG can carry scripts, so one from
# the other machine is kept only when it holds nothing but these shapes and texts.
SVG_SHAPES = {f"{{http://www.w3.org/2000/svg}}{tag}" for tag in ("svg", "rect", "text", "tspan", "polyline")}
SVG_ATTRIBUTE = re.compile(r"(?!on|href|style)[a-zA-Z][a-zA-Z0-9-]*")
MAX_RESULT_BYTES = 4 * 1024**3  # unpacked; a run is about 50 MB
MAX_RESULT_FILES = 5000
LOCAL_KEYS = ("parent", "trainingData", "lineageSources", "dataset", "labelProposers", "code")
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
../.venv/bin/python train_candidates.py --tag {tag} --recipe {recipe} --seeds {seeds} --model "$TRAINING_DATA_DIR/{weights}" --imgsz {imgsz} --device auto --experiment {experiment}{extra}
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
    names = {p.name for split in ("train", "val") for kind in ("images", "labels") for p in (dataset / kind / split).glob("*")}
    if any(SEALED_KEY.match(n) for n in names):
        raise SystemExit("the dataset holds tiles of the sealed test set: nothing is packed (sealed.py)")
    if from_app := {site_of(Path(n)) for n in names if is_app_site(n)}:
        raise SystemExit(f"the dataset holds {len(from_app)} sites from the app: they do not leave this machine. Train here, or build a dataset without them")
    if not (dataset / "manifest.json").exists():
        raise SystemExit("data/dataset has no manifest.json (built before 2026-12-26) — run make_dataset.py again")
    experiment_id = experiment.require_open(args.experiment)
    recipe = recipe_settings(args.recipe, model=args.model, imgsz=args.imgsz)
    weights = find_base_weights(recipe["model"]) or (Path(recipe["model"]) if Path(recipe["model"]).is_file() else None)
    if weights is None:
        raise SystemExit(f"start weights {recipe['model']} not found")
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
        shutil.copy2(dataset / "manifest.json", root / "data" / "dataset" / "manifest.json")
        shutil.copy2(weights, root / "data" / weights.name)
        (root / "data" / "studio").mkdir()
        entry = next(line for line in experiment.lines() if json.loads(line)["id"] == experiment_id)
        (root / "data" / "studio" / "experiments.jsonl").write_text(entry + "\n", encoding="utf-8")
        extra = f" --epochs {args.epochs}" if args.epochs else ""
        script = RUN_SH.format(tag=args.tag, seeds=" ".join(map(str, args.seeds)), weights=weights.name, imgsz=recipe["imgsz"], recipe=args.recipe, experiment=experiment_id, extra=extra)
        (root / "run.sh").write_text(script)
        (root / "run.sh").chmod(0o755)
        described = passport.build(f"cand-{args.tag}", str(weights), {}, sid, dataset, experiment_id)
        job = {
            "tag": args.tag,
            "experiment": experiment_id,
            "recipe": args.recipe,
            "startWeights": {"name": weights.name, "sha256": sha256_file(weights)},
            "seeds": args.seeds,
            **{k: described[k] for k in LOCAL_KEYS},
        }
        files = sorted(str(p.relative_to(root)) for p in root.rglob("*") if p.is_file())
        assert not any("/test/" in f for f in files), "test split in the package"
        (root / "MANIFEST.txt").write_text("\n".join(files) + "\n")
        size = sum((root / f).stat().st_size for f in files)
        with tarfile.open(target, "w:gz") as tar:
            tar.add(root, arcname=name)
    write_json_atomic(out_dir / f"{name}.json", job, indent=2)
    print(f"{len(files)} files, {size / 1e6:.0f} MB uncompressed → {target}")
    print("leaves the machine: train + val tiles and labels (no test sites, no sites from the app), start weights, training code, the experiment entry")


def safe_members(tar: tarfile.TarFile, prefix: tuple[str, ...]):
    for m in tar.getmembers():
        p = Path(m.name)
        if p.is_absolute() or ".." in p.parts or not m.name.startswith(prefix) or not (m.isfile() or m.isdir()):
            continue
        yield m


def check_size(src: Path) -> None:
    """Refuses an archive that would unpack to far more than a job can produce."""
    total = files = 0
    with tarfile.open(src) as tar:
        for m in tar:  # one by one: a huge archive is not read to its end
            total, files = total + m.size, files + 1
            if total > MAX_RESULT_BYTES or files > MAX_RESULT_FILES:
                raise SystemExit(f"{src} unpacks to more than {MAX_RESULT_BYTES / 1024**3:.0f} GB or {MAX_RESULT_FILES} files: not a result of a training job")


def job_problems(run: Path, job: dict) -> list[str]:
    """Where a run does not fit the job this machine packed."""
    try:
        p = json.loads((run / "passport.json").read_text())
        weights, start, dataset, seed = p["weightsSha256"], p["parent"]["sha256"], p["dataset"]["manifestSha256"], p["train"]["seed"]
    except (FileNotFoundError, ValueError, KeyError, TypeError):
        return [f"{run.name} has no complete passport"]
    found = []
    if p.get("status") != "finished":
        found.append(f"the training of {run.name} did not finish")
    if weights != sha256_file(run / "weights" / "best.pt"):
        found.append(f"{run.name}: best.pt is not the file its passport names")
    if start != job["startWeights"]["sha256"]:
        found.append(f"{run.name} was not trained from the start weights of this job")
    if dataset != job["dataset"]["manifestSha256"]:
        found.append(f"{run.name} was not trained on the dataset of this job")
    if run.name != f"cand-{job['tag']}-s{seed}":
        found.append(f"{run.name} was trained with seed {seed}")
    return found


def import_problems(runs: list[Path], evals: list[Path], job: dict) -> list[str]:
    """Why results must not be imported; empty when they may. Loads no checkpoint."""
    planned = {f"cand-{job['tag']}-s{seed}" for seed in job["seeds"]}
    found = [f"{name} is missing" for name in sorted(planned - {r.name for r in runs})]
    for run in runs:
        if not run.is_dir() or not RUN_NAME.fullmatch(run.name):
            found.append(f"not a run folder: {run.name!r}")
            continue
        if run.name not in planned:
            found.append(f"{run.name} is not part of job {job['tag']}")
            continue
        if (RUNS / run.name).exists():
            found.append(f"{RUNS / run.name} exists — not overwritten (move it away first)")
        if not (run / "weights" / "best.pt").is_file():
            found.append(f"{run.name} has no weights/best.pt")
        else:
            found += job_problems(run, job)
        for best in sorted(run.rglob("best.pt")):
            found += [f"{best.relative_to(run.parent)}: {p}" for p in checkpoints.problems(best)]
    for f in evals:
        if (remote_evals(job["tag"]) / f.name).exists():
            found.append(f"{remote_evals(job['tag']) / f.name} exists — not overwritten (move it away first)")
        try:
            json.loads(f.read_text())
        except ValueError:
            found.append(f"{f.name} is not JSON")
    return found


def remote_evals(tag: str) -> Path:
    return DATA / "studio" / "evals" / "remote" / tag


def is_plain_svg(path: Path) -> bool:
    """Whether an SVG is a drawing only: no script, event handler, link or declaration."""
    try:
        text = path.read_text(encoding="utf-8")
        if "<!" in text or "<?" in text:  # entities, another encoding, a style sheet
            return False
        return all(
            element.tag in SVG_SHAPES
            and all(SVG_ATTRIBUTE.fullmatch(name) and "url(" not in value.lower() for name, value in element.attrib.items())
            for element in ElementTree.fromstring(text).iter()
        )
    except (ValueError, ElementTree.ParseError):
        return False


def is_run_file(path: Path) -> bool:
    suffix = path.suffix.lower()
    return path.name == "best.pt" or suffix in RUN_FILES or (suffix == ".svg" and is_plain_svg(path))


def left_out(folder: str, names: list[str]) -> set[str]:
    """What copying a run leaves out: everything but best.pt, plots, tables and settings."""
    return {n for n in names if (Path(folder) / n).is_file() and not is_run_file(Path(folder) / n)}


def cmd_import(args) -> None:
    src = Path(args.results)
    tag = src.name.removeprefix("results-").removesuffix(".tar.gz")
    job_file = EXPORT / "jobs" / f"job-{tag}.json"
    if not job_file.exists():
        raise SystemExit(f"{job_file} is missing: only results of a job packed on this machine are imported")
    job = json.loads(job_file.read_text())
    if job.get("tag") != tag or any(k not in job for k in LOCAL_KEYS):
        raise SystemExit(f"{job_file} does not describe job {tag} (packed by an older version?): pack it again")
    check_size(src)
    with tempfile.TemporaryDirectory() as tmp:
        with tarfile.open(src) as tar:
            tar.extractall(tmp, members=list(safe_members(tar, ("runs/", "studio/"))), filter="data")
        runs = sorted((Path(tmp) / "runs").iterdir()) if (Path(tmp) / "runs").exists() else []
        evals = sorted((Path(tmp) / "studio" / "evals").glob("*.json"))
        if found := import_problems(runs, evals, job):
            raise SystemExit("nothing imported:\n" + "\n".join(f"  {p}" for p in found))
        for run_dir in runs:
            dest = RUNS / run_dir.name
            shutil.copytree(run_dir, dest, ignore=left_out)
            remote = json.loads((run_dir / "passport.json").read_text())
            passport.write(run_dir.name, {
                "schema": passport.SCHEMA,
                "run": run_dir.name,
                "status": "finished",
                "created": remote.get("created"),
                "finished": remote.get("finished"),
                "imported": passport.now(),
                "trainedOn": "rented GPU (package_job.py)",
                "experiment": job.get("experiment"),
                "weightsSha256": sha256_file(dest / "weights" / "best.pt"),
                **{k: job[k] for k in LOCAL_KEYS},
                # Reported by the other machine: how it trained, nothing about what may be published.
                **{k: remote.get(k) for k in ("train", "optimizer", "environment")},
            })
            print(f"imported {dest}")
        for f in evals:
            report = json.loads(f.read_text())
            if isinstance(report, dict):
                write_json_atomic(remote_evals(tag) / f.name, {**report, "remote": True})
    print("scores of the other machine choose nothing. Measure the seeds here:")
    print(f"  python train_candidates.py --tag {tag} --seeds {' '.join(map(str, job['seeds']))} --skip-trained")


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = ap.add_subparsers(dest="cmd", required=True)
    p = sub.add_parser("pack")
    p.add_argument("--tag", required=True)
    p.add_argument("--seeds", type=int, nargs="+", default=[0, 1, 2])
    p.add_argument("--recipe", choices=sorted(set(RECIPES) - {"default"}), default="release", help="see train.py")
    p.add_argument("--model", help="start weights (default from the recipe)")
    p.add_argument("--imgsz", type=int, help="default from the recipe")
    p.add_argument("--epochs", type=int)
    p.add_argument("--experiment", help="entry in the experiment log (default: the only open one)")
    i = sub.add_parser("import")
    i.add_argument("results")
    args = ap.parse_args()
    {"pack": cmd_pack, "import": cmd_import}[args.cmd](args)


if __name__ == "__main__":
    main()
