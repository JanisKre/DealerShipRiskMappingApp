"""Checks of the evaluation, labelling and release tools that need no torch and no real data.

    cd training && .venv/bin/python -m unittest discover -s tests

Imports test_studio first, which points TRAINING_DATA_DIR at a throw-away sandbox.
Tests of modules that import torch (autolabel.py) are skipped where torch is missing (CI).
"""

from __future__ import annotations

import hashlib
import importlib.util
import io
import json
import os
import shutil
import sys
import tarfile
import tempfile
import threading
import unittest
import zipfile
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path
from types import SimpleNamespace
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parent))
import test_studio  # noqa: E402,F401  (sets the one sandbox env before any training module loads)
import checkpoints  # noqa: E402
import common  # noqa: E402
import geometry  # noqa: E402
import gold  # noqa: E402
import hub_publish  # noqa: E402
import licences  # noqa: E402
import passport  # noqa: E402
import release_candidate  # noqa: E402
import scrub  # noqa: E402
import snapshot  # noqa: E402
import stats  # noqa: E402
import test_ledger  # noqa: E402
import vlm_review  # noqa: E402
from reviewers.base import ReviewerError, check_url, parse_answers, post_json  # noqa: E402

HAS_TORCH = importlib.util.find_spec("torch") is not None and importlib.util.find_spec("ultralytics") is not None


class Stats(unittest.TestCase):
    def test_metrics_on_known_pairs(self):
        m = stats.metrics([(10, 12), (20, 18), (30, 30)])
        self.assertAlmostEqual(m["mae"], 4 / 3, places=6)
        self.assertAlmostEqual(m["wape"], 4 / 60, places=6)
        self.assertAlmostEqual(m["bias"], 0.0, places=6)

    def test_clopper_pearson_all_successes(self):
        lo, hi = stats.clopper_pearson(20, 20)
        self.assertAlmostEqual(lo, 0.8316, places=3)
        self.assertEqual(hi, 1.0)

    def test_bca_is_deterministic_and_brackets_the_estimate(self):
        pairs = [(10 + i, 10 + i + (i % 3) - 1) for i in range(30)]
        stat = lambda ps: stats.metrics(ps)["wape"]  # noqa: E731
        a = stats.bca_interval(pairs, stat, rounds=500)
        self.assertEqual(a, stats.bca_interval(pairs, stat, rounds=500))
        self.assertLessEqual(a[0], stat(pairs))
        self.assertGreaterEqual(a[1], stat(pairs))

    def test_paired_difference_of_identical_models_is_zero(self):
        exp = {f"s{i}": 10 + i for i in range(12)}
        pred = {s: v + (1 if i % 2 else -1) for i, (s, v) in enumerate(exp.items())}
        d = stats.paired_difference(exp, pred, dict(pred), sorted(exp), rounds=300)
        self.assertEqual(d["meanAbsErrorDifference"], 0)
        self.assertGreaterEqual(d["pSignFlip"], 0.99)

    def test_paired_difference_sees_a_clearly_better_model(self):
        exp = {f"s{i}": 20 for i in range(20)}
        good = {s: 20 for s in exp}
        bad = {s: 26 for s in exp}
        d = stats.paired_difference(exp, good, bad, sorted(exp), rounds=300)
        self.assertLess(d["interval"][1], 0)
        self.assertLess(d["pSignFlip"], 0.01)

    def test_holm_is_stricter_than_unadjusted(self):
        res = stats.holm({"a": 0.01, "b": 0.03, "c": 0.04})
        self.assertEqual(res, {"a": True, "b": False, "c": False})

    def test_lincoln_petersen(self):
        self.assertAlmostEqual(stats.lincoln_petersen(100, 100, 90), (101 * 101) / 91 - 1, places=6)


class Geometry(unittest.TestCase):
    def test_area_iou_clip(self):
        a = geometry.rect(0, 0, 10, 10)
        self.assertAlmostEqual(geometry.area(a), 100)
        self.assertAlmostEqual(geometry.iou(a, a), 1.0)
        self.assertAlmostEqual(geometry.iou(a, geometry.rect(20, 20, 30, 30)), 0.0)
        self.assertAlmostEqual(geometry.area(geometry.clip(a, geometry.rect(5, 5, 15, 15))), 25)

    def test_greedy_match_pairs_each_truth_once(self):
        truth = [geometry.rect(0, 0, 10, 10)]
        pred = [geometry.rect(0, 0, 10, 10), geometry.rect(1, 0, 11, 10)]
        self.assertEqual(geometry.greedy_match(pred, truth), [0, -1])

    def test_seam_halves_become_one_vehicle(self):
        left = geometry.rect(630, 100, 640, 120)  # tile (0, 0), reaches x = 640
        right = geometry.rect(640, 101, 655, 119)  # tile (0, 1)
        merged = geometry.merge_seam_boxes([(0, left, (0, 0)), (0, right, (0, 1))], 640)
        self.assertEqual(len(merged), 1)
        xs = [p[0] for p in merged[0][1]]
        self.assertAlmostEqual(min(xs), 630, delta=0.5)
        self.assertAlmostEqual(max(xs), 655, delta=0.5)

    def test_boxes_apart_from_the_seam_stay_separate(self):
        a = geometry.rect(600, 100, 620, 120)
        b = geometry.rect(640, 100, 655, 120)
        self.assertEqual(len(geometry.merge_seam_boxes([(0, a, (0, 0)), (0, b, (0, 1))], 640)), 2)


