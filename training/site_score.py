"""Scores vehicle boxes of whole sites against the labels, without running a model.

The app's pipeline finds the boxes once (rescore.py); they depend on the weights and the
images only. Everything here is arithmetic on them, so corrected labels, another threshold
or another way to combine several looks at a site cost seconds.

Three numbers per site, at every threshold:

* the count error, predicted − labelled: what the app shows (WAPE, bias);
* missed: labelled vehicles no box lies on (IoU 0.5, best score first, one to one);
* spurious: boxes on no labelled vehicle.

Missed and spurious cancel in the count. Their sum (`misplaced`, per labelled vehicle) moves
far less by chance than WAPE, so it shows a real change of a model earlier.
"""

from __future__ import annotations

import json
import math
import random
from collections import defaultdict
from pathlib import Path

import stats
from common import DATA, TILE_PX, is_negative_site, obb_corners, read_obb_labels, site_of
from geometry import Poly, area, bounding_box_at, centre, iou, seam_groups

THRESHOLDS = [0.2, 0.25, 0.3, 0.35, 0.4, 0.45, 0.5, 0.55, 0.6]
MATCH_IOU = 0.5
# Boxes of different looks on one place are one vehicle from this overlap on.
SAME_IOU = 0.5

Box = list[float]  # cx, cy, w, h, angle, score in site pixels


def site_truth(dataset: Path, split: str = "val") -> dict[str, list[Poly]]:
    """The labelled vehicles of every complete site, cut ones joined (geometry.seam_groups)."""
    tiles: dict[str, dict[tuple[int, int], list]] = defaultdict(dict)
    for path in sorted((dataset / "images" / split).glob("*.jpg")):
        cell = path.stem.split("__")[1:]
        if len(cell) != 1 or is_negative_site(site_of(path)):
            continue
        row, col = (int(v) for v in cell[0].split("_"))
        rows = read_obb_labels(dataset / "labels" / split / f"{path.stem}.txt")
        tiles[site_of(path)][(row, col)] = [(cls, [((x + col) * TILE_PX, (y + row) * TILE_PX) for x, y in zip(c[::2], c[1::2])], (row, col)) for cls, c in rows]
    out = {}
    for site, cells in tiles.items():
        n = max(max(cell) for cell in cells) + 1
        if len(cells) == n * n:
            boxes = [(poly, cell) for cell in sorted(cells) for _, poly, cell in cells[cell]]
            out[site] = [joined([boxes[i][0] for i in group]) for group in seam_groups(boxes, TILE_PX)]
    return out


def joined(parts: list[Poly]) -> Poly:
    """The box of a vehicle labelled in parts: the smallest rectangle along one of their sides.
    A part cut by the tile edge has up to eight corners, so no single side says how it lies."""
    if len(parts) == 1:
        return parts[0]
    points = [p for part in parts for p in part]
    sides = {round(math.atan2(b[1] - a[1], b[0] - a[0]), 4) for part in parts for a, b in zip(part, part[1:] + part[:1]) if math.dist(a, b) > 1}
    return min((bounding_box_at(points, side) for side in sides), key=area)


def ignore_regions(folder: Path = DATA / "site-check") -> dict[str, list[Poly]]:
    """Places the owner answered "cannot tell" (site_check.py), per site."""
    out = {}
    for path in folder.glob("*.json"):
        found = json.loads(path.read_text())
        if isinstance(found, dict) and found.get("ignore"):
            out[path.stem] = [[tuple(p) for p in region["corners"]] for region in found["ignore"]]
    return out


def _inside(p: tuple[float, float], poly: Poly) -> bool:
    signs = [(b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]) for a, b in zip(poly, poly[1:] + poly[:1])]
    return min(signs) >= 0 or max(signs) <= 0


def without_ignored(polys: list, regions: list[Poly], key=lambda item: item) -> list:
    return [p for p in polys if not any(_inside(centre(key(p)), r) for r in regions)]


def corners(box: Box) -> Poly:
    return obb_corners(*box[:5])


class Near:
    """Finds the polygons whose hull may touch another one, by a coarse grid."""

    CELL = 80.0

    def __init__(self) -> None:
        self.grid: dict[tuple[int, int], list[int]] = defaultdict(list)

    def _cells(self, poly: Poly):
        xs, ys = [p[0] for p in poly], [p[1] for p in poly]
        for gx in range(math.floor(min(xs) / self.CELL), math.floor(max(xs) / self.CELL) + 1):
            for gy in range(math.floor(min(ys) / self.CELL), math.floor(max(ys) / self.CELL) + 1):
                yield gx, gy

    def add(self, i: int, poly: Poly) -> None:
        for cell in self._cells(poly):
            self.grid[cell].append(i)

    def around(self, poly: Poly) -> list[int]:
        return sorted({i for cell in self._cells(poly) for i in self.grid.get(cell, ())})


