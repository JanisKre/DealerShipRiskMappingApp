"""Checks of the seam rule, of labels at the tile edge and of the duplicate rule.

    cd training && .venv/bin/python -m unittest discover -s tests

All cases are made up; no real tile or label is read.
"""

from __future__ import annotations

import importlib.util
import json
import math
import random
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import test_studio  # noqa: E402,F401  (sets the one sandbox env before any training module loads)
import common  # noqa: E402
import geometry  # noqa: E402
import make_dataset  # noqa: E402
import seam_selftest  # noqa: E402

HAS_TORCH = importlib.util.find_spec("torch") is not None and importlib.util.find_spec("ultralytics") is not None


def car(cx: float, cy: float, degrees: float = 0, length: float = 45, width: float = 19) -> geometry.Poly:
    return common.obb_corners(cx, cy, length, width, math.radians(degrees))


def clamped(poly: geometry.Poly, size: float = 640) -> geometry.Poly:
    """How label files were written before 2026-12-26: every corner moved on its own."""
    return [(min(max(x, 0.0), size), min(max(y, 0.0), size)) for x, y in poly]


class SeamRule(unittest.TestCase):
    def test_known_truth_is_found_again(self):
        for style, row in seam_selftest.run(seam_selftest.made_up_lots()).items():
            self.assertLessEqual(abs(row["counted"] / row["vehicles"] - 1), seam_selftest.MAX_ERROR, style)

    def test_the_shared_cases_give_the_groups_the_app_finds(self):
        cases = json.loads(seam_selftest.FIXTURE.read_text())["cases"]
        self.assertGreater(len(cases), 5)
        for case in cases:
            boxes = [(seam_selftest.as_polygon(b), (b["row"], b["col"])) for b in case["labels"]]
            self.assertEqual(sorted(geometry.seam_groups(boxes, 1)), sorted(case["groups"]), case["name"])

    def test_a_slanted_row_across_the_seam_stays_a_row(self):
        # Five cars at 60 degrees, side by side along the seam x = 640, each cut by it.
        cars = [car(640, 200 + i * 24, 60) for i in range(5)]
        rng = random.Random(1)
        labels = [part for c in cars for part in seam_selftest.cut_labels(c, (0, 0), seam_selftest.STYLES["exact"], rng)]
        self.assertEqual(len(labels), 10)
        self.assertEqual([len(g) for g in geometry.seam_groups(labels, 640)], [2] * 5)

    def test_two_cars_bumper_to_bumper_at_the_seam_stay_two(self):
        boxes = [(car(640 - 5 - 22.5, 100), (0, 0)), (car(640 + 5 + 22.5, 100), (0, 1))]
        self.assertEqual(geometry.seam_groups(boxes, 640), [[0], [1]])