class Reviewers(unittest.TestCase):
    def test_parse_answers(self):
        text = "1: car\n2) no\n3 - large\nnoise\n4. Unsure because shadow"
        self.assertEqual(parse_answers(text), {1: "car", 2: "no", 3: "large_vehicle", 4: "unsure"})

    def test_check_url_allows_https_and_local_http_only(self):
        self.assertEqual(check_url("https://api.example.com/v1/"), "https://api.example.com/v1")
        self.assertEqual(check_url("http://127.0.0.1:11434/v1"), "http://127.0.0.1:11434/v1")
        self.assertEqual(check_url("http://localhost:1234"), "http://localhost:1234")
        for bad in ("http://example.com/v1", "file:///etc/passwd", "ftp://localhost/"):
            with self.assertRaises(ReviewerError):
                check_url(bad)

    def test_ollama_cloud_models_are_remote(self):
        from reviewers.base import Reviewer

        cloud = Reviewer("o", "openai", "gemma4:cloud", "http://localhost:11434/v1")
        self.assertFalse(cloud.local)
        self.assertEqual(cloud.host, "ollama.com")
        self.assertTrue(Reviewer("o", "openai", "qwen2.5vl:7b", "http://localhost:11434/v1").local)

    def test_the_key_does_not_follow_a_redirect(self):
        seen = []

        class Target(BaseHTTPRequestHandler):
            def log_message(self, *_):
                pass

            def do_GET(self):  # noqa: N802
                seen.append(dict(self.headers))
                self.send_response(200)
                self.send_header("Content-Length", "2")
                self.end_headers()
                self.wfile.write(b"{}")

            do_POST = do_GET  # noqa: N815

        target = HTTPServer(("127.0.0.1", 0), Target)

        class Redirect(Target):
            def do_POST(self):  # noqa: N802
                self.rfile.read(int(self.headers["Content-Length"]))
                self.send_response(int(self.path[1:]))
                self.send_header("Location", f"http://localhost:{target.server_port}/")
                self.send_header("Content-Length", "0")
                self.end_headers()

        first = HTTPServer(("127.0.0.1", 0), Redirect)
        for server in (target, first):
            threading.Thread(target=server.serve_forever, daemon=True).start()
            self.addCleanup(server.server_close)
            self.addCleanup(server.shutdown)
        for code in (301, 302, 303, 307, 308):
            with self.assertRaisesRegex(ReviewerError, "redirect"):
                post_json(f"http://127.0.0.1:{first.server_port}/{code}", {}, {"x-api-key": "test"}, 10)
        self.assertEqual(seen, [])
        self.assertEqual(post_json(f"http://127.0.0.1:{target.server_port}/", {}, {"x-api-key": "test"}, 10), {})

    def test_requests_fit_current_models(self):
        """Claude and OpenAI's reasoning models refuse a temperature; thinking counts against max_tokens."""
        from reviewers import anthropic, openai_compat
        from reviewers.base import Reviewer

        def body_of(module, reviewer, reply):
            with mock.patch.object(module, "post_json", return_value=reply) as post:
                self.assertEqual(module.review_sheet(reviewer, b"png", 1).answers, {1: "car"})
            return post.call_args.args[1]

        claude = body_of(anthropic, Reviewer("c", "anthropic", "claude-haiku-5-5", "https://api.anthropic.com"), {"content": [{"type": "thinking", "thinking": ""}, {"type": "text", "text": "1 car"}]})
        self.assertNotIn("temperature", claude)
        self.assertGreater(claude["max_tokens"], 4096)
        chat = {"choices": [{"message": {"content": "1 car"}}]}
        self.assertNotIn("temperature", body_of(openai_compat, Reviewer("o", "openai", "gpt-6-luna", "https://api.openai.com/v1"), chat))
        self.assertEqual(body_of(openai_compat, Reviewer("l", "openai", "qwen2.5vl:7b", "http://localhost:11434/v1"), chat)["temperature"], 0)

    def test_only_well_scored_no_answers_are_trusted(self):
        vlm_review.REVIEWS.mkdir(parents=True, exist_ok=True)
        rows = [
            {"kind": "small", "answer": "no", "n": 90, "right": 90, "wilsonLower": 0.96},
            {"kind": "check", "answer": "no", "n": 40, "right": 40, "wilsonLower": 0.91},
            {"kind": "large", "answer": "no", "n": 10, "right": 10, "wilsonLower": 0.72},
            {"kind": "edge", "answer": "car", "n": 80, "right": 80, "wilsonLower": 0.95},
        ]
        (vlm_review.REVIEWS / "score-unit.json").write_text(json.dumps({"rows": rows}))
        self.assertEqual(vlm_review.decidable_kinds("unit"), {"small"})
        self.assertEqual(vlm_review.decidable_kinds("nobody"), set())


class Ledger(unittest.TestCase):
    def setUp(self):
        test_ledger.LEDGER.unlink(missing_ok=True)

    def test_every_look_is_recorded(self):
        test_ledger.record(sha256="a" * 64, weights="x.onnx", purpose="release-candidate", sites=3, partial=True, pipeline="app-mosaic")
        test_ledger.record(sha256="a" * 64, weights="x.onnx", purpose="compare", sites=3, partial=True, pipeline="ultralytics")
        self.assertEqual(len(test_ledger.entries()), 2)
        self.assertEqual(len(test_ledger.looks("a" * 64, "release-candidate")), 1)
        self.assertEqual(test_ledger.looks("b" * 64), [])


