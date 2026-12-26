"""Checks of the studio's save, round and job rules (no torch, no network, no real data).

    cd training && .venv/bin/python -m unittest discover -s tests

Every test runs against a throw-away TRAINING_DATA_DIR, set before the training
modules are imported, so nothing under training/data, runs/ or export/ is touched.
"""

from __future__ import annotations

import http.client
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import threading
import time
import unittest
from pathlib import Path
from unittest import mock

SANDBOX = tempfile.mkdtemp(prefix="studio-test-")
os.environ["TRAINING_DATA_DIR"] = str(Path(SANDBOX) / "data")
os.environ["TRAINING_APP_MODELS_DIR"] = str(Path(SANDBOX) / "models")
sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

import common  # noqa: E402
import review  # noqa: E402
import studio  # noqa: E402

DATA = common.DATA


def box(origin: str = "model", decision=None, bucket: str = "check", label_index: int | None = None) -> dict:
    b = {"cls": 0, "corners": [[10, 10], [40, 10], [40, 25], [10, 25]], "origin": origin, "bucket": bucket, "decision": decision}
    if label_index is not None:
        b["labelIndex"] = label_index
    return b


def write_tile(folder: Path, stem: str, boxes: list[dict], done: bool = False) -> None:
    folder.mkdir(parents=True, exist_ok=True)
    (folder / f"{stem}.json").write_text(json.dumps({"image": f"{stem}.jpg", "done": done, "boxes": boxes}))


def raw_label(stem: str, n: int) -> None:
    """X-AnyLabeling JSON with n rotated boxes, ticked as done."""
    common.RAW.mkdir(parents=True, exist_ok=True)
    shapes = [review.shape(0, [[10 + i, 10], [40 + i, 10], [40 + i, 25], [10 + i, 25]]) for i in range(n)]
    (common.RAW / f"{stem}.json").write_text(json.dumps({"checked": True, "shapes": shapes}))
    (common.RAW / f"{stem}.jpg").write_bytes(b"")


class SandboxPaths(unittest.TestCase):
    def test_everything_written_stays_in_the_sandbox(self):
        self.assertTrue(common.SANDBOX)
        for path in (common.RUNS, common.EXPORT, common.DATASET_YAML, studio.STUDIO):
            self.assertTrue(str(path).startswith(str(DATA)), path)
        self.assertEqual(common.APP_DB, Path(SANDBOX).resolve() / "dealership-risk.db")

    def test_release_pin_is_refused_in_a_sandbox(self):
        with self.assertRaises(studio.ApiError) as err:
            studio.pin_release("installed")
        self.assertEqual(err.exception.code, "sandbox_release")


