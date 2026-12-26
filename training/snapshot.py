"""Label history: a private, local git repository over the label files.

    python snapshot.py take "before audit"     # record the current labels (prints the snapshot id)
    python snapshot.py log                     # the last snapshots
    python snapshot.py show <id> val_sites.txt # a file as it was in a snapshot
    python snapshot.py id                      # the id of the current labels (takes a snapshot if they changed)

The repository lives in data/.label-history (git-ignored like all of data/) and
tracks only small text files: the tile JSONs in data/raw (your labels), the
autolabel/audit/gold sidecars, the split lists, sites.csv and the studio's round
log. Images are not stored; `tiles.sha256` in every snapshot lists the hash of
each tile image instead, so a snapshot names exactly the pixels it labels. A known
tile whose image changed keeps its recorded hash and is reported every time, until
`python snapshot.py accept-tiles` (or `make_dataset.py --accept-changed-tiles`)
confirms the new image: its labels were drawn on the old one.

The snapshot id (a git commit) is what a model passport records as the dataset
it was trained on. make_dataset.py, autolabel.py --audit and the studio's rounds
take a snapshot first, so a mistaken audit or a lost split can always be undone
with `git --git-dir data/.label-history ...`. Nothing here ever leaves the machine.
"""

from __future__ import annotations

import argparse
import shutil
import subprocess
import sys
from pathlib import Path

import sealed
from common import DATA, RAW, sha256_file

HISTORY = DATA / ".label-history"
# Tracked, relative to DATA. Globs are expanded by git (pathspecs).
TRACKED = [
    "raw/*.json",
    "autolabel/*.json",
    "autolabel-audit/*.json",
    "autolabel-eval/*.json",
    "gold/**/*.json",
    "gold/**/*.txt",
    "reviews/*.jsonl",
    "val_sites.txt",
    "test_sites.txt",
    "test_labels.json",
    "sites.csv",
    "app_sites.csv",
    "tiles.sha256",
    "tile_meta.csv",
    "studio/rounds.json",
    "studio/test-ledger.json",
    "studio/experiments.jsonl",
    "site-check/*.json",
    "site-tasks/*/*.json",
    "sealed/*.json",
    "sealed/tiles.sha256",
    "sealed/tile_meta.csv",
    "train-check/*.json",
]
TILE_HASHES = DATA / "tiles.sha256"


class SnapshotError(RuntimeError):
    pass


def git(*args: str, check: bool = True) -> str:
    if shutil.which("git") is None:
        raise SnapshotError("git is not installed")
    env_free = ["-c", "core.hooksPath=/dev/null", "-c", "commit.gpgsign=false", "-c", "user.name=label-history", "-c", "user.email=label-history@localhost"]
    res = subprocess.run(
        ["git", *env_free, f"--git-dir={HISTORY}", f"--work-tree={DATA}", *args],
        capture_output=True,
        text=True,
    )
    if check and res.returncode != 0:
        raise SnapshotError(res.stderr.strip() or res.stdout.strip())
    return res.stdout.strip()


def ensure_repo() -> None:
    if not (HISTORY / "HEAD").exists():
        HISTORY.mkdir(parents=True, exist_ok=True)
        subprocess.run(["git", "init", "--quiet", "--bare", str(HISTORY)], check=True)
        git("config", "core.bare", "false")
        # Everything not listed in TRACKED stays invisible to `git status`.
        (HISTORY / "info").mkdir(exist_ok=True)
        (HISTORY / "info" / "exclude").write_text("*\n" + "".join(f"!{p}\n" for p in ("*/", *TRACKED)))


def recorded_hashes() -> dict[str, str]:
    """Tile name → image hash, as last recorded."""
    if not TILE_HASHES.exists():
        return {}
    rows = (line.split("  raw/", 1) for line in TILE_HASHES.read_text().splitlines())
    return {row[1]: row[0] for row in rows if len(row) == 2}


