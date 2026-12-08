"""Model passports: where a set of weights comes from, written when it is trained.

    python passport.py show round-02                    # lineage and data sources of a run
    python passport.py backfill dealer-obb --start yolo11s-obb.pt --data state-dop,dlr-3k
    python passport.py backfill round-01 --start dealer-obb --data state-dop

train.py writes `runs/<run>/passport.json` after every training. It records:

* the weights' SHA-256 and the start weights (a DOTA base file or another run,
  whose passport it links to by hash);
* the training data actually in the dataset, and — through the parents — every
  data source the weights inherited (`lineageSources`, keys of licences.SOURCES);
* the label snapshot (snapshot.py) and the hashes of the split lists;
* the git commit of the code (and whether it had local changes), the training
  arguments, seed and device, and the package versions (with a hash of the full list);
* which models proposed the labels it was trained on.

export.py takes the manifest's `trainingData` from the lineage, not from whatever
dataset is on disk at export time — a fine-tune of a model trained with DLR 3K
inherits DLR 3K. A run without a passport has unknown ancestry; release_candidate.py
refuses to publish it. `backfill` writes a passport for an older run from what you
know about it, marked as backfilled.
"""

from __future__ import annotations

import argparse
import datetime as dt
import hashlib
import json
import platform
import subprocess
import sys
from importlib import metadata
from pathlib import Path

from common import DATA, RAW, ROOT, RUNS, TEST_SITES, VAL_SITES, sha256_file, site_of, write_json_atomic
from licences import LABEL_TO_SOURCE, SOURCES

SCHEMA = 1
DOTA_BASES = ("yolo11", "yolo26", "yolov8")
KEY_PACKAGES = ("ultralytics", "torch", "torchvision", "onnx", "onnxruntime", "numpy", "pillow", "opencv-python")


def path_of(run: str) -> Path:
    return RUNS / run / "passport.json"


def load(run: str) -> dict | None:
    try:
        return json.loads(path_of(run).read_text())
    except (FileNotFoundError, ValueError):
        return None


def git_state() -> dict:
    def run(*args: str) -> str:
        res = subprocess.run(["git", "-C", str(ROOT), *args], capture_output=True, text=True)
        return res.stdout.strip() if res.returncode == 0 else ""

    commit = run("rev-parse", "HEAD")
    dirty = bool(run("status", "--porcelain", "--", ".", "../desktop-app/src/shared"))
    return {"commit": commit or None, "dirty": dirty}


def environment() -> dict:
    dists = sorted(f"{d.metadata['Name'].lower()}=={d.version}" for d in metadata.distributions() if d.metadata.get("Name"))
    versions = {}
    for name in KEY_PACKAGES:
        try:
            versions[name] = metadata.version(name)
        except metadata.PackageNotFoundError:
            pass
    return {
        "python": platform.python_version(),
        "platform": f"{platform.system()} {platform.machine()}",
        "packages": versions,
        "freezeSha256": hashlib.sha256("\n".join(dists).encode()).hexdigest(),
    }


def parent_of(start: str) -> dict:
    """The start weights: another run (linked by its passport) or a base file."""
    path = Path(start)
    if path.parent.name == "weights" and path.parent.parent.parent == RUNS:
        run = path.parent.parent.name
        parent = load(run)
        return {
            "kind": "run",
            "name": run,
            "sha256": sha256_file(path) if path.exists() else None,
            "passportSha256": hashlib.sha256(path_of(run).read_bytes()).hexdigest() if parent else None,
            "lineageSources": parent["lineageSources"] if parent else ["unknown-ancestry"],
        }
    if (RUNS / start / "weights" / "best.pt").exists() and not path.suffix:
        return parent_of(str(RUNS / start / "weights" / "best.pt"))
    name = path.name
    sources = ["dota-pretraining"] if name.startswith(DOTA_BASES) and "-obb" in name else ["unknown-ancestry"]
    return {"kind": "base", "name": name, "sha256": sha256_file(path) if path.exists() else None, "lineageSources": sources}


def dataset_sources(train_dir: Path) -> list[str]:
    images = list(train_dir.glob("*.jpg"))
    out = []
    if any(not p.name.startswith("DLR-") for p in images):
        out.append("state-dop")
    if any(p.name.startswith("DLR-") for p in images):
        out.append("dlr-3k")
    if out:
        out.append("osm-sites")
    return out


def proposers(sites: set[str]) -> list[str]:
    """Which models suggested the labels of these sites (data/autolabel sidecars)."""
    found = set()
    for path in (DATA / "autolabel").glob("*.json"):
        if site_of(path) not in sites:
            continue
        try:
            tile = json.loads(path.read_text())
        except ValueError:
            continue
        for w in (tile.get("proposers") or {"own": tile.get("weights")}).values():
            if w:
                found.add(Path(w).parent.parent.name if "/weights/" in str(w) else Path(str(w)).name)
    return sorted(found)


