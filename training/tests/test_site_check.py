"""Checks of the validation check: passes, control, questions, applying (no torch, no real data).

    cd training && .venv/bin/python -m unittest discover -s tests

Imports test_studio first, which points TRAINING_DATA_DIR at a throw-away sandbox.
"""

from __future__ import annotations

import http.client
import importlib.util
import json
import random
import re
import shutil
import sys
import threading
import unittest
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parent))
import test_studio  # noqa: E402,F401  (sets the one sandbox env before any training module loads)
import common  # noqa: E402
import review  # noqa: E402
import site_check as sc  # noqa: E402
import studio  # noqa: E402

SITES = [f"BY-osm{i}" for i in range(10)]
TEST_SITE = "BY-osm99"
SITE = SITES[0]
ALL = list(range(9))


def car(x: float, y: float, w: float = 46, h: float = 20) -> list[list[float]]:
    """A box around (x, y), lying along x."""
    return [[x - w / 2, y - h / 2], [x + w / 2, y - h / 2], [x + w / 2, y + h / 2], [x - w / 2, y + h / 2]]


def write_site(site: str, labels: dict[str, list] | None = None) -> None:
    """Nine finished tiles; `labels`: tile "r_c" -> boxes in tile pixels."""
    common.RAW.mkdir(parents=True, exist_ok=True)
    for r in range(3):
        for c in range(3):
            shapes = [review.shape(0, b) for b in (labels or {}).get(f"{r}_{c}", [])]
            (common.RAW / f"{site}__{r}_{c}.json").write_text(json.dumps({"checked": True, "shapes": shapes}))
            (common.RAW / f"{site}__{r}_{c}.jpg").write_bytes(b"jpg")


def propose(site: str, boxes: list[tuple], models=(("own", 8), ("second", 1))) -> None:
    """Model boxes: (corners in site pixels, model, score)."""
    sc.PROPOSALS.mkdir(parents=True, exist_ok=True)
    data = {"models": [{"name": n, "passes": p} for n, p in models], "boxes": [{"corners": b, "model": m, "score": s} for b, m, s in boxes]}
    (sc.PROPOSALS / f"{site}.json").write_text(json.dumps(data))


def point(x: float, y: float, kind: str = "vehicle", pid: str | None = None) -> dict:
    return {"id": pid or f"p{round(x)}-{round(y)}", "x": x, "y": y, "kind": kind}


def body(points=(), sections=ALL, done: bool = True) -> dict:
    return {"points": list(points), "sections": list(sections), "done": done}


def shapes(site: str, tile: str) -> list[dict]:
    return json.loads((common.RAW / f"{site}__{tile}.json").read_text())["shapes"]


class CheckCase(unittest.TestCase):
    def setUp(self):
        shutil.rmtree(common.DATA, ignore_errors=True)
        sc._base.cache_clear()
        sc._finished.cache_clear()
        for s in [*SITES, TEST_SITE]:
            write_site(s, {"0_0": [car(100, 100)]})
        # A test site that slipped into the validation list still is a test site.
        common.VAL_SITES.write_text("\n".join([*SITES, TEST_SITE]))
        common.TEST_SITES.write_text(TEST_SITE)
        self.plan = sc.draw(random.Random(1))
        self.control = self.plan["control"]
        self.other = self.plan["search"][0]
        sc.approve_rules()

    def refused(self, code: str, call, *args) -> None:
        with self.assertRaises(review.TileError) as err:
            call(*args)
        self.assertEqual(err.exception.code, code)

    def finish(self, gaps_found: int, gaps: int) -> None:
        """All control sites: the control clicks the label and `gaps` places without one in
        total, the search finds `gaps_found` of them."""
        for i, s in enumerate(self.control):
            mine = [point(300, 100 + 50 * k) for k in range(gaps)] if i == 0 else []
            sc.save_pass(s, "blind", body([point(101, 100), *mine]))
            sc.save_pass(s, "search", body(mine[:gaps_found]))

    def kinds(self, site: str) -> dict[str, list[dict]]:
        out: dict[str, list[dict]] = {}
        for q in sc.site_questions(site, sc.load(site)):
            out.setdefault(q["kind"], []).append(q)
        return out


