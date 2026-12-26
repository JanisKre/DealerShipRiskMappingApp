"""Plain-Python geometry for oriented boxes (no torch), shared by the dataset build,
the blind-label comparison and the tests.

A box is a list of four (x, y) corners in pixels, in drawing order (convex).
"""

from __future__ import annotations

import math

Point = tuple[float, float]
Poly = list[Point]


def area(poly: Poly) -> float:
    """Absolute polygon area (shoelace)."""
    n = len(poly)
    if n < 3:
        return 0.0
    s = 0.0
    for i in range(n):
        x0, y0 = poly[i]
        x1, y1 = poly[(i + 1) % n]
        s += x0 * y1 - x1 * y0
    return abs(s) / 2


def _orient(poly: Poly) -> Poly:
    """Counter-clockwise order (positive signed area), as the clipper expects."""
    s = sum(poly[i][0] * poly[(i + 1) % len(poly)][1] - poly[(i + 1) % len(poly)][0] * poly[i][1] for i in range(len(poly)))
    return poly if s >= 0 else list(reversed(poly))


def clip(subject: Poly, clipper: Poly) -> Poly:
    """Sutherland–Hodgman: the part of `subject` inside the convex polygon `clipper`."""
    out = [tuple(p) for p in subject]
    cl = _orient([tuple(p) for p in clipper])
    for i in range(len(cl)):
        if not out:
            break
        a, b = cl[i], cl[(i + 1) % len(cl)]

        def inside(p: Point) -> bool:
            return (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]) >= 0

        def cross(p: Point, q: Point) -> Point:
            dx1, dy1 = q[0] - p[0], q[1] - p[1]
            dx2, dy2 = b[0] - a[0], b[1] - a[1]
            den = dx1 * dy2 - dy1 * dx2
            if den == 0:
                return q
            t = ((a[0] - p[0]) * dy2 - (a[1] - p[1]) * dx2) / den
            return (p[0] + t * dx1, p[1] + t * dy1)

        inp, out = out, []
        for j in range(len(inp)):
            p, q = inp[j - 1], inp[j]
            if inside(q):
                if not inside(p):
                    out.append(cross(p, q))
                out.append(q)
            elif inside(p):
                out.append(cross(p, q))
    return out


def rect(x0: float, y0: float, x1: float, y1: float) -> Poly:
    return [(x0, y0), (x1, y0), (x1, y1), (x0, y1)]


def iou(a: Poly, b: Poly) -> float:
    inter = area(clip(a, b))
    union = area(a) + area(b) - inter
    return inter / union if union > 0 else 0.0


def centre(poly: Poly) -> Point:
    return (sum(p[0] for p in poly) / len(poly), sum(p[1] for p in poly) / len(poly))


def angle(poly: Poly) -> float:
    """Direction of the longer side, in radians."""
    (x0, y0), (x1, y1), (x2, y2) = poly[0], poly[1], poly[2]
    if math.hypot(x1 - x0, y1 - y0) >= math.hypot(x2 - x1, y2 - y1):
        return math.atan2(y1 - y0, x1 - x0)
    return math.atan2(y2 - y1, x2 - x1)


def bounding_box_at(points: list[Point], theta: float) -> Poly:
    """Smallest rectangle around `points` whose sides run along `theta`."""
    c, s = math.cos(theta), math.sin(theta)
    us = [x * c + y * s for x, y in points]
    vs = [-x * s + y * c for x, y in points]
    u0, u1, v0, v1 = min(us), max(us), min(vs), max(vs)
    return [(u * c - v * s, u * s + v * c) for u, v in ((u0, v0), (u1, v0), (u1, v1), (u0, v1))]


def greedy_match(pred: list[Poly], truth: list[Poly], min_iou: float = 0.5) -> list[int]:
    """One-to-one matching, pred in the given order: the truth index per pred, or -1."""
    taken: set[int] = set()
    out = []
    for p in pred:
        best, best_iou = -1, min_iou
        for j, t in enumerate(truth):
            if j in taken:
                continue
            v = iou(p, t)
            if v >= best_iou:
                best, best_iou = j, v
        if best >= 0:
            taken.add(best)
        out.append(best)
    return out


# --- labels at the tile edge --------------------------------------------------------------


