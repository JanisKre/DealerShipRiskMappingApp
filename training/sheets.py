"""Contact sheets of numbered crops (PIL only, no torch): what a reviewer — Claude in
Claude Code (claude_review.py) or any configured model (vlm_review.py) — is shown."""

from __future__ import annotations

import io
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFont

import sealed

PER_SHEET = 20
COLS = 5
CROP_PX = 112  # 11.2 m at 0.10 m/px: a car plus its neighbours
CELL_PX = 224


def crop_cell(tile: Image.Image, corners: list[list[float]], number: int) -> Image.Image:
    c = np.array(corners)
    cx, cy = c.mean(axis=0)
    half = CROP_PX / 2
    box = (round(cx - half), round(cy - half), round(cx + half), round(cy + half))
    crop = Image.new("RGB", (CROP_PX, CROP_PX), (90, 90, 90))
    crop.paste(tile.crop(box), (0, 0))  # PIL pads out-of-tile areas with black; grey frame shows the tile edge
    scale = CELL_PX / CROP_PX
    cell = crop.resize((CELL_PX, CELL_PX), Image.LANCZOS)
    draw = ImageDraw.Draw(cell)
    pts = [((x - box[0]) * scale, (y - box[1]) * scale) for x, y in corners]
    draw.polygon(pts, outline=(255, 0, 255), width=2)
    font = ImageFont.load_default(size=22)
    draw.rectangle((0, 0, 40, 28), fill=(0, 0, 0))
    draw.text((5, 2), str(number), fill=(255, 255, 0), font=font)
    return cell


def render_sheet(items: list[tuple[Path, list[list[float]]]]) -> Image.Image:
    """One sheet: (tile image, box corners) per crop, numbered from 1 in reading order."""
    sealed.refuse(sorted({image for image, _ in items}), "sheets.py")
    rows = -(-len(items) // COLS)
    sheet = Image.new("RGB", (COLS * CELL_PX + (COLS - 1) * 4, rows * CELL_PX + (rows - 1) * 4), (255, 255, 255))
    cache: dict[Path, Image.Image] = {}
    for n, (image, corners) in enumerate(items, 1):
        if image not in cache:
            cache = {image: Image.open(image).convert("RGB")}
        cell = crop_cell(cache[image], corners, n)
        sheet.paste(cell, (((n - 1) % COLS) * (CELL_PX + 4), ((n - 1) // COLS) * (CELL_PX + 4)))
    return sheet


def png_bytes(img: Image.Image) -> bytes:
    buf = io.BytesIO()
    img.save(buf, format="PNG")
    return buf.getvalue()
