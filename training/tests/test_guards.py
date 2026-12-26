"""Checks of the records around a training and of the rules that keep data where it belongs.

    cd training && .venv/bin/python -m unittest discover -s tests

Passports from start to end, the experiment log, the sealed test sites, sites from the app,
the pre-commit check and the build of a dataset in a folder of its own. No real data; the
few tests of modules that import torch are skipped where it is missing (CI).
"""

from __future__ import annotations

import contextlib
import importlib.util
import io
import json
import os
import shutil
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parent))
import test_studio  # noqa: E402,F401  (sets the one sandbox env before any training module loads)
import app_benchmark  # noqa: E402
import common  # noqa: E402
import experiment  # noqa: E402
import make_dataset  # noqa: E402
import package_job  # noqa: E402
import passport  # noqa: E402
import release_candidate  # noqa: E402
import snapshot  # noqa: E402
import test_ledger  # noqa: E402
import train  # noqa: E402
import train_candidates  # noqa: E402
import vlm_review  # noqa: E402

HAS_TORCH = importlib.util.find_spec("torch") is not None and importlib.util.find_spec("ultralytics") is not None
GIT = shutil.which("git")
TRAINING = Path(common.__file__).resolve().parent
APP = "HE-app" + "0a1b2c3d4e"  # made up


def quiet(function, *args, **kwargs):
    with contextlib.redirect_stdout(io.StringIO()) as out, contextlib.redirect_stderr(io.StringIO()):
        result = function(*args, **kwargs)
    return result, out.getvalue()


class Clean(unittest.TestCase):
    """Empties what these tests write in the shared sandbox, before and after."""

    def setUp(self):
        self.clean()
        self.addCleanup(self.clean)

    def clean(self):
        for folder in (common.RUNS, common.EXPORT, common.DATA / "dataset", common.DATA / "studio" / "evals"):
            shutil.rmtree(folder, ignore_errors=True)
        experiment.LOG.unlink(missing_ok=True)
        test_ledger.LEDGER.unlink(missing_ok=True)

    def dataset(self, *train_names: str, val: tuple[str, ...] = ("BE-osm9__0_0",)) -> Path:
        root = common.DATA / "dataset"
        for split, names in (("train", train_names), ("val", val)):
            for name in names:
                for kind, suffix in (("images", "jpg"), ("labels", "txt")):
                    (root / kind / split).mkdir(parents=True, exist_ok=True)
                    (root / kind / split / f"{name}.{suffix}").write_text("0 0 0 0 1 1 1\n" if suffix == "txt" else name)
        common.write_json_atomic(root / "manifest.json", make_dataset.build_manifest(root, {"seed": 7}, "s" * 40))
        return root

    def weights(self, run: str, data: bytes) -> Path:
        path = common.RUNS / run / "weights" / "best.pt"
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(data)
        return path

    def open_experiment(self) -> str:
        experiment.append({"id": "E-001", "state": "registered", "question": "Q", "change": "--seam-crops", "baseline": None, "seeds": [0], "adoptIf": "a", "stopIf": "s"})
        return "E-001"


