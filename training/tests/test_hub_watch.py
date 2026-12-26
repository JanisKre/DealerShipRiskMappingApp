"""Tests for hub_watch.py: the comparison of the Hugging Face repo with the release."""

import hashlib
import json
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parent))
import test_studio  # noqa: E402,F401  (sets the sandbox env before any training module loads)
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
        self.assertEqual(hub_watch.compare(hub_watch.file_hashes(self.hub), self.tree), [])

    def test_replaced_weights_and_text(self):
        (self.hub / "m.onnx").write_bytes(b"other")
        (self.hub / "eval" / "a.txt").write_bytes(b"other")
        self.assertEqual(
            hub_watch.compare(hub_watch.file_hashes(self.hub), self.tree),
            ["differs from what was published: eval/a.txt", "differs from what was published: m.onnx"],
        )

    def test_added_and_missing_file(self):
        self.tree[-1]["path"] = "evil.pt"
        self.assertEqual(
            hub_watch.compare(hub_watch.file_hashes(self.hub), self.tree),
            ["missing on the Hub: m.onnx", "not published by us: 'evil.pt'"],
        )

    def test_empty_reference_is_no_pass(self):
        with tempfile.TemporaryDirectory() as empty:
            self.assertTrue(hub_watch.compare(hub_watch.file_hashes(Path(empty)), []))

    def test_the_space_is_compared_with_the_list_in_the_repository(self):
        folder = Path(hub_watch.__file__).parent
        listed = json.loads((folder / "space-files.json").read_text())
        tree = [{"type": "file", "path": p, "oid": h["git"]} for p, h in listed.items()]
        info = {"sha": "c0", "private": False}
        asked = []

        def fetch(url):
            asked.append(url)
            return {"branches": [{"name": "main"}]} if url.endswith("/refs") else tree if "/tree/" in url else info

        with mock.patch.object(hub_watch, "fetch", fetch):
            self.assertEqual(hub_watch.check(listed, "o/space", "spaces")[1], [])
            tree[0] = {**tree[0], "oid": "0" * 40}
            tree.append({"type": "file", "path": "assets/extra.js", "oid": "1"})
            self.assertEqual(len(hub_watch.check(listed, "o/space", "spaces")[1]), 2)
        self.assertTrue(all(u.startswith("https://huggingface.co/api/spaces/o/space") for u in asked), asked)
        workflow = (folder.parent / ".github" / "workflows" / "model-watch.yml").read_text()
        self.assertIn("hub_watch.py space training/space-files.json", workflow)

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