def file_hash(path: Path) -> str | None:
    return sha256_file(path) if path.exists() else None


def build(run: str, start: str, train_args: dict, snapshot_id: str | None, dataset: Path) -> dict:
    weights = RUNS / run / "weights" / "best.pt"
    parent = parent_of(start)
    own = dataset_sources(dataset / "images" / "train")
    train_sites = {site_of(p) for p in (dataset / "images" / "train").glob("*.jpg")}
    return {
        "schema": SCHEMA,
        "run": run,
        "created": dt.datetime.now().isoformat(timespec="seconds"),
        "weightsSha256": file_hash(weights),
        "parent": parent,
        "trainingData": own,
        "lineageSources": sorted(set(own) | set(parent["lineageSources"])),
        "dataset": {
            "labelSnapshot": snapshot_id,
            "trainSites": len(train_sites),
            "trainImages": len(list((dataset / "images" / "train").glob("*.jpg"))),
            "valSitesSha256": file_hash(VAL_SITES),
            "testSitesSha256": file_hash(TEST_SITES),
            "tilesInRaw": len(list(RAW.glob("*.jpg"))),
        },
        "labelProposers": proposers(train_sites),
        "train": {k: train_args[k] for k in sorted(train_args)},
        "code": git_state(),
        "environment": environment(),
    }


def write(run: str, passport: dict) -> Path:
    path = path_of(run)
    write_json_atomic(path, passport, indent=2)
    return path


def lineage(run: str) -> list[str]:
    p = load(run)
    return p["lineageSources"] if p else ["unknown-ancestry"]


def manifest_training_data(sources: list[str]) -> list[str]:
    """The manifest's `trainingData` labels for lineage source keys."""
    names = {v: k for k, v in LABEL_TO_SOURCE.items()}
    out = []
    for s in sources:
        if s in names:
            out.append(names[s])
        elif s in SOURCES and s not in ("osm-sites",):
            out.append(SOURCES[s]["name"])
        elif s == "unknown-ancestry":
            out.append("Unknown ancestry (no passport)")
    return out


def cmd_show(args) -> None:
    p = load(args.run)
    if not p:
        raise SystemExit(f"no passport for {args.run} — train it again, or `passport.py backfill {args.run} ...`")
    print(json.dumps({k: p[k] for k in ("run", "weightsSha256", "parent", "trainingData", "lineageSources", "dataset", "code")}, indent=2))
    bad = [s for s in p["lineageSources"] if SOURCES.get(s, {}).get("research_only") or s == "unknown-ancestry"]
    if bad:
        print(f"not publishable under an open licence: {', '.join(bad)}")


def cmd_backfill(args) -> None:
    if load(args.run) and not args.force:
        raise SystemExit(f"{args.run} has a passport already (pass --force to replace it)")
    weights = RUNS / args.run / "weights" / "best.pt"
    if not weights.exists():
        raise SystemExit(f"no weights for run {args.run}")
    data = [d for d in args.data.split(",") if d]
    unknown = [d for d in data if d not in SOURCES]
    if unknown:
        raise SystemExit(f"unknown data sources {unknown}; known: {', '.join(SOURCES)}")
    parent = parent_of(args.start)
    passport = {
        "schema": SCHEMA,
        "run": args.run,
        "created": dt.datetime.now().isoformat(timespec="seconds"),
        "backfilled": True,
        "weightsSha256": sha256_file(weights),
        "parent": parent,
        "trainingData": data,
        "lineageSources": sorted(set(data) | set(parent["lineageSources"])),
        "dataset": None,
        "labelProposers": [],
        "train": None,
        "code": None,
        "environment": None,
    }
    print(f"wrote {write(args.run, passport)}: lineage {', '.join(passport['lineageSources'])}")


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = ap.add_subparsers(dest="cmd", required=True)
    s = sub.add_parser("show")
    s.add_argument("run")
    b = sub.add_parser("backfill")
    b.add_argument("run")
    b.add_argument("--start", required=True, help="start weights: a base file (yolo11s-obb.pt) or a run name")
    b.add_argument("--data", required=True, help=f"comma-separated data sources the run itself trained on ({', '.join(SOURCES)})")
    b.add_argument("--force", action="store_true")
    args = ap.parse_args()
    {"show": cmd_show, "backfill": cmd_backfill}[args.cmd](args)


if __name__ == "__main__":
    sys.exit(main())
