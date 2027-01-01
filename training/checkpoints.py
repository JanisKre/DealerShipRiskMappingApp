"""Safe handling of model weights (.pt files), for every script that reads one.

    python checkpoints.py check best.pt [...]       # may these checkpoints be used here?
    python checkpoints.py fetch yolo11s-obb.pt      # start weights, checked by their SHA-256

A .pt file is a Python pickle: loading one normally can run any code that is in it. A
file from a rented machine, a colleague or a download is therefore treated as data:

* `load_model` replaces `YOLO(...)`. It turns on Ultralytics' restricted loading, which
  rebuilds known model classes only and refuses everything else, and it checks start
  weights against the hash written down here.
* `problems` reads a checkpoint without loading it and compares every name it would
  import with an exact list. package_job.py runs it on results before they reach runs/,
  scrub.py before it rewrites a file, hub_publish.py before anything is published.

Only the standard library and common.py are imported at the top, so the CI job that
publishes needs no torch.
"""

from __future__ import annotations

import argparse
import collections
import os
import pickle
import re
import struct
import subprocess
import sys
import tempfile
import zipfile
from pathlib import Path

if __name__ == "__main__" and sys.argv[1:2] == ["fetch"]:
    os.environ.setdefault("YOLO_OFFLINE", "0")  # common.py turns it on for everything else

from common import ROOT, WORK, find_base_weights, sha256_file  # noqa: E402

# SHA-256 of Ultralytics' start weights in the release START_WEIGHTS_RELEASE of
# github.com/ultralytics/assets (read 2026-12-23; the published model passports name the
# same hash for yolo11s-obb.pt). Add a line before using another one.
START_WEIGHTS_RELEASE = "v8.4.0"
START_WEIGHTS = {
    "yolo11s-obb.pt": "43fa63102922e0701501241b307420d24fc55e080816888b18bf8c6f96b1a45a",
    # Read from the release's file list on 2026-12-26; the file itself was not downloaded yet.
    "yolo11m-obb.pt": "41832a4349c08190335bbc11a8e64726750702eb49cf09abb262bc394a13498c",
    "yolo26s-obb.pt": "38dbd72ef6804f9bbbea7ad20f486e6ca6e093c8cd9bc857207a846565bd6e0b",
    "yolo26x-obb.pt": "d7b1d805b0ec149890efde89119ef9d60481566ec83166052c04b5d89d9e3cb7",
}

# Every name the checkpoints of train.py import (read from the finished runs of 2026
# and fresh ones, Ultralytics 8.4.174, 8.4.231, 8.4.244, 8.4.249 and 8.4.255). A new Ultralytics version or
# another start model may need a further one; `problems` names it. Look the name up before adding it here: it must
# be a plain model class, never a function and never a whole module.
CLASSES = frozenset({
    "torch.FloatStorage",
    "torch.HalfStorage",
    "torch.LongStorage",
    "torch.nn.modules.activation.SiLU",
    "torch.nn.modules.batchnorm.BatchNorm2d",
    "torch.nn.modules.container.ModuleList",
    "torch.nn.modules.container.Sequential",
    "torch.nn.modules.conv.Conv2d",
    "torch.nn.modules.linear.Identity",
    "torch.nn.modules.pooling.MaxPool2d",
    "torch.nn.modules.upsampling.Upsample",
    "ultralytics.nn.modules.block.Attention",
    "ultralytics.nn.modules.block.Bottleneck",
    "ultralytics.nn.modules.block.C2PSA",
    "ultralytics.nn.modules.block.C3k",
    "ultralytics.nn.modules.block.C3k2",
    "ultralytics.nn.modules.block.DFL",
    "ultralytics.nn.modules.block.PSABlock",
    "ultralytics.nn.modules.block.SPPF",
    "ultralytics.nn.modules.conv.Concat",
    "ultralytics.nn.modules.conv.Conv",
    "ultralytics.nn.modules.conv.DWConv",
    "ultralytics.nn.modules.head.OBB",
    "ultralytics.nn.modules.head.OBB26",
    "ultralytics.nn.tasks.OBBModel",
})
# The only names a checkpoint may call; the classes above are created without a call.
CALLABLE = frozenset({
    "torch.Size",
    "torch._utils._rebuild_parameter",
    "torch._utils._rebuild_tensor_v2",
})
# Harmless containers, built for real because their content is looked at.
CONTAINERS = {
    "collections.OrderedDict": collections.OrderedDict,
    "__builtin__.set": set,
    "builtins.set": set,
}
# Older Ultralytics versions evaluate this entry of a model description as Python code.
ACTIVATION = re.compile(r"(?:torch\.)?nn\.[A-Za-z0-9]+\([\w\s.,=+-]*\)")


