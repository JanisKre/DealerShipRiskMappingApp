"""Shared helpers for the vehicle-detector training pipeline.

Conventions used by every script:

* Tiles are 640x640 RGB JPEGs at TARGET_GSD_M ground resolution, matching the
  app, which resamples imagery to the model's `gsdM` before inference.
* Tile filenames start with the site id (`<site>__<row>_<col>.jpg`) so splits
  can be made per site, never per tile (neighbouring tiles share vehicles).
* Labels use the Ultralytics YOLO-OBB text format:
  `class x1 y1 x2 y2 x3 y3 x4 y4` with corners normalised to [0, 1] (a box cut
  by the tile edge has three to eight corners, see write_obb_labels), stored
  in `<image dir>/../labels/` (see label_path). For dealership tiles these
  are machine suggestions; your corrections live in X-AnyLabeling's JSON next
  to each tile (data/raw/*.json) and are converted back by make_dataset.py.
"""

from __future__ import annotations

import json
import math
import os
import re
import subprocess
from collections import defaultdict
from pathlib import Path

# Read by Ultralytics when it is imported, so set here, before any script does that.
# Loading a .pt file rebuilds known model classes only, never other code (checkpoints.py).
os.environ["ULTRALYTICS_SAFE_LOAD"] = "1"
# Nothing is installed on the side: the environment is what requirements.lock.txt says.
os.environ.setdefault("YOLO_AUTOINSTALL", "false")
# No update checks or usage reports. Only `checkpoints.py fetch` goes online.
os.environ.setdefault("YOLO_OFFLINE", "1")

TILE_PX = 640
TARGET_GSD_M = 0.10

# How Ultralytics turns a model's output into boxes in evaluate.py and analyze_errors.py.
# Its defaults moved between versions (IoU 0.7 and 300 boxes in 8.4.174, 0.5 and 1000 in
# 8.4.231), so the numbers would change with the package. 0.5 is also what the app uses for
# oriented boxes (nmsOptionsFor in yolo.ts); the app's extra rule for a box mostly inside
# another one has no counterpart here.
PREDICT_NMS = {"iou": 0.5, "max_det": 1000}
VAL_NMS = {"iou": 0.7, "max_det": 300}  # mAP, as Ultralytics' validator does it

# Model classes. The app maps them to its vehicle classes via the manifest.
CLASS_NAMES = {0: "car", 1: "large_vehicle"}

ROOT = Path(__file__).resolve().parent
# TRAINING_DATA_DIR points every script at another data folder (a sandbox copy
# for trying the studio without touching the real labels).
DATA = Path(os.environ["TRAINING_DATA_DIR"]).resolve() if os.environ.get("TRAINING_DATA_DIR") else ROOT / "data"

# The app's userData/models on macOS: export.py --install and studio.py put models here.
# TRAINING_APP_MODELS_DIR overrides it, so a sandbox never replaces the app's model.
APP_MODELS_DIR = (
    Path(os.environ["TRAINING_APP_MODELS_DIR"]).resolve()
    if os.environ.get("TRAINING_APP_MODELS_DIR")
    else Path.home() / "Library" / "Application Support" / "Dealership Risk Mapping" / "models"
)
APP_MODELS_OVERRIDDEN = bool(os.environ.get("TRAINING_APP_MODELS_DIR"))
# The app's database (read by harvest_app.py); it lives next to the models folder.
APP_DB = APP_MODELS_DIR.parent / "dealership-risk.db"