def _is_rect(poly: Poly, tol: float = 0.05) -> bool:
    if len(poly) != 4:
        return False
    v = [(poly[(i + 1) % 4][0] - poly[i][0], poly[(i + 1) % 4][1] - poly[i][1]) for i in range(4)]
    return all(abs(a[0] * b[0] + a[1] * b[1]) <= tol * (math.hypot(*a) * math.hypot(*b)) for a, b in ((v[i], v[(i + 1) % 4]) for i in range(4)))


def restore_clamped(poly: Poly, size: float, tol: float = 2.0) -> Poly:
    """The rotated box a bent four-corner label was before its corners were clamped.

    Earlier label files moved every corner outside the tile onto the nearest tile edge, one
    by one, which bends a slanted box. A clamped corner keeps its other coordinate, so the
    rectangle can be solved for: from three untouched corners, or from the untouched side and
    the kept coordinates. The result is used only when clamping it gives `poly` again
    (within `tol` pixels); every other shape comes back unchanged. `poly` is in tile pixels."""
    if len(poly) != 4 or _is_rect(poly):
        return poly
    moved: list[int | None] = []  # the coordinate that was clamped: 0 = x, 1 = y
    for x, y in poly:
        on = [min(abs(v), abs(v - size)) < 0.6 for v in (x, y)]
        if all(on):
            return poly
        moved.append(0 if on[0] else 1 if on[1] else None)
    hit = [i for i in range(4) if moved[i] is not None]
    out = list(poly)
    if len(hit) == 1:
        i = hit[0]
        a, b, c = poly[i - 1], poly[(i + 1) % 4], poly[(i + 2) % 4]
        out[i] = (a[0] + b[0] - c[0], a[1] + b[1] - c[1])
    elif len(hit) == 2 and hit[1] - hit[0] in (1, 3):
        i, j = hit if hit[1] - hit[0] == 1 else (hit[1], hit[0])
        a, b = poly[i - 1], poly[(j + 1) % 4]  # the untouched side
        length = math.dist(a, b)
        if length == 0:
            return poly
        n = (-(b[1] - a[1]) / length, (b[0] - a[0]) / length)
        steps = [(poly[k][1 - moved[k]] - base[1 - moved[k]]) / n[1 - moved[k]] for k, base in ((i, a), (j, b)) if abs(n[1 - moved[k]]) > 0.05]
        if not steps:
            return poly
        t = sum(steps) / len(steps)
        out[i], out[j] = (a[0] + t * n[0], a[1] + t * n[1]), (b[0] + t * n[0], b[1] + t * n[1])
    else:
        return poly
    again = [(min(max(x, 0.0), size), min(max(y, 0.0), size)) for x, y in out]
    return out if max(math.dist(p, q) for p, q in zip(again, poly)) < tol else poly


def visible_part(poly: Poly, size: float) -> Poly:
    """The part of a labelled box inside its tile (3 to 8 corners in tile pixels; empty
    when nothing of it is inside)."""
    part = clip(restore_clamped(poly, size), rect(0, 0, size, size))
    return part if area(part) > 0 else []


DUPLICATE_IOU = 0.5
SUSPECT_IOU = 0.3


def duplicate_labels(polys: list[Poly], min_iou: float = DUPLICATE_IOU) -> tuple[list[int], list[tuple[int, int, float]]]:
    """Labels that mark a vehicle another label of the same tile marks already.

    Returns (indices to drop, doubtful pairs). Of two boxes that overlap by more than
    `min_iou` the smaller one is dropped (equal size: the later one). Cars parked side by side
    do not get near that; pairs between SUSPECT_IOU and `min_iou` are kept and only
    returned as (i, j, IoU), to be looked at."""
    order = sorted(range(len(polys)), key=lambda i: (-area(polys[i]), i))
    kept: list[int] = []
    drop: list[int] = []
    suspects: list[tuple[int, int, float]] = []
    for i in order:
        overlaps = [(iou(polys[i], polys[k]), k) for k in kept]
        if any(v > min_iou for v, _ in overlaps):
            drop.append(i)
            continue
        suspects += [(k, i, v) for v, k in overlaps if v > SUSPECT_IOU]
        kept.append(i)
    return sorted(drop), suspects


# --- vehicles cut by a tile seam -----------------------------------------------------------

# How far a box may end before the seam and still reach it, as a share of the tile (4 px).
# More than that also joins two whole cars parked bumper to bumper across the seam.
SEAM_TOLERANCE = 4 / 640
# Where a box is measured: this far inside its end, as a share of the tile (1 px).
SEAM_INSET = 1 / 640
# Two boxes meet when their cuts share at least this much of the shorter one.
SEAM_MIN_SHARED = 0.5


