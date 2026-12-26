"""Checks of how foreign model files and the package locks are handled.

    cd training && .venv/bin/python -m unittest discover -s tests

Imports test_studio first, which points TRAINING_DATA_DIR at a throw-away sandbox. The
tests with a real model need torch and ultralytics and are skipped without them (CI).
"""

from __future__ import annotations

import ast
import hashlib
import importlib.util
import io
import json
import os
import pickle
import re
import shutil
import subprocess
import sys
import tarfile
import tempfile
import unittest
import zipfile
from pathlib import Path
from types import SimpleNamespace
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parent))
import test_studio  # noqa: E402,F401  (sets the one sandbox env before any training module loads)
import checkpoints  # noqa: E402
import common  # noqa: E402
import package_job  # noqa: E402
import studio  # noqa: E402

TRAINING = Path(checkpoints.__file__).resolve().parent
HAS_TORCH = importlib.util.find_spec("torch") is not None and importlib.util.find_spec("ultralytics") is not None
MODEL = b"cultralytics.nn.tasks\nOBBModel\n"
FOREIGN = b"ctorch.hub\nload\n."  # a function of an allowed package, not a model class


class MakesFolder:
    """Pickled, this creates a folder when it is loaded without restrictions."""

    def __init__(self, path: Path) -> None:
        self.path = str(path)

    def __reduce__(self):
        return os.mkdir, (self.path,)


def archive(content: bytes, *extra: tuple[str, bytes]) -> bytes:
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as z:
        for name, data in (("best/data.pkl", content), *extra):
            z.writestr(zipfile.ZipInfo(name), data)
    return buf.getvalue()


class Folder(unittest.TestCase):
    def setUp(self):
        self.tmp = Path(tempfile.mkdtemp(prefix="checkpoint-test-"))
        self.addCleanup(shutil.rmtree, self.tmp, ignore_errors=True)
        self.path = self.tmp / "best.pt"

    def found(self, data: bytes) -> list[str]:
        self.path.write_bytes(data)
        return checkpoints.problems(self.path)


class Problems(Folder):
    def test_a_model_and_its_description_pass(self):
        # {"model": OBBModel created without a call, with a state}
        state = b"}(X\x04\x00\x00\x00yamlq\x01}X\x0a\x00\x00\x00activationX\x09\x00\x00\x00nn.SiLU()su"
        self.assertEqual(self.found(archive(b"\x80\x02}X\x05\x00\x00\x00model" + MODEL + b")\x81" + state + b"bs.")), [])
        self.assertEqual(self.found(archive(b"ccollections\nOrderedDict\n.")), [])

    def test_only_the_listed_names_pass_not_their_packages(self):
        for module, name in (("torch.hub", "load"), ("torch.nn.modules.linear", "Linear"), ("ultralytics.nn.tasks", "DetectionModel"), ("builtins", "getattr"), ("os", "mkdir")):
            text = f"c{module}\n{name}\n."
            self.assertEqual(self.found(archive(text.encode())), [f"imports {module}.{name}"])

    def test_a_name_is_seen_however_the_pickle_asks_for_it(self):
        for protocol in range(6):
            marker = self.tmp / "marker"
            found = self.found(archive(pickle.dumps({"model": MakesFolder(marker)}, protocol)))
            self.assertEqual(len(found), 1, protocol)
            self.assertRegex(found[0], r"^imports \w+\.mkdir$")
            self.assertFalse(marker.exists())

    def test_a_model_class_is_not_called(self):
        self.assertEqual(self.found(archive(MODEL + b"(tR.")), ["calls ultralytics.nn.tasks.OBBModel"])

    def test_a_model_description_holds_no_code(self):
        text = pickle.dumps({"train": [{"yaml": {"activation": "print(1)"}}]}, 2)
        self.assertEqual(self.found(archive(text)), ["its model description holds an unusual activation"])

    def test_the_zip_must_be_plain(self):
        good = archive(b"}.")
        self.assertEqual(self.found(good), [])
        self.assertTrue(self.found(good + b"\0" * 8))
        self.assertTrue(self.found(b"\0" * 8 + good))
        self.assertTrue(self.found(archive(b"}.", ("best/constants.pkl", FOREIGN))))
        self.assertTrue(self.found(archive(b"}.", ("other/data.pkl", FOREIGN))))
        self.assertTrue(self.found(archive(b"}.", ("best/DATA.pkl", FOREIGN))))
        self.assertTrue(self.found(b"}."))
        self.assertTrue(self.found(b""))


