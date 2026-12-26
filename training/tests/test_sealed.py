"""Checks of the sealed test set (sealed.py): one reproducible draw, and nobody gets at the tiles.

    cd training && .venv/bin/python -m unittest discover -s tests

Made-up places and pictures in the throw-away sandbox of test_studio; no network.
"""

from __future__ import annotations

import contextlib
import csv
import functools
import io
import json
import os
import random
import shutil
import stat
import subprocess
import sys
import unittest
from pathlib import Path
from unittest import mock

from PIL import Image

sys.path.insert(0, str(Path(__file__).resolve().parent))
import test_studio  # noqa: E402,F401  (sets the one sandbox env before any training module loads)
import common  # noqa: E402
import fetch_tiles  # noqa: E402
import make_dataset  # noqa: E402
import prelabel  # noqa: E402
import preview  # noqa: E402
import sealed  # noqa: E402
import select_sites  # noqa: E402
import snapshot  # noqa: E402

STATES = {"Hessen": 40, "Bayern": 20, "Saarland": 3, "Hamburg": 5}
SITES_CSV = common.DATA / "sites.csv"
DEALERS = common.DATA / "dealers.csv"


@functools.lru_cache(maxsize=64)
def noise(seed: int) -> Image.Image:
    return Image.frombytes("RGB", (80, 80), random.Random(seed).randbytes(80 * 80 * 3)).resize((common.TILE_PX, common.TILE_PX), Image.BILINEAR)


def quiet(function, *args, **kwargs):
    with contextlib.redirect_stdout(io.StringIO()):
        return function(*args, **kwargs)


class SealedCase(unittest.TestCase):
    """A public list of 68 made-up dealers 1 km apart and one known site on the first of them."""

    def setUp(self):
        self.clean()
        self.addCleanup(self.clean)
        common.DATA.mkdir(parents=True, exist_ok=True)
        rows, n = [], 0
        for state, count in STATES.items():
            for _ in range(count):
                n += 1
                rows.append({"ID": n, "Dealership Name": f"Autohaus {n}", "City": "X", "Federal State": state, "Brand": "", "Latitude": f"{50 + n * 0.01:.4f}", "Longitude": "9.0000", "OSM ID": 1000 + n})
        self.write(DEALERS, rows)
        self.write(SITES_CSV, [{"id": "osm1001", "lat": 50.01, "lon": 9.0, "state": "HE", "name": "a", "city": "b"}])

    def clean(self):
        for folder in (sealed.SEALED, sealed.TASKS, common.RAW, common.DATA / "dataset", common.DATA / "preview"):
            shutil.rmtree(folder, ignore_errors=True)
        for file in (DEALERS, SITES_CSV, common.DATA / "reserve.csv", common.DATA / "app_sites.csv", snapshot.TILE_HASHES):
            file.unlink(missing_ok=True)

    @staticmethod
    def write(path: Path, rows: list[dict]) -> None:
        with path.open("w", newline="", encoding="utf-8") as f:
            w = csv.DictWriter(f, fieldnames=list(rows[0]))
            w.writeheader()
            w.writerows(rows)

    def draw(self, **kwargs) -> dict:
        return sealed.draw(DEALERS, kwargs.pop("avoid", []), **{"count": 12, "seed": "unit", **kwargs})

    def load(self) -> None:
        """Tiles as the services would give them, without the services."""
        state = {"n": 0}

        def tile(*_):
            state["n"] += 1
            return noise(state["n"])

        with mock.patch.object(fetch_tiles, "wms_tile", tile), mock.patch.object(fetch_tiles, "xyz_tile", tile), mock.patch("time.sleep"):
            self.assertEqual(quiet(sealed.fetch), 0)