def _cut(poly: Poly, axis: int, at: float) -> tuple[float, float] | None:
    """The stretch of the line `axis` = `at` inside a convex polygon."""
    hits = []
    for i in range(len(poly)):
        a, b = poly[i - 1], poly[i]
        if (a[axis] - at) * (b[axis] - at) <= 0 and a[axis] != b[axis]:
            hits.append(a[1 - axis] + (at - a[axis]) / (b[axis] - a[axis]) * (b[1 - axis] - a[1 - axis]))
    return (min(hits), max(hits)) if len(hits) > 1 else None


def _seam_cut(poly: Poly, axis: int, seam: float, before: bool, tile: float) -> tuple[float, float] | None:
    """Where a box meets the seam: its cut just inside the seam, or just inside its own
    end when it stops short of the seam by no more than SEAM_TOLERANCE."""
    lo, hi = min(p[axis] for p in poly), max(p[axis] for p in poly)
    end = min(hi, seam) if before else max(lo, seam)
    if abs(end - seam) > SEAM_TOLERANCE * tile:
        return None
    inset = min(SEAM_INSET * tile, (end - lo if before else hi - end) / 2)
    return _cut(poly, axis, end - inset if before else end + inset) if inset > 0 else None


def seam_groups(boxes: list[tuple[Poly, tuple[int, int]]], tile_px: float) -> list[list[int]]:
    """Which labelled boxes are one vehicle: indices of `boxes`, grouped per vehicle.

    `boxes`: (corners in mosaic pixels, (row, col) of the tile it was labelled in). Labels are
    clipped to their tile, so a vehicle on a seam is two boxes (four on a tile corner). Two
    boxes of neighbouring tiles are one vehicle when both cut the seam at the same place:
    the stretches where they meet it share at least half of the shorter one. A box joins at
    most one box across each seam, the best fitting pairs first.

    countMosaicLabels in desktop-app/src/main/services/imagery/detection-benchmark.ts is the
    same rule in the app's benchmark; both are tested on tests/fixtures/seam-cases.json."""
    ends: dict[tuple[int, int, int, bool], list[tuple[int, tuple[float, float]]]] = {}
    for i, (poly, (row, col)) in enumerate(boxes):
        for axis, cell in ((0, col), (1, row)):
            for before in (True, False):
                cut = _seam_cut(poly, axis, (cell + before) * tile_px, before, tile_px)
                if cut:
                    ends.setdefault((row, col, axis, before), []).append((i, cut))
    pairs = []
    for (row, col, axis, before), left in ends.items():
        if not before:
            continue
        across = (row, col + 1) if axis == 0 else (row + 1, col)
        for i, (a0, a1) in left:
            for j, (b0, b1) in ends.get((*across, axis, False), ()):
                shared = min(a1, b1) - max(a0, b0)
                if shared > 0 and shared >= SEAM_MIN_SHARED * min(a1 - a0, b1 - b0):
                    pairs.append((-shared / (max(a1, b1) - min(a0, b0)), i, j, axis))
    parent = list(range(len(boxes)))

    def find(i: int) -> int:
        while parent[i] != i:
            i = parent[i]
        return i

    taken: set[tuple[int, int, bool]] = set()
    for _, i, j, axis in sorted(pairs):
        if (i, axis, True) in taken or (j, axis, False) in taken:
            continue
        taken |= {(i, axis, True), (j, axis, False)}
        parent[find(i)] = find(j)
    groups: dict[int, list[int]] = {}
    for i in range(len(boxes)):
        groups.setdefault(find(i), []).append(i)
    return sorted(groups.values())


def merge_seam_boxes(boxes: list[tuple[int, Poly, tuple[int, int]]], tile_px: int) -> list[tuple[int, Poly]]:
    """Joins the clipped parts of a vehicle cut by a tile seam into one box (seam_groups).

    `boxes`: (class, corners in mosaic pixels, (row, col) of the tile it was labelled in).
    The joined box keeps the orientation and class of its largest part."""
    out: list[tuple[int, Poly]] = []
    for group in seam_groups([(poly, cell) for _, poly, cell in boxes], tile_px):
        cls, main, _ = max((boxes[i] for i in group), key=lambda b: area(b[1]))
        out.append((cls, main if len(group) == 1 else bounding_box_at([p for i in group for p in boxes[i][1]], angle(main))))
    return out