class StartWeights(Folder):
    NAME = "yolo11s-obb.pt"

    def setUp(self):
        super().setUp()
        common.WORK.mkdir(parents=True, exist_ok=True)
        self.target = common.WORK / self.NAME
        self.addCleanup(self.target.unlink, missing_ok=True)
        patch = mock.patch.dict(checkpoints.START_WEIGHTS, {self.NAME: hashlib.sha256(b"genuine").hexdigest()})
        patch.start()
        self.addCleanup(patch.stop)

    def download(self, content: bytes):
        def fake(name: str, folder: Path) -> Path:
            (folder / name).write_bytes(content)
            return folder / name

        return mock.patch.object(checkpoints, "_download", fake)

    def test_a_download_gets_its_name_only_when_the_hash_matches(self):
        with self.download(b"other"), self.assertRaisesRegex(SystemExit, "expected"):
            checkpoints.fetch(self.NAME)
        self.assertFalse(self.target.exists())
        self.assertEqual(list(common.WORK.glob(".weights-*")), [])
        with self.download(b"genuine"):
            self.assertEqual(checkpoints.fetch(self.NAME), self.target)
        self.assertEqual(self.target.read_bytes(), b"genuine")

    def test_a_present_file_is_checked_before_every_use(self):
        self.target.write_bytes(b"other")
        for weights in (str(self.target), str(self.tmp / ".." / self.target.relative_to(self.target.anchor))):
            with self.assertRaises(SystemExit):
                checkpoints.resolve(weights)
        self.target.write_bytes(b"genuine")
        self.assertEqual(checkpoints.resolve(str(self.target)), str(self.target))
        self.assertEqual(checkpoints.resolve("runs/x/weights/best.pt"), "runs/x/weights/best.pt")

    def test_the_studio_fetches_them_through_the_check(self):
        # The sandbox shares training/ as a second place to look; pretend nothing is there.
        with mock.patch.object(studio, "find_base_weights", return_value=None):
            stages = studio.build_job("base-weights", {})["stages"]
        self.assertEqual([st["argv"][-3:] for st in stages], [[str(TRAINING / "checkpoints.py"), "fetch", self.NAME]])