class Draw(CheckCase):
    def test_six_control_sites_none_of_them_a_test_site(self):
        self.assertEqual(len(set(self.control)), sc.CONTROL_SITES)
        self.assertEqual(sorted(self.plan["search"]), SITES)
        self.assertNotIn(TEST_SITE, sc.check_sites())
        self.refused("check_site_unknown", sc.view, TEST_SITE, "search")

    def test_a_second_draw_is_refused(self):
        with self.assertRaises(SystemExit):
            sc.draw()

    def test_an_unfinished_site_is_left_out(self):
        (common.RAW / f"{SITE}__1_1.json").write_text(json.dumps({"checked": False, "shapes": []}))
        self.assertNotIn(SITE, sc.check_sites())

    def test_nothing_opens_before_the_rules_are_approved(self):
        sc.write_json_atomic(sc.PLAN, {**self.plan, "rulesApproved": None})
        self.refused("check_rules_open", sc.view, self.other, "search")
        self.refused("check_rules_open", sc.questions)
        self.assertFalse(sc.overview()["rulesApproved"])

    def test_without_a_draw_the_page_says_so(self):
        sc.PLAN.unlink()
        self.assertEqual(sc.overview(), {"ready": False, "sites": len(SITES)})


class Passes(CheckCase):
    def test_the_control_shows_nothing_of_the_labels(self):
        site = self.control[0]
        propose(site, [(car(300, 300), "own", 0.9)])
        out = sc.view(site, "blind")
        self.assertEqual(set(out), {"site", "pass", "tiles", "points", "sections", "done", "readOnly"})
        self.refused("check_blind_first", sc.view, site, "search")
        self.refused("check_blind_first", sc.save_pass, site, "search", body())

    def test_the_search_masks_every_label_box(self):
        out = sc.view(self.other, "search")
        self.assertEqual([[list(p) for p in m] for m in out["masks"]], [car(100, 100)])

    def test_the_control_is_closed_once_the_search_has_started(self):
        site = self.control[0]
        sc.save_pass(site, "blind", body())
        sc.save_pass(site, "search", body([], [0], False))
        self.assertTrue(sc.view(site, "blind")["readOnly"])
        self.refused("check_blind_closed", sc.save_pass, site, "blind", body([point(5, 5)]))

    def test_points_are_stamped_here_and_keep_their_stamp(self):
        forged = {**point(300, 300, pid="a"), "by": "model", "at": "1999", "how": "x"}
        with mock.patch.object(sc, "now", return_value="T1"):
            sc.save_pass(self.other, "search", body([forged], [0], False))
        with mock.patch.object(sc, "now", return_value="T2"):
            sc.save_pass(self.other, "search", body([forged, point(400, 300, pid="b")], [0], False))
        stored = sc.load(self.other)["passes"]["search"]["points"]
        self.assertEqual([(p["by"], p["how"], p["at"]) for p in stored], [("human", "search", "T1"), ("human", "search", "T2")])

    def test_a_pass_ends_only_when_all_nine_sections_were_seen(self):
        self.refused("check_sections_open", sc.save_pass, self.other, "search", body([], range(8)))
        sc.save_pass(self.other, "search", body())
        self.assertTrue(sc.view(self.other, "search")["done"])

    def test_bad_input_is_refused(self):
        a = point(1, 1)
        for bad in (
            {"points": "x", "sections": []},
            body([], [9]),
            body([], [True]),
            body([a, a]),
            body([{**a, "kind": "car"}]),
            body([{**a, "id": "../x"}]),
            body([{**a, "x": 1921}]),
            body([{**a, "x": float("nan")}]),
            body([{**a, "x": True}]),
        ):
            with self.subTest(bad=bad):
                self.refused("check_invalid", sc.save_pass, self.other, "search", bad)
        self.refused("check_site_unknown", sc.save_pass, "../raw/x", "search", body())