# Sandbox: with TRAINING_DATA_DIR set, everything a script writes stays in that
# folder: runs/, export/ and dataset.yaml go inside it instead of training/.
# Without the variable the layout is unchanged (training/runs, training/export,
# training/dataset.yaml).
SANDBOX = bool(os.environ.get("TRAINING_DATA_DIR"))
WORK = DATA if SANDBOX else ROOT
RUNS = WORK / "runs"
EXPORT = WORK / "export"
DATASET_YAML = WORK / "dataset.yaml"
# Test sites: never trained on, never used to pick a threshold or a checkpoint.
# Kept outside data/dataset so rebuilding the dataset cannot move them.
TEST_SITES = DATA / "test_sites.txt"
# Validation sites: the canonical list, also outside data/dataset, so a dataset build
# that fails half-way can never make the next build draw a fresh split.
VAL_SITES = DATA / "val_sites.txt"
# Older datasets kept the list inside the dataset folder; read as a fallback only.
LEGACY_VAL_SITES = DATA / "dataset" / "val_sites.txt"
# The sealed test set (sealed.py): new sites nobody and nothing sees before the final score.
SEALED = DATA / "sealed"
SEALED_KEY = re.compile(r"^T\d{3}(?![0-9A-Za-z])")
# is_file: on a Mac the folder data/sealed answers to this name too.
if any((p / "SEALED").is_file() for p in (DATA, *DATA.parents)):
    raise SystemExit("TRAINING_DATA_DIR points into the sealed test set: no script works in there (sealed.py)")
# A data folder holding this file is a blind labelling folder (gold.py): no model
# suggestions may be written into it.
BLIND_MARKER = DATA / "BLIND"


def test_sites() -> set[str]:
    return set(TEST_SITES.read_text().split()) if TEST_SITES.exists() else set()


def val_sites() -> set[str]:
    """The validation sites: data/val_sites.txt, else the list an older dataset build left."""
    for path in (VAL_SITES, LEGACY_VAL_SITES):
        if path.exists():
            return set(path.read_text().split())
    return set()


def write_text_atomic(path: Path, text: str) -> None:
    """Writes through a unique temporary file and a rename: a crash or a parallel reader
    never sees half a label file."""
    import tempfile

    path.parent.mkdir(parents=True, exist_ok=True)
    fd, tmp = tempfile.mkstemp(dir=path.parent, prefix=f".{path.name}.", suffix=".tmp")
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as f:
            f.write(text)
        os.replace(tmp, path)
    except BaseException:
        try:
            os.unlink(tmp)
        except FileNotFoundError:
            pass
        raise


def write_json_atomic(path: Path, data, indent: int = 1) -> None:
    write_text_atomic(path, json.dumps(data, indent=indent))


