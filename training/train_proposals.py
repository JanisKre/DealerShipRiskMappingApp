"""Model boxes on whole training sites, only from models that never saw the site (train_check.py).

    python train_proposals.py --weights runs/scratch-01/weights/best.pt --trained-on data/train-check/trained-scratch-01.txt
    python train_proposals.py --weights yolo26x-obb.pt --second --trained-on none

A model repeats the gaps of the labels it learned from, so it cannot check them. The training
sites are therefore split in two groups, with one model per group trained without it (cross-fitting);
`--trained-on` names the sites a model learned from, and those are never asked of it. `none`
is for a public model that saw none of our sites.

Reads each site like site_proposals.py does for the validation sites: nine tiles as one image,
overlapping windows, eight looks per window (one with `--second`). Writes
`data/train-check/proposals/<site>.json` and adds to it, model by model; a site that already has
the boxes of these weights is skipped, so an interrupted run continues where it stopped.
Validation and test sites are refused. No label changes.
"""

from __future__ import annotations

import argparse
import datetime as dt
import json
from pathlib import Path

import numpy as np
from autolabel import predict_array, predict_second_array  # first: sets how weights are loaded
from checkpoints import load_model

from common import TILE_PX, blind_folder, sha256_file, write_json_atomic
from site_proposals import on_site, site_image, windows
from tiles import FORMAT_VERSION
from train_check import PROPOSALS, train_sites


def asked_sites(trained_on: str, wanted: list[str] | None) -> list[str]:
    """The training sites this model may be asked about."""
    allowed = train_sites()
    if trained_on != "none":
        path = Path(trained_on)
        if not path.is_file():
            raise SystemExit(f"{trained_on}: no list of the sites this model learned from")
        allowed = [s for s in allowed if s not in set(path.read_text().split())]
    if wanted and (refused := set(wanted) - set(allowed)):
        raise SystemExit(f"not a training site this model never saw: {', '.join(sorted(refused))}")
    return wanted or allowed


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--weights", required=True)
    ap.add_argument("--trained-on", required=True, help="text file with the sites the model learned from, or none")
    ap.add_argument("--second", action="store_true", help="a public model with DOTA classes: one look, vehicles only")
    ap.add_argument("--second-imgsz", type=int, default=448)
    ap.add_argument("--sites", nargs="*")
    ap.add_argument("--device", default="mps")
    args = ap.parse_args()

    if blind_folder():
        raise SystemExit("a blind labelling folder: no model suggestions may be written into it")
    sites = asked_sites(args.trained_on, args.sites)
    weights = Path(args.weights)
    name = weights.parent.parent.name if weights.parent.name == "weights" else weights.stem
    entry = {"name": name, "sha256": sha256_file(weights), "passes": 1 if args.second else 8}
    model = load_model(args.weights)
    for n, site in enumerate(sites, 1):
        path = PROPOSALS / f"{site}.json"
        data = json.loads(path.read_text()) if path.exists() else {"formatVersion": FORMAT_VERSION, "site": site, "models": [], "boxes": []}
        if entry in data["models"]:
            continue
        image, found = site_image(site), []
        for x, y in windows():
            crop = np.ascontiguousarray(image[y : y + TILE_PX, x : x + TILE_PX])
            boxes = predict_second_array(model, crop, args.device, args.second_imgsz, True) if args.second else predict_array(model, crop, args.device, TILE_PX)
            found += [{"model": name, "cls": b["cls"], "corners": b["corners"], "score": b["score"], "votes": b.get("votes", 1)} for b in on_site(boxes, x, y)]
        data["models"] = [m for m in data["models"] if m["name"] != name] + [entry]
        data["boxes"] = [b for b in data["boxes"] if b["model"] != name] + found
        data["created"] = dt.datetime.now().isoformat(timespec="seconds")
        write_json_atomic(path, data)
        print(f"  {n}/{len(sites)} {site}: {len(found)} boxes", flush=True)


if __name__ == "__main__":
    main()
