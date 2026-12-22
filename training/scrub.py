"""Takes local paths (and the account name in them) out of a finished Hub folder.

    python scrub.py export/candidates/<version>/hub

Ultralytics writes absolute paths into best.pt (train_args, git root), args.yaml and
the ONNX metadata; the passport and the evaluation files repeat them. release_candidate.py
runs this on the Hub folder after scoring; the command is for a folder written before that.

Only metadata changes. The tensors of best.pt and the graph of the ONNX file are compared
before and after, and the scrub stops if they differ, so the test score stays valid. The
file hashes do change: manifest, passport, report, card and SHA256SUMS get the new ones,
and report.json ("scrubbed") and the card keep the hash of the file that was scored.

Paths inside the repository become relative to it; other home paths keep the file name.
hub_publish.py verify refuses a folder that still holds a local path. Only the standard
library is imported at the top, because that check runs in CI without torch.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import re
import tempfile
from pathlib import Path

REPO_NAME = "DealerShipRiskMappingApp"
_HOME = r"(?:/Users|/home)/[^/\s\"'`<>\x00-\x1f\x7f-\xff]+"
_WINDOWS_HOME = r"[A-Za-z]:\\{1,2}Users\\{1,2}[^\\\s\"'`<>\x00-\x1f\x7f-\xff]+"
_REST = r"[^\s\"'`<>,;)\]}]*"
LOCAL_PATH = re.compile(rf"(?:{_HOME}|{_WINDOWS_HOME})")
_REPO_PATH = re.compile(rf"{_HOME}(?:/[^/\s\"'`<>]+)*?/{REPO_NAME}(?:/\.claude/worktrees/[^/\s\"'`<>]+)?(?P<rest>/{_REST})?(?![\w-])")
_OTHER_PATH = re.compile(rf"(?:{_HOME}|{_WINDOWS_HOME})(?P<rest>{_REST})")
_LOCAL_BYTES = re.compile(LOCAL_PATH.pattern.encode("latin-1"))

MODEL = "dealer_vehicles"
README_NOTE = "Local paths were removed from the metadata of the published files after scoring"


def clean(text: str) -> str:
    text = _REPO_PATH.sub(lambda m: (m["rest"] or "").strip("/") or ".", text)
    return _OTHER_PATH.sub(lambda m: "<local>/" + re.split(r"[\\/]+", m["rest"])[-1], text)


def has_local_path(path: Path) -> bool:
    """Whether the raw bytes hold a home path. torch.save stores its pickle uncompressed,
    so this sees into best.pt as well."""
    return _LOCAL_BYTES.search(path.read_bytes()) is not None


def _sha256(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def _clean_tree(value):
    if isinstance(value, str):
        return clean(value)
    if type(value) is dict:
        return {k: _clean_tree(v) for k, v in value.items()}
    if type(value) in (list, tuple):
        return type(value)(_clean_tree(v) for v in value)
    return value


def scrub_onnx(path: Path) -> None:
    import onnx  # noqa: PLC0415

    model = onnx.load(str(path))
    graph = model.graph.SerializeToString(deterministic=True)
    for prop in model.metadata_props:
        prop.value = clean(prop.value)
    model.doc_string = clean(model.doc_string)
    onnx.save(model, str(path))
    if onnx.load(str(path)).graph.SerializeToString(deterministic=True) != graph:
        raise SystemExit(f"{path.name}: the graph changed while scrubbing")


def scrub_checkpoint(path: Path) -> None:
    import torch  # noqa: PLC0415

    # weights_only=False runs the pickle: only for checkpoints trained on this machine.
    load = lambda: torch.load(path, map_location="cpu", weights_only=False)  # noqa: E731
    checkpoint = load()
    for key, value in checkpoint.items():
        if isinstance(value, torch.nn.Module):
            for name, attr in list(vars(value).items()):
                if not name.startswith("_"):
                    setattr(value, name, _clean_tree(attr))
        else:
            checkpoint[key] = _clean_tree(value)
    before = {k: v.state_dict() for k, v in load().items() if isinstance(v, torch.nn.Module)}
    torch.save(checkpoint, path)
    after = {k: v.state_dict() for k, v in load().items() if isinstance(v, torch.nn.Module)}
    same = before.keys() == after.keys() and all(
        before[k].keys() == after[k].keys() and all(t.dtype == after[k][n].dtype and torch.equal(t, after[k][n]) for n, t in before[k].items()) for k in before
    )
    if not before or not same:
        raise SystemExit(f"{path.name}: the weights changed while scrubbing")


SCRUBBERS = {".onnx": scrub_onnx, ".pt": scrub_checkpoint}


def add_readme_note(card: str, changed: dict[str, dict[str, str]]) -> str:
    scored = "; ".join(f"`{n}` was scored as `{v['scored']}`" for n, v in changed.items())
    note = f"{README_NOTE}; weights and graph are unchanged ({scored}).\n\n"
    return card.replace("## Citation\n", note + "## Citation\n", 1) if "## Citation\n" in card else card + "\n" + note


def scrub_hub(hub: Path) -> dict[str, dict[str, str]]:
    """Scrubs a Hub folder in place; returns {file: {scored, published}} for the binaries
    that changed. Writes nothing when no file holds a local path."""
    files = [f for f in sorted(hub.rglob("*")) if f.is_file() and f.name != "SHA256SUMS"]
    if not any(has_local_path(f) for f in files):
        return {}

    # Work on a copy, so a failed scrub leaves the folder as it was.
    changed: dict[str, dict[str, str]] = {}
    with tempfile.TemporaryDirectory(dir=hub.parent, prefix=".scrub-") as tmp:
        new: dict[str, bytes] = {}
        for f in files:
            if f.suffix in SCRUBBERS and has_local_path(f):
                work = Path(tmp) / f.name
                work.write_bytes(f.read_bytes())
                SCRUBBERS[f.suffix](work)
                name = str(f.relative_to(hub))
                new[name] = work.read_bytes()
                changed[name] = {"scored": _sha256(f), "published": _sha256(work)}

        # The report names the hashes of the other files and the card names the report's,
        # so these two come last. Hashes in the raw evaluation files stay as scored.
        report, card = "eval/report.json", "README.md"
        hashes = {v["scored"]: v["published"] for v in changed.values()}
        texts = [n for n in (str(f.relative_to(hub)) for f in files if f.suffix not in SCRUBBERS) if n not in (report, card)]
        for name in [*texts, *(n for n in (report, card) if (hub / n).is_file())]:
            old = (hub / name).read_bytes()
            text = clean(old.decode())
            if not name.startswith("eval/") or name == report:
                for a, b in hashes.items():
                    text = text.replace(a, b)
            if name == report:
                text = json.dumps({**json.loads(text), "scrubbed": changed}, indent=1, ensure_ascii=False)
            if name == card and changed:
                text = add_readme_note(text, changed)
            data = text.encode()
            if data != old:
                new[name] = data
                hashes[hashlib.sha256(old).hexdigest()] = hashlib.sha256(data).hexdigest()

        left = [n for n, data in new.items() if _LOCAL_BYTES.search(data)]
        if left:
            raise SystemExit(f"local paths left in {', '.join(left)}")
        for name, data in new.items():
            (hub / name).write_bytes(data)
    return changed


def write_sums(hub: Path) -> None:
    files = sorted(f for f in hub.rglob("*") if f.is_file() and f.name != "SHA256SUMS")
    (hub / "SHA256SUMS").write_text("".join(f"{_sha256(f)}  {f.relative_to(hub)}\n" for f in files))


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("hub", type=Path)
    args = ap.parse_args()
    if not (args.hub / "SHA256SUMS").is_file():
        raise SystemExit(f"{args.hub} is not a finished Hub folder (no SHA256SUMS)")
    # Rewriting SHA256SUMS must not cover up a file that was damaged or swapped before.
    for line in (args.hub / "SHA256SUMS").read_text().splitlines():
        digest, _, name = line.partition("  ")
        if name and (not (args.hub / name).is_file() or _sha256(args.hub / name) != digest):
            raise SystemExit(f"{name} does not match SHA256SUMS")
    changed = scrub_hub(args.hub)
    write_sums(args.hub)
    for name, v in changed.items():
        print(f"{name}: {v['scored'][:12]} → {v['published'][:12]} (weights unchanged)")
    print(f"{args.hub}: no local paths left")


if __name__ == "__main__":
    main()