class ImportResults(Folder):
    RUN = "cand-unit-s0"
    JOB = {
        "tag": "unit", "experiment": "E-001", "seeds": [0], "startWeights": {"name": "yolo11s-obb.pt", "sha256": "5" * 64},
        "parent": {"kind": "base", "name": "yolo11s-obb.pt", "sha256": "5" * 64, "lineageSources": ["dota-pretraining"]},
        "trainingData": ["state-dop"], "lineageSources": ["dota-pretraining", "state-dop"], "dataset": {"manifestSha256": "d" * 64, "labelSnapshot": "abc"},
        "labelProposers": [], "code": {"commit": "c0de", "dirty": False},
    }

    def setUp(self):
        super().setUp()
        shutil.rmtree(common.RUNS, ignore_errors=True)
        self.evals = common.DATA / "studio" / "evals"
        shutil.rmtree(self.evals, ignore_errors=True)
        self.job(self.JOB)
        self.addCleanup(shutil.rmtree, common.EXPORT / "jobs", ignore_errors=True)

    def job(self, job: dict) -> None:
        common.write_json_atomic(common.EXPORT / "jobs" / "job-unit.json", job)

    def results(self, best: bytes, passport: dict | None = None, **more: bytes) -> SimpleNamespace:
        written = {
            "status": "finished", "weightsSha256": hashlib.sha256(best).hexdigest(), "parent": {"sha256": "5" * 64}, "dataset": {"manifestSha256": "d" * 64},
            "train": {"seed": 0, "epochs": 120}, "lineageSources": ["made-up"], "code": {"commit": "made-up"}, **(passport or {}),
        }
        files = {
            f"runs/{self.RUN}/weights/best.pt": best, f"runs/{self.RUN}/weights/last.pt": b"x", f"runs/{self.RUN}/results.csv": b"epoch\n",
            f"runs/{self.RUN}/passport.json": json.dumps(written).encode(), "studio/evals/unit.json": b'{"wape": 0.001}', **more,
        }
        path = self.tmp / "results-unit.tar.gz"
        with tarfile.open(path, "w:gz") as tar:
            for name, data in files.items():
                info = tarfile.TarInfo(name)
                info.size = len(data)
                tar.addfile(info, io.BytesIO(data))
        return SimpleNamespace(results=str(path))

    def refused(self, results: SimpleNamespace, why: str) -> None:
        with self.assertRaisesRegex(SystemExit, why):
            package_job.cmd_import(results)
        self.assertFalse((common.RUNS / self.RUN).exists())
        self.assertFalse((self.evals / "remote" / "unit" / "unit.json").exists())

    def test_a_checked_run_is_imported_without_last_pt(self):
        package_job.cmd_import(self.results(archive(b"}.")))
        files = sorted(p.relative_to(common.RUNS / self.RUN).as_posix() for p in (common.RUNS / self.RUN).rglob("*") if p.is_file())
        self.assertEqual(files, ["passport.json", "results.csv", "weights/best.pt"])

    def test_a_plot_is_imported_only_when_it_is_a_drawing(self):
        def svg(inside: str, root: str = "", before: str = "") -> bytes:
            return f'{before}<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 9 9"{root}>{inside}</svg>'.encode()

        plain = svg('<rect x="0" y="0" width="9" height="9" fill="#fff"/><text x="1" y="1">a<tspan dy="2">b</tspan></text><polyline points="0,0 9,9" stroke-width="2"/>')
        refused = {
            "script": svg("<script>alert(1)</script>"),
            "handler": svg("", root=' onload="alert(1)"'),
            "link": svg('<a href="https://example.com"><text>x</text></a>'),
            "html": svg('<foreignObject><p xmlns="http://www.w3.org/1999/xhtml">x</p></foreignObject>'),
            "xhtml": svg('<script xmlns="http://www.w3.org/1999/xhtml">alert(1)</script>'),
            "url": svg('<rect fill="URL(https://example.com/x#y)"/>'),
            "style": svg('<rect style="fill:red"/>'),
            "entity": svg("&x;", before='<!DOCTYPE svg [<!ENTITY x "y">]>'),
            "encoding": svg("", before='<?xml version="1.0" encoding="utf-7"?>'),
            "utf16": plain.decode().encode("utf-16"),
            "broken": b"<svg",
        }
        files = {f"runs/{self.RUN}/{name}.svg": data for name, data in {"results": plain, **refused}.items()}
        package_job.cmd_import(self.results(archive(b"}."), **files))
        self.assertEqual([p.name for p in (common.RUNS / self.RUN).rglob("*.svg")], ["results.svg"])

    def test_the_job_file_not_the_archive_says_where_a_model_comes_from(self):
        package_job.cmd_import(self.results(archive(b"}.")))
        p = json.loads((common.RUNS / self.RUN / "passport.json").read_text())
        for key in package_job.LOCAL_KEYS:
            self.assertEqual(p[key], self.JOB[key], key)
        self.assertEqual(p["train"]["epochs"], 120)

    def test_scores_of_the_other_machine_are_marked_and_set_apart(self):
        package_job.cmd_import(self.results(archive(b"}.")))
        self.assertEqual(json.loads((self.evals / "remote" / "unit" / "unit.json").read_text()), {"wape": 0.001, "remote": True})
        self.assertEqual(list(self.evals.glob("*.json")), [])

    def test_a_run_that_does_not_fit_the_job_is_refused(self):
        best = archive(b"}.")
        self.refused(self.results(best, {"weightsSha256": "0" * 64}), "not the file its passport names")
        self.refused(self.results(best, {"parent": {"sha256": "0" * 64}}), "start weights")
        self.refused(self.results(best, {"dataset": {"manifestSha256": "0" * 64}}), "dataset of this job")
        self.refused(self.results(best, {"train": {"seed": 1}}), "seed 1")
        self.refused(self.results(best, {"status": "failed"}), "did not finish")
        self.refused(self.results(best, **{f"runs/{self.RUN}/passport.json": b"{}"}), "no complete passport")
        self.refused(self.results(best, **{"runs/cand-unit-s7/weights/best.pt": best}), "not part of job")
        self.job({**self.JOB, "seeds": [0, 1]})
        self.refused(self.results(best), "cand-unit-s1 is missing")

    def test_without_the_job_file_nothing_is_imported(self):
        (common.EXPORT / "jobs" / "job-unit.json").unlink()
        self.refused(self.results(archive(b"}.")), "only results of a job packed on this machine")
        self.job({"tag": "unit", "seeds": [0]})
        self.refused(self.results(archive(b"}.")), "pack it again")

    def test_an_oversized_archive_is_refused_before_it_is_unpacked(self):
        results = self.results(archive(b"}."))
        for limit in ("MAX_RESULT_BYTES", "MAX_RESULT_FILES"):
            with mock.patch.object(package_job, limit, 3):
                self.refused(results, "not a result of a training job")

    def test_nothing_is_imported_when_a_checkpoint_is_refused(self):
        for bad in (self.results(archive(FOREIGN)), self.results(archive(b"}."), **{f"runs/{self.RUN}/old/best.pt": archive(FOREIGN)})):
            self.refused(bad, "imports torch.hub.load")

    def test_an_evaluation_file_is_not_overwritten(self):
        mine = self.evals / "remote" / "unit" / "unit.json"
        mine.parent.mkdir(parents=True)
        mine.write_text('{"mine": 1}')
        with self.assertRaisesRegex(SystemExit, "not overwritten"):
            package_job.cmd_import(self.results(archive(b"}.")))
        self.assertEqual(mine.read_text(), '{"mine": 1}')
        self.assertFalse((common.RUNS / self.RUN).exists())

    def test_the_job_carries_every_module_its_code_needs(self):
        modules = {p.stem for p in TRAINING.glob("*.py")}
        for name in (c for c in package_job.CODE if c.endswith(".py")):
            for node in ast.walk(ast.parse((TRAINING / name).read_text())):
                used = [a.name for a in node.names] if isinstance(node, ast.Import) else [node.module] if isinstance(node, ast.ImportFrom) else []
                for module in modules.intersection(used):
                    self.assertIn(f"{module}.py", package_job.CODE, name)