def current_hashes() -> dict[str, str]:
    return {p.name: sha256_file(p) for p in sorted(RAW.glob("*.jpg"))}


def changed_tiles(now: dict[str, str] | None = None) -> list[str]:
    """Known tiles whose image is no longer the recorded one."""
    now = current_hashes() if now is None else now
    return sorted(name for name, digest in recorded_hashes().items() if now.get(name, digest) != digest)


def write_tile_hashes(accept: bool = False) -> list[str]:
    """Writes tiles.sha256. Returns the changed tiles; unless `accept` they keep their old hash."""
    now, before = current_hashes(), recorded_hashes()
    if set(now.values()) & sealed.tile_hashes():
        raise SystemExit("data/raw holds a tile of the sealed test set — remove it first (sealed.py)")
    changed = changed_tiles(now)
    if not accept:
        now.update({name: before[name] for name in changed})
    TILE_HASHES.write_text("".join(f"{digest}  raw/{name}\n" for name, digest in now.items()))
    return changed


def take(message: str, accept_tiles: bool = False) -> str:
    """Records the tracked files; returns the snapshot id (unchanged labels: the last id)."""
    ensure_repo()
    changed = write_tile_hashes(accept_tiles)
    if changed and not accept_tiles:
        print(f"warning: the image of {len(changed)} known tiles changed since their labels were recorded ({', '.join(changed[:3])}{' …' if len(changed) > 3 else ''})", file=sys.stderr)
    existing = [p for p in TRACKED if any(DATA.glob(p))]
    if existing:
        # :(glob) makes git read ** like pathlib does (zero or more folders): without it
        # `gold/**/*.txt` misses gold/sites.txt and the whole add fails.
        git("add", "--all", "--force", "--", *(f":(glob){p}" for p in existing))
    staged = git("diff", "--cached", "--name-only", check=False)
    has_head = git("rev-parse", "--verify", "--quiet", "HEAD", check=False) != ""
    if staged or not has_head:
        git("commit", "--quiet", "--allow-empty", "-m", message)
    return git("rev-parse", "HEAD")


def take_or_warn(message: str, accept_tiles: bool = False) -> str | None:
    """take(), but a missing git never blocks a pipeline step: it prints why instead."""
    try:
        sid = take(message, accept_tiles)
        print(f"label snapshot {sid[:12]} ({message})")
        return sid
    except (SnapshotError, OSError, subprocess.CalledProcessError) as err:
        print(f"warning: no label snapshot taken ({err})", file=sys.stderr)
        return None


def current_id() -> str | None:
    try:
        return take("snapshot for a model passport")
    except (SnapshotError, OSError, subprocess.CalledProcessError):
        return None


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = ap.add_subparsers(dest="cmd", required=True)
    t = sub.add_parser("take")
    t.add_argument("message", nargs="?", default="manual snapshot")
    sub.add_parser("id")
    sub.add_parser("accept-tiles", help="record the images as they are now, after checking the tiles named as changed")
    lg = sub.add_parser("log")
    lg.add_argument("-n", type=int, default=20)
    sh = sub.add_parser("show")
    sh.add_argument("id")
    sh.add_argument("path", help="path relative to data/, e.g. val_sites.txt or raw/<tile>.json")
    args = ap.parse_args()
    if args.cmd == "take":
        print(take(args.message))
    elif args.cmd == "id":
        print(take("snapshot id requested"))
    elif args.cmd == "accept-tiles":
        changed = changed_tiles()
        print(take(f"{len(changed)} changed tile images accepted", accept_tiles=True))
    elif args.cmd == "log":
        ensure_repo()
        print(git("log", f"-n{args.n}", "--format=%h %ad %s", "--date=iso", check=False) or "no snapshots yet")
    elif args.cmd == "show":
        ensure_repo()
        print(git("show", f"{args.id}:{args.path}"))


if __name__ == "__main__":
    main()