class AppSites(Clean):
    def test_only_harvested_ids_count(self):
        for name in (APP, f"{APP}__0_0.jpg", f"{APP}__0_0__lr.jpg", Path("x") / f"{APP}__s0_0.txt"):
            self.assertTrue(common.is_app_site(name), name)
        for name in ("HE-osm123__0_0.jpg", "HE-neg4__0_0.jpg", "DLR-app__0_0", "HE-apple0a1b2c3d__0_0"):
            self.assertFalse(common.is_app_site(name), name)

    def test_a_dataset_with_them_is_never_packed(self):
        self.open_experiment()
        for where in ({"train": f"{APP}__0_0"}, {"val": f"{APP}__0_0"}):
            shutil.rmtree(common.DATA / "dataset", ignore_errors=True)
            self.dataset(where.get("train", "BE-osm1__0_0"), val=(where.get("val", "BE-osm9__0_0"),))
            with self.assertRaisesRegex(SystemExit, "do not leave this machine"):
                package_job.cmd_pack(SimpleNamespace(tag="unit", seeds=[0], model="yolo11s-obb.pt", imgsz=640, epochs=None, experiment=None))
        self.assertFalse((common.EXPORT / "jobs").exists())

    def test_a_remote_reviewer_is_not_asked_about_them(self):
        with tempfile.TemporaryDirectory() as tmp:
            for stem in (f"{APP}__0_0", "HE-osm1__0_0"):
                test_studio.write_tile(Path(tmp), stem, [{**test_studio.box(), "id": 0}])
            remote = [stem for stem, _ in vlm_review.questions(Path(tmp), ("check",), "r", False, local=False)]
            local = [stem for stem, _ in vlm_review.questions(Path(tmp), ("check",), "r", False, local=True)]
        self.assertEqual(remote, ["HE-osm1__0_0"])
        self.assertEqual(len(local), 2)

    @unittest.skipUnless(HAS_TORCH, "claude_review.py needs torch")
    def test_they_are_on_no_sheet_for_claude(self):
        import claude_review

        with tempfile.TemporaryDirectory() as tmp:
            for stem in (f"{APP}__0_0", "HE-osm1__0_0"):
                test_studio.write_tile(Path(tmp), stem, [{**test_studio.box(), "id": 0}])
            self.assertEqual([s for s, _ in claude_review.selected_boxes(Path(tmp), "questions")], ["HE-osm1__0_0"])
            self.assertEqual(len(list(claude_review.selected_boxes(Path(tmp), "questions", app_sites=True))), 1)

    @unittest.skipUnless(HAS_TORCH, "claude_review.py needs torch")
    def test_claude_gets_no_sheet_with_a_sealed_tile(self):
        import claude_review

        args = SimpleNamespace(eval=False, select="questions", batch="b", buckets=["check"], sample=None, seed=0)
        chosen = lambda *a, app_sites=False: [] if app_sites else [("T001__0_0", {"id": 1, "corners": []})]  # noqa: E731
        with mock.patch.object(claude_review, "selected_boxes", chosen), self.assertRaisesRegex(SystemExit, "claude_review.py: 1 tiles"):
            claude_review.cmd_sheets(args)

    @unittest.skipUnless(HAS_TORCH, "claude_review.py needs torch")
    def test_claude_decides_only_with_a_proven_precision(self):
        import claude_review

        box = {"bucket": "candidate", "claude": "no"}
        self.assertIsNone(claude_review.auto_decision(box))
        with mock.patch.dict(claude_review.MEASURED, {("candidate", "no"): (120, 121)}):
            self.assertEqual(claude_review.auto_decision(box), "no")

    def test_a_model_that_saw_them_stays_private_and_so_do_its_descendants(self):
        for folder in ({"train": f"{APP}__0_0"}, {"val": f"{APP}__0_0"}):
            shutil.rmtree(common.DATA / "dataset", ignore_errors=True)
            root = self.dataset(folder.get("train", "BE-osm1__0_0"), val=(folder.get("val", "BE-osm9__0_0"),))
            self.weights("first", b"1")
            passport.start("first", passport.build("first", "yolo11s-obb.pt", {}, None, root))
            passport.finish("first")
            shutil.rmtree(common.DATA / "dataset")
            root = self.dataset("BE-osm1__0_0")  # rebuilt without them
            child = passport.build("second", str(common.RUNS / "first" / "weights" / "best.pt"), {}, None, root)
            for p in (passport.load("first"), child):
                self.assertIn("app-corrections", p["lineageSources"])
                rows = release_candidate.gates(p, {"sites": 1, "wape": 0.0, "bias": 0.0}, None, False, None, 1.0, set())
                self.assertFalse(next(g for g in rows if g["gate"] == "no-app-sites")["passed"])


