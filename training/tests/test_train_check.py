"""Checks of the label check on training sites: what is asked, what is hidden, what an answer
changes (no torch, no real data).

    cd training && .venv/bin/python -m unittest discover -s tests
"""

from __future__ import annotations

import contextlib
import io
import json
import shutil
import sys
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest import mock

from PIL import Image

sys.path.insert(0, str(Path(__file__).resolve().parent))
import test_studio  # noqa: E402,F401  (sets the one sandbox env before any training module loads)
import common  # noqa: E402
import context_sheets  # noqa: E402
import make_dataset  # noqa: E402
import review  # noqa: E402
import sealed  # noqa: E402
import train_check as tc  # noqa: E402

SITE, VAL, TEST = "BY-osm1", "BY-osm2", "BY-osm3"


def car(x: float, y: float, w: float = 46, h: float = 20) -> list[list[float]]:
    return [[x - w / 2, y - h / 2], [x + w / 2, y - h / 2], [x + w / 2, y + h / 2], [x - w / 2, y + h / 2]]


def write_site(site: str, labels: dict[str, list] | None = None) -> None:
    common.RAW.mkdir(parents=True, exist_ok=True)
    for r, c in tc.cells():
        shapes = [review.shape(0, b) for b in (labels or {}).get(f"{r}_{c}", [])]
        (common.RAW / f"{site}__{r}_{c}.json").write_text(json.dumps({"checked": True, "shapes": shapes}))
        Image.new("RGB", (common.TILE_PX, common.TILE_PX), (90, 120, 90)).save(common.RAW / f"{site}__{r}_{c}.jpg")


def quiet(function, *args, **kwargs):
    with contextlib.redirect_stdout(io.StringIO()) as out:
        return function(*args, **kwargs), out.getvalue()


def box(corners, score: float, model: str = "unseen") -> dict:
    return {"model": model, "corners": corners, "score": score}


def labels_of(tile: str) -> list[dict]:
    return json.loads((common.RAW / f"{SITE}__{tile}.json").read_text())["shapes"]


