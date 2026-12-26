"""Assemble the Ultralytics dataset from your corrected tiles, split by site.

Only sites whose tiles are all ticked as done in X-AnyLabeling are used; their
labels are read straight from the tool's JSON (no export step); boxes cut off
at the tile edge are kept and clipped to the tile. Unticked
tiles still hold raw suggestions, which miss about half of the vehicles and
would teach the model to miss them too.

Two labels on one vehicle (IoU above geometry.DUPLICATE_IOU in the same tile) count
once: the smaller box is left out of the dataset. The label files are not changed;
data/dataset/label-report.json lists what was left out, and the pairs that overlap
less clearly (kept, worth a look) for train and validation tiles.

data/dataset/manifest.json records how the dataset was built: options, label
snapshot, code commit, and per split the sites, tiles, boxes and a hash over all
files. train.py copies its hash into the model passport.

Dealership sites are split into train/val per site — never per tile, since
neighbouring tiles overlap and share vehicles. Public tiles
(`data/public/images`) only go into train, so the validation score reflects
dealership imagery. Hard-negative sites (select_negatives.py) are split like
dealership sites.

Resolution degradation (`--degrade`): the app upsamples DOP20 and Esri zoom-19
imagery to 0.10 m/px, which looks softer than true 0.10 m imagery. Most state
services are 0.2 m anyway, but NRW, Bremen and DLR 3K tiles are sharp. A share
of those train tiles gets an extra copy (`<stem>__lr.jpg`, same labels) that
is shrunk to 0.18–0.25 m/px and scaled back up the way the app does it
(Lanczos down, bicubic up), then saved with Esri-like JPEG compression.
Validation tiles stay untouched, so scores remain comparable.

Stable validation split: sites stay where they were in the previous dataset
(data/val_sites.txt and the train images), so a model is never scored
on sites it trained on. Newly finished sites go to validation until it has at
least MIN_VAL_SITES sites and the --val-share, the rest to train. --resplit
draws a fresh random split (scores are then not comparable with older models).
--grow-val keeps the previous validation sites and moves train sites over until
the --val-share is reached, spread over the federal states. Train from the start
weights afterwards: models trained before have seen the moved sites.

Test split: sites listed in data/test_sites.txt (select_sites.py --extend
--test-share) go to images/test once finished, never to train or val, and no
pseudo-labels are taken from them. Training picks its best checkpoint on val,
and thresholds are chosen on val; test is only for the final comparison
(evaluate.py --split test, compare_models.py).

Pseudo-labels (`--pseudo`): tiles of unfinished sites labelled by autolabel.py
go into train only: `sure` boxes plus the questions you or Claude answered.
Open questions are greyed out in the image copy, so the model learns neither
"vehicle" nor "background" there. Validation stays 100 % your labels.

Places nobody could decide (`data/train-check/ignore.json`, train_check.py) are greyed out in
the train tiles, and a label there is left out: the model learns neither "vehicle" nor
"background" at that spot. Label files and validation tiles are not touched.

Classes (`--classes`): by default every box becomes the one class
`vehicle`. The app counts all vehicles alike (the hail EAL sums every class,
size filter and NMS are class-agnostic), so a car / large-vehicle split only
costs labelling time and adds class confusion. Labels keep their class in the
tile files; `--classes car-large` rebuilds the old two-class dataset.

    python make_dataset.py --val-share 0.2 --seed 7 --degrade 0.5
    python make_dataset.py --pseudo
    python make_dataset.py --val-share 0.25 --grow-val   # larger validation set, then train.py from yolo11s-obb.pt
    python make_dataset.py --seam-crops                  # also train on crops across the tile seams

Seam crops (`--seam-crops`): the app stitches a site's tiles into one mosaic and
cuts it into overlapping windows, so it sees vehicles on the tile seams whole.
The 640 px training tiles never do (a seam-cut vehicle is two clipped halves).
With this option every train site also gives the (n-1)² crops centred on its
seam crossings, with the two halves of a seam-cut vehicle joined into one box.

Safety: the dataset is built in data/dataset.building and only replaces
data/dataset when the build succeeded; the canonical split lists
(data/val_sites.txt, data/test_sites.txt) live outside it. A missing
val_sites.txt next to an existing dataset is refused instead of silently drawing a
new split (pass --resplit to draw one on purpose). Before building, snapshot.py
records the labels in the local label history (data/.label-history). A tile whose
image is no longer the one its labels were drawn on stops the build; look at it, then
pass --accept-changed-tiles.
"""