class Passports(Clean):
    def begin(self, run: str = "unit") -> None:
        passport.start(run, passport.build(run, "yolo11s-obb.pt", {"seed": 0}, None, self.dataset("BE-osm1__0_0"), "E-001"))

    def test_it_exists_before_the_weights_and_is_completed(self):
        self.begin()
        p = passport.load("unit")
        self.assertEqual((p["status"], p["weightsSha256"], p["experiment"]), ("started", None, "E-001"))
        self.assertTrue(passport.unfinished(p))
        self.assertEqual(p["dataset"]["manifestSha256"], common.sha256_file(common.DATA / "dataset" / "manifest.json"))
        self.assertIn("freeze", p["environment"])
        best = self.weights("unit", b"w")
        passport.finish("unit", {"optimizer": {"name": "AdamW"}})
        done = passport.load("unit")
        self.assertEqual((done["status"], done["weightsSha256"], done["optimizer"]["name"]), ("finished", common.sha256_file(best), "AdamW"))
        self.assertEqual((done["code"], done["created"]), (p["code"], p["created"]))  # as it was at the start

    def test_an_interrupted_training_leaves_a_failed_passport(self):
        self.begin()
        with self.assertRaises(KeyboardInterrupt), train.recorded("unit"):
            raise KeyboardInterrupt
        p = passport.load("unit")
        self.assertEqual((p["status"], p["error"][:17]), ("failed", "KeyboardInterrupt"))
        passport.resume("unit")
        self.assertEqual((passport.load("unit")["status"], len(passport.load("unit")["resumed"])), ("started", 1))

    def test_old_weights_get_their_passport_back_when_a_retrain_fails_at_once(self):
        self.begin()
        self.weights("unit", b"old")
        passport.finish("unit")
        before = passport.load("unit")
        self.begin()
        passport.fail("unit", "no memory")
        self.assertEqual(passport.load("unit"), before)
        self.begin()
        self.weights("unit", b"new")  # the first epoch replaced them
        passport.fail("unit", "no memory")
        self.assertEqual(passport.load("unit")["status"], "failed")

    def test_only_a_finished_training_becomes_a_candidate(self):
        self.begin()
        self.weights("unit", b"w")
        with mock.patch.object(sys, "argv", ["release_candidate.py", "unit"]), self.assertRaisesRegex(SystemExit, "did not finish"):
            release_candidate.main()
        passport.finish("unit", {"smoke": True})
        with mock.patch.object(sys, "argv", ["release_candidate.py", "unit"]), self.assertRaisesRegex(SystemExit, "smoke test"):
            release_candidate.main()


class SealedTestSites(Clean):
    def test_the_same_weights_are_not_scored_twice_under_another_file(self):
        best = self.weights("unit", b"w")
        passport.start("unit", passport.build("unit", "yolo11s-obb.pt", {}, None, self.dataset("BE-osm1__0_0")))
        passport.finish("unit")
        quiet(test_ledger.record, sha256="a" * 64, weights="first.onnx", purpose="release-candidate", sites=3, partial=False, pipeline="app-mosaic", weights_sha256=common.sha256_file(best))
        with mock.patch.object(sys, "argv", ["release_candidate.py", "unit", "--version", "another"]), self.assertRaisesRegex(SystemExit, "scored on test on"):
            release_candidate.main()
        self.assertEqual(len(test_ledger.entries()), 1)

    def test_a_baseline_is_not_a_candidate(self):
        quiet(test_ledger.record, sha256="b" * 64, weights="b.onnx", purpose="baseline", sites=3, partial=False, pipeline="app-mosaic")
        self.assertEqual(test_ledger.candidate_looks("b" * 64), [])
        self.assertEqual(test_ledger.candidate_looks(None), [])

    @unittest.skipUnless(GIT, "git missing")
    def test_every_look_is_in_the_label_history(self):
        quiet(test_ledger.record, sha256="c" * 64, weights="c.onnx", purpose="baseline", sites=3, partial=False, pipeline="app-mosaic")
        self.assertIn("c" * 64, snapshot.git("show", "HEAD:studio/test-ledger.json"))
        self.assertIn("look at the test sites", snapshot.git("log", "-1", "--format=%s"))

    def test_the_app_benchmark_does_not_open_them(self):
        with mock.patch.object(app_benchmark.subprocess, "run") as run, self.assertRaisesRegex(SystemExit, "sealed"):
            app_benchmark.app_benchmark(Path("m.onnx"), "test", Path("o.json"), None, "unit")
        run.assert_not_called()

    @unittest.skipUnless(HAS_TORCH, "compare_models.py needs torch")
    def test_a_model_comparison_stays_on_validation_unless_told(self):
        import compare_models

        (common.DATA / "dataset" / "images" / "test").mkdir(parents=True)
        (common.DATA / "dataset" / "images" / "test" / "HE-osm5__0_0.jpg").write_text("x")
        self.weights("round-02", b"w")
        report = {"thresholds": [{"conf": 0.3, "mae": 1.0}], "perSite": {"BE-osm9": {"expected": 3, "predicted": {"0.3": 3}, "matched": {"0.3": 3}}}}
        splits = []

        def fake(model, size, split, out):
            splits.append(split)
            path = out / f"{split}.json"
            path.write_text(json.dumps(report))
            return path

        def main(*args):
            splits.clear()
            with mock.patch.object(sys, "argv", ["compare_models.py", "--only", "round-02", *args]), mock.patch.object(compare_models, "run", fake), mock.patch.object(compare_models, "MODELS", [compare_models.Model("round-02", str(common.RUNS / "round-02/weights/best.pt"), "ours", "", "")]):
                quiet(compare_models.main)
            return splits

        self.assertEqual(main(), ["val"])
        self.assertEqual(main("--open-test", "public comparison for the card"), ["val", "test"])
        with self.assertRaises(SystemExit):
            main("--open-test", "why")


