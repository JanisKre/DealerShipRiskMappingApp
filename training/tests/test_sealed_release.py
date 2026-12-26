"""Checks of the release on the sealed test set (sealed_release.py) and of what hub_publish.py lets out.

    cd training && .venv/bin/python -m unittest discover -s tests

From finished clicks to a verified Hub folder with made-up sites; export and counting are replaced
by small stand-ins, everything else is the real code.
"""

from __future__ import annotations

import contextlib
import io
import json
import shutil
import sys
import unittest
from pathlib import Path
from unittest import mock

from PIL import Image

sys.path.insert(0, str(Path(__file__).resolve().parent))
import test_sealed_score  # noqa: E402  (sandbox first)
import common  # noqa: E402
import hub_publish  # noqa: E402
import passport  # noqa: E402
import release_candidate as rc  # noqa: E402
import scrub  # noqa: E402
import sealed  # noqa: E402
import sealed_release  # noqa: E402
import sealed_score as score  # noqa: E402
import test_ledger  # noqa: E402
from test_pipeline import fake_checkpoint  # noqa: E402

RUN = "cand-unit"
VERSION = "2027-01-15"
VAL = ["HE-osm55555501", "BY-osm55555502", "NW-osm55555503"]


class ReleaseCase(test_sealed_score.ScoreCase):
    def setUp(self):
        super().setUp()
        for folder in (rc.CANDIDATES, common.RUNS / RUN):
            shutil.rmtree(folder, ignore_errors=True)
            self.addCleanup(shutil.rmtree, folder, ignore_errors=True)
        weights = common.RUNS / RUN / "weights" / "best.pt"
        weights.parent.mkdir(parents=True)
        weights.write_bytes(fake_checkpoint())
        self.weights = weights
        (common.RUNS / RUN / "args.yaml").write_text("epochs: 1\n")
        passport.write(RUN, {
            "run": RUN, "status": "finished", "created": "2027-01-10T10:00:00", "weightsSha256": common.sha256_file(weights),
            "parent": {"name": "yolo11s-obb.pt", "lineageSources": ["dota-pretraining"]}, "lineageSources": ["dota-pretraining", "osm-sites", "state-dop"],
            "dataset": {"trainSites": 100, "trainImages": 900}, "labelProposers": ["round-02"], "train": {"recipe": "release", "epochs": 1, "seed": 0, "imgsz": 640, "device": "cpu"},
        })
        self.baseline = rc.CANDIDATES.parent / "shipped" / "dealer_vehicles.onnx"
        self.addCleanup(shutil.rmtree, self.baseline.parent, ignore_errors=True)
        self.export(self.baseline.parent, b"shipped", "2026-12-22.2")
        train = common.DATA / "dataset" / "images" / "train"
        train.mkdir(parents=True)
        for state in ("BY", "HE", "SL"):
            (train / f"{state}-osm66666601__0_0.jpg").write_bytes(b"")
        common.DATA.joinpath("tile_meta.csv").unlink(missing_ok=True)
        self.own = self.boxes(miss={"T001": {1}})
        self.counted = []
        self.really_run = sealed_release.subprocess.run
        for target in (
            mock.patch.object(sealed_release.subprocess, "run", self.run_export),
            mock.patch.object(sealed_release, "app_benchmark", self.val),
            mock.patch.object(score, "model_boxes", self.model_boxes),
            mock.patch.object(score, "available", lambda: True),
            mock.patch.object(score, "BOXES_SCRIPT", "test"),
            mock.patch.object(rc, "fetch_years", lambda: __import__("collections").defaultdict(set, {"SL": {"2026"}, "BY": {"2026"}, "HE": {"2026"}})),
        ):
            target.start()
            self.addCleanup(target.stop)

    @staticmethod
    def export(folder: Path, content: bytes, version: str) -> None:
        folder.mkdir(parents=True, exist_ok=True)
        onnx = folder / "dealer_vehicles.onnx"
        onnx.write_bytes(content)
        onnx.with_suffix(".json").write_text(json.dumps({
            "schemaVersion": 1, "name": "dealer_vehicles", "version": version, "task": "obb", "imgsz": 640, "gsdM": 0.1, "classes": {"0": "vehicle"},
            "vehicleClasses": {"0": "car"}, "sha256": common.sha256_file(onnx), "defaultConfidence": 0.55, "trainingData": ["orthophotos"],
        }))

    def run_export(self, cmd, **kwargs):
        if "--out-dir" not in cmd:
            return self.really_run(cmd, **kwargs)
        self.export(Path(cmd[cmd.index("--out-dir") + 1]), b"new model", cmd[cmd.index("--version") + 1])

    @staticmethod
    def val(onnx, split, out, thresholds, run, **_):
        assert split == "val"
        rows = {s: {"expected": 50, "predicted": {"0.4": 50 + i, "0.5": 40}} for i, s in enumerate(VAL)}
        report = {"split": "val", "thresholds": [{"conf": 0.4}, {"conf": 0.5}], "mosaic": {"perSite": rows}}
        out.parent.mkdir(parents=True)
        common.write_json_atomic(out, report)
        return report

    def model_boxes(self, onnx, name, keys):
        self.counted.append(name)
        self.assertTrue(sealed.SCORED.exists(), "the set must be marked before a model sees it")
        return self.own if name == "candidate" else self.boxes()

    def command(self, *extra: str) -> tuple[int, str]:
        out = io.StringIO()
        argv = ["release_candidate.py", RUN, "--sealed", "--version", VERSION, "--baseline", str(self.baseline), "--repo-id", "o/dealer-vehicles-obb", *extra]
        with mock.patch.object(sys, "argv", argv), contextlib.redirect_stdout(out):
            try:
                rc.main()
                code = 0
            except SystemExit as stop:
                code = stop.code
        return code, out.getvalue()

    def ready(self) -> None:
        self.load()
        self.click_all()

    def released(self, *extra: str) -> Path:
        self.ready()
        self.assertEqual(self.command(*extra)[0], sealed_release.WAITING)
        self.answer(lambda q: "vehicle")
        code, text = self.command(*extra)
        self.assertEqual(code, 0, text)
        return rc.CANDIDATES / VERSION