def sha256_file(path: Path) -> str:
    import hashlib

    h = hashlib.sha256()
    with path.open("rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def dataset_record() -> dict:
    """Which dataset and labels a number was measured on, for evaluation files and passports."""
    path = DATA / "dataset" / "manifest.json"
    if not path.exists():
        return {"datasetSha256": None, "labelSnapshot": None}
    return {"datasetSha256": sha256_file(path), "labelSnapshot": json.loads(path.read_text()).get("labelSnapshot")}


def blind_folder() -> bool:
    return BLIND_MARKER.exists()


def base_weight_dirs() -> list[Path]:
    """Where DOTA start weights (yolo*-obb.pt) are looked up: the work folder first,
    then training/ (read only, so a sandbox can reuse weights downloaded there)."""
    return [WORK] if WORK == ROOT else [WORK, ROOT]


def find_base_weights(name: str) -> Path | None:
    return next((d / name for d in base_weight_dirs() if (d / name).is_file()), None)


def label_path(image: Path) -> Path:
    """YOLO label of a tile: `<image dir>/../labels/<stem>.txt` — the layout
    X-AnyLabeling exports to by default (data/raw → data/labels), and the one
    Ultralytics expects (images/ ↔ labels/)."""
    return image.parent.parent / "labels" / f"{image.stem}.txt"


def write_classes_file(folder: Path) -> Path:
    """classes.txt (one name per line, in id order) — X-AnyLabeling asks for it on import/export."""
    path = folder / "classes.txt"
    path.write_text("\n".join(CLASS_NAMES[i] for i in sorted(CLASS_NAMES)) + "\n")
    return path


RAW = DATA / "raw"
SUGGESTIONS = DATA / "labels"
CLASSES_FILE = SUGGESTIONS / "classes.txt"
XANYLABELING = ROOT / ".venv-label" / "bin" / "xanylabeling"


def tile_checked(image: Path) -> bool:
    """Whether the tile was ticked as done in X-AnyLabeling (`"checked": true` in its JSON)."""
    try:
        return json.loads(image.with_suffix(".json").read_text()).get("checked") is True
    except (FileNotFoundError, ValueError):
        return False


def tiles_by_site() -> dict[str, list[Path]]:
    sites: dict[str, list[Path]] = defaultdict(list)
    for image in sorted(RAW.glob("*.jpg")):
        sites[site_of(image)].append(image)
    return sites


def reviewed_sites() -> set[str]:
    """Sites whose tiles are all ticked as done. Only these enter the dataset, and
    pre-labelling never touches them."""
    return {site for site, tiles in tiles_by_site().items() if all(tile_checked(t) for t in tiles)}


def corrected_labels(image: Path) -> list[tuple[int, list[tuple[float, float]]]]:
    """Your corrections for a tile, read from X-AnyLabeling's JSON: (class id, 4 pixel corners).

    Replaces the tool's `xlabel2yolo` converter, which silently drops every box whose
    corners reach outside the tile (vehicles cut off at the tile edge). Out-of-bounds
    corners are kept here; write_obb_labels clips them to the tile.
    """
    shapes = json.loads(image.with_suffix(".json").read_text()).get("shapes", [])
    ids = {name: i for i, name in CLASS_NAMES.items()}
    rows = []
    for shape in shapes:
        points = shape.get("points", [])
        if shape.get("shape_type") != "rotation" or len(points) != 4:
            raise SystemExit(f"{image.name}: a '{shape.get('label')}' shape is not a rotated box — draw boxes with O (rotation)")
        if shape.get("label") not in ids:
            raise SystemExit(f"{image.name}: unknown class '{shape.get('label')}' (expected {', '.join(ids)})")
        rows.append((ids[shape["label"]], [(float(x), float(y)) for x, y in points]))
    return rows


def xanylabeling_convert(task: str, labels: Path, output: Path) -> None:
    """Runs X-AnyLabeling's own converter over data/raw. Only `yolo2xlabel` (suggestions → tool JSON)
    is used; the way back is corrected_labels, because `xlabel2yolo` drops edge-cut boxes."""
    if not XANYLABELING.exists():
        raise SystemExit(f"X-AnyLabeling missing — see README setup ({XANYLABELING})")
    output.mkdir(parents=True, exist_ok=True)
    cmd = [str(XANYLABELING), "convert", "--task", task, "--mode", "obb", "--images", str(RAW),
           "--labels", str(labels), "--output", str(output), "--classes", str(CLASSES_FILE)]
    subprocess.run(cmd, check=True, capture_output=True)


def site_of(path: Path) -> str:
    """Site id encoded in a tile filename (`<site>__<row>_<col>.jpg`). Every script that trains,
    pre-labels, reviews or evaluates asks this first, so this is where sealed tiles stop."""
    site = Path(path).stem.split("__", 1)[0]
    if SEALED_KEY.match(site):
        raise SystemExit(f"{site} belongs to the sealed test set: no script may use its tiles (sealed.py)")
    return site


# DLR 3K Munich tiles (convert_public.py) are ~0.13 m/px aerial images.
DLR_GSD_M = 0.13
NEGATIVE_PREFIX = "neg"


def native_gsd(site: str) -> float | None:
    """Native ground resolution of a site's imagery, before rendering at TARGET_GSD_M.

    Dealership sites are `<state>-<id>` (fetch_tiles.py), negatives `<state>-neg…`,
    public tiles `DLR-…`. None when the source is unknown.
    """
    from fetch_tiles import SERVICES  # lazy: fetch_tiles imports this module

    prefix = site.split("-", 1)[0]
    if prefix == "DLR":
        return DLR_GSD_M
    return SERVICES[prefix][3] if prefix in SERVICES else None


# Sites harvested from the app's database (harvest_app.py): `<state>-app<10 hex digits>`.
APP_SITE = re.compile(r"^[^-_/]+-app[0-9a-f]{10}(?![0-9a-z])")


def is_app_site(name: str | Path) -> bool:
    """Whether a site id or tile name belongs to a site from the app. Those are somebody's
    customers: their tiles stay on this machine (package_job.py, vlm_review.py,
    claude_review.py) and a model trained on them is not published (release_candidate.py)."""
    return APP_SITE.match(Path(name).name) is not None


def is_negative_site(site: str) -> bool:
    """Hard-negative sites (select_negatives.py): tiles of rooftop solar and similar
    vehicle look-alikes, labelled so the model learns not to count them."""
    return site.split("-", 1)[-1].startswith(NEGATIVE_PREFIX)


def obb_corners(cx: float, cy: float, w: float, h: float, angle_rad: float):
    """Corners of a rotated rectangle, in the same units as the inputs."""
    cos, sin = math.cos(angle_rad), math.sin(angle_rad)
    out = []
    for dx, dy in ((-w / 2, -h / 2), (w / 2, -h / 2), (w / 2, h / 2), (-w / 2, h / 2)):
        out.append((cx + dx * cos - dy * sin, cy + dx * sin + dy * cos))
    return out


def write_obb_labels(path: Path, rows: list[tuple[int, list[tuple[float, float]]]], size: int = TILE_PX, cut: bool = True) -> None:
    """Writes YOLO-OBB labels; corners are pixel coordinates in the tile.

    A box that reaches over the tile edge is cut there: its row holds the corners of the
    visible part, three to eight of them. Ultralytics reads such a row as a polygon and
    trains on the smallest rectangle around it, the same as for vehicles its own
    augmentations cut off. (Until 2026-12 each corner was moved onto the edge on its own,
    which bent slanted boxes; geometry.restore_clamped undoes that in older label files.)

    `cut=False` writes the four corners as they are, also outside the tile: suggestions for
    X-AnyLabeling, whose converter reads exactly four."""
    from geometry import visible_part

    lines = []
    for cls, corners in rows:
        points = [(min(max(x / size, 0.0), 1.0), min(max(y / size, 0.0), 1.0)) for x, y in visible_part(corners, size)] if cut else [(x / size, y / size) for x, y in corners]
        if points:
            lines.append(f"{cls} " + " ".join(f"{x:.6f} {y:.6f}" for x, y in points))
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text("\n".join(lines) + ("\n" if lines else ""))


def read_obb_labels(path: Path) -> list[tuple[int, list[float]]]:
    """(class, normalised corners x1 y1 x2 y2 ...) per row: four corners, or three to eight
    where the tile edge cuts the box."""
    if not path.exists():
        return []
    rows = []
    for line in path.read_text().splitlines():
        parts = line.split()
        if len(parts) >= 7 and len(parts) % 2 == 1:
            rows.append((int(parts[0]), [float(v) for v in parts[1:]]))
    return rows


# --- Web Mercator ------------------------------------------------------------

EARTH_HALF_CIRCUMFERENCE = 20037508.342789244


def lonlat_to_3857(lon: float, lat: float) -> tuple[float, float]:
    x = lon * EARTH_HALF_CIRCUMFERENCE / 180
    y = math.log(math.tan((90 + lat) * math.pi / 360)) * EARTH_HALF_CIRCUMFERENCE / math.pi
    return x, y


def mercator_scale(lat: float) -> float:
    """EPSG:3857 metres per ground metre at a latitude."""
    return 1 / math.cos(math.radians(lat))