class ExperimentLog(Clean):
    def report(self, run: str, counts: dict[str, int], expected: dict[str, int] | None = None) -> None:
        expected = expected or {"BE-osm1": 100, "BE-osm2": 50}
        rows = {s: {"expected": expected[s], "predicted": {"0.4": counts[s]}} for s in expected}
        common.write_json_atomic(experiment.eval_path(run), {"split": "val", "thresholds": [{"conf": 0.4}], "mosaic": {"perSite": rows}})

    def cli(self, *args: str) -> str:
        with mock.patch.object(sys, "argv", ["experiment.py", *args]):
            return quiet(experiment.main)[1]

    def test_a_release_training_needs_an_open_entry(self):
        with mock.patch.object(sys, "argv", ["train.py", "--recipe", "release", "--name", "unit"]), mock.patch.object(train, "load_model") as load, self.assertRaisesRegex(SystemExit, "no open experiment"):
            train.main()
        load.assert_not_called()

    def test_a_smoke_test_needs_none_and_is_marked(self):
        self.dataset("BE-osm1__0_0")
        common.DATASET_YAML.write_text(f"path: {common.DATA / 'dataset'}\n")
        with mock.patch.object(sys, "argv", ["train.py", "--recipe", "release", "--smoke", "--name", "unit", "--device", "cpu"]), mock.patch.object(train, "load_model") as load:
            quiet(train.main)
        self.assertEqual(load.return_value.train.call_args.kwargs["epochs"], 3)
        self.assertEqual((passport.load("unit")["smoke"], passport.load("unit")["status"]), (True, "finished"))

    def test_open_close_and_render(self):
        self.weights("base", b"b")
        self.cli("open", "--question", "Fewer misses?", "--change", "make_dataset.py --seam-crops", "--baseline", "base", "--stop-if", "not better", "--seeds", "0", "1")
        self.assertEqual(experiment.require_open(), "E-001")
        passport.write("one", {"experiment": "E-001", "status": "finished", "train": {"seed": 0}})
        self.report("base", {"BE-osm1": 90, "BE-osm2": 50})
        self.report("one", {"BE-osm1": 97, "BE-osm2": 50})
        out = self.cli("close", "E-001", "--decision", "unclear", "--lesson", "two sites say little")
        self.assertIn("seeds 1 were planned", out)
        entry = experiment.entries()["E-001"]
        self.assertEqual((entry["state"], entry["result"]["runs"][0]["wape"], entry["seedsNotRun"]), ("closed", 0.02, [1]))
        self.assertEqual(entry["result"]["runs"][0]["paired"]["meanAbsErrorDifference"], -3.5)
        self.assertIn("| E-001 | Fewer misses? |", self.cli("render"))
        self.assertIn("tried before: E-001", self.cli("open", "--question", "Again?", "--change", "make_dataset.py --seam-crops --degrade 0", "--baseline", "none", "--stop-if", "x"))
        self.assertEqual(experiment.broken_lines(), [])

    def test_a_rewritten_line_is_noticed(self):
        self.open_experiment()
        experiment.append({"id": "E-001", "state": "closed"})
        experiment.LOG.write_text(experiment.LOG.read_text().replace('"question": "Q"', '"question": "Another"'))
        self.assertEqual(experiment.broken_lines(), [2])

    def test_numbers_on_different_labels_are_not_compared(self):
        self.report("base", {"BE-osm1": 90, "BE-osm2": 50})
        self.report("one", {"BE-osm1": 97, "BE-osm2": 50}, {"BE-osm1": 98, "BE-osm2": 50})
        with self.assertRaisesRegex(SystemExit, "different labels"):
            experiment.result(["one"], ["base"])

    def test_a_site_id_does_not_reach_the_table(self):
        experiment.append({"id": "E-001", "state": "registered", "question": "Why is HE-osm123 off?", "change": "c", "adoptIf": "a"})
        with self.assertRaisesRegex(SystemExit, "names a site"):
            experiment.table()