class Release(ReleaseCase):
    def test_from_finished_clicks_to_a_verified_folder(self):
        self.ready()
        code, text = self.command()
        self.assertEqual(code, sealed_release.WAITING)
        self.assertNotRegex(text, r"\d %")  # no result before every answer is given
        self.answer(lambda q: "vehicle")
        self.assertEqual(self.command()[0], 0)
        out = rc.CANDIDATES / VERSION
        self.assertEqual(hub_publish.verify(out / "hub"), [])
        self.assertEqual(self.counted, ["candidate", "baseline"])  # once each, over both runs
        self.assertEqual([e["purpose"] for e in test_ledger.entries()], ["release-candidate-sealed"])
        names = {str(f.relative_to(out / "hub")) for f in (out / "hub").rglob("*") if f.is_file()}
        self.assertEqual(names, set(sealed_release.FILES) - {rc.EXAMPLE, rc.SAMPLE} | {"README.md", "SHA256SUMS", "eval/README.md"})
        self.assertEqual(self.command()[0], f"{out} is finished; --render-only rewrites its texts")

    def test_published_names_are_neutral_and_the_key_stays_here(self):
        out = self.released()
        for f in (out / "hub").rglob("*"):
            if f.is_file():
                self.assertNotRegex(f.read_bytes(), rb"osm\d{5}", f.name)
        self.assertEqual(set(json.loads((out / "site-keys.json").read_text())), set(VAL))
        self.assertEqual(set(json.loads((out / "hub" / "eval" / "app-val.json").read_text())["mosaic"]["perSite"]), {"V001", "V002", "V003"})
        self.assertEqual(set(json.loads((out / "hub" / "eval" / "sealed-test.json").read_text())["perSite"]), set(self.sections))

    def test_public_ids_are_an_explicit_choice(self):
        out = self.released("--site-keys", "osm")
        self.assertEqual(hub_publish.verify(out / "hub"), [])
        wanted = {f"{s['state']}-{s['id']}" for s in self.d["sites"]}
        self.assertEqual(set(json.loads((out / "hub" / "eval" / "sealed-test.json").read_text())["perSite"]), wanted)
        self.assertIn("public OpenStreetMap id", (out / "hub" / "DATA.md").read_text())

    def test_the_app_pin_is_prepared_and_not_switched(self):
        before = rc.RELEASE_PIN.read_bytes()
        out = self.released()
        pin, shipped = json.loads((out / "pin" / "model-release.json").read_text()), json.loads(before)
        self.assertEqual(rc.RELEASE_PIN.read_bytes(), before)
        self.assertEqual((pin["version"], pin["tag"]), (VERSION, f"model-dealer-vehicles-{VERSION}"))
        self.assertEqual({f["name"]: f["sha256"] for f in pin["files"]}, {n: common.sha256_file(out / "hub" / n) for n in ("dealer_vehicles.json", "dealer_vehicles.onnx")})
        self.assertEqual(pin["previous"][0]["version"], shipped["version"])
        self.assertNotIn("huggingFace", pin)
        self.assertIn("SL: ", (out / "pin" / f"{VERSION}.txt").read_text())
        self.assertIn(VERSION, (out / "pin" / "CHANGELOG.md").read_text())

    def test_a_second_version_is_refused_before_it_is_exported(self):
        self.released()
        with mock.patch.object(sealed_release, "prepare", side_effect=AssertionError("exported")):
            with mock.patch.object(sys, "argv", ["release_candidate.py", RUN, "--sealed", "--version", "2027-02-01", "--baseline", str(self.baseline)]), self.assertRaisesRegex(SystemExit, "used up"):
                rc.main()

    def test_texts_can_be_written_again_without_scoring(self):
        out = self.released()
        with mock.patch.object(sys, "argv", ["release_candidate.py", RUN, "--render-only", "--version", VERSION, "--repo-id", "p/other"]), contextlib.redirect_stdout(io.StringIO()):
            rc.main()
        self.assertIn("p/other", (out / "hub" / "README.md").read_text())
        self.assertEqual(hub_publish.verify(out / "hub"), [])
        self.assertEqual(self.counted, ["candidate", "baseline"])

    def test_a_bad_model_is_not_publishable(self):
        self.own = self.boxes(miss={k: set(range(0, 20, 2)) for k in self.sections})
        self.ready()
        self.command()
        self.answer(lambda q: "vehicle")
        self.assertEqual(self.command()[0], 1)
        hub = rc.CANDIDATES / VERSION / "hub"
        self.assertIn("Not a release", (hub / "README.md").read_text())
        problems = hub_publish.verify(hub)
        self.assertTrue(any("total-bias" in p and "error-per-site" in p for p in problems))
        self.assertFalse([p for p in problems if "claim" in p or "limit" in p])

    def test_without_the_shipped_model_or_clicks_nothing_is_marked(self):
        self.load()
        self.assertIn("0 sites are clicked", self.command()[0])
        self.click_all()
        with mock.patch.object(rc, "default_baseline", lambda: None):
            self.baseline = ""
            self.assertIn("--baseline", self.command()[0])
        self.assertFalse(sealed.SCORED.exists())
        self.assertFalse(rc.CANDIDATES.exists())

    def test_the_shipped_model_is_found_by_its_checksum(self):
        pin = common.DATA / "pin.json"
        self.addCleanup(pin.unlink)
        folder = rc.CANDIDATES / "2026-12-22.2" / "hub"
        self.export(folder, b"shipped", "2026-12-22.2")
        for wanted, found in ((common.sha256_file(folder / "dealer_vehicles.onnx"), folder / "dealer_vehicles.onnx"), ("0" * 64, None)):
            pin.write_text(json.dumps({"version": "2026-12-22.2", "files": [{"name": "dealer_vehicles.onnx", "sha256": wanted}]}))
            with mock.patch.object(rc, "RELEASE_PIN", pin):
                self.assertEqual(rc.default_baseline(), found)


