"""Model boxes on whole validation sites, for the studio's Validierung page (site_check.py).

    python site_proposals.py --weights runs/scratch-01/weights/best.pt runs/<newest>/weights/best.pt \\
                             --second yolo26x-obb.pt --second-dota

The nine tiles of a site are read as one image and searched in overlapping windows, so a
vehicle on a tile seam is one box, not two halves. Each model of --weights looks eight times
(autolabel.py), the second model once. Every box is kept down to a very low score:
site_check.py decides which of them become questions, and a weak box is still a reason not to
doubt a label.

Use models that were never trained on the validation sites; a model repeats the gaps of the
labels it learned from. Writes `data/site-check/proposals/<site>.json`. Nothing is shown, no
label changes. Only validation sites are read; a site on the test list is refused.
"""

from __future__ import annotations

import argparse
import datetime as dt

import cv2
import numpy as np
from autolabel import predict_array, predict_second_array  # first: sets how weights are loaded
from checkpoints import load_model

from common import RAW, TILE_PX, blind_folder, sha256_file, write_json_atomic
from pathlib import Path
from site_check import PROPOSALS, SITE_PX, check_sites
from tiles import FORMAT_VERSION

STRIDE = TILE_PX // 2
# Weaker boxes are noise, not even support for a label.
KEEP_SCORE = 0.02


def site_image(site: str) -> np.ndarray:
    """The nine tiles as one BGR image; a missing tile stays black."""
    out = np.zeros((SITE_PX, SITE_PX, 3), np.uint8)
    for r in range(3):
        for c in range(3):
            tile = cv2.imread(str(RAW / f"{site}__{r}_{c}.jpg"))
            if tile is not None:
                out[r * TILE_PX : (r + 1) * TILE_PX, c * TILE_PX : (c + 1) * TILE_PX] = tile
    return out


def windows() -> list[tuple[int, int]]:
    steps = range(0, SITE_PX - TILE_PX + 1, STRIDE)
    return [(x, y) for y in steps for x in steps]


def in_core(cx: float, cy: float, x: int, y: int) -> bool:
    """Whether a window is the one that answers for this point: its middle half, plus the rim
    at the edge of the site. Every point of the site has exactly one such window."""

    def one(v: float, start: int) -> bool:
        lo = -float("inf") if start == 0 else start + (TILE_PX - STRIDE) / 2
        hi = float("inf") if start + TILE_PX >= SITE_PX else start + (TILE_PX + STRIDE) / 2
        return lo <= v < hi

    return one(cx, x) and one(cy, y)


def on_site(boxes: list[dict], x: int, y: int) -> list[dict]:
    """A window's boxes in site pixels, those the window answers for."""
    out = []
    for b in boxes:
        corners = [[round(px + x, 2), round(py + y, 2)] for px, py in b["corners"]]
        cx, cy = sum(p[0] for p in corners) / 4, sum(p[1] for p in corners) / 4
        if b["score"] >= KEEP_SCORE and in_core(cx, cy, x, y):
            out.append({**b, "corners": corners})
    return out


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--weights", nargs="+", required=True, help="models of ours that never saw the validation sites")
    ap.add_argument("--second", help="an independent second model (e.g. yolo26x-obb.pt)")
    ap.add_argument("--second-dota", action="store_true", help="the second model uses DOTA classes")
    ap.add_argument("--second-imgsz", type=int, default=448)
    ap.add_argument("--sites", nargs="*", help="only these validation sites")
    ap.add_argument("--device", default="mps")
    args = ap.parse_args()

    if blind_folder():
        raise SystemExit("a blind labelling folder: no model suggestions may be written into it")
    allowed = check_sites()
    sites = args.sites or allowed
    if unknown := set(sites) - set(allowed):
        raise SystemExit(f"not a validation site: {', '.join(sorted(unknown))}")
    models = [(Path(w).parent.parent.name if Path(w).parent.name == "weights" else Path(w).stem, w, False) for w in args.weights]
    if args.second:
        models.append((Path(args.second).stem, args.second, True))
    loaded = [(name, load_model(w), second) for name, w, second in models]
    described = [{"name": name, "sha256": sha256_file(Path(w)), "passes": 1 if second else 8} for name, w, second in models]
    for n, site in enumerate(sites, 1):
        image, boxes = site_image(site), []
        for name, model, second in loaded:
            for x, y in windows():
                crop = np.ascontiguousarray(image[y : y + TILE_PX, x : x + TILE_PX])
                found = (
                    predict_second_array(model, crop, args.device, args.second_imgsz, args.second_dota)
                    if second
                    else predict_array(model, crop, args.device, TILE_PX)
                )
                boxes += [{"model": name, "corners": b["corners"], "score": b["score"], "votes": b.get("votes", 1)} for b in on_site(found, x, y)]
        write_json_atomic(
            PROPOSALS / f"{site}.json",
            {"formatVersion": FORMAT_VERSION, "site": site, "created": dt.datetime.now().isoformat(timespec="seconds"), "models": described, "boxes": boxes},
        )
        print(f"  {n}/{len(sites)} {site}: {len(boxes)} boxes", flush=True)


if __name__ == "__main__":
    main()