class Seeds(unittest.TestCase):
    def row(self, run: str, app: float | None, tiles: float) -> dict:
        return {"run": run, "app": None if app is None else {"wape": app}, "tiles": {"wape": tiles}}

    def test_the_app_pipeline_picks_not_the_tiles(self):
        found = train_candidates.summarise([self.row("s0", 0.05, 0.01), self.row("s1", 0.03, 0.09)])
        self.assertEqual((found["picked"], found["wapeMean"]), ("s1", 0.04))

    def test_nothing_is_picked_while_a_seed_was_not_measured(self):
        self.assertIsNone(train_candidates.summarise([self.row("s0", 0.05, 0.01), self.row("s1", None, 0.02)])["picked"])


@unittest.skipUnless(GIT, "git missing")
class Repository(unittest.TestCase):
    def repo(self) -> Path:
        tmp = Path(tempfile.mkdtemp(prefix="hook-test-"))
        self.addCleanup(shutil.rmtree, tmp, ignore_errors=True)
        subprocess.run(["git", "init", "--quiet", str(tmp)], check=True)
        return tmp

    @unittest.skipIf(os.name == "nt", "needs a POSIX shell")
    def test_the_hook_refuses_data_and_ids(self):
        hook = TRAINING.parent / ".githooks" / "pre-commit"
        for name, text, refused in (
            ("training/x.py", "ok", False),
            ("training/tests/test_x.py", APP, False),
            ("training/tile.jpg", "x", True),
            ("training/job-1.tar.gz", "x", True),
            ("docs/a.md", f"see {APP}", True),
            (f"docs/{APP}.md", "x", True),
        ):
            repo = self.repo()
            (repo / name).parent.mkdir(parents=True)
            (repo / name).write_text(text)
            subprocess.run(["git", "-C", str(repo), "add", "--force", name], check=True, capture_output=True)
            res = subprocess.run(["sh", str(hook), "--tracked-files"], cwd=repo, capture_output=True, text=True)
            self.assertEqual(res.returncode, int(refused), f"{name}: {res.stderr}")
            self.assertEqual(name in res.stderr, refused)

    def test_git_ignores_data_wherever_it_lies(self):
        for name in (
            "job-1/run.sh", "job-1.tar.gz", "results-1.tar.gz", "app_sites.csv", "app_feedback.json", "a.db", "a.pth", "a.pt", "a.onnx", "a.safetensors",
        ):
            for where in (f"training/{name}", name):
                res = subprocess.run(["git", "-C", str(TRAINING.parent), "check-ignore", "--no-index", "--quiet", where], capture_output=True)
                if res.returncode == 128:
                    self.skipTest("not a git checkout")
                self.assertEqual(res.returncode, 0, where)

    def test_training_code_stays_offline_except_for_the_download(self):
        env = {k: v for k, v in os.environ.items() if k != "YOLO_OFFLINE"}
        code = "import common, os; print(os.environ['YOLO_OFFLINE'])"
        res = subprocess.run([sys.executable, "-c", code], cwd=TRAINING, env=env, capture_output=True, text=True)
        self.assertEqual(res.stdout.strip(), "1", res.stderr)
        code = "import sys, runpy, os; sys.argv = ['checkpoints.py', 'fetch', '--help']\ntry: runpy.run_path('checkpoints.py', run_name='__main__')\nexcept SystemExit: pass\nprint('OFFLINE', os.environ['YOLO_OFFLINE'])"
        res = subprocess.run([sys.executable, "-c", code], cwd=TRAINING, env=env, capture_output=True, text=True)
        self.assertIn("OFFLINE 0", res.stdout, res.stderr)