class WhatMayLeave(ReleaseCase):
    """hub_publish.py verify, with checksums that fit: only the content is wrong."""

    def setUp(self):
        super().setUp()
        self.hub = self.released() / "hub"

    def change(self, name: str, content: bytes) -> list[str]:
        (self.hub / name).write_bytes(content)
        scrub.write_sums(self.hub)
        return hub_publish.verify(self.hub)

    def append(self, name: str, text: str) -> list[str]:
        return self.change(name, (self.hub / name).read_bytes() + text.encode())

    def edit_report(self, **sealed_values) -> list[str]:
        report = json.loads((self.hub / "eval" / "report.json").read_text())
        report["sealed"].update(sealed_values)
        return self.change("eval/report.json", json.dumps(report).encode())

    def test_only_the_listed_files(self):
        self.assertEqual(self.change("eval/notes.md", b"x"), ["files that do not belong into a release: eval/notes.md"])

    def test_the_lists_are_the_ones_of_the_release_tools(self):
        extra = {"README.md", "SHA256SUMS", "eval/README.md"}
        self.assertEqual(hub_publish.ALLOWED[None], set(rc.FILE_ROLES) | extra)
        self.assertEqual(hub_publish.ALLOWED["sealed"], set(sealed_release.FILES) | extra)

    def test_a_site_id_is_refused_without_repeating_it(self):
        for text, problem in ((" osm12345678", "OpenStreetMap id"), (" https://www.openstreetmap.org/way/123", "OpenStreetMap id"), (" HE-app0123456789", "site from the app")):
            before = (self.hub / "DATA.md").read_bytes()
            problems = self.append("DATA.md", text)
            self.assertEqual(len(problems), 1, problems)
            self.assertIn(problem, problems[0])
            self.assertNotIn("123", problems[0])
            self.change("DATA.md", before)

    def test_coordinates_are_refused(self):
        scores = json.loads((self.hub / "eval" / "app-val.json").read_text())
        self.assertEqual(self.change("eval/app-val.json", json.dumps({**scores, "lat": 50.1}).encode()), ["coordinates in eval/app-val.json"])

    def test_pictures_carry_no_metadata(self):
        image = Image.new("RGB", (8, 8))
        exif = Image.Exif()
        exif[0x010E] = "place"
        for options, wanted in (({}, []), ({"exif": exif}, ["metadata in example.jpg: EXIF or XMP"]), ({"comment": b"x"}, ["metadata in example.jpg: comment"])):
            data = io.BytesIO()
            image.save(data, "JPEG", **options)
            self.assertEqual(self.change("example.jpg", data.getvalue()), wanted)
        self.assertEqual(self.change("example.jpg", b"GIF89a"), ["metadata in example.jpg: neither JPEG nor PNG"])

    def test_one_percent_is_only_said_when_the_interval_supports_it(self):
        problem = "README.md names a limit for the error that the interval does not support"
        report = json.loads((self.hub / "eval" / "report.json").read_text())
        self.assertGreater(report["sealed"]["claim"], 0.01)
        self.assertEqual(self.append("README.md", "\nThe total is within 1 %.\n"), [problem])

    def test_a_claim_that_does_not_follow_from_its_interval_is_refused(self):
        self.assertIn("the claim in eval/report.json does not follow from its interval", self.edit_report(claim=0.01))

    def test_counts_that_do_not_add_up_are_refused(self):
        self.assertEqual(self.edit_report(vehicles=1), ["the counts per site do not add up to the result"])

    def test_an_accuracy_in_percent_is_refused(self):
        self.assertIn("states an accuracy", self.append("README.md", "\nIt is 99 % accurate.\n")[0])

    def test_the_error_per_site_stays_beside_the_total(self):
        card = (self.hub / "README.md").read_text().replace("A single lot is less certain", "Fine")
        self.assertEqual(self.change("README.md", card.encode()), ["the card does not give the error per site beside the total"])


class Claims(unittest.TestCase):
    def report(self, claim, interval):
        return {"sealed": {"claim": claim, "bias": -0.004, "biasInterval": interval, "perSiteError": 0.031}}

    def test_the_card_says_what_the_interval_supports(self):
        one, none = sealed_release.claim_lines(self.report(0.01, [-0.009, 0.004])), sealed_release.claim_lines(self.report(None, [-0.06, 0.05]))
        self.assertIn("within 1 %", one[0])
        self.assertNotIn("within", none[0])
        self.assertTrue(all("3.1 %" in lines[1] for lines in (one, none)))

    def test_a_clear_undercount_is_named(self):
        self.assertIn("too few", sealed_release.claim_lines(self.report(0.03, [-0.02, -0.001]))[0])


