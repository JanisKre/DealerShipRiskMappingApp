"""Checks of the one-command round: order, resuming, power, disk and the comparison (no training).

    cd training && .venv/bin/python -m unittest discover -s tests
"""

from __future__ import annotations

import contextlib
import io
import json
import os
import re
import shutil
import signal
import subprocess
import sys
import time
import unittest
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parent))
import test_studio  # noqa: E402,F401  (sets the one sandbox env before any training module loads)
import common  # noqa: E402
import experiment  # noqa: E402
import next_round as nr  # noqa: E402
import passport  # noqa: E402

SITES = [f"S{n}" for n in range(12)]


def write_eval(run: str, error: int, dataset: str = "d" * 64) -> None:
    """A benchmark report: every site has 100 vehicles; at 0.4 the run is `error` off, at 0.55 five more."""
    per_site = {s: {"expected": 100, "predicted": {"0.4": 100 - error, "0.55": 95 - error}} for s in SITES}
    common.write_json_atomic(experiment.eval_path(run), {"split": "val", "datasetSha256": dataset, "thresholds": [{"conf": 0.4}, {"conf": 0.55}], "mosaic": {"perSite": per_site}})


class NextRound(unittest.TestCase):
    def setUp(self):
        shutil.rmtree(common.DATA, ignore_errors=True)
        self.addCleanup(shutil.rmtree, common.DATA, True)
        common.DATA.mkdir(parents=True)
        self.calls: list[tuple] = []
        for name, value in {"on_mains": lambda: True, "free_gb": lambda: 100.0, "find_base_weights": lambda name: Path(name), "say": lambda text: None}.items():
            patch = mock.patch.object(nr, name, value)
            patch.start()
            self.addCleanup(patch.stop)

    def round(self, **kwargs) -> nr.Round:
        r = nr.Round("t", kwargs.pop("rehearse", False), (0, 1), **kwargs)
        r.state["steps"] = {"plan": {"experiment": "E-001", "finished": "x"}}
        return r

    def weights(self, run: str, epochs: int, wanted: int = 3) -> None:
        folder = common.RUNS / run / "weights"
        folder.mkdir(parents=True, exist_ok=True)
        for name in ("best.pt", "last.pt"):
            (folder / name).write_bytes(b"w")
        (common.RUNS / run / "results.csv").write_text("epoch,time\n" + "".join(f"{n},1\n" for n in range(1, epochs + 1)))
        passport.write(run, {"run": run, "status": "started", "train": {"epochs": wanted}})

    def test_missing_answers_stop_before_anything_else(self):
        r = nr.Round("t", False)
        with mock.patch.object(nr.Round, "call", lambda self, step, *a, **k: nr.ANSWERS_MISSING), self.assertRaises(nr.Stop):
            r.go()
        self.assertEqual(nr.Round("t", False).state["steps"], {})

    def test_an_interrupted_training_goes_on(self):
        r, run = self.round(), "cand-t-s0"

        def call(step, script, *args, training=False):
            self.calls.append(args)
            self.assertTrue(training)
            self.weights(run, len(self.calls))
            if len(self.calls) == 1:
                return None  # the charger went away
            passport.finish(run)
            return 0

        r.call = call
        r.train(0)
        self.assertIn(nr.RECIPE, self.calls[0])
        self.assertEqual(self.calls[1], ("--name", run, "--resume"))
        self.assertTrue(r.done("seed-0"))

    def test_the_last_epochs_without_mosaic_are_never_skipped(self):
        found = re.search(r'"' + nr.RECIPE + r'": \{\*\*STEADY, "epochs": 120\}', (common.ROOT / "train.py").read_text())
        steady = re.search(r'^STEADY = .*"patience": 0,', (common.ROOT / "train.py").read_text(), re.M)
        self.assertTrue(found and steady)  # read as text: train.py needs torch

    def test_a_training_that_died_after_its_last_epoch_is_complete(self):
        r, run = self.round(), "cand-t-s0"

        def call(step, script, *args, training=False):
            self.weights(run, 3)
            return 1

        r.call = call
        r.train(0)
        self.assertEqual(passport.load(run)["completedBy"], "next_round.py")

    def test_a_training_that_keeps_failing_stops_the_round(self):
        r = self.round()
        r.call = lambda *a, **k: self.calls.append(a) or 1
        with self.assertRaises(nr.Stop):
            r.train(0)
        self.assertEqual(len(self.calls), nr.MAX_CRASHES)
        self.assertFalse(r.done("seed-0"))

    def test_low_disk_stops_a_running_script(self):
        script = common.DATA / "sleeper.py"
        script.write_text("import time\ntime.sleep(60)\n")
        free = iter([100.0, 5.0, 5.0])
        r = self.round()
        with mock.patch.object(nr, "ROOT", common.DATA), mock.patch.object(nr, "free_gb", lambda: next(free)), mock.patch.object(nr, "CHECK_EVERY_S", 0.2):
            with self.assertRaises(nr.Stop) as stop:
                r.call("x", "sleeper.py")
        self.assertIn("5.0 GB free", str(stop.exception))
        self.assertNotIn("child", json.loads(r.path.read_text()))

    def test_one_heavy_job_at_a_time(self):
        lock = common.DATA / "lock"
        with nr.heavy_job(lock, "x"):
            self.assertIn("next_round.py, pid", (lock / "owner.txt").read_text())
        self.assertFalse(lock.exists())
        gone = subprocess.Popen([sys.executable, "-c", ""])
        gone.wait()
        lock.mkdir()
        (lock / "owner.txt").write_text(f"phase 9, pid {gone.pid}")
        with nr.heavy_job(lock, "x"):  # its owner is gone
            self.assertNotIn("phase 9", (lock / "owner.txt").read_text())
        lock.mkdir()
        (lock / "owner.txt").write_text(f"phase 9, pid {os.getpid()}")
        waits = []
        with mock.patch.object(nr.time, "sleep", lambda s: waits.append(s) or shutil.rmtree(lock)), nr.heavy_job(lock, "x"):
            self.assertEqual(len(waits), 1)

    def test_open_questions_can_be_accepted_on_purpose(self):
        r = self.round(accept_open=True)
        r.call = lambda *a, **k: self.calls.append(a) or 0
        r.answers("val", "site_check.py")
        r.answers("train", "train_check.py")
        self.assertEqual([("--accept-open" in c, "--rehearse" in c) for c in self.calls], [(False, False), (True, False)])

    def test_battery_pauses_a_training(self):
        script = common.DATA / "sleeper.py"
        script.write_text("import time\ntime.sleep(60)\n")
        r = self.round()
        with mock.patch.object(nr, "ROOT", common.DATA), mock.patch.object(nr, "on_mains", lambda: False), mock.patch.object(nr, "CHECK_EVERY_S", 0.2), mock.patch.object(nr, "BATTERY_PATIENCE_S", 0.3):
            self.assertIsNone(r.call("x", "sleeper.py", training=True))

    @unittest.skipUnless(os.name == "posix", "signals")
    def test_a_round_in_the_background_can_stop_its_training(self):
        before = signal.signal(signal.SIGINT, signal.SIG_IGN)  # what a shell sets for `next_round.py &`
        self.addCleanup(signal.signal, signal.SIGINT, before)
        started = time.monotonic()
        self.test_battery_pauses_a_training()
        self.assertLess(time.monotonic() - started, 20)

    @unittest.skipUnless(os.name == "posix", "sessions")
    def test_a_background_round_has_a_session_of_its_own_and_can_be_stopped(self):
        script = common.DATA / "next_round.py"
        script.write_text("import time\ntry:\n    print('up', flush=True)\n    time.sleep(60)\nexcept KeyboardInterrupt:\n    print('stopped', flush=True)\n")
        log = common.DATA / "next_round.log"
        with mock.patch.object(nr, "__file__", str(script)), mock.patch.object(nr, "ROOT", common.DATA):
            pid = nr.in_background([], log)
        self.assertNotEqual(os.getsid(pid), os.getsid(0))
        while "up" not in log.read_text():
            time.sleep(0.05)
        nr.FOLDER.mkdir(parents=True, exist_ok=True)
        (nr.FOLDER / "running.pid").write_text(str(pid))
        with mock.patch.object(sys, "argv", ["next_round.py", "--stop"]), contextlib.redirect_stdout(io.StringIO()):
            nr.main()
        os.waitpid(pid, 0)
        self.assertIn("stopped", log.read_text())

    def test_a_pid_of_another_program_is_not_ours(self):
        child = subprocess.Popen([sys.executable, "-c", "import time; time.sleep(30)"])
        self.addCleanup(child.wait)
        self.addCleanup(child.kill)
        self.assertFalse(nr.alive(child.pid, "train.py"))
        self.assertTrue(nr.alive(child.pid, "time.sleep"))

    def test_a_rebuilt_dataset_ends_the_round(self):
        r = self.round()
        r.state["steps"]["dataset"] = {"datasetSha256": "a" * 64, "finished": "x"}
        with mock.patch.object(nr, "dataset_record", lambda: {"datasetSha256": "b" * 64}), self.assertRaises(nr.Stop):
            r.check_dataset()

    def test_rehearsal_and_real_round_never_share_a_state(self):
        self.round(rehearse=True).save()
        with self.assertRaises(nr.Stop):
            nr.Round("t", False)

    def test_rehearsal_is_refused_on_the_real_data(self):
        with mock.patch.object(nr, "SANDBOX", False), mock.patch.object(sys, "argv", ["next_round.py", "--rehearse"]):
            with self.assertRaises(SystemExit), contextlib.redirect_stderr(io.StringIO()):
                nr.main()

    def test_comparison_and_report(self):
        write_eval(nr.SHIPPED, 4)
        write_eval("cand-t-s0", 1)
        write_eval("cand-t-s1", 2)
        found = nr.compare(["cand-t-s0", "cand-t-s1"], "cand-t-s0")
        self.assertEqual((found["decision"], found["meanOverSeeds"]["difference"]), ("adopted", -2.5))
        self.assertEqual(found["shippedToday"]["conf"], 0.55)
        r = self.round()
        r.state["steps"] |= {"dataset": {"datasetSha256": "d" * 64, "labelSnapshot": "e" * 40}, "train": {"result": str(common.DATA / "none.json")}}
        text = nr.german_report(r, found)
        self.assertIn("| Neu, Lauf 0 (ausgewählt) | 0,40 | 1,0 % | −1,0 % |", text)
        self.assertIn("Im Mittel über 2 Läufe: −2,50 Fahrzeuge Fehler je Standort gegenüber dem ausgelieferten Modell, beide mit ihrer Schwelle nach der Regel", text)
        self.assertNotIn("Probelauf", text)

    def test_a_small_difference_of_one_run_is_not_called_better(self):
        write_eval(nr.SHIPPED, 2)
        write_eval("cand-t-s0", 1)
        found = nr.compare(["cand-t-s0"], "cand-t-s0") | {"decision": "unclear"}
        r = self.round()
        r.state["steps"] |= {"dataset": {"datasetSha256": "d" * 64, "labelSnapshot": "e" * 40}, "train": {"result": str(common.DATA / "none.json")}}
        text = nr.german_report(r, found)
        self.assertIn("nicht nachgewiesen", text)
        self.assertIn("Ein Lauf: ", text)

    def test_the_rule_decides(self):
        self.assertEqual([nr.decide(*v) for v in ((-1.0, [-2.0, -0.1]), (-1.0, [-2.0, 0.1]), (0.2, [-1.0, 1.0]))], ["adopted", "unclear", "rejected"])

    def test_it_never_installs_publishes_or_opens_the_test_sites(self):
        source = Path(nr.__file__).read_text()
        for word in ("--install", "release_candidate.py", "hub_publish", "open_test", '"test"'):
            self.assertNotIn(word, source)


if __name__ == "__main__":
    unittest.main()