class Draw(SealedCase):
    def test_sites_follow_the_states_and_stay_away_from_known_and_reserved_places(self):
        self.write(common.DATA / "reserve.csv", [{"id": "x", "lat": 50.02, "lon": 9.0}])
        d = self.draw(avoid=[common.DATA / "reserve.csv"])["draw"]
        self.assertEqual(d["pool"], {"BY": 20, "HE": 38, "SL": 3})  # without Hamburg, the known and the reserved site
        states = [s["state"] for s in d["sites"]]
        self.assertEqual({s: states.count(s) for s in set(states)}, sealed.quotas(d["pool"], 12))
        self.assertFalse({s["id"] for s in d["sites"]} & {"osm1001", "osm1002"})
        places = [(s["lat"], s["lon"]) for s in d["sites"]] + [(50.01, 9.0), (50.02, 9.0)]
        self.assertTrue(all(sealed.distance_m(a, b) >= 400 for i, a in enumerate(places) for b in places[:i]))

    def test_each_site_has_two_sections_and_repeats_come_from_them(self):
        d = self.draw(repeat_share=0.25)["draw"]
        sections = {s["key"]: s["sections"] for s in d["sites"]}
        self.assertTrue(all(len(set(c)) == 2 and set(c) <= set(range(9)) for c in sections.values()))
        self.assertEqual(len(d["repeat"]), 6)
        self.assertTrue(all(c in sections[key] for key, c in d["repeat"]))

    def test_the_draw_is_reproducible_and_happens_once(self):
        self.draw()
        self.assertEqual(sealed.redraw_problems(DEALERS), [])
        with self.assertRaisesRegex(SystemExit, "already drawn"):
            self.draw()

    def test_a_changed_draw_is_noticed(self):
        data = self.draw()
        data["draw"]["sites"][0]["sections"] = [0, 1]
        common.write_json_atomic(sealed.PRIVATE, data)
        self.assertIn("private.json was changed after the draw", sealed.redraw_problems(DEALERS))

    def test_the_seed_is_random_and_the_file_private(self):
        self.draw(seed=None)
        self.assertRegex(sealed.private()["draw"]["seed"], r"^[0-9a-f]{32}$")
        self.assertEqual(stat.S_IMODE(sealed.PRIVATE.stat().st_mode), 0o600)

    def test_without_the_known_sites_nothing_is_drawn(self):
        SITES_CSV.unlink()
        with self.assertRaisesRegex(SystemExit, "sites.csv"):
            self.draw()

    def test_quotas_add_up(self):
        self.assertEqual(sum(sealed.quotas({"A": 73, "B": 55, "C": 1}, 60).values()), 60)


class Tiles(SealedCase):
    def draw(self, **kwargs) -> dict:
        return super().draw(count=4, **kwargs)

    def test_loaded_tiles_pass_and_become_tasks_without_place_or_state(self):
        d = self.draw()["draw"]
        self.load()
        result = sealed.check()
        self.assertEqual((result["problems"], result["tiles"]), ([], 4 * 9))
        text = sealed.release_tasks().read_text()
        plan = json.loads(text)
        self.assertEqual(plan["sites"], [s["key"] for s in d["sites"]])
        self.assertNotIn("osm", text)
        self.assertFalse({"state", "lat", "lon", "seed"} & set(plan))
        self.assertEqual({tile[:4] for tile in fetch_tiles.read_tile_meta(sealed.META)}, set(plan["sites"]))

    def test_technical_faults_are_found(self):
        self.draw()
        self.load()
        blank = noise(1).copy()
        blank.paste((255, 255, 255), (0, 0, 640, 200))
        blank.save(sealed.TILES / "T001__0_0.jpg", quality=95)
        shutil.copy(sealed.TILES / "T002__0_0.jpg", sealed.TILES / "T002__0_1.jpg")
        (sealed.TILES / "T003__1_1.jpg").unlink()
        (sealed.TILES / "other.jpg").write_bytes(b"x")
        problems = "\n".join(sealed.check()["problems"])
        for text in ("T001__0_0.jpg: blank", "T002__0_1.jpg: same image", "T003__1_1.jpg: missing", "other.jpg: does not belong"):
            self.assertIn(text, problems)
        with self.assertRaises(SystemExit):
            sealed.release_tasks()

    def test_a_later_change_is_noticed(self):
        self.draw()
        self.load()
        sealed.check()
        noise(999).save(sealed.TILES / "T001__0_0.jpg", quality=95)
        self.assertIn("T001__0_0.jpg: changed since the last check", sealed.check()["problems"])

    def test_a_tile_from_another_state_is_noticed(self):
        self.draw()
        self.load()
        rows = list(fetch_tiles.read_tile_meta(sealed.META).values())
        rows[0]["state"] = "NW"
        self.write(sealed.META, rows)
        self.assertEqual(len(sealed.check()["problems"]), 1)