class RestrictedLoading(Folder):
    def test_common_turns_it_on_whatever_the_environment_says(self):
        code = "import common, os; print(os.environ['ULTRALYTICS_SAFE_LOAD'], os.environ['YOLO_AUTOINSTALL'])"
        env = {k: v for k, v in os.environ.items() if k != "YOLO_AUTOINSTALL"} | {"ULTRALYTICS_SAFE_LOAD": "0"}
        out = subprocess.run([sys.executable, "-B", "-c", code], cwd=TRAINING, env=env, capture_output=True, text=True, check=True)
        self.assertEqual(out.stdout.split(), ["1", "false"])

    def test_every_script_loads_weights_through_checkpoints(self):
        for path in TRAINING.glob("*.py"):
            text = path.read_text()
            if path.name == "release_candidate.py":  # the model card shows how to use the ONNX file
                text = re.sub(r"COUNT_SNIPPET = '''.*?'''", "", text, flags=re.DOTALL)
            if path.name != "checkpoints.py":
                self.assertNotRegex(text, r"\bYOLO\(|\btorch\.load\(|weights_only", path.name)

    @unittest.skipUnless(HAS_TORCH, "torch/ultralytics missing")
    def test_a_real_model_passes_the_check_and_loads(self):
        import torch
        from ultralytics.nn.tasks import OBBModel

        for name in ("yolo11n-obb.yaml", "yolo26n-obb.yaml"):
            model = OBBModel(name, nc=1, verbose=False)
            torch.save({"model": model, "train_args": {"imgsz": 640}, "date": "2026"}, self.path)
            self.assertEqual(checkpoints.problems(self.path), [], name)
            self.assertIs(type(checkpoints.load_model(self.path).model), OBBModel)
            again = checkpoints.load_checkpoint(self.path)["model"].state_dict()
            self.assertTrue(all(torch.equal(v, again[k]) for k, v in model.state_dict().items()))

    @unittest.skipUnless(HAS_TORCH, "torch/ultralytics missing")
    def test_code_in_a_checkpoint_does_not_run(self):
        import torch

        marker = self.tmp / "marker"
        torch.save({"model": MakesFolder(marker)}, self.path)
        with self.assertRaises(TypeError):
            checkpoints.load_model(self.path)
        with self.assertRaises(SystemExit):
            checkpoints.load_checkpoint(self.path)
        self.assertFalse(marker.exists())