from __future__ import annotations

import argparse
import csv
import datetime as dt
import hashlib
import json
import random
import shutil
from dataclasses import dataclass, field
from pathlib import Path

from PIL import Image, ImageDraw, ImageStat

import sealed
from common import (
    CLASS_NAMES,
    DATA,
    DATASET_YAML,
    RAW,
    TARGET_GSD_M,
    TILE_PX,
    VAL_SITES,
    test_sites,
    val_sites as stored_val_sites,
    write_json_atomic,
    write_text_atomic,
    corrected_labels,
    is_app_site,
    is_negative_site,
    label_path,
    native_gsd,
    reviewed_sites,
    sha256_file,
    site_of,
    write_obb_labels,
)
from geometry import Poly, area, clip, duplicate_labels, rect, restore_clamped, visible_part

FINAL_DATASET = DATA / "dataset"
# Built here first; renamed to FINAL_DATASET only when the build succeeded.
DATASET = DATA / "dataset.building"
MIN_VAL_SITES = 15
# Seam crops: a box enters a crop when at least this share of it is inside.
SEAM_MIN_VISIBLE = 0.25
# Tiles at least this sharp natively get degraded copies.
SHARP_GSD_M = 0.13
DEGRADED_GSD_M = (0.18, 0.25)
DEGRADED_JPEG_QUALITY = (60, 85)


# What the model learns; the tile files keep car / large_vehicle either way.
TRAIN_CLASSES = {"vehicle": {0: "vehicle"}, "car-large": CLASS_NAMES}


@dataclass
class TileLabels:
    """The labels of one tile as the dataset uses them, and what was left out."""

    kept: list[tuple[int, Poly]] = field(default_factory=list)
    dropped: list[tuple[int, Poly]] = field(default_factory=list)
    suspects: list[tuple[Poly, Poly, float]] = field(default_factory=list)
    # Position of every kept and dropped label in the label file.
    kept_at: list[int] = field(default_factory=list)
    dropped_at: list[int] = field(default_factory=list)


def clean_labels(rows: list[tuple[int, Poly]], size: int = TILE_PX) -> TileLabels:
    """Bent boxes restored (geometry.restore_clamped), second labels on a vehicle left out.
    The overlap is measured on the parts inside the tile, which are what the model learns."""
    rows = [(cls, restore_clamped(poly, size)) for cls, poly in rows]
    inside = [visible_part(poly, size) for _, poly in rows]
    drop, suspects = duplicate_labels(inside)
    return TileLabels(
        kept=[row for i, row in enumerate(rows) if i not in drop],
        dropped=[rows[i] for i in drop],
        suspects=[(rows[i][1], rows[j][1], v) for i, j, v in suspects],
        kept_at=[i for i in range(len(rows)) if i not in drop],
        dropped_at=list(drop),
    )


def tile_labels(img: Path) -> TileLabels:
    """The corrected labels of a finished tile in data/raw, ready for the dataset."""
    return clean_labels(corrected_labels(img))