def match(boxes: list[Box], truth: list[Poly]) -> list[tuple[float, int]]:
    """(score, index of the labelled vehicle or -1) per box, best score first. The matches
    at a threshold are those of the boxes at or above it: a lower box takes nothing away."""
    near = Near()
    for i, poly in enumerate(truth):
        near.add(i, poly)
    taken: set[int] = set()
    out = []
    for box in sorted(boxes, key=lambda b: -b[5]):
        poly = corners(box)
        best, best_iou = -1, MATCH_IOU
        for j in near.around(poly):
            if j not in taken and (v := iou(poly, truth[j])) >= best_iou:
                best, best_iou = j, v
        if best >= 0:
            taken.add(best)
        out.append((box[5], best))
    return out


def fuse(looks: list[list[Box]]) -> list[Box]:
    """One list from several looks at a site: boxes on one place become the best of them, and
    its score the mean over all looks (0 where a look found nothing)."""
    entries = sorted(((box, look) for look, boxes in enumerate(looks) for box in boxes), key=lambda e: -e[0][5])
    near = Near()
    groups: list[tuple[Box, Poly, dict[int, float]]] = []
    for box, look in entries:
        poly = corners(box)
        best, best_iou = None, SAME_IOU
        for i in near.around(poly):
            if (v := iou(poly, groups[i][1])) >= best_iou:
                best, best_iou = i, v
        if best is None:
            near.add(len(groups), poly)
            groups.append((box, poly, {look: box[5]}))
        else:
            # A second box of the same look on this place is the same vehicle seen twice.
            groups[best][2].setdefault(look, box[5])
    return [[*box[:5], sum(scores.values()) / len(looks)] for box, _, scores in groups]


def half_up(value: float) -> int:
    return math.floor(value + 0.5)


def score(truth: dict[str, list[Poly]], looks: list[dict[str, list[Box]]], method: str = "single", thresholds: list[float] = THRESHOLDS, ignore: dict[str, list[Poly]] | None = None) -> dict:
    """The report of app_benchmark.py for these boxes, plus missed and spurious per site.

    `method`: `single` (one look), `fuse` (see `fuse`) or `mean` (the counts of the looks are
    averaged; no box belongs to such a count, so nothing is missed or spurious)."""
    if method == "single" and len(looks) != 1:
        raise ValueError("a single look, please")
    per_site: dict[str, dict] = {}
    for site in sorted(truth):
        regions = (ignore or {}).get(site, [])
        labelled = without_ignored(truth[site], regions)
        seen = [without_ignored(look[site], regions, corners) for look in looks]
        row = {"expected": len(labelled), "predicted": {}, "missed": {}, "spurious": {}}
        if method == "mean":
            for t in thresholds:
                row["predicted"][f"{t:g}"] = half_up(sum(sum(b[5] >= t for b in boxes) for boxes in seen) / len(seen))
        else:
            found = match(fuse(seen) if method == "fuse" else seen[0], labelled)
            for t in thresholds:
                hits = [j >= 0 for s, j in found if s >= t]
                row["predicted"][f"{t:g}"] = len(hits)
                row["missed"][f"{t:g}"] = len(labelled) - sum(hits)
                row["spurious"][f"{t:g}"] = len(hits) - sum(hits)
        per_site[site] = row
    vehicles = sum(r["expected"] for r in per_site.values())
    rows = []
    for t in thresholds:
        m = stats.metrics([(r["expected"], r["predicted"][f"{t:g}"]) for r in per_site.values()])
        rows.append({"conf": t, "mae": round(m["mae"], 2), "wape": round(m["wape"], 4), "bias": round(m["bias"], 4), "within10": round(m["within10"], 4)})
        if method != "mean":
            for key in ("missed", "spurious"):
                rows[-1][key] = round(sum(r[key][f"{t:g}"] for r in per_site.values()) / (vehicles or 1), 4)
    numbers = {"sites": len(per_site), "vehicles": vehicles, "thresholds": rows, "perSite": per_site}
    return {"pipeline": "app-boxes", "metric": "app-mosaic", "split": "val", **numbers, "mosaic": {"pipeline": "app-boxes", **numbers}}


def paired(values: list[float], level: float = 0.95, rounds: int = stats.ROUNDS, seed: int = stats.SEED) -> dict:
    """Mean of paired differences per site with a bootstrap interval over sites."""
    n = len(values)
    rng = random.Random(seed)
    draws = sorted(sum(rng.choices(values, k=n)) / n for _ in range(rounds))
    alpha = (1 - level) / 2
    return {"mean": round(sum(values) / n, 3), "interval": [round(draws[int(alpha * rounds)], 3), round(draws[int((1 - alpha) * rounds) - 1], 3)]}