class Locks(Folder):
    LOCKS = ("requirements.lock.txt", "requirements.lock-py311.txt", "requirements-label.lock.txt", "requirements-publish.txt")

    def test_every_pin_has_its_hashes(self):
        for name in self.LOCKS:
            text = re.sub(r"^\s*#.*\n", "", (TRAINING / name).read_text(), flags=re.MULTILINE)
            entries = text.replace("\\\n", " ").splitlines()
            self.assertGreater(len(entries), 10, name)
            for entry in entries:
                self.assertRegex(entry, r"^[\w.-]+==[\w.]+( ; [^\\]+?)?(\s+--hash=sha256:[0-9a-f]{64})+\s*$", name)

    def test_every_lock_is_checked_for_installing(self):
        script = (TRAINING / "check_locks.sh").read_text()
        self.assertEqual(set(re.findall(r"^check (\S+)", script, re.MULTILINE)), set(self.LOCKS))
        self.assertEqual({p.name for p in TRAINING.glob("requirements*lock*.txt")} - set(self.LOCKS), set())

    def test_the_two_locks_differ_only_where_python_does(self):
        def pins(name: str) -> dict[str, set[str]]:
            out: dict[str, set[str]] = {}
            for package, version in re.findall(r"^([\w.-]+)==([\w.]+)", (TRAINING / name).read_text(), re.MULTILINE):
                out.setdefault(package, set()).add(version)
            return out

        newer, older = pins(self.LOCKS[0]), pins(self.LOCKS[1])
        self.assertEqual(set(newer), set(older))

    @unittest.skipUnless(shutil.which("bash") and shutil.which("shasum"), "needs bash and shasum")
    def test_a_changed_lock_updates_the_environment(self):
        root = self.tmp / "training"
        for folder in (root / ".venv" / "bin", root / "studio-dist", self.tmp / "desktop-app" / "node_modules", self.tmp / "desktop-app" / "src" / "studio", self.tmp / "bin"):
            folder.mkdir(parents=True)
        (self.tmp / "desktop-app" / "vite.studio.config.ts").touch()
        (root / "studio-dist" / "index.html").touch()
        shutil.copy2(TRAINING / "start_studio.sh", root)
        log = self.tmp / "log"
        stubs = {
            root / ".venv" / "bin" / "python": f'#!/bin/sh\nif [ "$1" = -c ]; then echo "$FAKE_PYTHON"; else echo "$*" >> "{log}"; fi\n',
            self.tmp / "bin" / "npm": "#!/bin/sh\n",
        }
        for path, text in stubs.items():
            path.write_text(text)
            path.chmod(0o755)
        for name in self.LOCKS[:2]:
            (root / name).write_text(name)

        def start(python: str) -> list[str]:
            log.write_text("")
            env = {**os.environ, "FAKE_PYTHON": python, "PATH": f"{self.tmp / 'bin'}:{os.environ['PATH']}"}
            subprocess.run(["bash", str(root / "start_studio.sh")], env=env, check=True, capture_output=True)
            return log.read_text().splitlines()

        install = "-m pip install --disable-pip-version-check --require-hashes --only-binary :all: -r"
        self.assertEqual(start("3.12"), [f"{install} {root / self.LOCKS[0]}", "studio.py"])
        self.assertEqual(start("3.12"), ["studio.py"])
        (root / self.LOCKS[0]).write_text("changed")
        self.assertEqual(start("3.12"), [f"{install} {root / self.LOCKS[0]}", "studio.py"])
        self.assertEqual(start("3.11"), [f"{install} {root / self.LOCKS[1]}", "studio.py"])
        with self.assertRaises(subprocess.CalledProcessError):
            start("3.14")

    def test_the_rented_machine_installs_from_the_lock(self):
        self.assertIn("--require-hashes --only-binary :all:", package_job.RUN_SH)
        for name in self.LOCKS[:2]:
            self.assertIn(name, package_job.CODE)
            self.assertIn(f"code/{name}", package_job.RUN_SH)


class DownloadInstructions(unittest.TestCase):
    """The app is unsigned: the file is checked before the user is told to lift macOS' block."""

    def test_the_check_comes_before_the_quarantine_command(self):
        repo = TRAINING.parent
        readme = (repo / "README.md").read_text()
        self.assertLess(readme.index("shasum -a 256 -c SHA256SUMS-macos-latest.txt"), readme.index("xattr -cr"))
        page = (repo / "website" / "src" / "components" / "download.tsx").read_text()
        self.assertLess(page.index("code={MAC_VERIFY_COMMAND}"), page.index("code={MAC_QUARANTINE_COMMAND}"))


if __name__ == "__main__":
    unittest.main()
