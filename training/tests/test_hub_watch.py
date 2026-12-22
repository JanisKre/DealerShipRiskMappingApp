"""Tests for hub_watch.py: the comparison of the Hugging Face repo with the release."""

import hashlib
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import hub_watch  # noqa: E402


class HubWatchTest(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.hub = Path(tmp.name)
        (self.hub / "eval").mkdir()
        (self.hub / "eval" / "a.txt").write_bytes(b"hello\n")
        (self.hub / "m.onnx").write_bytes(b"weights")
        self.tree = [
            {"type": "directory", "path": "eval", "oid": "0"},
            {"type": "file", "path": ".gitattributes", "oid": "1"},
            # `echo hello | git hash-object --stdin`
            {"type": "file", "path": "eval/a.txt", "oid": "ce013625030ba8dba906f756967f9e9ca394464a"},
            {"type": "file", "path": "m.onnx", "oid": "2", "lfs": {"oid": hashlib.sha256(b"weights").hexdigest()}},
        ]

    def test_equal(self):
        self.assertEqual(hub_watch.compare(self.hub, self.tree), [])

    def test_replaced_weights_and_text(self):
        (self.hub / "m.onnx").write_bytes(b"other")
        (self.hub / "eval" / "a.txt").write_bytes(b"other")
        self.assertEqual(
            hub_watch.compare(self.hub, self.tree),
            ["differs from the release: eval/a.txt", "differs from the release: m.onnx"],
        )

    def test_added_and_missing_file(self):
        self.tree[-1]["path"] = "evil.pt"
        self.assertEqual(
            hub_watch.compare(self.hub, self.tree),
            ["missing on the Hub: m.onnx", "not in the release: 'evil.pt'"],
        )

    def test_empty_reference_is_no_pass(self):
        with tempfile.TemporaryDirectory() as empty:
            self.assertTrue(hub_watch.compare(Path(empty), []))

    def test_repo_state(self):
        ok = {"private": False, "gated": False, "securityRepoStatus": {"scansDone": True, "filesWithIssues": []}}
        main = {"branches": [{"name": "main"}]}
        self.assertEqual(hub_watch.repo_problems(ok, main), [])
        bad = {"private": True, "securityRepoStatus": {"filesWithIssues": [{"path": "best.pt", "level": "unsafe"}]}}
        self.assertEqual(len(hub_watch.repo_problems(bad, {"branches": [{"name": "main"}, {"name": "x"}]})), 3)

    def test_newest_tag(self):
        tags = ["v0.7.0", "model-dealer-vehicles-2026-11-19-round-02", "model-dealer-vehicles-2026-12-22.2",
                "model-dealer-vehicles-2026-12-22.10", "model-dealer-vehicles-2026-12-22"]
        self.assertEqual(hub_watch.newest_tag([{"tagName": t} for t in tags]), "model-dealer-vehicles-2026-12-22.10")
        with self.assertRaises(SystemExit):
            hub_watch.newest_tag([{"tagName": "v0.7.0"}])


if __name__ == "__main__":
    unittest.main()