class Saving(unittest.TestCase):
    def setUp(self):
        self.store = review.Store(audit=False)
        self.audit = review.Store(audit=True)

    def test_late_draft_does_not_reopen_a_finished_tile(self):
        # Tester B, B1/B2: a draft (done=False) after "Kachel fertig", or any edit
        # on a finished tile, used to set done=false on disk.
        stem = "BY-osm1__0_0"
        write_tile(review.AUTOLABEL, stem, [box(), box(decision="car")])
        out = self.store.save(stem, review.validate_boxes([box(), box(decision="car")]), True)
        self.assertEqual(out, {"done": True, "questions": 0})
        late = self.store.save(stem, review.validate_boxes([box(), box(decision="car"), box("manual", "car", "manual")]), False)
        self.assertTrue(late["done"])
        tile = json.loads((review.AUTOLABEL / f"{stem}.json").read_text())
        self.assertTrue(tile["done"])
        self.assertEqual([b["decision"] for b in tile["boxes"]], ["no", "car", "car"])
        # the edit reached the labels too: 2 accepted boxes
        raw = json.loads((common.RAW / f"{stem}.json").read_text())
        self.assertEqual(len(raw["shapes"]), 2)

    def test_draft_of_an_open_tile_stays_open(self):
        stem = "BY-osm1__0_1"
        write_tile(review.AUTOLABEL, stem, [box(), box()])
        out = self.store.save(stem, review.validate_boxes([box(decision="car"), box()]), False)
        self.assertEqual(out, {"done": False, "questions": 1})

    def test_audit_finish_keeps_labels_you_did_not_answer(self):
        # Tester B, B5: unanswered "Ist dieses Label richtig?" deleted the label.
        stem = "BE-osm2__1_2"
        raw_label(stem, 3)
        boxes = [box("label", None, label_index=0), box("label", "no", label_index=1), box("label", None, label_index=2), box()]
        write_tile(review.AUTOLABEL_AUDIT, stem, boxes)
        self.audit.save(stem, review.validate_boxes(boxes), True)
        raw = json.loads((common.RAW / f"{stem}.json").read_text())
        self.assertEqual(len(raw["shapes"]), 2)  # only the label answered "no" is gone

    def test_merged_audit_tile_refuses_with_a_code(self):
        stem = "BE-osm2__1_3"
        write_tile(review.AUTOLABEL_AUDIT, stem, [box()], done=True)
        with self.assertRaises(review.TileError) as err:
            self.audit.save(stem, [box()], False)
        self.assertEqual(err.exception.code, "audit_merged")

    def test_box_off_the_tile_has_its_own_code(self):
        far = box()
        far["corners"] = [[2000, -900], [2030, -900], [2030, -880], [2000, -880]]
        with self.assertRaises(review.TileError) as err:
            review.validate_boxes([far])
        self.assertEqual(err.exception.code, "box_outside_tile")


