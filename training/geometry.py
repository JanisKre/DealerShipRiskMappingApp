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


def touches(poly: Poly, *, x: float | None = None, y: float | None = None, tol: float = 1.5) -> bool:
    """Whether the box reaches the vertical line `x` or the horizontal line `y`."""
    if x is not None:
        return any(abs(p[0] - x) <= tol for p in poly) or (min(p[0] for p in poly) < x < max(p[0] for p in poly))
    return any(abs(p[1] - y) <= tol for p in poly) or (min(p[1] for p in poly) < y < max(p[1] for p in poly))


def merge_seam_boxes(boxes: list[tuple[int, Poly, tuple[int, int]]], tile_px: int) -> list[tuple[int, Poly]]:
    """Joins the two clipped halves of a vehicle cut by a tile seam into one box.

    `boxes`: (class, corners in mosaic pixels, (row, col) of the tile it was labelled in).
    Two boxes from neighbouring tiles that both reach the shared seam and overlap along
    it (in the other axis) are one vehicle — the rule of countMosaicLabels in the app's
    detection benchmark. The joined box keeps the larger half's orientation."""
    used = [False] * len(boxes)
    out: list[tuple[int, Poly]] = []
    for i, (cls, poly, (r, c)) in enumerate(boxes):
        if used[i]:
            continue
        used[i] = True
        group = [poly]
        for j in range(i + 1, len(boxes)):
            if used[j]:
                continue
            _, other, (r2, c2) = boxes[j]
            if r2 == r and abs(c2 - c) == 1:
                seam = max(c, c2) * tile_px
                ys_a, ys_b = [p[1] for p in poly], [p[1] for p in other]
                if touches(poly, x=seam) and touches(other, x=seam) and min(max(ys_a), max(ys_b)) - max(min(ys_a), min(ys_b)) > 0:
                    used[j] = True
                    group.append(other)
            elif c2 == c and abs(r2 - r) == 1:
                seam = max(r, r2) * tile_px
                xs_a, xs_b = [p[0] for p in poly], [p[0] for p in other]
                if touches(poly, y=seam) and touches(other, y=seam) and min(max(xs_a), max(xs_b)) - max(min(xs_a), min(xs_b)) > 0:
                    used[j] = True
                    group.append(other)
        if len(group) == 1:
            out.append((cls, poly))
        else:
            main = max(group, key=area)
            out.append((cls, bounding_box_at([p for g in group for p in g], angle(main))))
    return out