class TrainCheck(unittest.TestCase):
    """One site: a car both sides know, a car nobody labelled, a label on nothing, and a car on the
    seam between tiles 0_0 and 0_1 that is labelled on the left only."""

    def setUp(self):
        shutil.rmtree(common.DATA, ignore_errors=True)
        self.addCleanup(shutil.rmtree, common.DATA, True)
        write_site(SITE, {"0_0": [car(100, 100), car(300, 300), car(630, 500, w=40)]})
        write_site(VAL)
        write_site(TEST)
        common.VAL_SITES.write_text(f"{VAL}\n")
        common.TEST_SITES.write_text(f"{TEST}\n")
        self.boxes = [box(car(100, 100), 0.9), box(car(800, 800), 0.6), box(car(640, 500, w=60), 0.8)]
        tc.PROPOSALS.mkdir(parents=True)
        (tc.PROPOSALS / f"{SITE}.json").write_text(json.dumps({"models": [{"name": "unseen", "passes": 8}], "boxes": self.boxes}))

    def ids(self) -> dict[str, dict]:
        return {c["kind"]: c for c in tc.site_candidates(SITE, self.boxes)}

    def say(self, answers: dict[str, str]) -> None:
        """Collects the candidates and stores Claude's answers by kind of candidate."""
        quiet(tc.cmd_collect, None)
        quiet(tc.cmd_sheets, SimpleNamespace(kinds=None))
        lines: dict[str, list[str]] = {}
        for item in json.loads((tc.CLAUDE / "open-1.index.json").read_text()):
            lines.setdefault(item["sheet"], []).append(f"{item['n']} {answers[item['kind']]}")
        for sheet, rows in lines.items():
            (tc.CLAUDE / f"{sheet}.txt").write_text("\n".join(rows))

    def answer(self, decisions: dict[str, str | None], by: str = "human") -> None:
        for stem, tile in tc.queue().items():
            for b in tile["boxes"]:
                b.update(decision=decisions[b["kind"]], decidedBy=by)
            common.write_json_atomic(tc.AUTOLABEL_AUDIT / f"{stem}.json", tile)

    def finish(self, accept_open: bool = False, rehearse: bool = False) -> int:
        return quiet(tc.cmd_finish, SimpleNamespace(json=common.DATA / "out.json", accept_open=accept_open, rehearse=rehearse))[0]

    def test_only_training_sites_are_looked_at(self):
        self.assertEqual(tc.train_sites(), [SITE])

    def test_three_kinds_of_disagreement(self):
        found = self.ids()
        self.assertEqual(set(found), {"missing", "label", "half"})
        self.assertEqual(found["label"]["parts"][0]["index"], 1)
        side = [tuple(p) for p in found["half"]["corners"]]
        self.assertGreaterEqual(min(x for x, _ in side), 639)  # only the side without a label

    def test_a_site_without_an_unseen_model_is_left_out(self):
        (tc.PROPOSALS / f"{SITE}.json").write_text(json.dumps({"models": [{"name": tc.SECOND, "passes": 1}], "boxes": []}))
        quiet(tc.cmd_collect, None)
        self.assertEqual(json.loads(tc.CANDIDATES.read_text())["sites"], [])

    def test_sheets_tell_nothing_about_the_site(self):
        self.say({"missing": "vehicle+", "label": "no+"})
        self.assertFalse([p.name for p in tc.CLAUDE.glob("*.png") if "osm" in p.name])
        with self.assertRaises(SystemExit):
            context_sheets.write_sheets([{"site": "HE-app" + "0a1b2c3d4e", "corners": car(1, 1)}], tc.CLAUDE, "x")

    def test_no_crop_is_cut_from_a_sealed_tile(self):
        tile = common.sha256_file(common.RAW / f"{SITE}__0_0.jpg")  # a sealed tile under the name of a training site
        with mock.patch.object(sealed, "tile_hashes", lambda: {tile}), self.assertRaisesRegex(SystemExit, "sealed test set"):
            context_sheets.write_sheets([{"site": SITE, "corners": car(100, 100)}], tc.CLAUDE, "x")
        self.assertEqual(list(tc.CLAUDE.glob("*.png")), [])

    def test_answer_lines(self):
        read = {m.group(1): m.group(2) for m in map(context_sheets.LINE.match, ("1 vehicle+", "2: no", "3 no+", "4 unsure", "5 nothing", "6 vehicle")) if m}
        self.assertEqual(read, {"1": "vehicle+", "2": "no", "3": "no+", "4": "unsure", "6": "vehicle"})

    def test_claude_never_changes_a_label(self):
        before = labels_of("0_0")
        self.say({"missing": "vehicle+", "label": "no+"})
        quiet(tc.write_questions, tc.sorted_candidates())
        self.assertEqual(labels_of("0_0"), before)
        boxes = [b for t in tc.queue().values() for b in t["boxes"]]
        self.assertEqual({b["kind"] for b in boxes}, {"missing", "label"})  # halves are not asked
        self.assertTrue(all(b["decision"] is None and b["claude"] is None and b["tier"] == "core" for b in boxes))

    def test_agreement_is_not_asked(self):
        self.say({"missing": "no+", "label": "vehicle"})
        self.assertEqual({c["kind"]: c["do"] for c in tc.sorted_candidates()}, {"missing": "keep", "label": "keep", "half": "grey"})

    def test_a_doubtful_place_is_put_aside_not_answered(self):
        self.say({"missing": "unsure", "label": "no"})
        quiet(tc.write_questions, tc.sorted_candidates())
        aside = {b["kind"]: b.get("skip") for t in tc.queue().values() for b in t["boxes"]}
        self.assertEqual(aside, {"missing": tc.LITTLE_EFFECT, "label": None})
        for stem, tile in tc.queue().items():
            for b in tile["boxes"]:
                if b["kind"] == "label":
                    b.update(decision="car", decidedBy="human")
            common.write_json_atomic(tc.AUTOLABEL_AUDIT / f"{stem}.json", tile)
        self.assertEqual(self.finish(), 0)  # it does not hold up the chain, and is hidden from the training
        self.assertIn(f"{SITE}__1_1", make_dataset.ignored_places())
        self.assertEqual(labels_of("1_1"), [])

    def test_open_questions_stop_the_chain(self):
        self.say({"missing": "vehicle", "label": "no"})
        quiet(tc.write_questions, tc.sorted_candidates())
        self.assertEqual(self.finish(), tc.ANSWERS_MISSING)
        self.answer({"missing": "no", "label": "no"}, by="unanswered")  # closed without an answer
        self.assertEqual(self.finish(), tc.ANSWERS_MISSING)
        self.assertFalse(tc.APPLIED.exists())

    def test_answers_become_labels_once(self):
        self.say({"missing": "vehicle", "label": "no"})
        quiet(tc.write_questions, tc.sorted_candidates())
        self.answer({"missing": "car", "label": "no"})
        self.assertEqual(self.finish(), 0)
        self.assertEqual(len(labels_of("0_0")), 2)  # the label on nothing is gone
        self.assertEqual(len(labels_of("1_1")), 1)
        tc.APPLIED.unlink()  # as after a crash before the last file was written
        for stem, tile in tc.queue().items():
            common.write_json_atomic(tc.AUTOLABEL_AUDIT / f"{stem}.json", {**tile, "done": False})
        self.assertEqual(self.finish(), 0)
        self.assertEqual((len(labels_of("0_0")), len(labels_of("1_1"))), (2, 1))

    def test_a_vehicle_on_a_seam_is_changed_on_both_sides(self):
        boxes = [box(car(1280, 700, w=60), 0.7)]
        (tc.PROPOSALS / f"{SITE}.json").write_text(json.dumps({"models": [{"name": "unseen", "passes": 8}], "boxes": boxes}))
        self.say({"missing": "vehicle", "label": "vehicle"})
        quiet(tc.write_questions, tc.sorted_candidates())
        self.answer({"missing": "car"})
        self.assertEqual(self.finish(), 0)
        self.assertEqual((len(labels_of("1_1")), len(labels_of("1_2"))), (1, 1))
        self.assertEqual(sum(v["corners"][0][0] > 1000 for v in tc.vehicles(SITE)), 1)  # counted once

    def test_undecided_places_are_hidden_from_the_training(self):
        self.say({"missing": "vehicle", "label": "no"})
        quiet(tc.write_questions, tc.sorted_candidates())
        self.answer({"missing": "unsure", "label": "unsure"})
        self.assertEqual(self.finish(), 0)
        self.assertEqual(len(labels_of("0_0")), 3)  # files unchanged
        places = make_dataset.ignored_places()
        self.assertEqual(set(places), {f"{SITE}__0_0", f"{SITE}__0_1", f"{SITE}__1_1"})
        kept = make_dataset.tile_labels(common.RAW / f"{SITE}__0_0.jpg").kept
        self.assertEqual(len(make_dataset.without_ignored(kept, places[f"{SITE}__0_0"])), 2)
        tile = common.DATA / "copy.png"
        image = Image.new("RGB", (640, 640), (0, 0, 0))
        image.paste((200, 200, 200), (277, 290, 323, 310))
        image.save(tile)
        make_dataset.grey_out(tile, places[f"{SITE}__0_0"])
        self.assertLess(Image.open(tile).getpixel((300, 300))[0], 20)

    def test_earlier_answers_stay_in_the_file(self):
        old = {"image": f"{SITE}__1_1.jpg", "done": True, "boxes": [{**test_studio.box(decision="car"), "id": 0}]}
        tc.AUTOLABEL_AUDIT.mkdir(parents=True)
        (tc.AUTOLABEL_AUDIT / f"{SITE}__1_1.json").write_text(json.dumps(old))
        self.say({"missing": "vehicle", "label": "vehicle"})
        quiet(tc.write_questions, tc.sorted_candidates())
        self.answer({"missing": "car"})
        tile = tc.queue()[f"{SITE}__1_1"]
        self.assertEqual((tile["earlier"], tile["done"]), (old["boxes"], False))
        self.finish()
        self.assertEqual(len(labels_of("1_1")), 1)  # the old answer is not merged a second time

    def test_sorting_again_keeps_every_answer(self):
        self.say({"missing": "vehicle", "label": "no"})
        quiet(tc.write_questions, tc.sorted_candidates())
        self.answer({"missing": "car", "label": "no"})
        quiet(tc.write_questions, [c for c in tc.sorted_candidates() if c["kind"] != "missing"])  # not asked any more
        self.assertEqual({b["kind"]: b["decision"] for t in tc.queue().values() for b in t["boxes"]}, {"missing": "car", "label": "no"})
        self.assertEqual(self.finish(), 0)
        self.assertEqual((len(labels_of("0_0")), len(labels_of("1_1"))), (2, 1))

    def test_a_rule_needs_a_proven_precision(self):
        items = [{"part": "measure", "claude": "no+", "truth": n < 2} for n in range(82)]
        row = next(r for r in tc.rule_table(items, "measure") if r["rule"] == "sure no")
        self.assertEqual((row["right"], row["allowed"]), (80, False))
        row = next(r for r in tc.rule_table(items[2:], "measure") if r["rule"] == "sure no")
        self.assertTrue(row["allowed"])

    def test_rules_are_measured_on_other_sites_than_chosen(self):
        sites = [f"S{n}" for n in range(20)]
        self.assertEqual(len(tc.choosing_sites(sites)), 8)
        self.assertEqual(tc.choosing_sites(sites), tc.choosing_sites(list(reversed(sites))))


if __name__ == "__main__":
    unittest.main()
