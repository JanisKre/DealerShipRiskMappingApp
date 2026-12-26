"""Does joining cut labels give the true vehicle count? A self-test with known truth.

    python seam_selftest.py                  # made-up lots (no data needed)
    python seam_selftest.py --data           # also the labelled train and validation sites
    python seam_selftest.py --write-fixture  # tests/fixtures/seam-cases.json for the app's test

The benchmark counts vehicles on a stitched site, but labels are drawn tile by tile, so
geometry.seam_groups (and countMosaicLabels in the app) joins the parts of a vehicle that a
tile seam cuts. Here the truth is known: whole boxes are cut by a tile grid the way a
person labels tiles, joined again and counted. The count may be off by at most
MAX_ERROR; above that the exit code is 1 and no benchmark number can be trusted.

Three ways of drawing are tested: `exact` (the visible part and nothing else), `drawn` (a
box around the visible part, 1 px and 2 degrees of scatter, every fifth vehicle drawn whole
over the edge) and `sloppy` (twice the scatter). `--data` takes the vehicles of every finished
train and validation site and moves the tile grid, so real, tightly parked lots are cut
in new places. Test sites are never read.
"""

from __future__ import annotations

import argparse
import json
import math
import random
import sys
from pathlib import Path

from geometry import Poly, angle, area, bounding_box_at, clip, rect, seam_groups

TILE = 640
MAX_ERROR = 0.003
FIXTURE = Path(__file__).resolve().parent / "tests" / "fixtures" / "seam-cases.json"
# smallest visible part that gets a label (px), scatter of position (px) and angle, share drawn whole
STYLES = {
    "exact": {"smallest": 1.0, "shift": 0.0, "turn": 0.0, "whole": 0.0},
    "drawn": {"smallest": 3.0, "shift": 1.0, "turn": math.radians(2), "whole": 0.2},
    "sloppy": {"smallest": 3.0, "shift": 2.0, "turn": math.radians(4), "whole": 0.4},
}
GRIDS = ((320, 320), (160, 480), (500, 100))


def lot(row_angle: float, stall_angle: float, rng: random.Random, size: int = 3 * TILE) -> list[Poly]:
    """Rows of cars, bumper to bumper sideways (0.4 to 0.8 m gaps), standing at `stall_angle` to their row."""
    out: list[Poly] = []
    d = (math.cos(row_angle), math.sin(row_angle))
    n = (-d[1], d[0])
    spacing = 46 * abs(math.sin(stall_angle)) + 19 * abs(math.cos(stall_angle)) + 8
    row, v = 0, -1.5 * size
    while v < 1.5 * size:
        u = -1.5 * size + rng.uniform(0, 30)
        while u < 1.5 * size:
            length, width = rng.gauss(46, 3), rng.gauss(19, 1)
            cx, cy = size / 2 + u * d[0] + v * n[0], size / 2 + u * d[1] + v * n[1]
            a = row_angle + stall_angle + rng.gauss(0, 0.02)
            c, s = math.cos(a), math.sin(a)
            box = [(cx + x * c - y * s, cy + x * s + y * c) for x, y in ((-length / 2, -width / 2), (length / 2, -width / 2), (length / 2, width / 2), (-length / 2, width / 2))]
            if all(0 <= x <= size and 0 <= y <= size for x, y in box):
                out.append(box)
            u += (width + rng.uniform(4, 8)) / abs(math.sin(stall_angle))
        row += 1
        v += spacing + (60 if row % 2 == 0 else 0)  # two rows back to back, then a lane
    return out


def cut_labels(box: Poly, origin: tuple[float, float], style: dict, rng: random.Random) -> list[tuple[Poly, tuple[int, int]]]:
    """The labels one vehicle gets when tiles are labelled one by one: (corners, (row, col))."""
    moved = [(x - origin[0], y - origin[1]) for x, y in box]
    xs, ys = [p[0] for p in moved], [p[1] for p in moved]
    out = []
    for row in range(math.floor(min(ys) / TILE), math.floor(max(ys) / TILE) + 1):
        for col in range(math.floor(min(xs) / TILE), math.floor(max(xs) / TILE) + 1):
            cell = rect(col * TILE, row * TILE, (col + 1) * TILE, (row + 1) * TILE)
            seen = clip(moved, cell)
            if area(seen) <= 0:
                continue
            if min(max(p[k] for p in seen) - min(p[k] for p in seen) for k in (0, 1)) < style["smallest"]:
                continue
            label = seen
            if style["shift"]:
                label = moved if rng.random() < style["whole"] else bounding_box_at(seen, angle(moved) + rng.gauss(0, style["turn"]))
                dx, dy = rng.gauss(0, style["shift"]), rng.gauss(0, style["shift"])
                label = clip([(x + dx, y + dy) for x, y in label], cell)
            if area(label) > 0:
                out.append((label, (row, col)))
    return out