class QuickCheck(unittest.TestCase):
    """Answering the open questions of many tiles at once (studio's "Schnellprüfung")."""

    STEM = "BY-osm7__0_0"

    def setUp(self):
        shutil.rmtree(DATA, ignore_errors=True)

    def answer(self, index: int, decision, stem: str = STEM, corners=None) -> dict:
        return {"stem": stem, "index": index, "corners": corners or box()["corners"], "decision": decision}

    def tile(self, stem: str = STEM, folder: Path | None = None) -> dict:
        return json.loads(((folder or review.AUTOLABEL) / f"{stem}.json").read_text())

    def test_questions_name_their_kind_and_the_boxes_around(self):
        second = {**box(), "proposedBy": "second"}
        unsure = {**box(), "proposedBy": "own", "score": 0.9, "votes": 8, "support": None}
        write_tile(review.AUTOLABEL, self.STEM, [box(bucket="sure"), box(bucket="candidate"), box(), unsure, second, box(decision="no")])
        path = review.AUTOLABEL / f"{self.STEM}.json"
        path.write_text(json.dumps({**self.tile(), "proposers": {"own": "a", "second": "b"}, "buckets": {"sure_score": 0.55, "sure_votes": 7}}))
        out = studio.quick_questions("label")
        self.assertEqual([(q["kind"], q["index"]) for q in out["questions"]], [("second", 4), ("disagree", 3), ("check", 2), ("candidate", 1)])
        self.assertEqual(out["boxes"], {self.STEM: [box()["corners"]]})  # the sure one only

    def test_answers_change_the_decision_only_and_finish_no_tile(self):
        write_tile(review.AUTOLABEL, self.STEM, [box(), box(), box()])
        out = studio.save_answers("label", [self.answer(0, "car"), self.answer(2, "no")])
        self.assertEqual((out["saved"], out["stale"]), (2, 0))
        self.assertEqual(out["tiles"], {self.STEM: {"done": False, "questions": 1}})
        tile = self.tile()
        self.assertEqual([b["decision"] for b in tile["boxes"]], ["car", None, "no"])
        self.assertEqual([b.get("decidedBy") for b in tile["boxes"]], ["human", None, "human"])
        self.assertFalse(tile["done"])
        self.assertFalse((common.RAW / f"{self.STEM}.json").exists())  # nothing reached the labels yet

    def test_questions_can_be_ordered_and_left_out_but_still_asked(self):
        write_tile(review.AUTOLABEL_AUDIT, self.STEM, [{**box(), "order": 2}, {**box(), "order": 1}, {**box(), "skip": "measured 97 %"}])
        raw_label(self.STEM, 1)
        out = studio.quick_questions("audit")
        self.assertEqual(([q["index"] for q in out["questions"]], out["left"]), ([1, 0], 1))
        self.assertEqual(studio.train_questions(), {"open": 2, "answered": 0})
        self.assertEqual([q["index"] for q in studio.quick_questions("audit", skipped=True)["questions"]], [2, 1, 0])
        studio.save_answers("audit", [self.answer(0, "no"), self.answer(1, "no")])
        self.assertEqual(studio.train_questions(), {"open": 0, "answered": 1})
        kept = self.tile(folder=review.AUTOLABEL_AUDIT)["boxes"]
        self.assertEqual((kept[2]["skip"], kept[2]["decision"], kept[0]["order"]), ("measured 97 %", None, 2))
        studio.save_answers("audit", [self.answer(2, "car")])  # asked after all
        self.assertEqual(self.tile(folder=review.AUTOLABEL_AUDIT)["boxes"][2]["decidedBy"], "human")

    def test_an_answer_can_be_taken_back(self):
        write_tile(review.AUTOLABEL, self.STEM, [box()])
        studio.save_answers("label", [self.answer(0, "no")])
        out = studio.save_answers("label", [self.answer(0, None)])
        self.assertEqual(out["tiles"][self.STEM]["questions"], 1)
        self.assertIsNone(self.tile()["boxes"][0]["decision"])

    def test_answer_to_a_box_that_changed_is_not_written(self):
        write_tile(review.AUTOLABEL, self.STEM, [box(), box(decision="car"), box("manual", "car", "manual")])
        elsewhere = [[100, 100], [130, 100], [130, 115], [100, 115]]
        out = studio.save_answers("label", [self.answer(0, "no", corners=elsewhere), self.answer(1, "no"), self.answer(2, "no"), self.answer(9, "no")])
        self.assertEqual((out["saved"], out["stale"]), (0, 4))
        self.assertEqual([b["decision"] for b in self.tile()["boxes"]], [None, "car", "car"])

    def test_malformed_answers_are_refused(self):
        write_tile(review.AUTOLABEL, self.STEM, [box()])
        for bad in (None, [], ["x"], [{**self.answer(0, "car"), "index": True}], [self.answer(0, "maybe")], [{"stem": self.STEM, "index": 0, "corners": box()["corners"]}]):
            with self.assertRaises(studio.ApiError) as err:
                studio.save_answers("label", bad)
            self.assertEqual(err.exception.code, "answers_invalid")
        with self.assertRaises(studio.ApiError) as err:
            studio.save_answers("label", [self.answer(0, "car", stem="../../etc")])
        self.assertEqual(err.exception.code, "tile_unknown")

    def test_test_and_validation_sites_stay_a_tile_by_tile_job(self):
        for split in (common.TEST_SITES, common.VAL_SITES):
            with self.subTest(split=split.name):
                shutil.rmtree(DATA, ignore_errors=True)
                self.check_excluded(split)

    def check_excluded(self, split: Path) -> None:
        write_tile(review.AUTOLABEL, self.STEM, [box()])
        write_tile(review.AUTOLABEL_AUDIT, self.STEM, [])
        raw_label(self.STEM, 1)
        split.write_text("BY-osm7\n")
        out = studio.quick_questions("label")
        self.assertEqual((out["questions"], out["boxes"], out["heldOut"]), ([], {}, 1))
        with self.assertRaises(studio.ApiError) as err:
            studio.save_answers("label", [self.answer(0, "car")])
        self.assertEqual(err.exception.code, "quick_held_out")
        self.assertEqual(studio.finish_answered_audit()["finished"], 0)
        self.assertTrue(studio.label_queue("audit")["sites"][0]["heldOut"])

    def test_answered_audit_tiles_are_finished_together(self):
        answered, empty, waiting = "BY-osm8__0_0", "BY-osm8__0_1", "BY-osm8__0_2"
        for stem in (answered, empty, waiting):
            raw_label(stem, 2)
        write_tile(review.AUTOLABEL_AUDIT, answered, [box(), box("label", label_index=0)])
        write_tile(review.AUTOLABEL_AUDIT, empty, [])
        write_tile(review.AUTOLABEL_AUDIT, waiting, [box(), box()])
        studio.save_answers("audit", [self.answer(0, "car", answered), self.answer(1, "no", answered), self.answer(0, "car", waiting)])
        self.assertEqual(studio.finish_answered_audit()["finished"], 2)
        labels = {s: len(json.loads((common.RAW / f"{s}.json").read_text())["shapes"]) for s in (answered, empty, waiting)}
        self.assertEqual(labels, {answered: 2, empty: 2, waiting: 2})  # one added and one removed; untouched; still open
        self.assertEqual([self.tile(s, review.AUTOLABEL_AUDIT)["done"] for s in (answered, empty, waiting)], [True, True, False])


