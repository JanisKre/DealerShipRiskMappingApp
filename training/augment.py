"""Changes to the look of training tiles that aerial images really show: `--recipe *-photo`.

Ultralytics turns, scales and recolours a tile as a whole. What the detector misses most is
local: half a row in the deep, bluish shadow of a hall or a tree (about 8 of 12 clear
misses looked at in December 2026), and images from older flights that are softer, coarser
or paler than any training tile (docs/vehicle-model-gen2-plan.md). `Photo` adds both to a
part of the tiles, after mosaic and turning, so labels stay as they are:

* shadow: one to three soft-edged areas, straight like a building's or ragged like a
  tree's, darker by 40-75 %, red more than blue;
* contrast: a gamma curve and a haze that lifts the dark parts;
* sharpness: a blur, or a detour over 0.2-0.4 m per pixel, smooth or in the hard blocks
  some state archives deliver;
* now and then grey, and JPEG artefacts.

Most tiles stay untouched in each respect: today's images are sharp, and a model that only
ever saw soft ones would count worse on them. Validation tiles are never changed.

Random numbers come from the generators Ultralytics seeds per worker, so a seed repeats.
photo_trainer.py puts `Photo` into the training.
"""

from __future__ import annotations

import math
import random

import numpy as np

from common import TARGET_GSD_M, TILE_PX

SHADOW, CONTRAST, HAZE, SOFT, COARSE, GREY, JPEG = 0.35, 0.3, 0.1, 0.12, 0.12, 0.02, 0.2


def shadow_mask(size: int, tree: bool) -> np.ndarray:
    """0..1 per pixel: a straight band (a building's shadow), or a ragged crown with gaps."""
    import cv2

    mask = np.zeros((size, size), np.float32)
    unit = size / TILE_PX  # pixels per training-tile pixel (0.10 m)
    cx, cy = random.uniform(0, size), random.uniform(0, size)
    if not tree:
        turn = random.uniform(0, math.pi)
        along = np.array([math.cos(turn), math.sin(turn)])
        across = np.array([-along[1], along[0]])
        length, width = random.uniform(100, 600) * unit, random.uniform(30, 160) * unit
        middle = np.array([cx, cy])
        shape = [middle + a * along * length / 2 + b * across * width / 2 for a, b in ((-1, -1), (1, -1), (1, 1), (-1, 1))]
        cv2.fillConvexPoly(mask, np.round(shape).astype(np.int32), 1.0)
        return cv2.GaussianBlur(mask, (0, 0), random.uniform(1, 4) * unit)
    radius = random.uniform(20, 60) * unit
    for _ in range(random.randint(6, 14)):
        at = (round(cx + random.gauss(0, radius * 0.6)), round(cy + random.gauss(0, radius * 0.6)))
        cv2.circle(mask, at, max(1, round(radius * random.uniform(0.3, 0.7))), 1.0, -1)
    small = max(2, round(size / (12 * unit)))
    gaps = cv2.resize(np.random.rand(small, small).astype(np.float32), (size, size), interpolation=cv2.INTER_CUBIC)
    return cv2.GaussianBlur(mask * np.clip(0.6 + 0.8 * gaps, 0, 1), (0, 0), random.uniform(2, 5) * unit)


def add_shadow(img: np.ndarray) -> np.ndarray:
    out = img.astype(np.float32)
    for _ in range(random.randint(1, 3)):
        light = random.uniform(0.25, 0.6)
        # Shadow is lit by the sky: blue keeps more than red (channels are BGR).
        tint = np.array([light * random.uniform(1.05, 1.35), light, light * random.uniform(0.8, 1.0)], np.float32)
        mask = shadow_mask(img.shape[0], random.random() < 0.5)[: img.shape[0], : img.shape[1], None]
        out *= 1 - mask * (1 - np.minimum(tint, 1))
    return np.clip(out, 0, 255).astype(np.uint8)


def add_contrast(img: np.ndarray) -> np.ndarray:
    gamma = math.exp(random.uniform(math.log(0.75), math.log(1.7)))  # rather darker: many tiles are bright already
    table = (np.linspace(0, 1, 256) ** gamma * 255).round().astype(np.uint8)
    return table[img]


def add_haze(img: np.ndarray) -> np.ndarray:
    share = random.uniform(0.1, 0.35)
    return np.clip(img * (1 - share) + share * random.uniform(170, 220), 0, 255).astype(np.uint8)


def soften(img: np.ndarray) -> np.ndarray:
    import cv2

    return cv2.GaussianBlur(img, (0, 0), random.uniform(0.5, 1.5) * img.shape[0] / TILE_PX)


def coarsen(img: np.ndarray) -> np.ndarray:
    """The tile as a service delivers it that only has 0.2-0.4 m per pixel."""
    import cv2

    h, w = img.shape[:2]
    share = TARGET_GSD_M / random.uniform(0.2, 0.4) * TILE_PX / h
    small = cv2.resize(img, (max(1, round(w * share)), max(1, round(h * share))), interpolation=cv2.INTER_AREA)
    blocks = random.random() < 0.35
    big = cv2.resize(small, (w, h), interpolation=cv2.INTER_NEAREST if blocks else cv2.INTER_CUBIC)
    # The app smooths such blocks before it counts (yolo.ts, blockSmoothingM); half of them are.
    return cv2.GaussianBlur(big, (0, 0), 0.375 / share) if blocks and random.random() < 0.5 else big


def grey(img: np.ndarray) -> np.ndarray:
    mean = (img @ np.array([0.114, 0.587, 0.299])).round().astype(np.uint8)
    return np.repeat(mean[..., None], 3, axis=2)


def compress(img: np.ndarray) -> np.ndarray:
    import cv2

    done, data = cv2.imencode(".jpg", img, [cv2.IMWRITE_JPEG_QUALITY, random.randint(45, 90)])
    return cv2.imdecode(data, cv2.IMREAD_COLOR) if done else img


class Photo:
    """An Ultralytics transform: changes `labels["img"]` (BGR, square), nothing else."""

    STEPS = ((SHADOW, add_shadow), (CONTRAST, add_contrast), (HAZE, add_haze), (SOFT, soften), (COARSE, coarsen), (GREY, grey), (JPEG, compress))

    def __call__(self, labels: dict) -> dict:
        img = labels["img"]
        for chance, change in self.STEPS:
            if random.random() < chance:
                img = change(img)
        labels["img"] = np.ascontiguousarray(img)
        return labels