class Snapshot(unittest.TestCase):
    @unittest.skipUnless(shutil.which("git"), "git missing")
    def test_take_commits_label_files(self):
        common.RAW.mkdir(parents=True, exist_ok=True)
        (common.RAW / "HE-osm1__0_0.json").write_text(json.dumps({"shapes": []}))
        first = snapshot.take("unit 1")
        self.assertRegex(first, r"^[0-9a-f]{40}$")
        self.assertEqual(snapshot.current_id(), first)
        (common.RAW / "HE-osm1__0_0.json").write_text(json.dumps({"shapes": [1]}))
        self.assertNotEqual(snapshot.take("unit 2"), first)

    @unittest.skipUnless(shutil.which("git"), "git missing")
    def test_take_records_files_directly_under_a_double_star_folder(self):
        gold_sites = common.DATA / "gold" / "sites.txt"
        gold_sites.parent.mkdir(parents=True, exist_ok=True)
        gold_sites.write_text("HE-osm1\n")
        try:
            sid = snapshot.take("unit gold")
            self.assertIn("gold/sites.txt", snapshot.git("show", "--name-only", "--format=", sid).split())
        finally:
            gold_sites.unlink()


class Gold(unittest.TestCase):
    def test_perfect_assisted_labels_have_no_miss_and_no_bias(self):
        g = {f"HE-osm{i}__0_0": [geometry.rect(0, 0, 10, 20), geometry.rect(30, 0, 40, 20)] for i in range(5)}
        r = gold.compare_passes(g, g)
        self.assertEqual(r["missRate"], 0)
        self.assertEqual(r["countBias"], 0)
        self.assertEqual(r["f1"], 1.0)

    def test_a_missed_vehicle_shows_as_miss_and_negative_bias(self):
        g = {f"HE-osm{i}__0_0": [geometry.rect(0, 0, 10, 20), geometry.rect(30, 0, 40, 20)] for i in range(5)}
        t = {k: v[:1] for k, v in g.items()}
        r = gold.compare_passes(t, g)
        self.assertAlmostEqual(r["missRate"], 0.5)
        self.assertAlmostEqual(r["countBias"], -0.5)

    def test_merge_accepts_shared_boxes_and_asks_about_the_rest(self):
        shared, only_a, only_b = geometry.rect(0, 0, 10, 20), geometry.rect(30, 0, 40, 20), geometry.rect(60, 0, 70, 20)
        tiles, n = gold.merge_passes({"HE-osm1__0_0": [shared, only_a]}, {"HE-osm1__0_0": [shared, only_b]}, "a", gold.ASSISTED)
        boxes = tiles["HE-osm1__0_0"]
        self.assertEqual(n, 2)
        self.assertEqual([(b["bucket"], b["proposedBy"]) for b in boxes], [("sure", "both"), ("check", "a"), ("check", gold.ASSISTED)])

    def test_batches_draw_only_uncovered_test_sites(self):
        sites = {f"ZY-osm{i}" for i in range(5)}
        with mock.patch.object(gold, "test_sites", return_value=sites), mock.patch.object(gold, "reviewed_sites", return_value=sites):
            try:
                gold.cmd_batch(SimpleNamespace(name="unit-b1", count=2, seed=7))
                gold.cmd_batch(SimpleNamespace(name="unit-b2", count=None, seed=7))
                first = set(gold.gold_sites(gold.base_dir("unit-b1")))
                rest = set(gold.gold_sites(gold.base_dir("unit-b2")))
                self.assertEqual(len(first), 2)
                self.assertEqual(first | rest, sites - set(gold.GOLD_SITES.read_text().split() if gold.GOLD_SITES.exists() else []))
                self.assertFalse(first & rest)
                with self.assertRaises(SystemExit):  # nothing left to draw
                    gold.cmd_batch(SimpleNamespace(name="unit-b3", count=None, seed=7))
            finally:
                shutil.rmtree(gold.BATCHES, ignore_errors=True)

    def test_batch_names_are_checked(self):
        with self.assertRaises(SystemExit):
            gold.base_dir("../outside")

    def test_adopt_replaces_test_labels_and_records_provenance(self):
        site, stem = "ZX-osm42", "ZX-osm42__0_0"
        base = gold.base_dir("unit-adopt")
        folder = base / gold.ADJUDICATED / "raw"
        folder.mkdir(parents=True)
        common.RAW.mkdir(parents=True, exist_ok=True)
        (base / "sites.txt").write_text(f"{site}\n")
        reconciled = {"checked": True, "shapes": [{"shape_type": "rotation", "label": "car", "points": [[0, 0], [10, 0], [10, 20], [0, 20]]}], "imagePath": f"{stem}.jpg"}
        (folder / f"{stem}.json").write_text(json.dumps(reconciled))
        (base / gold.ADJUDICATED / gold.ADJUDICATION_RECORD).write_text(json.dumps({"a": "a", "b": gold.ASSISTED, "independent": False}))
        (common.RAW / f"{stem}.jpg").write_bytes(b"")
        (common.RAW / f"{stem}.json").write_text(json.dumps({"checked": True, "shapes": [], "imagePath": f"{stem}.jpg"}))
        sidecar = common.DATA / "autolabel" / f"{stem}.json"
        sidecar.parent.mkdir(parents=True, exist_ok=True)
        sidecar.write_text(json.dumps({**gold.empty_tile(f"{stem}.jpg"), "done": True}))
        try:
            with mock.patch.object(gold, "test_sites", return_value={site}):
                self.assertEqual(gold.adopt_labels(base, "unit-adopt", None), [site])
                self.assertEqual(json.loads((common.RAW / f"{stem}.json").read_text()), reconciled)
                self.assertEqual([b["corners"] for b in json.loads(sidecar.read_text())["boxes"]], [reconciled["shapes"][0]["points"]])
                record = gold.provenance()[site]
                self.assertEqual(record["method"], "one blind pass, reconciled with the assisted labels")
                self.assertEqual(gold.relabelled_test_sites(), {site})
                with self.assertRaises(SystemExit):  # adopted once
                    gold.adopt_labels(base, "unit-adopt", None)
        finally:
            shutil.rmtree(gold.BATCHES, ignore_errors=True)
            gold.PROVENANCE.unlink(missing_ok=True)
            sidecar.unlink(missing_ok=True)
            for suffix in (".jpg", ".json"):
                (common.RAW / f"{stem}{suffix}").unlink(missing_ok=True)

    def test_only_a_measured_label_error_gets_the_exception_and_stays_failed(self):
        rows = [{"gate": "gold-labels", "passed": False}, {"gate": "wape", "passed": True}]
        waived = release_candidate.apply_waivers(rows, {"assistedVsGold": {"missRate": 0.08}})
        self.assertFalse(waived[0]["passed"])
        self.assertTrue(release_candidate.publishable(waived))
        self.assertFalse(release_candidate.publishable(release_candidate.apply_waivers(rows, None)))
        self.assertFalse(release_candidate.publishable(release_candidate.apply_waivers([{"gate": "bias", "passed": False}], {"assistedVsGold": {"missRate": 0.08}})))

    def test_comparison_is_split_by_label_quality(self):
        with tempfile.TemporaryDirectory() as d:
            ev = Path(d) / "eval"
            ev.mkdir()
            truth = {f"HE-osm{i}": 100 for i in range(6)}
            def app(conf, counts):
                return {"thresholds": [{"conf": conf}], "mosaic": {"perSite": {s: {"expected": 100, "predicted": {str(conf): n}} for s, n in counts.items()}}}
            mine = {s: 90 if i < 2 else 100 for i, s in enumerate(truth)}
            old = {s: 100 if i < 2 else 92 for i, s in enumerate(truth)}
            (ev / "app-test.json").write_text(json.dumps(app(0.5, mine)))
            (ev / "baseline-test.json").write_text(json.dumps(app(0.3, old)))
            (ev / "ultralytics-test.json").write_text(json.dumps({"perSite": {s: {"expected": 100, "predicted": {"0.5": 80}, "matched": {"0.5": 72}} for s in truth}}))
            summ = lambda ids: release_candidate.subset_summary(truth, mine, ids)  # noqa: E731
            gold = {"HE-osm0", "HE-osm1"}
            r = {"conf": 0.5, "testPrimary": summ(gold), "testOther": summ(set(truth) - gold), "test": summ(set(truth)), "baselineName": "old at 0.3", "gold": {"assistedVsGold": {"perSite": {s: {} for s in gold}}}}
            release_candidate.add_comparisons(Path(d), r)
        self.assertEqual(r["comparison"]["primary"]["paired"]["meanAbsErrorDifference"], 10)
        self.assertEqual(r["comparison"]["other"]["paired"]["meanAbsErrorDifference"], -8)
        self.assertEqual(r["tileQualityPrimary"], {"precision": 0.9, "recall": 0.72})
        self.assertIn("a disadvantage of up to", "\n".join(release_candidate.comparison_lines(r)))

    def test_primary_gates_fail_without_gold_sites(self):
        self.assertFalse(any(g["passed"] for g in release_candidate.primary_gates(None)))

    def test_card_leads_with_the_gold_sites_and_states_the_exception(self):
        expected = {f"HE-osm{i}": 100 for i in range(6)}
        predicted = {s: 100 + i for i, s in enumerate(sorted(expected))}
        ids = set(sorted(expected)[:2])
        summ = lambda sites: release_candidate.subset_summary(expected, predicted, sites)  # noqa: E731
        measured = {"sites": 2, "missRate": 0.0789, "countBias": -0.0225, "countBiasInterval": [-0.0376, -0.0115]}
        report = {
            "version": "v", "conf": 0.35, "test": summ(set(expected)), "testPrimary": summ(ids), "testOther": summ(set(expected) - ids),
            "gates": [{"gate": "gold-labels", "passed": False, "detail": "miss 7.89%", "waived": "measured"}],
            "files": {}, "passport": {"created": "2026-12-14T04:33:00", "parent": {"name": "yolo11s-obb.pt", "kind": "base"}, "lineageSources": []}, "trainSummary": "t", "trainSites": 1, "testLooks": 1,
            "gold": {"assistedVsGold": measured, "adjudication": {"a": "a", "b": "assisted", "independent": False}, "gold": "adjudicated"},
            "testLabels": {"sites": 6, "methods": {"assisted": 4, "reconciled": 2}, "auditedTiles": 24}, "strata": {},
        }
        card = release_candidate.render_card(report, "o/r")
        self.assertIn("Documented exception", card)
        self.assertNotIn("Not a release", card)
        self.assertIn("(2 held-out test sites)", card)
        # What it does, the result and the usage come first; the exception stands under label quality.
        order = ["# Dealer Vehicles OBB", "## Results at a glance", "## Usage", "## Evaluation", "### Label quality", "Documented exception", "## Files"]
        self.assertEqual(sorted(order, key=card.index), order)
        self.assertLess(card.index("2 best-labelled sites (headline)"), card.index("Other 4 sites"))
        self.assertIn("-2.2 %", card)
        self.assertIn("On 24 of their tiles", card)
        self.assertIn("Modified version of Ultralytics `yolo11s-obb`: fine-tuned on German dealership orthophotos on 2026-12-14", card)
        self.assertNotIn("unbiased", card)
        # Without the notes the card neither promises a sample picture nor names the start weights' scores.
        self.assertIn('image = "lot_10cm.png"', card)
        self.assertNotIn("Before fine-tuning", card)
        self.assertNotIn("thumbnail:", card)
        hub = Path(tempfile.mkdtemp(prefix="hub-texts-"))
        try:
            (hub / "eval").mkdir()
            report["scrubbed"] = {"best.pt": {"scored": "a" * 64, "published": "b" * 64}}
            (hub / "dealer_vehicles.json").write_text(json.dumps({"version": "v", "sha256": "c" * 64}))
            release_candidate.rename_version(hub, report, "2026-12-22")
            with self.assertRaises(SystemExit):
                release_candidate.rename_version(hub, report, "../x")
            for repo in ("first/repo", "second/repo"):
                release_candidate.write_hub_texts(hub, report, repo)
            self.assertEqual(json.loads((hub / "dealer_vehicles.json").read_text()), {"version": "2026-12-22", "sha256": "c" * 64})
            self.assertIn("Version 2026-12-22 ", (hub / "README.md").read_text())
            self.assertIn("working title `v`", (hub / "eval" / "README.md").read_text())
            self.assertIn("second/repo", (hub / "README.md").read_text())
            self.assertNotIn("was scored as", (hub / "README.md").read_text())
            self.assertNotIn("first/repo", (hub / "README.md").read_text() + (hub / "CITATION.cff").read_text())
            for name, digest in hub_publish.read_sums(hub).items():
                self.assertEqual(common.sha256_file(hub / name), digest)
        finally:
            shutil.rmtree(hub, ignore_errors=True)

    def test_card_notes_add_the_start_weights_and_a_runnable_example(self):
        expected = {f"HE-osm{i}": 100 for i in range(6)}
        summ = lambda sites: release_candidate.subset_summary(expected, {s: 95 for s in expected}, sites)  # noqa: E731
        report = {
            "version": "2026-12-22.4", "conf": 0.55, "test": summ(set(expected)), "testPrimary": summ({"HE-osm0", "HE-osm1"}), "testOther": None,
            "gates": [], "files": {}, "passport": {"created": "2026-12-14T04:33:00", "parent": {"name": "yolo11s-obb.pt", "kind": "base"}, "lineageSources": []},
            "trainSummary": "t", "trainSites": 1, "strata": {}, "tileQualityPrimary": {"precision": 0.961, "recall": 0.893},
        }
        notes = json.loads((common.ROOT / "cards" / "2026-12-22.4.json").read_text())
        notes.pop("absentRate")
        release_candidate.apply_card_notes(report, notes)
        card = release_candidate.render_card(report, "o/r")
        self.assertIn("| Total count error (WAPE) | **5.0 %** | 5.0 % to 5.0 % | 12.0 % |", card)
        self.assertIn("lowered the WAPE from 12.0 % to 5.0 % on the 2 best-labelled sites and from 14.0 % to 5.0 % on all 6 sites", card)
        self.assertLess(card.index("## Results at a glance"), card.index("### Comparison with the start weights"))
        self.assertIn('image = hf_hub_download("o/r", "sample.jpg")', card)
        self.assertIn("It prints 83:", card)
        compile(card.split("```python\n")[1].split("```")[0], "card", "exec")
        header = card.split("---\n")[1]
        self.assertIn("thumbnail: https://huggingface.co/o/r/resolve/main/example.jpg", header)
        self.assertIn("name: 'Recall in %, higher is better', value: 89.3", header)
        self.assertIn("version = {2026-12-22.4}", card)

    def test_a_clear_undercount_is_named(self):
        note = release_candidate.bias_note({"sites": 20, "bias": -0.0372, "intervals": {"bias": [-0.0645, -0.0137]}})
        self.assertIn("The model undercounts, and this does not average out", note)
        self.assertIn("No clear count bias", release_candidate.bias_note({"sites": 20, "bias": -0.01, "intervals": {"bias": [-0.03, 0.01]}}))

    def test_gold_gate_passes_on_a_passing_check_or_a_fully_relabelled_test_split(self):
        failed = {"passed": False, "decision": "label-test-blind", "assistedVsGold": {"missRate": 0.08, "countBias": -0.02}}
        tests = {"HE-osm1", "HE-osm2"}
        self.assertTrue(release_candidate.gold_gate({**failed, "passed": True}, tests, set())["passed"])
        self.assertFalse(release_candidate.gold_gate(failed, tests, {"HE-osm1"})["passed"])
        self.assertIn("1 of 2 test sites relabelled", release_candidate.gold_gate(failed, tests, {"HE-osm1"})["detail"])
        self.assertTrue(release_candidate.gold_gate(failed, tests, tests)["passed"])
        self.assertFalse(release_candidate.gold_gate(None, set(), set())["passed"])

    def test_assisted_and_adjudicated_are_reserved_annotator_names(self):
        for name in (gold.ADJUDICATED, gold.ASSISTED):
            with self.assertRaises(SystemExit):
                gold.cmd_prepare(mock.Mock(annotator=name))