class ReviewServer(unittest.TestCase):
    """review.py's own page: the same rules as the studio for who may change labels."""

    STEM = "NW-rev__0_0"

    def setUp(self):
        shutil.rmtree(DATA, ignore_errors=True)
        write_tile(review.AUTOLABEL, self.STEM, [box()])
        # The port is part of the handler (allowed hosts), so it is known only after binding.
        self.server = review.HTTPServer(("127.0.0.1", 0), review.BaseHTTPRequestHandler)
        self.port = self.server.server_port
        self.server.RequestHandlerClass = review.make_handler(review.Store(audit=False), self.port, "right-token")
        threading.Thread(target=self.server.serve_forever, daemon=True).start()
        self.addCleanup(self.server.server_close)
        self.addCleanup(self.server.shutdown)

    def request(self, method: str, path: str, body: str | None = None, **headers: str):
        con = http.client.HTTPConnection("127.0.0.1", self.port, timeout=10)
        self.addCleanup(con.close)
        con.request(method, path, body, headers)
        res = con.getresponse()
        return res.status, res.headers, res.read().decode()

    def test_changes_need_the_token_of_this_start(self):
        body = json.dumps({"boxes": [box(decision="car")], "done": False})
        path = f"/api/tile/{self.STEM}"
        for token in ({}, {"X-Review-Token": "wrong"}):
            self.assertEqual(self.request("POST", path, body, **{"Content-Type": "application/json"}, **token)[0], 403)
        self.assertIsNone(json.loads((review.AUTOLABEL / f"{self.STEM}.json").read_text())["boxes"][0]["decision"])
        self.assertEqual(self.request("POST", path, body, **{"Content-Type": "application/json", "X-Review-Token": "right-token"})[0], 200)
        self.assertEqual(json.loads((review.AUTOLABEL / f"{self.STEM}.json").read_text())["boxes"][0]["decision"], "car")

    def test_the_page_cannot_be_framed_and_runs_only_its_own_script(self):
        status, headers, page = self.request("GET", "/")
        self.assertEqual(status, 200)
        self.assertEqual(headers["X-Frame-Options"], "DENY")
        policy = headers["Content-Security-Policy"]
        self.assertIn("frame-ancestors 'none'", policy)
        nonce = re.search(r"script-src 'nonce-([\w-]+)'", policy)[1]
        self.assertEqual(re.findall(r"<script[^>]*>", page, re.IGNORECASE), [f'<script nonce="{nonce}">'])
        self.assertIn('content="right-token"', page)
        self.assertNotIn("__REVIEW_", page)
        self.assertNotIn(nonce, self.request("GET", "/")[1]["Content-Security-Policy"])
        self.assertEqual(self.request("GET", "/api/state")[1]["X-Frame-Options"], "DENY")