def label_report(labels: dict[str, tuple[str, TileLabels]]) -> dict:
    """What clean_labels left out, per split; `labels`: tile → (split, labels). Test tiles are
    counted, not listed: nobody should go and look at them because of this report."""
    def points(poly: Poly) -> list[list[float]]:
        return [[round(x, 1), round(y, 1)] for x, y in poly]

    out: dict = {"counts": {}, "duplicates": [], "suspects": []}
    for tile, (split, found) in sorted(labels.items()):
        row = out["counts"].setdefault(split, {"labels": 0, "duplicates": 0, "suspectPairs": 0})
        row["labels"] += len(found.kept) + len(found.dropped)
        row["duplicates"] += len(found.dropped)
        row["suspectPairs"] += len(found.suspects)
        if split != "test":
            out["duplicates"] += [{"tile": tile, "split": split, "corners": points(poly)} for _, poly in found.dropped]
            out["suspects"] += [{"tile": tile, "split": split, "iou": round(v, 3), "corners": [points(a), points(b)]} for a, b, v in found.suspects]
    return out


def site_places(sites: set[str]) -> list[tuple[str, float, float]]:
    """(site, lat, lon) of the sites in use, from the lists their tiles were loaded with."""
    out = []
    for name in ("sites.csv", "app_sites.csv", "negatives.csv"):
        if (DATA / name).exists():
            with (DATA / name).open(newline="", encoding="utf-8") as f:
                out += [(f"{r.get('state')}-{r['id']}", float(r["lat"]), float(r["lon"])) for r in csv.DictReader(f)]
    return [row for row in out if row[0] in sites]


def split_manifest(dataset: Path, split: str) -> dict:
    """Sites, tiles, boxes and one hash over every image and label file of a split."""
    images = sorted((dataset / "images" / split).glob("*.jpg"))
    labels = [dataset / "labels" / split / f"{p.stem}.txt" for p in images]
    listing = "".join(f"{sha256_file(p)}  {p.relative_to(dataset).as_posix()}\n" for p in (*images, *labels))
    sites = {site_of(p) for p in images}
    return {
        "sites": len(sites),
        "tiles": len(images),
        "boxes": sum(len(p.read_text().splitlines()) for p in labels),
        "appSites": sum(is_app_site(s) for s in sites),
        "filesSha256": hashlib.sha256(listing.encode()).hexdigest(),
    }


def build_manifest(dataset: Path, options: dict, snapshot_id: str | None) -> dict:
    from passport import git_state

    return {
        "schema": 1,
        "created": dt.datetime.now().isoformat(timespec="seconds"),
        "args": options,
        "labelSnapshot": snapshot_id,
        "code": git_state(),
        "splits": {s: split_manifest(dataset, s) for s in ("train", "val", "test") if (dataset / "images" / s).exists()},
    }


def check_tiles_unchanged(accept: bool) -> None:
    """Labels belong to the image they were drawn on."""
    import snapshot

    changed = snapshot.changed_tiles()
    if changed and not accept:
        raise SystemExit(
            f"the image of {len(changed)} known tiles is not the one their labels were drawn on: {' '.join(changed[:10])}{' …' if len(changed) > 10 else ''}\n"
            "Look at them in the studio, correct their labels if needed, then build with --accept-changed-tiles."
        )


def merge_classes(labels_dir: Path) -> None:
    """Rewrites every YOLO-OBB label line to class 0 (one `vehicle` class)."""
    for path in labels_dir.rglob("*.txt"):
        lines = [line.split(maxsplit=1) for line in path.read_text().splitlines() if line.strip()]
        path.write_text("".join(f"0 {rest[1]}\n" for rest in lines if len(rest) == 2))


def ignored_places() -> dict[str, list[Poly]]:
    """Tile → places to grey out, in tile pixels (train_check.py: `site`, `corners` in site pixels)."""
    path = DATA / "train-check" / "ignore.json"
    out: dict[str, list[Poly]] = {}
    for entry in json.loads(path.read_text())["places"] if path.exists() else []:
        for r in range(3):
            for c in range(3):
                part = clip([(x - c * TILE_PX, y - r * TILE_PX) for x, y in entry["corners"]], rect(0, 0, TILE_PX, TILE_PX))
                if len(part) >= 3 and area(part) > 0:
                    out.setdefault(f"{entry['site']}__{r}_{c}", []).append(part)
    return out