class Control(CheckCase):
    def state(self) -> dict:
        return sc.control_result(sc.plan())

    def test_open_until_both_passes_are_done(self):
        sc.save_pass(self.control[0], "blind", body())
        self.assertEqual(self.state(), {"state": "open"})

    def test_a_search_that_finds_enough_passes(self):
        self.finish(7, 10)
        out = self.state()
        self.assertEqual((out["state"], out["gaps"], out["found"], out["share"]), ("enough", 10, 7, 0.7))
        self.assertEqual((out["clicked"], out["labels"], out["seen"]), (16, 6, 6))

    def test_no_gap_at_all_passes(self):
        self.finish(0, 0)
        self.assertEqual((self.state()["state"], self.state()["share"]), ("enough", None))

    def test_a_weak_search_is_confirmed_first_then_all_sites_are_clicked_blind(self):
        self.finish(3, 10)
        self.assertEqual(self.state()["state"], "confirm")
        site = self.control[0]
        waiting = self.kinds(site)["blind"]
        self.assertEqual(len(waiting), 7)
        for q in waiting:
            sc.save_answer(site, q["id"], "vehicle")
        self.assertEqual((self.state()["state"], self.state()["share"]), ("blindAll", 0.3))
        rows = {r["site"]: r["needs"] for r in sc.overview()["sites"]}
        self.assertEqual({tuple(n) for n in rows.values()}, {("blind",)})
        self.assertNotIn("masks", sc.view(self.other, "blind"))

    def test_a_search_without_a_single_find_is_confirmed_first_too(self):
        self.finish(0, 2)
        self.assertEqual(self.state()["state"], "confirm")
        for q in self.kinds(self.control[0])["blind"]:
            sc.save_answer(self.control[0], q["id"], "no")
        self.assertEqual(self.state()["state"], "enough")

    def test_control_clicks_that_are_no_vehicles_do_not_count_against_the_search(self):
        self.finish(3, 10)
        site = self.control[0]
        for q in self.kinds(site)["blind"][:6]:
            sc.save_answer(site, q["id"], "no")
        self.assertEqual((self.state()["state"], self.state()["gaps"], self.state()["share"]), ("enough", 4, 0.75))


class Questions(CheckCase):
    def setUp(self):
        super().setUp()
        self.site = self.other

    def labels(self, tiles: dict[str, list]) -> None:
        write_site(self.site, tiles)

    def test_questions_open_after_the_search(self):
        propose(self.site, [(car(100, 100), "own", 0.9), (car(300, 300), "own", 0.9)])
        self.assertEqual(sc.questions()["questions"], [])
        self.refused("check_pass_open", sc.save_answer, self.site, "m300-300", "vehicle")
        sc.save_pass(self.site, "search", body())
        self.assertEqual([q["id"] for q in sc.questions()["questions"]], ["m300-300"])

    def test_weak_boxes_are_asked_from_their_own_threshold(self):
        propose(self.site, [(car(100, 100), "own", 0.9), (car(300, 100), "own", 0.15), (car(300, 200), "own", 0.14), (car(300, 300), "second", 0.24), (car(300, 400), "second", 0.25)])
        self.assertEqual([q["id"] for q in self.kinds(self.site)["missing"]], ["m300-400", "m300-100"])  # strongest first

    def test_a_spot_clicked_in_the_search_is_not_asked_again(self):
        propose(self.site, [(car(100, 100), "own", 0.9), (car(300, 100), "own", 0.5), (car(300, 200), "own", 0.5)])
        sc.save_pass(self.site, "search", body([point(302, 101), point(300, 200, "unsure")]))
        self.assertEqual(self.kinds(self.site), {})

    def test_doubtful_labels(self):
        self.labels({"0_0": [car(100, 100), car(300, 100), car(302, 101, 40, 16), car(500, 500)]})
        propose(self.site, [(car(100, 100), "own", 0.9), (car(300, 100), "own", 0.9)])
        kinds = self.kinds(self.site)
        self.assertEqual({k: [q["id"] for q in v] for k, v in kinds.items()}, {"duplicate": ["v302-101"], "label": ["v500-500"]})
        self.assertIn("other", kinds["duplicate"][0])

    def test_without_model_boxes_no_label_is_doubted(self):
        self.assertEqual(self.kinds(self.site), {})

    def test_two_labels_a_model_sees_as_one_vehicle_across_a_seam(self):
        # Two parts that do not overlap along the seam: the seam rule counts two vehicles.
        self.labels({"0_0": [car(620, 100, 40, 14)], "0_1": [car(18, 116, 36, 14)]})
        propose(self.site, [(car(639, 108, 80, 34), "own", 0.9)])
        self.assertEqual([q["kind"] for q in sc.base(self.site)["doubts"]], ["seam"])

    def test_disputed_places_come_from_the_extra_list(self):
        sc.write_json_atomic(sc.EXTRA, [{"tile": f"{self.site}__1_0", "corners": car(300, 20)}, {"tile": f"{self.site}__0_0", "corners": car(100, 100)}])
        propose(self.site, [(car(100, 100), "own", 0.9), (car(301, 660), "own", 0.4)])
        # One place, not also "missing"; the one with a label by now is settled.
        kinds = self.kinds(self.site)
        self.assertEqual([(k, len(v)) for k, v in kinds.items()], [("disputed", 1)])
        self.assertEqual(kinds["disputed"][0]["models"], {"own": 0.4})

    def test_a_label_the_control_did_not_click_is_asked(self):
        site = self.control[0]
        propose(site, [(car(100, 100), "own", 0.9)])
        sc.save_pass(site, "blind", body())
        self.assertEqual([q["id"] for q in self.kinds(site)["unseen"]], ["v100-100"])

    def test_answers_are_stored_taken_back_and_checked(self):
        propose(self.site, [(car(100, 100), "own", 0.9), (car(300, 300), "own", 0.9)])
        sc.save_pass(self.site, "search", body())
        sc.save_answer(self.site, "m300-300", "unsure")
        kept = sc.load(self.site)["answers"]["m300-300"]
        self.assertEqual((kept["answer"], kept["by"], kept["how"], kept["kind"]), ("unsure", "human", "question", "missing"))
        self.assertEqual(sc.overview()["questions"], {"total": 1, "open": 0})
        sc.save_answer(self.site, "m300-300", None)
        self.assertEqual(sc.overview()["questions"], {"total": 1, "open": 1})
        self.refused("check_question_gone", sc.save_answer, self.site, "m1-1", "no")
        self.refused("check_invalid", sc.save_answer, self.site, "m300-300", "maybe")
        self.refused("check_invalid", sc.save_answer, None, "m300-300", "no")