class Rounds(unittest.TestCase):
    def test_round_with_too_few_sites_is_refused_before_anything_is_written(self):
        (common.RUNS / "base" / "weights").mkdir(parents=True, exist_ok=True)
        (common.RUNS / "base" / "weights" / "best.pt").write_bytes(b"")
        with self.assertRaises(studio.ApiError) as err:
            studio.start_job("round", {"base": "base", "epochs": 3})
        self.assertEqual(err.exception.code, "too_few_sites")
        self.assertFalse(studio.ROUNDS_FILE.exists())
        self.assertFalse(studio.JOB_FILE.exists())

    def test_suggestion_stage_only_while_tiles_are_open(self):
        # round-01 was marked failed: every site was finished and autolabel.py found nothing to label.
        (common.RUNS / "base" / "weights").mkdir(parents=True, exist_ok=True)
        (common.RUNS / "base" / "weights" / "best.pt").write_bytes(b"")
        stems = [f"BE-osm{i}__0_0" for i in range(studio.MIN_ROUND_SITES)]
        try:
            for stem in stems:
                raw_label(stem, 1)
            keys = [s["key"] for s in studio.build_round({"base": "base", "epochs": 3})["stages"]]
            self.assertNotIn("suggest_open", keys)
            (common.RAW / "BE-open__0_0.jpg").write_bytes(b"")
            (common.RAW / "BE-open__0_0.json").write_text(json.dumps({"checked": False, "shapes": []}))
            keys = [s["key"] for s in studio.build_round({"base": "base", "epochs": 3})["stages"]]
            self.assertEqual(keys[-1], "suggest_open")
        finally:
            for stem in [*stems, "BE-open__0_0"]:
                (common.RAW / f"{stem}.jpg").unlink(missing_ok=True)
                (common.RAW / f"{stem}.json").unlink(missing_ok=True)

    def test_only_measuring_and_exporting_may_fail_without_ending_the_round(self):
        (common.RUNS / "base" / "weights").mkdir(parents=True, exist_ok=True)
        (common.RUNS / "base" / "weights" / "best.pt").write_bytes(b"")
        with mock.patch.object(studio, "finished_sites", return_value={f"BE-osm{i}" for i in range(studio.MIN_ROUND_SITES)}):
            stages = studio.build_round({"base": "base", "epochs": 3})["stages"]
        must = [s["key"] for s in stages if not s.get("optional")]
        self.assertEqual([k for k in must if k != "suggest_open"], ["dataset", "finetune"])
        # A deliberate "Messen" still fails loudly.
        self.assertFalse(any(s.get("optional") for s in studio.build_job("measure", {"weights": "base"})["stages"]))

    def run_stages(self, stages: list[dict]) -> tuple[dict, str]:
        """Runs a job with these stages through the real driver process."""
        studio.JOBS.mkdir(parents=True, exist_ok=True)
        log = studio.JOBS / "driver-test.log"
        log.unlink(missing_ok=True)
        studio.write_json(studio.JOB_FILE, {"id": "d1", "step": "round", "status": "running", "pid": None, "started": studio.now(), "logFile": str(log), "stage": 0, "stages": stages})
        studio.write_json(studio.ROUNDS_FILE, [{"run": "round-01", "jobId": "d1", "state": "running"}])
        subprocess.run([sys.executable, str(studio.ROOT / "studio.py"), "--run-job"], check=True, timeout=60)
        entry = json.loads(studio.ROUNDS_FILE.read_text())[0]
        studio.JOB_FILE.unlink()
        studio.ROUNDS_FILE.unlink()
        return entry, log.read_text()

    def test_round_goes_on_after_a_failed_measurement(self):
        def step(key: str, code: str, **more) -> dict:
            return studio.stage(key, [sys.executable, "-c", code], **more)

        entry, log = self.run_stages(
            [
                step("finetune", "print('trained')"),
                studio.optional(step("export", "raise SystemExit('no disk')")),
                studio.optional(step("measure_app", "print('measured the old export')", needs="export")),
                step("suggest_open", "print('suggested')"),
            ]
        )
        self.assertEqual((entry["state"], entry["failedStages"]), ("done", ["export", "measure_app"]))
        self.assertIn("suggested", log)
        self.assertNotIn("\nmeasured the old export", log)

    def test_round_still_stops_when_training_fails(self):
        entry, log = self.run_stages([studio.stage("finetune", [sys.executable, "-c", "raise SystemExit(2)"]), studio.stage("suggest_open", [sys.executable, "-c", "print('suggested')"])])
        self.assertEqual((entry["state"], entry["failedStageKey"]), ("failed", "finetune"))
        self.assertNotIn("\nsuggested", log)

    def test_outcome_is_recorded_in_the_round(self):
        studio.write_json(studio.ROUNDS_FILE, [{"run": "round-01", "jobId": "j1", "state": "running"}])
        studio.record_round_outcome({"id": "j1", "step": "round", "status": "failed", "stage": 1, "stages": [{"key": "dataset", "name": "Datensatz bauen"}, {"key": "finetune", "name": "Feintuning"}]})
        entry = json.loads(studio.ROUNDS_FILE.read_text())[0]
        self.assertEqual((entry["state"], entry["failedStage"], entry["failedStageKey"]), ("failed", "Feintuning", "finetune"))
        studio.ROUNDS_FILE.unlink()


