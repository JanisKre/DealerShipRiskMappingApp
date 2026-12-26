"""Checks of the one final score (sealed_score.py) with made-up clicks and boxes.

    cd training && .venv/bin/python -m unittest discover -s tests

No model runs: the boxes the app's pipeline would write are made up here.
"""

from __future__ import annotations

import contextlib
import io
import json
import random
import sys
import unittest
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parent))
import test_sealed  # noqa: E402  (sandbox first)
import common  # noqa: E402
import sealed  # noqa: E402
import sealed_score as score  # noqa: E402
import test_ledger  # noqa: E402

CONF = 0.4


def box(x: float, y: float, s: float = 0.9) -> list[float]:
    return [x, y, 45.0, 20.0, 0.0, s]


def spot(section: int, n: int) -> tuple[float, float]:
    """The n-th of 40 parking places in a section, far enough apart to never mix."""
    r, c = divmod(section, 3)
    return c * 640 + 60 + (n % 8) * 70, r * 640 + 60 + (n // 8) * 100


class ScoreCase(test_sealed.SealedCase):
    """Six sites of two sections with 20 vehicles each; the model misses and invents a few."""

    def setUp(self):
        super().setUp()
        test_ledger.LEDGER.unlink(missing_ok=True)
        self.addCleanup(lambda: test_ledger.LEDGER.unlink(missing_ok=True))
        for name, value in {"MIN_SITES": 5}.items():
            p = mock.patch.object(sealed, name, value)
            p.start()
            self.addCleanup(p.stop)
        self.d = self.draw(count=6, repeat_share=0.2)["draw"]
        self.tasks = sealed.TASKS / sealed.set_name()
        self.sections = {s["key"]: s["sections"] for s in self.d["sites"]}

    def click(self, key: str, *, skip: set[int] = frozenset(), extra: list[dict] = (), done: bool = True, name: str = "blind") -> None:
        points = [{"id": f"p{c}-{n}", "x": spot(c, n)[0], "y": spot(c, n)[1], "kind": "vehicle"} for c in self.sections[key] for n in range(20) if n not in skip] + list(extra)
        path = self.tasks / f"{key}.json"
        data = sealed.read(path, {"formatVersion": 1, "site": key, "passes": {}})
        data["passes"][name] = {"points": points, "sections": self.sections[key], "done": "2027-01-01T10:00:00" if done else None}
        common.write_json_atomic(path, data)

    def click_all(self, **kwargs) -> None:
        for key in self.sections:
            self.click(key, **kwargs)
        for key, _ in self.d["repeat"]:
            self.click(key, name="repeat")

    def boxes(self, *, miss: dict | None = None, add: dict | None = None) -> dict:
        out = {}
        for key, cells in self.sections.items():
            out[key] = [box(*spot(c, n)) for c in cells for n in range(20) if n not in (miss or {}).get(key, ())]
            out[key] += [box(*p) for p in (add or {}).get(key, ())]
        return out

    def open(self, sha: str = "w1", onnx: str = "o1"):
        with mock.patch.object(score, "available", lambda: True), mock.patch.object(sealed, "check", lambda: {"problems": []}), mock.patch.object(score, "BOXES_SCRIPT", "test"):
            return score.open_set(version="v", weights="best.pt", weights_sha=sha, onnx_sha=onnx, conf=CONF, baseline_sha="b")

    def answer(self, truth) -> None:
        questions = json.loads((self.tasks / score.QUESTIONS).read_text())["questions"]
        common.write_json_atomic(self.tasks / score.ANSWERS, {"formatVersion": 1, "answers": {q["id"]: {"answer": truth(q), "by": "human"} for q in questions}})

    def run_score(self, own: dict, base: dict | None, truth) -> dict:
        score.write_questions(score.build_places(own, base, CONF, CONF if base else None))
        self.answer(truth)
        stored, answers, waiting = score.read_answers()
        self.assertEqual(waiting, [])
        return score.result(stored, answers, base is not None)


class Once(ScoreCase):
    def test_too_few_sites_or_an_open_second_pass_score_nothing(self):
        with self.assertRaisesRegex(SystemExit, "0 sites are clicked, 5 are needed"):
            self.open()
        for key in self.sections:
            self.click(key)
        with self.assertRaisesRegex(SystemExit, "second pass"):
            self.open()
        self.assertFalse(sealed.SCORED.exists())
        self.assertEqual(test_ledger.entries(), [])

    def test_only_sites_finished_in_order_count(self):
        self.click_all()
        self.click("T003", done=False)
        self.assertEqual([s["key"] for s in score.finished_sites()], ["T001", "T002"])
        out = io.StringIO()
        with mock.patch.object(sys, "argv", ["sealed.py", "status"]), contextlib.redirect_stdout(out):
            sealed.main()
        self.assertRegex(out.getvalue(), r"sites clicked: 2 of \d+ .*, \d+ more out of turn")

    def test_the_set_is_marked_before_the_model_runs_and_serves_one_model(self):
        self.click_all()
        first = self.open()
        self.assertEqual(json.loads(sealed.SCORED.read_text()), first)
        self.assertEqual(self.open(), first)  # the same model may continue after a crash
        self.assertEqual(len(test_ledger.entries()), 1)
        for other in ({"sha": "w2"}, {"onnx": "o2"}):
            with self.assertRaisesRegex(SystemExit, "used up"):
                self.open(**other)

    def test_clicks_changed_after_scoring_are_refused(self):
        self.click_all()
        self.open()
        self.click("T001", skip={1})
        with self.assertRaisesRegex(SystemExit, "used up"):
            self.open()

    def test_a_model_seen_on_the_old_test_sites_is_refused(self):
        self.click_all()
        test_ledger.record(sha256="x", weights="best.pt", purpose="release-candidate", sites=60, partial=False, pipeline="app-mosaic", weights_sha256="w1")
        with self.assertRaisesRegex(SystemExit, "before"):
            self.open()
        self.assertFalse(sealed.SCORED.exists())

    def test_a_faulty_tile_stops_it(self):
        self.click_all()
        with mock.patch.object(score, "available", lambda: True), self.assertRaisesRegex(SystemExit, "problems"):
            score.open_set(version="v", weights="w", weights_sha="w1", onnx_sha="o1", conf=CONF, baseline_sha=None)


class Counting(ScoreCase):
    def test_a_perfect_model_and_person(self):
        self.click_all()
        r = self.run_score(self.boxes(), self.boxes(), lambda q: self.fail("no question expected"))
        self.assertEqual((r["vehicles"], r["predicted"], r["bias"], r["biasInterval"], r["claim"]), (240, 240, 0, [0, 0], 0.01))

    def test_vehicles_the_person_missed_come_back_as_questions(self):
        self.click_all(skip={5})
        r = self.run_score(self.boxes(), self.boxes(), lambda q: "vehicle")
        self.assertEqual((r["vehicles"], r["bias"]), (240, 0))
        self.assertEqual(r["labels"]["missedByBlindPass"], 0.05)
        self.assertAlmostEqual(r["labels"]["biasAgainstBlindClicksOnly"], 240 / 228 - 1, 3)

    def test_misses_and_inventions_are_counted(self):
        self.click_all()
        shed = (600.0, 600.0)
        own = self.boxes(miss={"T001": {1, 2}}, add={"T002": [(self.shift(shed, "T002"))]})
        where = self.shift(shed, "T002")
        r = self.run_score(own, self.boxes(), lambda q: "no" if (q["x"], q["y"]) == where else "vehicle")
        self.assertEqual((r["vehicles"], r["predicted"]), (240, 240 - 4 + 1))
        self.assertEqual((r["missed"], r["spurious"]), (round(4 / 240, 4), round(1 / 240, 4)))
        self.assertEqual(r["perSite"]["T001"]["predicted"], [18, 18])

    def shift(self, p, key):
        r, c = divmod(self.sections[key][0], 3)
        return p[0] + c * 640, p[1] + r * 640

    def test_places_nobody_can_tell_leave_both_sides(self):
        self.click_all()
        r = self.run_score(self.boxes(add={"T002": [self.shift((600, 600), "T002")]}), None, lambda q: "unsure" if q["x"] % 640 == 600 else "vehicle")
        self.assertEqual((r["vehicles"], r["predicted"], r["labels"]["unsure"]), (240, 240, 1))
        self.assertGreater(r["labels"]["biasIfUnsureWereVehicles"], -0.01)

    def test_an_unsure_click_is_not_asked_again(self):
        x, y = self.shift((600, 600), "T001")
        self.click_all()
        self.click("T001", extra=[{"id": "u", "x": x, "y": y, "kind": "unsure"}])
        places = score.build_places(self.boxes(), None, CONF, None)
        self.assertEqual(score.write_questions(places), 0)

    def test_a_second_box_on_the_same_vehicle_is_a_false_count_without_a_question(self):
        self.click_all()
        x, y = spot(self.sections["T001"][0], 3)
        r = self.run_score(self.boxes(add={"T001": [(x + 14, y)]}), None, lambda q: self.fail("no question expected"))
        self.assertEqual((r["predicted"], r["spurious"]), (241, round(1 / 240, 4)))

    def test_only_the_drawn_sections_count(self):
        self.click_all()
        other = next(c for c in range(9) if c not in self.sections["T001"])
        r = self.run_score(self.boxes(add={"T001": [spot(other, 1), spot(other, 9)]}), None, lambda q: "vehicle")
        self.assertEqual(r["predicted"], 240)

    def test_a_vehicle_on_the_line_belongs_to_one_section_for_everybody(self):
        rows = score.site_places([0], [{"x": 636.0, "y": 100.0, "kind": "vehicle"}], score.polygons([box(644, 100)], CONF), [])
        self.assertEqual(rows, [])
        rows = score.site_places([1], [], score.polygons([box(644, 100)], CONF), [])
        self.assertEqual(len(rows), 1)

    def test_weak_boxes_do_not_count(self):
        self.assertEqual(score.polygons([box(1, 1, 0.39), box(1, 1, 0.4)], CONF), score.polygons([box(1, 1, 0.4)], CONF))

    def test_the_questions_do_not_say_who_found_the_place(self):
        self.click_all()
        own = self.boxes(miss={"T001": {1, 2, 3, 4, 5}})
        n = score.write_questions(score.build_places(own, self.boxes(), CONF, CONF))
        data = json.loads((self.tasks / score.QUESTIONS).read_text())
        self.assertEqual(n, 11)  # ten disputed and one control
        self.assertEqual({k for q in data["questions"] for k in q}, {"id", "site", "x", "y"})
        self.assertNotEqual([q["site"] for q in data["questions"]], ["T001"] * 10 + [data["questions"][-1]["site"]])

    def test_open_answers_are_reported_and_controls_change_nothing(self):
        self.click_all()
        score.write_questions(score.build_places(self.boxes(miss={"T001": {1}}), None, CONF, None))
        self.assertEqual(len(score.read_answers()[2]), 3)
        self.answer(lambda q: "vehicle")
        stored, answers, _ = score.read_answers()
        control = stored["controls"][0]
        r = score.result(stored, {**answers, control: "no"}, False)
        self.assertEqual((r["vehicles"], r["labels"]["controlsRight"]), (240, [0, 1]))


class Numbers(unittest.TestCase):
    def test_the_claim_is_the_smallest_limit_that_holds_the_whole_interval(self):
        self.assertEqual(score.claim([-0.009, 0.0099]), 0.01)
        self.assertEqual(score.claim([-0.009, 0.0101]), 0.02)
        self.assertEqual(score.claim([-0.029, 0.001]), 0.03)
        self.assertIsNone(score.claim([-0.051, 0.0]))

    def test_the_interval_holds_the_truth_as_often_as_it_says(self):
        rng = random.Random(1)
        hits = 0
        for _ in range(400):
            t = [rng.randint(2, 40) for _ in range(60)]
            p = [sum(rng.random() < 0.97 for _ in range(n)) for n in t]
            lo, hi = score.bias_of(t, p)["interval"]
            hits += lo <= -0.03 <= hi
        self.assertGreater(hits / 400, 0.91)

    def test_error_per_site_is_recovered_from_two_sections(self):
        rng = random.Random(2)
        rows, errors, vehicles = [], [], 0
        for _ in range(4000):
            own = rng.gauss(0, 0.5)
            e = [rng.gauss(own, 1.6) for _ in range(9)]
            errors.append(abs(sum(e)))
            vehicles += 180
            pick = rng.sample(range(9), 2)
            rows.append({"expected": [20, 20], "predicted": [20 + e[c] for c in pick]})
        self.assertAlmostEqual(score.per_site_error(rows), sum(errors) / vehicles, 2)

    def test_t_quantile(self):
        self.assertAlmostEqual(score.t_quantile(0.975, 59), 2.0010, 3)


if __name__ == "__main__":
    unittest.main()
