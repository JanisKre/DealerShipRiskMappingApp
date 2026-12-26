"""Numbered crops in two views, cut from a whole site: what Claude is shown about training sites (train_check.py).

    left   26 m around the box, as the image is
    right  13 m around it, dark parts lifted, so that a car in deep shadow can be seen

Crops run across tile seams. The box is magenta; other labels are not drawn, and nothing on a
sheet or in its file name says which site it is, what a model scored or what somebody answered.
RULES is what the measured answers were given by; it is written next to the sheets. Give each
reviewer about ten sheets, copied without the index, and copy the answer files back.
"""

from __future__ import annotations

import json
import re
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFont

import sealed
from common import RAW, TILE_PX, is_app_site, write_json_atomic

VIEWS_PX = (260, 130)
CELL = 292
COLS, ROWS = 4, 4
PER_SHEET = COLS * ROWS
GAP = 6
ANSWERS = ("vehicle+", "vehicle", "unsure", "no", "no+")
LINE = re.compile(r"^\s*(\d+)\s*[:.)-]?\s*(vehicle\+?|unsure|no\+?)(?=\s|$)", re.IGNORECASE)

RULES = """\
# Judging crops of aerial images

Each sheet (PNG, about 2360 x 1186 px) shows up to 16 numbered cases, 4 per row. Every case is a pair:
left 26 m x 26 m of the scene as it is, right a 13 m x 13 m close-up with dark parts lifted (colours are
exaggerated there). A thin magenta box marks one spot in both. German car dealerships and their surroundings,
seen straight from above at 10-20 cm per pixel. Black areas are outside the image.

Question for each case: is there ONE vehicle that this box marks (roughly the right place and size)?

Counts as a vehicle: cars, vans, lorries, buses, motorhomes, caravans, closed trailers; also moving or blurred ones;
cut by the image edge if about a third or more is visible; in shadow or under a tree if a visible part shows a vehicle.
Not a vehicle: containers, pallets, boats, construction machines, forklifts, flat open trailers, motorcycles, roof
windows, air conditioners, solar panels, sheds, bushes, shadows, markings, empty parking spaces. A box that lies on
the shadow or gap between cars, or covers only a small piece of a neighbouring car, is "no".

Answers:
  vehicle+  clearly a vehicle, you would bet 50:1
  vehicle   probably a vehicle
  unsure    cannot tell
  no        probably not a vehicle
  no+       clearly not a vehicle, you would bet 50:1

Look at both views. A dark car in shadow often shows only as a slightly lighter roof or windscreen; compare with the
neighbouring cars, their spacing and direction. A dark rectangle beside a bright car that has the same length may be the car's shadow
OR a black car: check whether other cars in the scene throw a shadow to that side.

For each sheet write a text file next to it with the same name and the ending .txt, one line per case:
`<number> <answer>` and nothing else, for every number on the sheet. Judge only from the picture. Do not open any
other file or folder than your sheets and this one, and do not run image processing or models.
"""


def mosaic(site: str) -> Image.Image:
    sealed.refuse([RAW / f"{site}__{r}_{c}.jpg" for r in range(3) for c in range(3)], "context_sheets.py")
    out = Image.new("RGB", (3 * TILE_PX, 3 * TILE_PX))
    for r in range(3):
        for c in range(3):
            with Image.open(RAW / f"{site}__{r}_{c}.jpg") as tile:
                out.paste(tile.convert("RGB"), (c * TILE_PX, r * TILE_PX))
    return out


def lifted(crop: Image.Image) -> Image.Image:
    """Stretches the brightness of a crop and raises its dark half."""
    a = np.asarray(crop, dtype=np.float32)
    lo, hi = np.percentile(a.mean(axis=2), (1, 99))
    a = np.clip((a - lo) / max(hi - lo, 1.0), 0, 1) ** 0.6
    return Image.fromarray((a * 255).astype(np.uint8))


def cell(site_image: Image.Image, corners, number: int) -> Image.Image:
    cx, cy = sum(p[0] for p in corners) / len(corners), sum(p[1] for p in corners) / len(corners)
    out = Image.new("RGB", (2 * CELL, CELL))
    for i, px in enumerate(VIEWS_PX):
        x0, y0 = round(cx - px / 2), round(cy - px / 2)
        crop = site_image.crop((x0, y0, x0 + px, y0 + px))
        view = (lifted(crop) if i else crop).resize((CELL, CELL), Image.LANCZOS)
        k = CELL / px
        ImageDraw.Draw(view).polygon([((x - x0) * k, (y - y0) * k) for x, y in corners], outline=(255, 0, 255), width=2 if i else 1)
        out.paste(view, (i * CELL, 0))
    draw = ImageDraw.Draw(out)
    draw.rectangle((0, 0, 40, 28), fill=(0, 0, 0))
    draw.text((5, 2), str(number), fill=(255, 255, 0), font=ImageFont.load_default(size=22))
    return out


def write_sheets(items: list[dict], folder: Path, batch: str) -> list[str]:
    """`items`: {"site", "corners" (site pixels), ...}. Writes `<batch>_NNN.png`; which crop is which
    is only in `<batch>.index.json`, which the reviewer does not open."""
    if any(is_app_site(i["site"]) for i in items):
        raise SystemExit("sites from the app are never shown to a remote model")
    folder.mkdir(parents=True, exist_ok=True)
    (folder / "RULES.md").write_text(RULES, encoding="utf-8")
    places = [(n // PER_SHEET, n % PER_SHEET) for n in range(len(items))]
    sheets = [Image.new("RGB", (COLS * (2 * CELL + GAP) - GAP, ROWS * (CELL + GAP) - GAP), (255, 255, 255)) for _ in range(-(-len(items) // PER_SHEET))]
    for site in sorted({i["site"] for i in items}):
        image = mosaic(site)
        for item, (s, n) in zip(items, places):
            if item["site"] == site:
                sheets[s].paste(cell(image, item["corners"], n + 1), ((n % COLS) * (2 * CELL + GAP), (n // COLS) * (CELL + GAP)))
    names = [f"{batch}_{s + 1:03}" for s in range(len(sheets))]
    for name, sheet in zip(names, sheets):
        sheet.save(folder / f"{name}.png")
    write_json_atomic(folder / f"{batch}.index.json", [{**item, "sheet": names[s], "n": n + 1} for item, (s, n) in zip(items, places)])
    return names


def read_answers(folder: Path, batch: str) -> list[dict]:
    """The items of a batch with `claude`: the answer, or None where the reviewer left one out."""
    items, by_sheet = json.loads((folder / f"{batch}.index.json").read_text()), {}
    for item in items:
        path = folder / f"{item['sheet']}.txt"
        if item["sheet"] not in by_sheet:
            lines = path.read_text().splitlines() if path.exists() else []
            by_sheet[item["sheet"]] = {int(m.group(1)): m.group(2).lower() for m in map(LINE.match, lines) if m}
        item["claude"] = by_sheet[item["sheet"]].get(item["n"])
    return items