def without_ignored(rows: list[tuple[int, Poly]], places: list[Poly]) -> list[tuple[int, Poly]]:
    """The labels that are not hidden: a box more than half under a greyed-out place goes with it."""
    def hidden(poly: Poly) -> bool:
        part = visible_part(poly, TILE_PX)
        return bool(part) and any(area(clip(part, p)) > 0.5 * area(part) for p in places)

    return [row for row in rows if not hidden(row[1])]


def grey_out(path: Path, places: list[Poly]) -> None:
    with Image.open(path) as im:
        im = im.convert("RGB")
    fill = tuple(round(v) for v in ImageStat.Stat(im).mean)
    draw = ImageDraw.Draw(im)
    for p in places:
        draw.polygon(p, fill=fill)
    im.save(path, quality=95)


def place(img: Path, label: Path, split: str) -> None:
    for src, dst in ((img, DATASET / "images" / split / img.name), (label, DATASET / "labels" / split / f"{img.stem}.txt")):
        dst.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(src, dst)


def add_degraded(img: Path, rng: random.Random) -> None:
    """Writes a low-resolution copy of a train tile next to it, with the same labels."""
    gsd = rng.uniform(*DEGRADED_GSD_M)
    small = max(1, round(TILE_PX * TARGET_GSD_M / gsd))
    with Image.open(img) as im:
        soft = im.convert("RGB").resize((small, small), Image.LANCZOS).resize((TILE_PX, TILE_PX), Image.BICUBIC)
    stem = f"{img.stem}__lr"
    soft.save(img.with_name(f"{stem}.jpg"), quality=rng.randint(*DEGRADED_JPEG_QUALITY))
    labels = DATASET / "labels" / "train"
    shutil.copy2(labels / f"{img.stem}.txt", labels / f"{stem}.txt")


def previous_split() -> tuple[set[str], set[str]]:
    """(val, train) sites of the dataset on disk, before it is rebuilt."""
    val = stored_val_sites()
    train = {site_of(p) for p in (FINAL_DATASET / "images" / "train").glob("*.jpg")} - val
    return val, train


def check_split_present(resplit: bool) -> None:
    """A dataset with train images but no validation list means the list was lost:
    drawing a fresh split would put sites a model trained on into validation."""
    if resplit:
        return
    has_train = any((FINAL_DATASET / "images" / "train").glob("*.jpg"))
    if has_train and not stored_val_sites():
        raise SystemExit(
            f"{VAL_SITES} is missing although data/dataset has train tiles: the validation split is lost. "
            "Restore it from the label history (snapshot.py log / show) or pass --resplit to draw a new one on purpose."
        )