class _Refused(Exception):
    pass


class _NoCall(type):
    def __call__(cls, *args, **kwargs):
        raise _Refused(f"calls {cls.name}")


def _stand_in(name: str) -> type:
    """An empty class in place of the named one: it takes any state and does nothing."""

    def new(cls, *args, **kwargs):
        return object.__new__(cls)

    body = {"name": name, "__new__": new, "__init__": lambda self, *a, **k: None, "__setstate__": lambda self, state: self.__dict__.update(state=state)}
    return (type if name in CALLABLE else _NoCall)("StandIn", (), body)


class _Reader(pickle.Unpickler):
    """Walks through a checkpoint's pickle without importing anything: each name on the
    lists becomes a stand-in, any other name is noted. This is the one place where a
    pickle can get at a name, whichever way it asks for it."""

    def __init__(self, file) -> None:
        super().__init__(file, encoding="utf-8")
        self.refused: set[str] = set()

    def find_class(self, module: str, name: str):
        full = f"{module}.{name}"
        if full in CONTAINERS:
            return CONTAINERS[full]
        if full not in CLASSES and full not in CALLABLE:
            self.refused.add(full)
        return _stand_in(full)

    def persistent_load(self, pid):  # tensor data, kept outside the pickle
        return None


def _activations(value, seen: set[int]):
    """Every `activation` entry in the checkpoint, however deep."""
    todo = [value]
    while todo:
        item = todo.pop()
        if id(item) in seen:
            continue
        seen.add(id(item))
        if isinstance(item, dict):
            if item.get("activation") is not None:
                yield item["activation"]
            todo += [*item.keys(), *item.values()]
        elif isinstance(item, (list, tuple, set)):
            todo += item
        elif isinstance(type(item), _NoCall):
            todo += vars(item).values()


def _one_directory(path: Path) -> bool:
    """Whether the end of the zip is as torch.save writes it: the table of contents, then the
    64-bit end record that repeats its position, then the end record, and nothing after.
    Only then do Python and PyTorch's own zip reader surely see the same files."""
    size = path.stat().st_size
    with path.open("rb") as f:
        f.seek(max(0, size - 98))
        tail = f.read()
    if len(tail) < 22 or tail[-22:-18] != b"PK\x05\x06" or tail[-2:] != b"\0\0":
        return False
    length, start = struct.unpack("<II", tail[-10:-2])
    if tail[-42:-38] != b"PK\x06\x07":  # no 64-bit record (a zip not written by torch)
        return start + length == size - 22
    where = struct.unpack("<Q", tail[-34:-26])[0]
    return tail[:4] == b"PK\x06\x06" and where == size - 98 == start + length and struct.unpack("<QQ", tail[40:56]) == (length, start)


def problems(path: Path) -> list[str]:
    """Why a checkpoint of ours must not be used; empty when it is fine. Runs nothing in it."""
    path = Path(path)
    if not zipfile.is_zipfile(path):
        return ["not a PyTorch zip file"]
    if not _one_directory(path):
        return ["unusual zip layout"]
    with zipfile.ZipFile(path) as z:
        names = [i.filename for i in z.infolist()]
        if len({n.lower() for n in names}) != len(names):
            return ["unusual zip layout"]
        pickles = [n for n in names if n.lower().endswith(".pkl")]
        # torch.save writes one folder with one data.pkl; TorchScript archives have more.
        if len({n.split("/", 1)[0] for n in names}) != 1 or [n.split("/", 1)[-1] for n in pickles] != ["data.pkl"]:
            return ["not a plain checkpoint (one folder with one data.pkl)"]
        with z.open(pickles[0]) as f:
            reader = _Reader(f)
            try:
                content = reader.load()
            except Exception as e:  # noqa: BLE001 — whatever a broken or hostile pickle raises, it is refused
                found = [f"imports {n}" for n in sorted(reader.refused)]
                return found or [str(e) if isinstance(e, _Refused) else f"unreadable pickle ({type(e).__name__})"]
    found = [f"imports {n}" for n in sorted(reader.refused)]
    for text in _activations(content, set()):
        if not isinstance(text, str) or not ACTIVATION.fullmatch(text.strip()):
            found.append("its model description holds an unusual activation")
    return found