@unittest.skipUnless(GIT, "git missing")
class DatasetBuild(unittest.TestCase):
    """make_dataset.py from start to end, in a data folder of its own."""

    def setUp(self):
        from PIL import Image

        self.data = Path(tempfile.mkdtemp(prefix="dataset-test-"))
        self.addCleanup(shutil.rmtree, self.data, ignore_errors=True)
        (self.data / "raw").mkdir()
        self.sites = [f"BE-osm{i}" for i in range(6)]
        one, again, far = ([[x, 100], [x + 45, 100], [x + 45, 119], [x, 119]] for x in (100, 102, 300))
        for i, site in enumerate(self.sites):
            Image.new("RGB", (640, 640), (i * 20, 90, 90)).save(self.data / "raw" / f"{site}__0_0.jpg")
            shapes = [{"label": "car", "shape_type": "rotation", "points": p} for p in (one, again, far)]
            (self.data / "raw" / f"{site}__0_0.json").write_text(json.dumps({"checked": True, "shapes": shapes}))
        (self.data / "test_sites.txt").write_text("BE-osm5\n")

    def build(self, *args: str) -> subprocess.CompletedProcess:
        env = {**os.environ, "TRAINING_DATA_DIR": str(self.data)}
        return subprocess.run([sys.executable, str(TRAINING / "make_dataset.py"), "--degrade", "0", *args], env=env, capture_output=True, text=True)

    def test_the_build_drops_duplicates_and_records_itself(self):
        before = {p.name: p.read_bytes() for p in (self.data / "raw").iterdir()}
        res = self.build()
        self.assertEqual(res.returncode, 0, res.stderr)
        self.assertEqual({p.name: p.read_bytes() for p in (self.data / "raw").iterdir()}, before)  # labels untouched
        manifest = json.loads((self.data / "dataset" / "manifest.json").read_text())
        self.assertEqual({s: (r["sites"], r["boxes"]) for s, r in manifest["splits"].items()}, {"train": (3, 6), "val": (2, 4), "test": (1, 2)})
        self.assertRegex(manifest["labelSnapshot"], r"^[0-9a-f]{40}$")
        report = json.loads((self.data / "dataset" / "label-report.json").read_text())
        self.assertEqual(report["counts"]["val"], {"labels": 6, "duplicates": 2, "suspectPairs": 0})
        self.assertEqual(len(report["duplicates"]), 5)
        self.assertNotIn("BE-osm5", json.dumps(report))  # test tiles are counted, not listed
        again = self.build()
        self.assertEqual(again.returncode, 0, again.stderr)
        second = json.loads((self.data / "dataset" / "manifest.json").read_text())
        self.assertEqual(second["splits"], manifest["splits"])

    def test_a_changed_tile_stops_the_build_until_it_is_confirmed(self):
        self.assertEqual(self.build().returncode, 0)
        tile = self.data / "raw" / "BE-osm1__0_0.jpg"
        tile.write_bytes(tile.read_bytes() + b"x")
        env = {**os.environ, "TRAINING_DATA_DIR": str(self.data)}
        # A snapshot in between must not make the change look known.
        subprocess.run([sys.executable, str(TRAINING / "snapshot.py"), "take", "unit"], env=env, check=True, capture_output=True)
        stopped = self.build()
        self.assertEqual(stopped.returncode, 1)
        self.assertIn("BE-osm1__0_0.jpg", stopped.stderr)
        self.assertEqual(self.build("--accept-changed-tiles").returncode, 0)
        self.assertEqual(self.build().returncode, 0)


if __name__ == "__main__":
    unittest.main()