def add_seam_crops(sites: set[str]) -> tuple[int, int]:
    """Crops centred on the seam crossings of every complete site in `sites` (train only).

    The site's tiles are stitched in memory, its labels joined across seams
    (geometry.merge_seam_boxes), and each (n-1)² crop gets the boxes that are at
    least SEAM_MIN_VISIBLE inside it, cut to the crop along their own orientation."""
    from geometry import angle, area, bounding_box_at, clip, merge_seam_boxes, rect

    crops = boxes = 0
    by_site: dict[str, list[Path]] = {}
    for img in sorted(RAW.glob("*.jpg")):
        if site_of(img) in sites:
            by_site.setdefault(site_of(img), []).append(img)
    for site, tiles in sorted(by_site.items()):
        cells = {}
        for t in tiles:
            row, col = (int(v) for v in t.stem.split("__", 1)[1].split("_"))
            cells[(row, col)] = t
        n = max(max(r, c) for r, c in cells) + 1
        if len(cells) != n * n or n < 2:
            continue
        mosaic = Image.new("RGB", (n * TILE_PX, n * TILE_PX))
        labelled: list = []
        for (row, col), t in cells.items():
            with Image.open(t) as im:
                mosaic.paste(im.convert("RGB"), (col * TILE_PX, row * TILE_PX))
            for cls, pts in tile_labels(t).kept:
                labelled.append((cls, [(x + col * TILE_PX, y + row * TILE_PX) for x, y in pts], (row, col)))
        joined = merge_seam_boxes(labelled, TILE_PX)
        half = TILE_PX // 2
        for r in range(n - 1):
            for c in range(n - 1):
                x0, y0 = c * TILE_PX + half, r * TILE_PX + half
                window = rect(x0, y0, x0 + TILE_PX, y0 + TILE_PX)
                rows = []
                for cls, poly in joined:
                    inside = clip(poly, window)
                    whole = area(poly)
                    if whole <= 0 or area(inside) < SEAM_MIN_VISIBLE * whole:
                        continue
                    cut = bounding_box_at(inside, angle(poly)) if area(inside) < whole * 0.999 else poly
                    rows.append((cls, [(x - x0, y - y0) for x, y in cut]))
                stem = f"{site}__s{r}_{c}"
                out = DATASET / "images" / "train" / f"{stem}.jpg"
                out.parent.mkdir(parents=True, exist_ok=True)
                mosaic.crop((x0, y0, x0 + TILE_PX, y0 + TILE_PX)).save(out, quality=95)
                write_obb_labels(DATASET / "labels" / "train" / f"{stem}.txt", rows)
                crops += 1
                boxes += len(rows)
    return crops, boxes