class Lineage(unittest.TestCase):
    def test_research_only_sources(self):
        self.assertEqual(licences.research_only(["state-dop", "dlr-3k", "osm-sites"]), ["dlr-3k"])

    def test_unknown_base_weights_have_unknown_ancestry(self):
        with tempfile.TemporaryDirectory() as tmp:
            base = Path(tmp) / "mystery.pt"
            base.write_bytes(b"x")
            parent = passport.parent_of(str(base))
            self.assertIn("unknown-ancestry", parent.get("lineageSources", []))

    def test_dota_obb_start_weights_are_named_as_such(self):
        self.assertEqual(passport.parent_of("yolo11s-obb.pt")["lineageSources"], ["dota-pretraining"])


def fake_checkpoint(imports: str = "ccollections\nOrderedDict\n") -> bytes:
    """A zip like torch.save writes, whose pickle imports the given name."""
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as z:
        z.writestr(zipfile.ZipInfo("best/data.pkl"), f"{imports}.")
    return buf.getvalue()


def make_hub(folder: Path, *, lineage: list[str] | None = None, publishable: bool = True) -> Path:
    """A minimal release-candidate hub folder with a valid SHA256SUMS."""
    hub = folder / "hub"
    (hub / "eval").mkdir(parents=True)
    onnx = b"fake onnx"
    (hub / "dealer_vehicles.onnx").write_bytes(onnx)
    manifest = {
        "schemaVersion": 1, "name": "dealer_vehicles", "version": "2026-12-08-unit", "task": "obb", "imgsz": 640, "gsdM": 0.1,
        "classes": {"0": "car"}, "vehicleClasses": {"0": "car"}, "sha256": hashlib.sha256(onnx).hexdigest(), "defaultConfidence": 0.3,
        "trainingData": ["state orthophotos"],
    }
    (hub / "dealer_vehicles.json").write_text(json.dumps(manifest))
    weights = fake_checkpoint()
    (hub / "best.pt").write_bytes(weights)
    (hub / "passport.json").write_text(json.dumps({"lineageSources": lineage if lineage is not None else ["state-dop", "osm-sites"], "weightsSha256": hashlib.sha256(weights).hexdigest()}))
    gates = [{"gate": "wape", "passed": publishable}]
    (hub / "eval" / "report.json").write_text(json.dumps({"version": "2026-12-08-unit", "publishable": publishable, "testPartial": False, "gates": gates}))
    for name in ("LICENSE", "NOTICE", "CITATION.cff"):
        (hub / name).write_text(name)
    (hub / "README.md").write_text("---\nlicense: agpl-3.0\nlibrary_name: ultralytics\n---\n# card\n")
    sums = {str(f.relative_to(hub)): common.sha256_file(f) for f in sorted(hub.rglob("*")) if f.is_file()}
    (hub / "SHA256SUMS").write_text("".join(f"{v}  {k}\n" for k, v in sums.items()))
    return hub


