"""Checks of the scoring without a model (site_score.py, rescore.py), the verdicts of the
experiment log and the named recipes. No real data; what needs torch is skipped without it."""

from __future__ import annotations

import contextlib
import importlib.util
import io
import random
import shutil
import sys
import unittest
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parent))
import test_studio  # noqa: E402,F401  (sets the one sandbox env before any training module loads)
import app_benchmark  # noqa: E402
import common  # noqa: E402
import experiment  # noqa: E402
import geometry  # noqa: E402
import passport  # noqa: E402
import rescore  # noqa: E402
import site_score  # noqa: E402
import train  # noqa: E402

HAS_TORCH = importlib.util.find_spec("torch") is not None and importlib.util.find_spec("ultralytics") is not None
HAS_CV2 = importlib.util.find_spec("cv2") is not None


def car(cx: float, cy: float, score: float = 0.9, angle: float = 0.0) -> list[float]:
    return [cx, cy, 45.0, 20.0, angle, score]


def quiet(function, *args, **kwargs):
    with contextlib.redirect_stdout(io.StringIO()) as out:
        result = function(*args, **kwargs)
    return result, out.getvalue()


class Scoring(unittest.TestCase):
    def truth(self, *boxes) -> dict:
        return {"BE-osm1": [site_score.corners(b) for b in boxes]}

    def test_counts_missed_and_spurious_at_every_threshold(self):
        truth = self.truth(car(100, 100), car(300, 100), car(500, 100))
        boxes = [car(101, 100, 0.9), car(300, 101, 0.42), car(900, 900, 0.5)]
        row = site_score.score(truth, [{"BE-osm1": boxes}])["perSite"]["BE-osm1"]
        self.assertEqual((row["predicted"]["0.4"], row["missed"]["0.4"], row["spurious"]["0.4"]), (3, 1, 1))
        self.assertEqual((row["predicted"]["0.45"], row["missed"]["0.45"], row["spurious"]["0.45"]), (2, 2, 1))
        self.assertEqual((row["predicted"]["0.55"], row["missed"]["0.55"], row["spurious"]["0.55"]), (1, 2, 0))

    def test_a_vehicle_is_matched_once_and_by_the_better_box(self):
        found = site_score.match([car(104, 100, 0.6), car(100, 100, 0.8)], [site_score.corners(car(100, 100))])
        self.assertEqual(found, [(0.8, 0), (0.6, -1)])

    def test_fusing_keeps_what_most_looks_saw(self):
        looks = [[car(100, 100, 0.9), car(400, 400, 0.5)], [car(102, 100, 0.7)]]
        fused = sorted(site_score.fuse(looks), key=lambda b: b[0])
        self.assertEqual([round(b[5], 3) for b in fused], [0.8, 0.25])
        self.assertEqual(fused[0][:2], [100, 100])  # the box of the surer look

    def test_neighbours_in_a_row_are_not_fused(self):
        row = [car(100, 100 + 25 * k, 0.9) for k in range(8)]
        shifted = [[b[0] + 1, b[1] + 2, *b[2:]] for b in row]
        self.assertEqual(len(site_score.fuse([row, shifted])), 8)

    def test_a_slanted_vehicle_cut_by_a_seam_is_whole_again(self):
        whole = site_score.corners(car(640, 300, angle=0.6))
        halves = [geometry.clip(whole, geometry.rect(0, 0, 640, 640)), geometry.clip(whole, geometry.rect(640, 0, 1280, 640))]
        self.assertGreater(geometry.iou(site_score.joined(halves), whole), 0.97)

    def test_averaged_counts(self):
        truth = self.truth(car(100, 100))
        looks = [{"BE-osm1": [car(100, 100), car(300, 300)]}, {"BE-osm1": [car(100, 100)]}]
        report = site_score.score(truth, looks, "mean")
        self.assertEqual(report["perSite"]["BE-osm1"]["predicted"]["0.4"], 2)  # 1.5 is rounded up
        self.assertNotIn("missed", report["thresholds"][0])

    def test_places_nobody_could_tell_are_left_out_on_both_sides(self):
        truth = self.truth(car(100, 100), car(500, 500))
        region = {"BE-osm1": [[(450, 450), (550, 450), (550, 550), (450, 550)]]}
        row = site_score.score(truth, [{"BE-osm1": [car(100, 100), car(510, 500)]}], ignore=region)["perSite"]["BE-osm1"]
        self.assertEqual((row["expected"], row["predicted"]["0.4"]), (1, 1))

    def test_held_out_wape_uses_the_threshold_of_the_other_sites(self):
        rows = {f"BE-osm{i}": {"expected": 100, "predicted": {"0.4": 100, "0.5": 90}} for i in range(3)}
        rows["BE-osm9"] = {"expected": 100, "predicted": {"0.4": 140, "0.5": 100}}
        report = {"thresholds": [{"conf": 0.4}, {"conf": 0.5}], "mosaic": {"perSite": rows}}
        self.assertEqual(app_benchmark.held_out_wape(report), 0.175)  # 3 × 10 and 40 of 400


