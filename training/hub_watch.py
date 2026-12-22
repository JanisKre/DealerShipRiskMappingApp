"""Checks that the public Hugging Face repo still holds exactly the newest model release.

The Hub has no branch protection and no immutable releases, so anyone who gets into the
account can replace the files there. The GitHub release cannot be changed; its unpacked
hub-bundle.tar.gz is the reference:

    gh release list --exclude-drafts --limit 200 --json tagName | python hub_watch.py newest
    python hub_watch.py check out/hub --repo-id <owner>/<repo>

`check` compares the file list and the hashes the Hub's public API reports (no token, and
no download that would count as one), and fails on a scan finding, an extra branch or a repo that is
not public. It detects a change; it cannot prevent one. Standard library only.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import sys
import urllib.error
import urllib.request
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from hub_publish import REPO_ID, TAG, sha256, version_key  # noqa: E402

API = "https://huggingface.co/api/models"
TAG_PREFIX = "model-dealer-vehicles-"
# Written by the Hub itself, so it is not part of the bundle.
HUB_ONLY = {".gitattributes"}


def newest_tag(releases: list[dict]) -> str:
    tags = [r["tagName"] for r in releases if r["tagName"].startswith(TAG_PREFIX) and TAG.fullmatch(r["tagName"])]
    if not tags:
        raise SystemExit("no model release found")
    return max(tags, key=lambda t: version_key(t.removeprefix(TAG_PREFIX)))


def git_blob_id(path: Path) -> str:
    """The id git, and so the Hub, gives a file that is not stored in LFS."""
    data = path.read_bytes()
    return hashlib.sha1(b"blob %d\0" % len(data) + data, usedforsecurity=False).hexdigest()


def compare(hub: Path, tree: list[dict]) -> list[str]:
    """Differences between the release folder and the Hub's file list; empty when equal."""
    problems: list[str] = []
    want = {f.relative_to(hub).as_posix(): f for f in hub.rglob("*") if f.is_file()}
    have = {e["path"]: e for e in tree if e["type"] != "directory"}
    if not want:
        return [f"{hub} holds no files to compare with"]
    for name in sorted(set(want) - set(have)):
        problems.append(f"missing on the Hub: {name}")
    for name in sorted(set(have) - set(want) - HUB_ONLY):
        problems.append(f"not in the release: {name!r}")
    for name in sorted(set(want) & set(have)):
        lfs = have[name].get("lfs")
        same = lfs["oid"] == sha256(want[name]) if lfs else have[name]["oid"] == git_blob_id(want[name])
        if not same:
            problems.append(f"differs from the release: {name}")
    return problems


def repo_problems(info: dict, refs: dict) -> list[str]:
    problems: list[str] = []
    if info.get("private") or info.get("disabled") or info.get("gated"):
        problems.append("the repo is private, gated or disabled")
    for f in (info.get("securityRepoStatus") or {}).get("filesWithIssues", []):
        problems.append(f"Hub scan finding: {json.dumps(f)}")
    for b in refs.get("branches", []):
        if b["name"] != "main":
            problems.append(f"unexpected branch: {b['name']!r}")
    return problems


def fetch(url: str):
    try:
        with urllib.request.urlopen(url, timeout=30) as r:  # noqa: S310 — fixed https host
            return json.load(r)
    except urllib.error.HTTPError as e:
        raise SystemExit(f"the Hub answered {e.code} for {url}") from None
    except urllib.error.URLError as e:
        raise SystemExit(f"the Hub could not be reached: {e.reason}") from None


def check(hub: Path, repo_id: str) -> tuple[str, list[str], bool]:
    """The commit on main, the problems found, and whether the Hub's scans have finished."""
    if not REPO_ID.fullmatch(repo_id):
        raise SystemExit(f"invalid repo id {repo_id!r}")
    info = fetch(f"{API}/{repo_id}?securityStatus=true")
    # The files of that one commit, so a push during the check cannot mix two versions.
    tree = fetch(f"{API}/{repo_id}/tree/{info['sha']}?recursive=true")
    problems = compare(hub, tree) + repo_problems(info, fetch(f"{API}/{repo_id}/refs"))
    return info["sha"], problems, bool((info.get("securityRepoStatus") or {}).get("scansDone"))


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = ap.add_subparsers(dest="cmd", required=True)
    sub.add_parser("newest")
    c = sub.add_parser("check")
    c.add_argument("hub", type=Path)
    c.add_argument("--repo-id", required=True)
    args = ap.parse_args()
    if args.cmd == "newest":
        print(newest_tag(json.load(sys.stdin)))
        return
    commit, problems, scanned = check(args.hub, args.repo_id)
    if problems:
        print(f"{args.repo_id} at {commit} is not the release:")
        for line in problems:
            print(f"  FAIL  {line}")
        raise SystemExit(1)
    print(f"{args.repo_id} at {commit} matches the release" + ("" if scanned else " (the Hub's scans have not finished)"))


if __name__ == "__main__":
    main()