class HubPublish(unittest.TestCase):
    def setUp(self):
        self.tmp = Path(tempfile.mkdtemp(prefix="hub-test-"))

    def tearDown(self):
        shutil.rmtree(self.tmp, ignore_errors=True)

    def test_a_good_folder_passes(self):
        self.assertEqual(hub_publish.verify(make_hub(self.tmp)), [])

    def test_a_changed_file_is_caught(self):
        hub = make_hub(self.tmp)
        (hub / "best.pt").write_bytes(b"other")
        self.assertTrue(any("checksum mismatch: best.pt" in p for p in hub_publish.verify(hub)))

    def test_an_extra_file_is_caught(self):
        hub = make_hub(self.tmp)
        (hub / "secret.txt").write_text("x")
        self.assertIn("not in SHA256SUMS: secret.txt", hub_publish.verify(hub))

    def test_research_only_lineage_is_refused(self):
        problems = hub_publish.verify(make_hub(self.tmp, lineage=["state-dop", "dlr-3k"]))
        self.assertTrue(any("research-only" in p for p in problems))

    def test_a_model_that_saw_sites_from_the_app_is_refused(self):
        hub = make_hub(self.tmp, lineage=["state-dop", "app-corrections"])
        self.assertTrue(any("sites from the app" in p for p in hub_publish.verify(hub)))

    def test_unpublishable_report_is_refused(self):
        problems = hub_publish.verify(make_hub(self.tmp, publishable=False))
        self.assertTrue(any("not publishable" in p for p in problems))

    def hub_with_gate(self, gate: dict, card: str) -> Path:
        hub = make_hub(self.tmp)
        report = json.loads((hub / "eval" / "report.json").read_text())
        (hub / "eval" / "report.json").write_text(json.dumps({**report, "gates": [gate]}))
        (hub / "README.md").write_text("---\nlicense: agpl-3.0\nlibrary_name: ultralytics\n---\n" + card)
        sums = {str(f.relative_to(hub)): common.sha256_file(f) for f in sorted(hub.rglob("*")) if f.is_file() and f.name != "SHA256SUMS"}
        (hub / "SHA256SUMS").write_text("".join(f"{v}  {k}\n" for k, v in sums.items()))
        return hub

    def test_a_disclosed_label_exception_passes(self):
        self.assertEqual(hub_publish.verify(self.hub_with_gate({"gate": "gold-labels", "passed": False, "waived": "why"}, "> **Documented exception:** x")), [])

    def test_a_hidden_label_exception_is_refused(self):
        self.assertTrue(any("does not state" in p for p in hub_publish.verify(self.hub_with_gate({"gate": "gold-labels", "passed": False, "waived": "why"}, "# card"))))

    def test_no_other_gate_can_be_waived(self):
        self.assertTrue(any("without a permitted" in p for p in hub_publish.verify(self.hub_with_gate({"gate": "wape", "passed": False, "waived": "why"}, "Documented exception"))))

    def test_a_notice_without_a_year_is_refused(self):
        hub = make_hub(self.tmp)
        (hub / "NOTICE").write_text(licences.attribution("BW"))
        scrub.write_sums(hub)
        self.assertTrue(any("NOTICE lacks the year" in p for p in hub_publish.verify(hub)))
        (hub / "NOTICE").write_text(licences.attribution("BW", {"2026"}))
        scrub.write_sums(hub)
        self.assertEqual(hub_publish.verify(hub), [])

    def test_a_local_path_is_refused_without_repeating_it(self):
        hub = make_hub(self.tmp)
        (hub / "args.yaml").write_text("data: /Users/someone/x/dataset.yaml\n")
        scrub.write_sums(hub)
        problems = hub_publish.verify(hub)
        self.assertEqual(problems, ["local path in args.yaml (run scrub.py on the folder)"])

    def test_bundle_round_trip_is_reproducible(self):
        hub = make_hub(self.tmp)
        a = hub_publish.bundle(hub, self.tmp / "a.tar.gz")
        b = hub_publish.bundle(hub, self.tmp / "b.tar.gz")
        self.assertEqual(a.read_bytes(), b.read_bytes())
        out = hub_publish.unpack(a, self.tmp / "out")
        self.assertEqual(hub_publish.verify(out), [])

    def test_unpack_refuses_paths_outside_hub(self):
        archive = self.tmp / "evil.tar.gz"
        with tarfile.open(archive, "w:gz") as tar:
            info = tarfile.TarInfo("hub/../../escape.txt")
            info.size = 1
            tar.addfile(info, io.BytesIO(b"x"))
        with self.assertRaises(SystemExit):
            hub_publish.unpack(archive, self.tmp / "out")
        self.assertFalse((self.tmp / "escape.txt").exists())

    def test_only_a_missing_revision_counts_as_a_free_hub_tag(self):
        class Missing(Exception):
            pass

        def ask(outcome):
            def metadata(url, token):
                if url.endswith("@main") and outcome != "no access":
                    return None
                if outcome == "free":
                    raise Missing
                if outcome != "taken":
                    raise PermissionError(outcome)

            hub = SimpleNamespace(get_hf_file_metadata=metadata, hf_hub_url=lambda repo, name, revision: f"{repo}/{name}@{revision}")
            with mock.patch.dict(sys.modules, {"huggingface_hub": hub, "huggingface_hub.errors": SimpleNamespace(RevisionNotFoundError=Missing)}):
                return hub_publish.hub_tag_exists("o/r", "model-x", "t")

        self.assertFalse(ask("free"))
        self.assertTrue(ask("taken"))
        for refused in ("no access", "401"):
            with self.assertRaises(PermissionError):
                ask(refused)

    def upload_with_fake_hub(self, *, current: str | None, tag_status: int | None) -> tuple[str, list]:
        class HubError(Exception):
            def __init__(self, status):
                super().__init__(status)
                self.response = SimpleNamespace(status_code=status)

        calls = []

        class Api:
            def __init__(self, token): ...

            def upload_folder(self, **kw):
                calls.append("upload")
                return SimpleNamespace(oid="abc123")

            def create_tag(self, *a, **kw):
                calls.append("tag")
                if tag_status:
                    raise HubError(tag_status)

        modules = {"huggingface_hub": SimpleNamespace(HfApi=Api), "huggingface_hub.errors": SimpleNamespace(HfHubHTTPError=HubError)}
        with (
            mock.patch.dict(sys.modules, modules),
            mock.patch.dict(os.environ, {"HF_TOKEN": "t"}),
            mock.patch.object(hub_publish, "hub_tag_exists", return_value=False),
            mock.patch.object(hub_publish, "hub_version", return_value=current),
        ):
            return hub_publish.upload(make_hub(self.tmp), "o/r", "model-dealer-vehicles-2026-12-08-unit"), calls

    def test_a_checkpoint_with_foreign_imports_is_not_published(self):
        hub = make_hub(self.tmp)
        (hub / "best.pt").write_bytes(fake_checkpoint("ctorch.hub\nload\n"))
        sha = common.sha256_file(hub / "best.pt")
        passport_file = hub / "passport.json"
        passport_file.write_text(json.dumps({**json.loads(passport_file.read_text()), "weightsSha256": sha}))
        scrub.write_sums(hub)
        self.assertEqual(hub_publish.verify(hub), ["best.pt: imports torch.hub.load"])

    def test_email_address_is_refused(self):
        hub = make_hub(self.tmp)
        self.assertEqual(hub_publish.verify(hub), [])
        (hub / "NOTICE").write_text("contact someone@example.org")
        sums = {**hub_publish.read_sums(hub), "NOTICE": common.sha256_file(hub / "NOTICE")}
        (hub / "SHA256SUMS").write_text("".join(f"{v}  {k}\n" for k, v in sums.items()))
        self.assertEqual(hub_publish.verify(hub), ["e-mail address in NOTICE"])

    def test_upload_without_the_right_to_tag_names_the_commit(self):
        done, calls = self.upload_with_fake_hub(current="2026-11-19", tag_status=401)
        self.assertEqual(calls, ["upload", "tag"])
        self.assertIn("abc123, without a Hub tag", done)

    def test_upload_tags_when_the_token_may(self):
        self.assertIn("tagged model-", self.upload_with_fake_hub(current=None, tag_status=None)[0])

    def test_another_tag_error_still_fails(self):
        with self.assertRaises(SystemExit):
            self.upload_with_fake_hub(current=None, tag_status=500)

    def test_the_same_or_an_older_version_is_not_uploaded(self):
        for current in ("2026-12-08-unit", "2027-01-01"):
            with self.subTest(current), self.assertRaises(SystemExit) as e:
                self.upload_with_fake_hub(current=current, tag_status=None)
            self.assertIn("is not newer", str(e.exception))
            shutil.rmtree(self.tmp / "hub")

    def test_revisions_of_a_day_are_ordered_by_number(self):
        order = ["2026-11-19-round-02", "2026-12-22", "2026-12-22.1", "2026-12-22.2", "2026-12-22.10", "2027-01-01"]
        self.assertEqual(sorted(reversed(order), key=hub_publish.version_key), order)

    def test_upload_checks_tag_and_token_before_any_network(self):
        hub = make_hub(self.tmp)
        with mock.patch.dict("os.environ", {}, clear=True):
            with self.assertRaises(SystemExit):
                hub_publish.upload(hub, "owner/repo", "v1.0.0")
            with self.assertRaises(SystemExit):
                hub_publish.upload(hub, "owner/repo", "model-dealer-vehicles-2026-12-08-unit")  # no HF_TOKEN
        with mock.patch.dict("os.environ", {"HF_TOKEN": "x"}):
            with self.assertRaises(SystemExit):
                hub_publish.upload(hub, "owner/repo", "model-dealer-vehicles-other-version")