class Geometry(unittest.TestCase):
    def test_a_click_goes_to_the_box_it_lies_in(self):
        row = [car(100, 100), car(100, 121)]
        self.assertEqual(sc.match_points([(100, 109), (100, 112)], row), [0, 1])
        self.assertEqual(sc.match_points([(100, 100), (100, 101), (100, 160)], row), [0, 1, -1])

    def test_parts_of_one_vehicle_are_joined_neighbours_in_a_slanted_row_are_not(self):
        one = [(car(625, 100, 30, 20), (0, 0)), (car(650, 100, 20, 20), (0, 1))]
        self.assertEqual(sc.seam_groups(one), [[0, 1]])
        two = [(car(625, 100, 30, 20), (0, 0)), (car(650, 118, 20, 20), (0, 1))]
        self.assertEqual(sc.seam_groups(two), [[0], [1]])
        self.assertEqual(sc.seam_groups([one[0], (car(700, 100), (0, 1))]), [[0], [1]])

    def test_a_vehicle_across_tiles_becomes_parts_that_count_once(self):
        for x, y, parts in ((300, 300, 1), (640, 300, 2), (300, 640, 2), (640, 640, 4), (662, 300, 1)):
            with self.subTest(x=x, y=y):
                out = sc.tile_parts([tuple(p) for p in car(x, y)])
                self.assertEqual(len(out), parts)
                back = [(sc.shift(b, c * 640, r * 640), (r, c)) for r, c, b in out]
                self.assertEqual(len(sc.seam_groups(back)), 1)
                self.assertTrue(all(-1 <= v <= 641 for _, _, b in out for p in b for v in p))