class Jobs(unittest.TestCase):
    def tearDown(self):
        studio.JOB_FILE.unlink(missing_ok=True)

    def test_zombie_driver_counts_as_dead(self):
        # Tester C, B3: a dead, unreaped driver kept the job "running" forever.
        proc = subprocess.Popen([sys.executable, "-c", "pass"])
        time.sleep(0.5)  # exited, not reaped: a zombie
        self.assertFalse(studio.pid_alive(proc.pid))
        proc.wait()

    def test_second_start_gets_409_while_one_runs(self):
        studio.write_json(studio.JOB_FILE, {"id": "x", "status": "running", "pid": os.getpid(), "started": studio.now(), "logFile": str(studio.JOBS / "x.log")})
        with self.assertRaises(studio.ApiError) as err:
            studio.start_job("claude-sheets", {})
        self.assertEqual((err.exception.code, err.exception.status), ("job_running", 409))

    def test_parallel_job_file_writes_never_collide(self):
        # Tester C, B4: writers shared one job.json.tmp and crashed on replace().
        errors: list[BaseException] = []

        def write(i: int) -> None:
            try:
                for k in range(30):
                    studio.write_json(studio.JOB_FILE, {"i": i, "k": k})
            except BaseException as e:  # noqa: BLE001
                errors.append(e)

        threads = [threading.Thread(target=write, args=(i,)) for i in range(6)]
        for t in threads:
            t.start()
        for t in threads:
            t.join()
        self.assertEqual(errors, [])
        self.assertIn("i", json.loads(studio.JOB_FILE.read_text()))

    def test_failed_job_reports_its_last_message(self):
        job = {"status": "failed", "stage": 0, "stages": [{"key": "dataset", "name": "Datensatz bauen"}], "log": ["▶ Datensatz bauen", "$ python make_dataset.py", "only 0 sites fully ticked", "[exit 1]"]}
        self.assertEqual(studio.job_error(job), {"code": "stage_failed", "stage": "Datensatz bauen", "stageKey": "dataset", "message": "only 0 sites fully ticked"})

    def test_stages_and_titles_carry_stable_keys(self):
        job = studio.build_job("claude-sheets", {})
        self.assertEqual((job["titleKey"], job["titleParams"], job["title"]), ("claude_sheets", {}, "Claude-Bögen erzeugen"))
        self.assertEqual([(s["key"], s["name"]) for s in job["stages"]], [("claude_sheets", "Bögen erzeugen")])
        for key, name in studio.STAGES.items():
            self.assertTrue(name and key.isidentifier())
        for key, text in studio.TITLES.items():
            self.assertTrue(text and key.isidentifier())


def tearDownModule():
    shutil.rmtree(SANDBOX, ignore_errors=True)


if __name__ == "__main__":
    unittest.main()