class Scrub(unittest.TestCase):
    REPO = "/Users/someone/GitHub/DealerShipRiskMappingApp"

    def setUp(self):
        self.tmp = Path(tempfile.mkdtemp(prefix="scrub-test-"))

    def tearDown(self):
        shutil.rmtree(self.tmp, ignore_errors=True)

    def test_paths_become_relative_or_lose_the_account(self):
        cases = {
            f"trained on {self.REPO}/training/dataset.yaml": "trained on training/dataset.yaml",
            f'{{"root": "{self.REPO}"}}': '{"root": "."}',
            f"{self.REPO}/.claude/worktrees/some-name/training/runs": "training/runs",
            "/home/someone/models/best.pt": "<local>/best.pt",
            "C:\\Users\\someone\\best.pt": "<local>/best.pt",
            f"{self.REPO}-old/best.pt": "<local>/best.pt",
            "https://github.com/JanisKre/DealerShipRiskMappingApp.git": "https://github.com/JanisKre/DealerShipRiskMappingApp.git",
        }
        for text, want in cases.items():
            self.assertEqual(scrub.clean(text), want)
            self.assertIsNone(scrub.LOCAL_PATH.search(scrub.clean(text)))

    def test_hashes_follow_the_scrubbed_files(self):
        hub = make_hub(self.tmp)
        old = f"weights {self.REPO}/training/runs".encode()
        old_sha = hashlib.sha256(old).hexdigest()
        (hub / "best.pt").write_bytes(old)
        (hub / "passport.json").write_text(json.dumps({"lineageSources": ["state-dop"], "weightsSha256": old_sha, "train": {"data": f"{self.REPO}/training/dataset.yaml"}}))
        (hub / "eval" / "app-test.json").write_text(json.dumps({"sha256": old_sha}))
        report = json.loads((hub / "eval" / "report.json").read_text())
        (hub / "eval" / "report.json").write_text(json.dumps({**report, "files": {"best.pt": old_sha, "passport.json": common.sha256_file(hub / "passport.json")}}))
        rows = "".join(f"| `{n}` | `{common.sha256_file(hub / n)}` |\n" for n in ("best.pt", "passport.json", "eval/report.json"))
        (hub / "README.md").write_text("---\nlicense: agpl-3.0\nlibrary_name: ultralytics\n---\n" + rows + "\n## Usage\n")
        fake = lambda path: path.write_bytes(scrub.clean(path.read_text()).encode())  # noqa: E731
        with mock.patch.dict(scrub.SCRUBBERS, {".pt": fake}):
            changed = scrub.scrub_hub(hub)
        scrub.write_sums(hub)
        with mock.patch.object(checkpoints, "problems", return_value=[]):  # best.pt is plain text here
            self.assertEqual(hub_publish.verify(hub), [])
        self.assertEqual(changed["best.pt"], {"scored": old_sha, "published": common.sha256_file(hub / "best.pt")})
        report = json.loads((hub / "eval" / "report.json").read_text())
        self.assertEqual(report["scrubbed"], changed)
        card = (hub / "README.md").read_text()
        for name in ("best.pt", "passport.json", "eval/report.json"):
            self.assertIn(f"| `{name}` | `{common.sha256_file(hub / name)}` |", card)
            if name in report["files"]:
                self.assertEqual(report["files"][name], common.sha256_file(hub / name))
        self.assertNotIn(old_sha, card)  # the report keeps the scored hash, the card does not
        self.assertEqual(json.loads((hub / "eval" / "app-test.json").read_text())["sha256"], old_sha)
        self.assertEqual(scrub.scrub_hub(hub), {})  # a second run finds nothing

    def test_a_failed_scrub_leaves_the_folder_alone(self):
        hub = make_hub(self.tmp)
        (hub / "best.pt").write_bytes(self.REPO.encode())
        (hub / "args.yaml").write_text(self.REPO)
        with mock.patch.dict(scrub.SCRUBBERS, {".pt": lambda path: None}), self.assertRaises(SystemExit):
            scrub.scrub_hub(hub)
        self.assertEqual((hub / "args.yaml").read_text(), self.REPO)