def score(vehicles: list[Poly], origin: tuple[float, float], style: dict, rng: random.Random) -> tuple[int, int, int]:
    """(vehicles with a label, vehicles counted after joining, joins of different vehicles)."""
    boxes, owner = [], []
    for k, box in enumerate(vehicles):
        parts = cut_labels(box, origin, style, rng)
        boxes += parts
        owner += [k] * len(parts)
    groups = seam_groups(boxes, TILE)
    return len(set(owner)), len(groups), sum(len({owner[i] for i in g}) - 1 for g in groups)


def made_up_lots(seed: int = 7) -> list[list[Poly]]:
    rng = random.Random(seed)
    return [lot(math.radians(a), math.radians(s), rng) for a in (0, 10, 25, 45, 70, 90) for s in (90, 60, 45)]


def labelled_lots() -> list[list[Poly]]:
    """Whole vehicles of the finished train and validation sites."""
    from common import TILE_PX, reviewed_sites, test_sites, tiles_by_site  # noqa: PLC0415
    from make_dataset import tile_labels  # noqa: PLC0415
    from geometry import merge_seam_boxes  # noqa: PLC0415

    sites = tiles_by_site()
    out = []
    for site in sorted(reviewed_sites() - test_sites()):
        boxes = []
        for tile in sites[site]:
            row, col = (int(v) for v in tile.stem.split("__", 1)[1].split("_"))
            boxes += [(cls, [(x + col * TILE_PX, y + row * TILE_PX) for x, y in poly], (row, col)) for cls, poly in tile_labels(tile).kept]
        out.append([poly for _, poly in merge_seam_boxes(boxes, TILE_PX)])
    return out


def run(lots: list[list[Poly]], seed: int = 7) -> dict[str, dict]:
    result = {}
    for name, style in STYLES.items():
        rng = random.Random(seed)
        true = counted = wrong = 0
        for vehicles in lots:
            for origin in GRIDS:
                t, c, w = score(vehicles, origin, style, rng)
                true, counted, wrong = true + t, counted + c, wrong + w
        result[name] = {"vehicles": true, "counted": counted, "error": counted / true - 1 if true else 0.0, "wrongJoins": wrong}
    return result


def fixture() -> dict:
    """Small cases with the groups this rule finds: the app's rule must find the same."""
    rng = random.Random(11)
    cases = []
    for row_angle, stall, style in ((0, 90, "exact"), (10, 60, "drawn"), (25, 45, "drawn"), (45, 90, "exact"), (70, 60, "sloppy"), (90, 45, "sloppy")):
        near = [b for b in lot(math.radians(row_angle), math.radians(stall), rng, 2 * TILE) if any(abs(v - TILE) < 40 for p in b for v in p)]
        boxes, owner = [], []
        for k, box in enumerate(near):
            parts = cut_labels(box, (0, 0), STYLES[style], rng)
            boxes += parts
            owner += [k] * len(parts)
        # As in a label file: tile coordinates with six decimals.
        labels = [{"row": r, "col": c, "corners": [round(v, 6) for x, y in poly for v in (x / TILE - c, y / TILE - r)]} for poly, (r, c) in boxes]
        groups = seam_groups([(as_polygon(lb), (lb["row"], lb["col"])) for lb in labels], 1)
        cases.append({"name": f"rows at {row_angle} degrees, stalls at {stall}, {style}", "vehicles": len(set(owner)), "groups": groups, "labels": labels})
    return {"note": "written by training/seam_selftest.py --write-fixture; made-up lots, no real site", "cases": cases}


def as_polygon(label: dict) -> Poly:
    c = label["corners"]
    return [(label["col"] + c[i], label["row"] + c[i + 1]) for i in range(0, len(c), 2)]


def show(title: str, result: dict[str, dict]) -> bool:
    print(title)
    for name, r in result.items():
        ok = abs(r["error"]) <= MAX_ERROR
        print(f"  {name:7} {r['vehicles']:7} vehicles, counted {r['counted']:7} ({r['error']:+.2%}), {r['wrongJoins']} joins of different vehicles{'' if ok else '  TOO FAR OFF'}")
    return all(abs(r["error"]) <= MAX_ERROR for r in result.values())


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--data", action="store_true", help="also cut the vehicles of the finished train and validation sites")
    ap.add_argument("--write-fixture", action="store_true", help="rewrite the cases the app's test checks its own rule on")
    args = ap.parse_args()
    if args.write_fixture:
        FIXTURE.parent.mkdir(parents=True, exist_ok=True)
        FIXTURE.write_text(json.dumps(fixture(), separators=(",", ":")).replace('{"name"', '\n{"name"') + "\n")
        print(f"→ {FIXTURE}")
        return
    ok = show("made-up lots", run(made_up_lots()))
    if args.data:
        ok = show("labelled sites, tile grid moved", run(labelled_lots())) and ok
    if not ok:
        sys.exit(f"the joined count is more than {MAX_ERROR:.1%} off: fix geometry.seam_groups before using any benchmark number")


if __name__ == "__main__":
    main()