class Refusals(SealedCase):
    """Training, pre-labelling, review and preview get nowhere with a sealed tile."""

    def setUp(self):
        super().setUp()
        self.draw(count=2)
        self.load()
        sealed.check()

    def test_every_script_stops_at_the_name(self):
        tile = sealed.TILES / "T001__0_0.jpg"
        with self.assertRaisesRegex(SystemExit, "sealed test set"):
            common.site_of(tile)
        common.RAW.mkdir(parents=True, exist_ok=True)
        shutil.copy(tile, common.RAW / tile.name)
        with self.assertRaisesRegex(SystemExit, "sealed test set"):
            common.reviewed_sites()

    def test_prelabel_and_preview_refuse_the_folder(self):
        with mock.patch.object(sys, "argv", ["prelabel.py", "--images", str(sealed.TILES), "--model", "own.pt", "--classes", "own"]), self.assertRaises(SystemExit) as stop:
            quiet(prelabel.main)
        self.assertIn("sealed", str(stop.exception))
        with mock.patch.object(sys, "argv", ["preview.py", str(sealed.TILES / "T001__0_0.jpg")]), self.assertRaisesRegex(SystemExit, "sealed test set"):
            quiet(preview.main)

    def test_a_renamed_copy_is_known_by_its_content(self):
        common.RAW.mkdir(parents=True, exist_ok=True)
        shutil.copy(sealed.TILES / "T001__0_0.jpg", common.RAW / "HE-osm5__0_0.jpg")
        with self.assertRaisesRegex(SystemExit, "make_dataset.py: 1 tiles"):
            sealed.refuse([common.RAW / "HE-osm5__0_0.jpg"], "make_dataset.py")
        with self.assertRaisesRegex(SystemExit, "sealed test set"):
            snapshot.write_tile_hashes()

    def test_the_same_place_under_another_id_is_refused(self):
        s = sealed.private()["draw"]["sites"][0]
        self.write(common.DATA / "app_sites.csv", [{"id": "app1", "lat": s["lat"] + 0.001, "lon": s["lon"], "state": "HE", "radius_m": 80}])
        places = make_dataset.site_places({"HE-app1"})
        with self.assertRaisesRegex(SystemExit, "1 sites lie within 400 m"):
            sealed.refuse([], "make_dataset.py", places)
        with self.assertRaisesRegex(SystemExit, "sealed test site"):
            fetch_tiles.fetch_site("HE", s["lat"], s["lon"], common.RAW, "HE-osm5")

    def test_new_training_sites_keep_their_distance(self):
        with mock.patch.object(sys, "argv", ["select_sites.py", str(DEALERS), "--extend", "--count", "500"]):
            quiet(select_sites.main)
        chosen = {r["id"] for r in select_sites.read_existing(SITES_CSV)}
        self.assertGreater(len(chosen), 40)
        self.assertFalse(chosen & {s["id"] for s in sealed.private()["draw"]["sites"]})
        for file in common.DATA.glob("sites-added-*.txt"):
            file.unlink()

    def test_a_dataset_that_holds_one_gets_no_manifest(self):
        folder = common.DATA / "dataset" / "images" / "train"
        folder.mkdir(parents=True)
        shutil.copy(sealed.TILES / "T001__0_0.jpg", folder)
        labels = common.DATA / "dataset" / "labels" / "train"
        labels.mkdir(parents=True)
        (labels / "T001__0_0.txt").write_text("")
        # Without a manifest package_job.py packs nothing for a rented machine.
        with self.assertRaisesRegex(SystemExit, "sealed test set"):
            make_dataset.split_manifest(common.DATA / "dataset", "train")

    def test_no_script_starts_inside_the_sealed_folder(self):
        run = subprocess.run([sys.executable, "-c", "import common"], cwd=Path(common.__file__).parent, env={**os.environ, "TRAINING_DATA_DIR": str(sealed.SEALED)}, capture_output=True, text=True)
        self.assertNotEqual(run.returncode, 0)
        self.assertIn("sealed test set", run.stderr)

    def test_the_data_folder_next_to_it_stays_usable(self):
        run = subprocess.run([sys.executable, "-c", "import common"], cwd=Path(common.__file__).parent, env={**os.environ, "TRAINING_DATA_DIR": str(common.DATA)}, capture_output=True, text=True)
        self.assertEqual((run.returncode, run.stderr), (0, ""))


if __name__ == "__main__":
    unittest.main()