@unittest.skipUnless(HAS_TORCH, "torch/ultralytics missing")
class Buckets(unittest.TestCase):
    def test_strict_mode_needs_second_support_for_sure(self):
        import autolabel  # noqa: PLC0415

        buckets = autolabel.Buckets()
        b = {"score": 0.99, "votes": 8}
        self.assertEqual(autolabel.bucket_for(b, buckets, audit=False, strict=False), "sure")
        self.assertEqual(autolabel.bucket_for(b, buckets, audit=False, strict=True), "check")
        self.assertEqual(autolabel.bucket_for({**b, "support": 0.8}, buckets, audit=False, strict=True), "sure")
        self.assertEqual(autolabel.bucket_for({**b, "proposedBy": "second"}, buckets, audit=False, strict=False), "check")

    @unittest.skipUnless(HAS_TORCH, "torch missing")
    def test_missing_only_asks_about_uncovered_boxes_above_the_score(self):
        import autolabel  # noqa: PLC0415

        box = lambda x, score: {"cls": 0, "corners": [list(p) for p in geometry.rect(x, 0, x + 20, 45)], "score": score}  # noqa: E731
        labels = [(0, geometry.rect(0, 0, 20, 45))]
        with mock.patch.object(autolabel, "corrected_labels", return_value=labels):
            asked = autolabel.missing_boxes(Path("x.jpg"), [box(1, 0.9), box(100, 0.03), box(200, 0.01)], 0.02)
        self.assertEqual([b["score"] for b in asked], [0.03])


if __name__ == "__main__":
    unittest.main()