class TileEdge(unittest.TestCase):
    def test_a_box_bent_by_clamping_gets_its_shape_back(self):
        rng = random.Random(3)
        before, after = [], []
        for _ in range(200):
            whole = car(rng.uniform(-8, 8), rng.uniform(80, 560), rng.uniform(10, 80))
            seen = geometry.visible_part(whole, 640)
            bent = clamped(whole)
            back = geometry.visible_part(bent, 640)
            before.append(geometry.iou(bent, seen))
            after.append(geometry.iou(back, seen))
            self.assertGreaterEqual(after[-1] + 0.02, before[-1])
        self.assertLess(sum(before) / 200, 0.9)
        self.assertGreater(sum(after) / 200, 0.95)

    def test_boxes_inside_the_tile_and_drawn_quads_are_left_alone(self):
        inside = car(300, 300, 33)
        self.assertEqual(geometry.restore_clamped(inside, 640), inside)
        odd = [(0.0, 10.0), (50.0, 0.0), (60.0, 30.0), (20.0, 44.0)]
        self.assertEqual(geometry.restore_clamped(odd, 640), odd)

    def test_a_label_row_is_the_visible_part(self):
        whole = car(0, 300, 30)
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "t.txt"
            common.write_obb_labels(path, [(0, whole), (0, car(-100, 300))])
            rows = common.read_obb_labels(path)
        self.assertEqual(len(rows), 1)  # the box outside the tile is gone
        values = rows[0][1]
        self.assertTrue(all(0 <= v <= 1 for v in values))
        points = [(x * 640, y * 640) for x, y in zip(values[::2], values[1::2])]
        self.assertAlmostEqual(geometry.area(points), geometry.area(geometry.clip(whole, geometry.rect(0, 0, 640, 640))), delta=0.5)
        self.assertGreater(geometry.iou(points, geometry.visible_part(whole, 640)), 0.99)

    def test_suggestions_keep_their_four_corners(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "t.txt"
            common.write_obb_labels(path, [(0, car(0, 300, 30))], cut=False)
            self.assertEqual(len(common.read_obb_labels(path)[0][1]), 8)

    @unittest.skipUnless(HAS_TORCH, "needs torch")
    def test_ultralytics_reads_a_cut_box_as_the_box_around_it(self):
        from PIL import Image
        from ultralytics.data.utils import verify_image_label
        from ultralytics.utils.ops import xyxyxyxy2xywhr

        with tempfile.TemporaryDirectory() as tmp:
            img, txt = Path(tmp) / "t.jpg", Path(tmp) / "t.txt"
            Image.new("RGB", (640, 640)).save(img)
            common.write_obb_labels(txt, [(0, car(15, 300, 30)), (0, car(300, 300))])
            found = verify_image_label((str(img), str(txt), "", False, 1, 0, 0, False))
        self.assertEqual(found[1].shape[0], 2, found[-1])
        segments = found[3]
        self.assertEqual(len(segments), 2)
        self.assertGreater(len(segments[0]), 4)
        self.assertEqual(xyxyxyxy2xywhr(segments[0].reshape(1, -1)).shape, (1, 5))


class Duplicates(unittest.TestCase):
    def test_the_smaller_of_two_boxes_on_one_car_goes(self):
        big, small = car(100, 100, 5, 46, 20), car(101, 100, 3, 42, 18)
        found = make_dataset.clean_labels([(0, small), (0, big)])
        self.assertEqual([c for _, c in found.kept], [big])
        self.assertEqual([c for _, c in found.dropped], [small])

    def test_parked_cars_side_by_side_survive_at_every_angle(self):
        # 1.9 m wide cars in 2.0 m stalls, tighter than any marked bay, and drawn 10 % too large.
        for degrees in range(0, 180, 15):
            t = math.radians(degrees + 90)
            row = [(0, car(320 + i * 20 * math.cos(t), 320 + i * 20 * math.sin(t), degrees, 50, 21)) for i in range(-5, 6)]
            found = make_dataset.clean_labels(row)
            self.assertEqual((len(found.kept), found.dropped, found.suspects), (11, [], []), degrees)

    def test_cars_bumper_to_bumper_survive(self):
        found = make_dataset.clean_labels([(0, car(200, 200)), (0, car(240, 200))])  # 5 px drawn over each other
        self.assertEqual((len(found.kept), found.suspects), (2, []))

    def test_a_less_clear_overlap_is_kept_and_reported(self):
        a, b = car(200, 200), car(220, 200)
        self.assertTrue(geometry.SUSPECT_IOU < geometry.iou(a, b) < geometry.DUPLICATE_IOU)
        found = make_dataset.clean_labels([(0, a), (0, b)])
        self.assertEqual((len(found.kept), len(found.suspects)), (2, 1))

    def test_the_overlap_is_measured_on_the_visible_part(self):
        # The same car drawn once whole over the edge and once only as far as it is visible.
        whole = car(5, 300)
        cut = geometry.bounding_box_at(geometry.visible_part(whole, 640), 0.0)
        self.assertLess(geometry.iou(whole, cut), 0.65)
        self.assertEqual(len(make_dataset.clean_labels([(0, whole), (0, cut)]).kept), 1)


if __name__ == "__main__":
    unittest.main()