class Verdicts(unittest.TestCase):
    def verdict(self, count, misplaced) -> str:
        shape = lambda d: {"points": d[0], "interval": list(d[1:])}  # noqa: E731
        return experiment.verdict(shape(count), misplaced and shape(misplaced))

    def test_rule(self):
        self.assertEqual(self.verdict((-0.8, -1.4, -0.1), None), "better")
        self.assertEqual(self.verdict((-0.2, -1.0, 0.7), (-0.9, -1.5, -0.2)), "better")
        self.assertEqual(self.verdict((-0.2, -1.0, 0.7), (-0.3, -0.5, -0.1)), "not shown")  # too small to matter
        self.assertEqual(self.verdict((0.6, -0.2, 1.5), (-0.9, -1.5, -0.2)), "not shown")  # the count got worse
        self.assertEqual(self.verdict((0.2, -0.7, 1.0), (0.9, 0.2, 1.5)), "worse")
        self.assertEqual(self.verdict((0.1, -0.7, 1.0), None), "not shown")


class Rescore(unittest.TestCase):
    """New labels, the same boxes: the conclusion of a closed experiment changes."""

    def setUp(self):
        self.clean()
        self.addCleanup(self.clean)
        self.sites = [f"BE-osm{i}" for i in range(1, 9)]

    def clean(self):
        for folder in (common.RUNS, common.DATA / "dataset", rescore.EVALS, rescore.PREDICTIONS):
            shutil.rmtree(folder, ignore_errors=True)
        experiment.LOG.unlink(missing_ok=True)

    def dataset(self, vehicles: dict[str, list], stamp: str) -> Path:
        root = common.DATA / "dataset"
        for site, boxes in vehicles.items():
            (root / "images" / "val").mkdir(parents=True, exist_ok=True)
            (root / "images" / "val" / f"{site}__0_0.jpg").write_text(site)
            common.write_obb_labels(root / "labels" / "val" / f"{site}__0_0.txt", [(0, site_score.corners(b)) for b in boxes])
        (root / "val_sites.txt").write_text("\n".join(vehicles) + "\n")
        common.write_json_atomic(root / "manifest.json", {"labelSnapshot": stamp})
        return root

    def run_with(self, name: str, boxes: dict[str, list], root: Path) -> None:
        weights = common.RUNS / name / "weights" / "best.pt"
        weights.parent.mkdir(parents=True, exist_ok=True)
        weights.write_text(name)
        passport.write(name, {"run": name, "status": "finished", "train": {"seed": 0}, "dataset": {"valSitesSha256": common.sha256_file(root / "val_sites.txt")}})
        images = rescore.val_images(root)
        common.write_json_atomic(rescore.PREDICTIONS / f"{name}.json", {
            "weightsSha256": common.sha256_file(weights), "imagesSha256": rescore.combined(images), "pipelineSha256": rescore.combined(rescore.PIPELINE),
            "views": {"r0": boxes},
        })

    def test_a_conclusion_that_changes_is_named(self):
        cars = [car(100 + 60 * k, 100) for k in range(8)]
        root = self.dataset({s: cars[:6] for s in self.sites}, "old")
        self.run_with("base", {s: cars[:6] for s in self.sites}, root)
        self.run_with("more", {s: cars for s in self.sites}, root)
        summary, _ = quiet(rescore.rescore, root, None)
        self.assertEqual(summary["models"]["base"]["wape"], 0)
        experiment.append({"id": "E-001", "state": "registered", "question": "Does it find more?", "change": "x", "baselineRuns": ["base"], "seeds": [0], "adoptIf": "a", "stopIf": "b"})
        with mock.patch.object(sys, "argv", ["experiment.py", "close", "E-001", "--runs", "more", "--decision", "rejected", "--lesson", "it counts too much"]):
            quiet(experiment.main)
        self.assertEqual(experiment.entries()["E-001"]["result"]["comparison"]["verdict"], "worse")
        # The owner finds the two vehicles on every site that the labels lacked.
        self.dataset({s: cars for s in self.sites}, "new")
        with mock.patch.object(rescore.subprocess, "run", side_effect=AssertionError("no model run needed")):
            summary, out = quiet(rescore.rescore, root, None)
        self.assertEqual((summary["models"]["more"]["wape"], summary["models"]["more"]["before"]["wape"]), (0, 0.3333))
        self.assertEqual([(d["id"], d["changed"], d["now"]["verdict"]) for d in summary["experiments"]], [("E-001", True, "better")])
        self.assertIn("CHANGED", out)

    def test_a_model_that_learned_validation_sites_is_left_out(self):
        root = self.dataset({s: [car(100, 100)] for s in self.sites}, "s")
        self.run_with("fair", {s: [] for s in self.sites}, root)
        self.run_with("older", {s: [] for s in self.sites}, root)
        p = passport.load("older")
        passport.write("older", {**p, "dataset": {"valSitesSha256": "0" * 64}})
        (common.RUNS / "nameless" / "weights").mkdir(parents=True)
        (common.RUNS / "nameless" / "weights" / "best.pt").write_text("w")
        use, left_out = rescore.stored_models(root)
        self.assertEqual((use, sorted(left_out)), (["fair"], ["nameless", "older"]))

    def test_test_sites_are_refused(self):
        root = self.dataset({s: [car(100, 100)] for s in self.sites}, "s")
        with mock.patch.object(rescore, "test_sites", return_value={self.sites[0]}), self.assertRaisesRegex(SystemExit, "test sites"):
            rescore.val_images(root)