def require_safe(path: Path) -> None:
    if found := problems(path):
        raise SystemExit(f"{path} is refused: {'; '.join(found)}. A checkpoint can run code when it is loaded; see checkpoints.py")


def verified(path: Path) -> Path:
    """The path of start weights, after comparing the file with its pinned hash."""
    want = START_WEIGHTS[Path(path).name]
    if (got := sha256_file(Path(path))) != want:
        raise SystemExit(f"{path} is not Ultralytics' {Path(path).name}: SHA-256 {got}, expected {want}. Delete the file and fetch it again")
    return Path(path)


def _download(name: str, folder: Path) -> Path:
    from ultralytics.utils.downloads import attempt_download_asset  # noqa: PLC0415

    return Path(attempt_download_asset(str(folder / name), release=START_WEIGHTS_RELEASE))


def fetch(name: str) -> Path:
    """Downloads start weights into the work folder. They get their name only once the hash matches."""
    if name not in START_WEIGHTS:
        raise SystemExit(f"no SHA-256 for {name} in checkpoints.py (START_WEIGHTS)")
    with tempfile.TemporaryDirectory(dir=WORK, prefix=".weights-") as tmp:
        target = Path(tmp) / name
        if _download(name, Path(tmp)) != target or not target.is_file():
            raise SystemExit(f"{name} could not be downloaded")
        return verified(target).replace(WORK / name)


def _fetch_apart(name: str) -> Path:
    """`checkpoints.py fetch` in a process of its own: this one stays offline."""
    subprocess.run([sys.executable, str(ROOT / "checkpoints.py"), "fetch", name], check=True, env={**os.environ, "YOLO_OFFLINE": "0"})
    return WORK / name


def resolve(weights: str) -> str:
    """The file to load. Start weights are checked against their hash, and fetched when they
    are asked for by name and missing; any other file is returned as it is."""
    path = Path(weights)
    if path.name not in START_WEIGHTS:
        return str(weights)
    if not path.is_file():
        if str(path) != path.name:
            raise SystemExit(f"{path} not found")
        path = find_base_weights(path.name) or _fetch_apart(path.name)
    return str(verified(path))


def _restricted_loading() -> None:
    from ultralytics import utils  # noqa: PLC0415

    # common.py sets the switch, but Ultralytics reads it only once, when it is imported.
    if not getattr(utils, "SAFE_LOAD", False):
        raise SystemExit("Ultralytics' restricted checkpoint loading is off: import common before ultralytics, and use the version in requirements.lock.txt")


def load_model(weights: str | Path, **kwargs):
    """`YOLO(weights)` with restricted loading; use this instead of YOLO everywhere."""
    path = resolve(str(weights))
    _restricted_loading()
    from ultralytics import YOLO  # noqa: PLC0415

    return YOLO(path, **kwargs)


def load_checkpoint(path: Path) -> dict:
    """The content of one of our own checkpoints, checked before and restricted while loading."""
    require_safe(path)
    _restricted_loading()
    from ultralytics.nn.tasks import torch_safe_load  # noqa: PLC0415

    return torch_safe_load(str(path), safe_only=True)[0]


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = ap.add_subparsers(dest="cmd", required=True)
    sub.add_parser("check").add_argument("files", type=Path, nargs="+")
    sub.add_parser("fetch").add_argument("name", choices=sorted(START_WEIGHTS))
    args = ap.parse_args()
    if args.cmd == "fetch":
        print(fetch(args.name))
        return
    bad = False
    for f in args.files:
        if f.name in START_WEIGHTS:
            verified(f)
            found = []
        else:
            found = problems(f)
        bad = bad or bool(found)
        print(f"{'FAIL' if found else 'ok  '}  {f}{': ' + '; '.join(found) if found else ''}")
    if bad:
        sys.exit(1)


if __name__ == "__main__":
    main()