class Apply(CheckCase):
    """Runs on a small set: every site finished, one with something to change."""

    def setUp(self):
        super().setUp()
        self.site = self.other
        write_site(self.site, {"0_0": [car(100, 100), car(300, 100), car(302, 101, 40, 16), car(500, 500), car(500, 400)]})
        propose(self.site, [(car(100, 100), "own", 0.9), (car(300, 100), "own", 0.9), (car(640, 300), "own", 0.5), (car(900, 900), "own", 0.3), (car(1200, 900), "own", 0.3)])
        for s in SITES:
            if s != self.site:
                propose(s, [(car(100, 100), "own", 0.9)])
        self.finish(0, 0)
        for s in SITES:
            if s not in self.control:
                sc.save_pass(s, "search", body([point(1500, 1500), point(1700, 1500, "unsure")] if s == self.site else []))
        self.take = self.enterContext(mock.patch("snapshot.take", return_value="0" * 40))
        self.enterContext(mock.patch("snapshot.take_or_warn"))
        self.enterContext(mock.patch("builtins.print"))

    def answer_all(self) -> None:
        for q, a in {"m640-300": "vehicle", "m900-900": "no", "m1200-900": "unsure", "v302-101": "no", "v500-500": "no", "v500-400": "unsure"}.items():
            sc.save_answer(self.site, q, a)

    def test_refuses_while_a_question_is_open(self):
        with self.assertRaisesRegex(SystemExit, r"6 questions"):
            sc.apply(write=True)
        self.take.assert_not_called()

    def test_preview_changes_nothing(self):
        self.answer_all()
        before = {p.name: p.read_bytes() for p in common.DATA.rglob("*.json")}
        out = sc.apply(write=False)
        self.assertEqual((out["added"], out["removed"], out["unsure"]), (2, 2, 3))
        self.assertEqual({p.name: p.read_bytes() for p in common.DATA.rglob("*.json")}, before)
        self.take.assert_not_called()

    def test_the_answers_reach_the_labels(self):
        self.answer_all()
        out = sc.apply(write=True)
        self.take.assert_called_once()
        self.assertEqual((out["before"], out["after"]), (5 + 9, 5 + 9))
        # Two parts at the seam, the click in the middle tile, two labels gone, "cannot tell" stays.
        self.assertEqual([len(shapes(self.site, t)) for t in ("0_0", "0_1", "2_2")], [4, 1, 1])
        self.assertEqual([s["difficult"] for s in shapes(self.site, "0_0")], [False, False, True, False])
        added = shapes(self.site, "2_2")[0]["attributes"]
        self.assertEqual((added["by"], added["origin"], added["how"], added["box"]), ("human", "site-check", "search", "estimated"))
        self.assertEqual(shapes(self.site, "0_1")[0]["attributes"]["box"], "model:own")
        self.assertEqual(len(sc.load(self.site)["ignore"]), 3)
        self.assertTrue(json.loads((common.RAW / f"{self.site}__0_0.json").read_text())["checked"])
        common.corrected_labels(common.RAW / f"{self.site}__0_0.jpg")  # still what every script reads

    def test_an_applied_site_is_closed_and_not_applied_twice(self):
        self.answer_all()
        sc.apply(write=True)
        self.refused("check_applied", sc.save_pass, self.site, "search", body())
        self.refused("check_applied", sc.save_answer, self.site, "m900-900", "vehicle")
        self.assertEqual(sc.apply(write=True)["sites"], 0)

    def test_the_control_result_outlives_the_corrected_labels(self):
        for site in self.control[:1]:  # one gap, found by the search as well
            data = sc.load(site)
            for name in sc.PASSES:
                data["passes"][name]["points"].append({**point(800, 800), "by": "human", "at": "T", "how": name})
            sc.write_json_atomic(sc.site_file(site), data)
        self.answer_all()
        before = sc.control_result(sc.plan())
        self.assertEqual((before["gaps"], before["found"]), (1, 1))
        sc.apply(write=True)
        self.assertEqual(sc.overview()["control"], before)
        self.assertEqual(sc.overview()["questions"]["open"], 0)

    def test_nothing_is_applied_before_the_control_is_decided(self):
        data = sc.load(self.control[0])
        data["passes"]["search"]["done"] = None
        sc.write_json_atomic(sc.site_file(self.control[0]), data)
        with self.assertRaisesRegex(SystemExit, "control is not decided"):
            sc.apply(write=True, partial=True)

    def test_partial_applies_only_complete_sites(self):
        self.assertEqual(sc.apply(write=True, partial=True)["sites"], len(SITES) - 1)
        self.assertFalse(sc.load(self.site).get("applied"))

    def test_blind_clicks_become_labels_when_all_sites_are_clicked_blind(self):
        site = self.control[0]
        data = sc.load(site)
        data["passes"]["search"] = {"points": [], "sections": [], "done": None}
        data["passes"]["blind"]["points"].append({**point(800, 800), "by": "human", "at": "T", "how": "blind"})
        todo = sc.changes(site, data)
        self.assertEqual([(a["how"], a["box"]) for a in todo["add"]], [("blind", "estimated")])