def split_sites(sites: list[str], val_share: float, seed: int, resplit: bool, grow: bool = False) -> set[str]:
    """Validation sites: the previous ones kept, new sites added until the target size.

    `grow` also moves previous train sites into validation when new sites alone do not
    reach the target, one state at a time (states with the fewest validation sites
    first, then the imagery resolution least covered, ties drawn with `seed`), so
    every federal state and resolution ends up in validation."""
    target = min(len(sites) // 2, max(MIN_VAL_SITES, round(len(sites) * val_share)))
    prev_val, prev_train = (set(), set()) if resplit else previous_split()
    val = {s for s in sites if s in prev_val}
    new = sorted(s for s in sites if s not in prev_val and s not in prev_train)
    rng = random.Random(seed)
    rng.shuffle(new)
    while len(val) < target and new:
        val.add(new.pop())
    if grow:
        pool = sorted(s for s in sites if s in prev_train and not is_negative_site(s))
        rng.shuffle(pool)
        while len(val) < target and pool:
            in_val = {st: sum(site_state(v) == st for v in val) for st in {site_state(s) for s in pool}}
            gsd_share = {g: sum(native_gsd(v) == g for v in val) / sum(native_gsd(s) == g for s in sites) for g in {native_gsd(s) for s in pool}}
            pick = min(pool, key=lambda s: (in_val[site_state(s)], gsd_share[native_gsd(s)]))  # first such site in shuffled order
            pool.remove(pick)
            val.add(pick)
    return val


def site_state(site: str) -> str:
    return site.split("-", 1)[0]


def add_pseudo(val_sites: set[str], reviewed: set[str]) -> tuple[int, int]:
    """Train tiles from autolabel.py for unfinished sites; open questions greyed out."""
    from autolabel import AUTOLABEL, accepted_boxes, open_questions, read_tile

    tiles = boxes = 0
    for path in sorted(AUTOLABEL.glob("*.json")):
        tile = read_tile(path)
        img = RAW / tile["image"]
        site = site_of(img)
        if site in reviewed or site in val_sites or not img.exists():
            continue
        rows = [(b["cls"], [tuple(p) for p in b["corners"]]) for b in accepted_boxes(tile)]
        with Image.open(img) as im:
            im = im.convert("RGB")
            fill = tuple(round(v) for v in ImageStat.Stat(im).mean)
            draw = ImageDraw.Draw(im)
            for q in open_questions(tile):
                draw.polygon([tuple(p) for p in q["corners"]], fill=fill)
            out = DATASET / "images" / "train" / f"{img.stem}__pl.jpg"
            out.parent.mkdir(parents=True, exist_ok=True)
            im.save(out, quality=95)
        write_obb_labels(DATASET / "labels" / "train" / f"{img.stem}__pl.txt", rows)
        tiles += 1
        boxes += len(rows)
    return tiles, boxes


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--val-share", type=float, default=0.2)
    ap.add_argument("--seed", type=int, default=7)
    ap.add_argument("--no-public", action="store_true")
    ap.add_argument("--degrade", type=float, default=0.5, help="share of sharp train tiles that get a degraded copy (0 = off)")
    ap.add_argument("--resplit", action="store_true", help="new random train/val split instead of keeping the previous one")
    ap.add_argument("--grow-val", action="store_true", help="move train sites into val until --val-share is reached (models trained before have seen them)")
    ap.add_argument("--pseudo", action="store_true", help="add autolabel.py tiles of unfinished sites to train")
    ap.add_argument("--classes", choices=sorted(TRAIN_CLASSES), default="vehicle", help="vehicle (one class, default) or car-large (two classes)")
    ap.add_argument("--seam-crops", action="store_true", help="also train on crops centred on the tile seams of train sites")
    ap.add_argument("--no-snapshot", action="store_true", help="skip recording the labels in the label history first")
    ap.add_argument("--accept-changed-tiles", action="store_true", help="build although the image of known tiles changed (after looking at them)")
    args = ap.parse_args()

    if args.seam_crops and ignored_places():
        ap.error("--seam-crops would show the places data/train-check/ignore.json hides: seam crops do not know them yet")
    check_split_present(args.resplit)
    check_tiles_unchanged(args.accept_changed_tiles)
    snapshot_id = None
    if not args.no_snapshot:
        import snapshot

        snapshot_id = snapshot.take_or_warn("make_dataset.py: before building the dataset", args.accept_changed_tiles)

    reviewed = reviewed_sites()
    held_out = test_sites()
    test = sorted(reviewed & held_out)
    sites = sorted(reviewed - held_out)
    if len(sites) < 5:
        raise SystemExit(f"only {len(sites)} sites fully ticked — finish at least 5 (better 40+) first ('Kachel fertig' on every tile of a site in the studio, or label.py)")

    own = sorted(p for p in RAW.glob("*.jpg") if site_of(p) in reviewed)
    sealed.refuse(own, "make_dataset.py", site_places({site_of(p) for p in own}))
    public_dir = DATA / "public" / "images"
    public = [] if args.no_public else sorted(p for p in public_dir.glob("*.jpg") if label_path(p).exists())

    prev_train = set() if args.resplit else previous_split()[1]
    val_sites = split_sites(sites, args.val_share, args.seed, args.resplit, args.grow_val)
    moved = sorted(val_sites & prev_train)
    if moved:
        print(f"moved {len(moved)} train sites to val: {' '.join(moved)}")
        print("models trained before this split have seen them: compare older models on the other val sites only")
    n_val = len(val_sites)

    shutil.rmtree(DATASET, ignore_errors=True)
    cleaned: dict[str, tuple[str, TileLabels]] = {}
    ignored, greyed, hidden = ignored_places(), 0, 0
    for img in own:
        site = site_of(img)
        split = "test" if site in held_out else "val" if site in val_sites else "train"
        # Your corrections: X-AnyLabeling JSON → YOLO-OBB (edge-cut boxes kept, clipped to the tile).
        cleaned[img.stem] = (split, tile_labels(img))
        kept = cleaned[img.stem][1].kept
        places = ignored.get(img.stem, []) if split == "train" else []
        rows = without_ignored(kept, places)
        write_obb_labels(DATASET / "labels" / split / f"{img.stem}.txt", rows)
        (DATASET / "images" / split).mkdir(parents=True, exist_ok=True)
        shutil.copy2(img, DATASET / "images" / split / img.name)
        if places:
            grey_out(DATASET / "images" / split / img.name, places)
            greyed, hidden = greyed + len(places), hidden + len(kept) - len(rows)
    for img in public:
        place(img, label_path(img), "train")

    degrade_rng = random.Random(args.seed)
    degraded = 0
    for img in sorted((DATASET / "images" / "train").glob("*.jpg")):
        gsd = native_gsd(site_of(img))
        if gsd is not None and gsd <= SHARP_GSD_M and degrade_rng.random() < args.degrade:
            add_degraded(img, degrade_rng)
            degraded += 1
    pseudo_tiles, pseudo_boxes = add_pseudo(val_sites | held_out, reviewed) if args.pseudo else (0, 0)
    train_sites = {site_of(img) for img in own} - val_sites - held_out
    seam_crops, seam_boxes = add_seam_crops(train_sites) if args.seam_crops else (0, 0)

    if args.classes == "vehicle":
        merge_classes(DATASET / "labels")
    yaml = DATASET_YAML
    names = "\n".join(f"  {i}: {n}" for i, n in TRAIN_CLASSES[args.classes].items())
    test_line = "test: images/test\n" if test else ""
    split_text = "\n".join(sorted(val_sites)) + "\n"
    (DATASET / "val_sites.txt").write_text(split_text)  # a copy travels with the dataset
    n_train = len(list((DATASET / "images" / "train").glob("*.jpg")))
    n_val_tiles = len(list((DATASET / "images" / "val").glob("*.jpg")))
    boxes = sum(len(p.read_text().splitlines()) for p in (DATASET / "labels").rglob("*.txt"))
    report = label_report(cleaned)
    write_json_atomic(DATASET / "label-report.json", report)
    options = {k: v for k, v in sorted(vars(args).items()) if k not in ("no_snapshot", "accept_changed_tiles")}
    manifest = build_manifest(DATASET, options, snapshot_id)
    write_json_atomic(DATASET / "manifest.json", manifest, indent=2)
    # The build succeeded: the split list first (atomic), then swap the folders.
    write_text_atomic(VAL_SITES, split_text)
    old = DATA / "dataset.old"
    shutil.rmtree(old, ignore_errors=True)
    if FINAL_DATASET.exists():
        FINAL_DATASET.rename(old)
    DATASET.rename(FINAL_DATASET)
    shutil.rmtree(old, ignore_errors=True)
    yaml.write_text(f"path: {FINAL_DATASET}\ntrain: images/train\nval: images/val\n{test_line}names:\n{names}\n")
    print(f"{len(sites) + len(test)} sites → {len(sites) - n_val} train / {n_val} val / {len(test)} test ({len(held_out) - len(test)} test sites not finished yet)")
    print(f"tiles: {n_train} train ({len(public)} public, {degraded} degraded copies, {pseudo_tiles} pseudo-labelled), {n_val_tiles} val, {boxes} vehicles → {yaml}")
    if pseudo_tiles:
        print(f"pseudo-labels: {pseudo_boxes} vehicles from autolabel.py, train only")
    for split, row in report["counts"].items():
        if row["duplicates"] or row["suspectPairs"]:
            print(f"{split}: {row['duplicates']} of {row['labels']} labels left out (second box on a vehicle), {row['suspectPairs']} overlapping pairs kept, worth a look → {FINAL_DATASET / 'label-report.json'}")
    if greyed:
        print(f"train: {greyed} undecided places greyed out, {hidden} labels under them left out")
    if any(row["appSites"] for row in manifest["splits"].values()):
        print("note: the dataset holds sites from the app: it stays on this machine, and a model trained on it is not published")
    if seam_crops:
        print(f"seam crops: {seam_crops} crops with {seam_boxes} vehicles, train only")


if __name__ == "__main__":
    main()