class Recipes(unittest.TestCase):
    def test_the_recipe_for_publication_is_unchanged(self):
        self.assertEqual(train.recipe_settings("release"), {"model": "yolo11s-obb.pt", "imgsz": 640, "batch": 8, "photo": False, "epochs": 120, "patience": 30, "cos_lr": True})

    def test_a_trial_recipe_differs_from_steady_in_one_thing(self):
        steady = train.recipe_settings("steady")
        for name, only in (("release-full", "epochs"), ("steady-photo", "photo"), ("steady-960", "imgsz"), ("steady-m", "model")):
            other = train.recipe_settings(name)
            self.assertEqual([k for k in other if other[k] != steady.get(k)], [only])

    def test_an_option_wins_over_the_recipe(self):
        self.assertEqual(train.recipe_settings("steady-960", imgsz=800, epochs=None)["imgsz"], 800)

    def start(self, *args: str) -> dict:
        (common.DATA / "dataset" / "images" / "train").mkdir(parents=True, exist_ok=True)
        common.DATASET_YAML.write_text(f"path: {common.DATA / 'dataset'}\n")
        self.addCleanup(shutil.rmtree, common.RUNS / "unit", True)
        with mock.patch.object(sys, "argv", ["train.py", "--smoke", "--name", "unit", "--device", "cpu", *args]), mock.patch.object(train, "load_model") as load:
            quiet(train.main)
        self.loaded = load.call_args.args[0]
        return load.return_value.train.call_args.kwargs

    def test_the_settings_reach_the_training_and_the_passport(self):
        given = self.start("--recipe", "steady-960")
        self.assertEqual((given["imgsz"], given["patience"], given["optimizer"], given["close_mosaic"]), (960, 0, "AdamW", 10))
        self.assertNotIn("photo", given)
        self.assertEqual(self.loaded, "yolo11s-obb.pt")
        kept = passport.load("unit")["train"]
        self.assertEqual((kept["recipe"], kept["imgsz"], kept["photo"]), ("steady-960", 960, False))

    @unittest.skipUnless(HAS_TORCH, "needs torch")
    def test_the_photo_recipe_trains_with_its_own_trainer(self):
        given = self.start("--recipe", "steady-photo")
        self.assertEqual(given["trainer"].__name__, "PhotoTrainer")
        self.assertTrue(passport.load("unit")["train"]["photo"])


@unittest.skipUnless(HAS_CV2, "needs OpenCV")
class PhotoChanges(unittest.TestCase):
    def test_every_change_keeps_shape_and_type_and_repeats_with_its_seed(self):
        import numpy as np

        import augment

        tile = np.random.default_rng(3).integers(0, 256, (640, 640, 3), dtype=np.uint8)
        for _, change in augment.Photo.STEPS:
            results = []
            for _ in range(2):
                random.seed(5)
                np.random.seed(5)
                results.append(change(tile.copy()))
            self.assertEqual((results[0].shape, results[0].dtype), ((640, 640, 3), np.uint8), change.__name__)
            self.assertTrue((results[0] == results[1]).all(), change.__name__)
            self.assertFalse((results[0] == tile).all(), change.__name__)

    def test_a_shadow_only_darkens_and_red_most(self):
        import numpy as np

        import augment

        random.seed(1)
        np.random.seed(1)
        tile = np.full((640, 640, 3), 180, np.uint8)
        dark = augment.add_shadow(tile)
        self.assertLessEqual(int(dark.max()), 180)
        blue, _, red = dark.reshape(-1, 3).mean(axis=0)
        self.assertLess(red, blue)

    def test_labels_are_left_alone(self):
        import numpy as np

        import augment

        boxes = object()
        labels = augment.Photo()({"img": np.zeros((64, 64, 3), np.uint8), "instances": boxes})
        self.assertIs(labels["instances"], boxes)


if __name__ == "__main__":
    unittest.main()