class Server(CheckCase):
    def setUp(self):
        super().setUp()
        self.server = ThreadingHTTPServer(("127.0.0.1", 0), BaseHTTPRequestHandler)
        self.port = self.server.server_address[1]
        self.server.RequestHandlerClass = studio.make_handler(self.port, "tok")
        threading.Thread(target=self.server.serve_forever, daemon=True).start()
        self.addCleanup(self.server.server_close)
        self.addCleanup(self.server.shutdown)

    def call(self, method: str, path: str, data=None, token: str = "tok"):
        con = http.client.HTTPConnection("127.0.0.1", self.port, timeout=10)
        self.addCleanup(con.close)
        headers = {"Content-Type": "application/json", "X-Studio-Token": token}
        con.request(method, path, json.dumps(data) if data is not None else None, headers)
        res = con.getresponse()
        raw = res.read()
        return res.status, json.loads(raw) if res.getheader("Content-Type", "").startswith("application/json") else raw

    def test_the_whole_way(self):
        site = self.other
        propose(site, [(car(100, 100), "own", 0.9), (car(300, 300), "own", 0.9)])
        self.assertEqual(self.call("POST", "/api/check/rules", {}), (200, {"ok": True}))
        self.assertTrue(self.call("GET", "/api/check")[1]["ready"])
        self.assertIn("masks", self.call("GET", f"/api/check/site/{site}?pass=search")[1])
        self.assertEqual(self.call("GET", f"/api/label/img/{site}__0_0")[1], b"jpg")
        self.assertEqual(self.call("POST", f"/api/check/site/{site}?pass=search", body())[1]["done"], True)
        self.assertEqual(len(self.call("GET", "/api/check/questions")[1]["questions"]), 1)
        self.assertEqual(self.call("POST", "/api/check/answer", {"site": site, "id": "m300-300", "answer": "no"}), (200, {"ok": True}))
        self.assertEqual(len(shapes(site, "0_0")), 1)  # answers never touch a label

    def test_refusals_carry_a_code(self):
        self.assertEqual(self.call("GET", f"/api/check/site/{self.control[0]}?pass=search")[1]["code"], "check_blind_first")
        self.assertEqual(self.call("GET", f"/api/check/site/{TEST_SITE}?pass=search")[1]["code"], "check_site_unknown")
        self.assertEqual(self.call("GET", f"/api/label/img/{TEST_SITE}__0_0")[0], 404)
        self.assertEqual(self.call("POST", "/api/check/other", {})[0], 404)
        self.assertEqual(self.call("POST", "/api/check/rules", {}, token="wrong")[0], 403)

    def test_every_refusal_of_the_check_has_a_text(self):
        source = Path(sc.__file__).read_text(encoding="utf-8")
        codes = set(re.findall(r'"(check_[a-z_]+)"', source))
        self.assertTrue(codes)
        self.assertLessEqual(codes, set(studio.MESSAGES))


@unittest.skipUnless(all(importlib.util.find_spec(m) for m in ("torch", "ultralytics", "cv2")), "torch/ultralytics missing")
class Proposals(unittest.TestCase):
    def test_every_point_belongs_to_exactly_one_window(self):
        import site_proposals as sp

        for x in (0, 159, 480, 640, 799.9, 800, 1440, 1919.9):
            for y in (0, 480, 1000, 1919.9):
                self.assertEqual(sum(sp.in_core(x, y, *w) for w in sp.windows()), 1, (x, y))

    def test_window_boxes_move_to_site_pixels(self):
        import site_proposals as sp

        keep = {"corners": car(320, 320), "score": 0.5}
        out = sp.on_site([keep, {**keep, "score": 0.01}, {**keep, "corners": car(10, 320)}], 320, 640)
        self.assertEqual([b["corners"] for b in out], [car(640, 960)])


if __name__ == "__main__":
    unittest.main()
