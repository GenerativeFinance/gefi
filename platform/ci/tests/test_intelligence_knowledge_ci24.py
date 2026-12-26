"""Independent synthetic patch fixture and qualification receipt checks."""

import hashlib
import subprocess
import tempfile
import unittest
from pathlib import Path

from intelligence.knowledge.admission import Refused
from intelligence.knowledge.ci24 import qualify, run_case, verify_patch, verify_source


class PatchBinding(unittest.TestCase):
    def setUp(self):
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.root = Path(directory.name)
        self.git("init", "-q", "--object-format=sha1", "--template=")
        self.base, before = self.save("initial synthetic assumption")
        self.head, after = self.save("reviewed synthetic assumption")
        self.expected_bytes = (
            f"diff --git a/assumption.txt b/assumption.txt\nindex {before}..{after} 100644\n"
            "--- a/assumption.txt\n+++ b/assumption.txt\n@@ -1 +1 @@\n"
            "-initial synthetic assumption\n+reviewed synthetic assumption\n"
        ).encode()
        self.expected = {"base": self.base, "head": self.head,
                         "patch_sha256": hashlib.sha256(self.expected_bytes).hexdigest()}
        self.observed = self.git("diff", "--full-index", "--no-ext-diff", "--no-textconv", self.base, self.head)

    def git(self, *args):
        return subprocess.run(["git", "-C", str(self.root), "-c", "user.name=Synthetic Reviewer",
                               "-c", "user.email=synthetic@example.invalid", *args],
                              stdin=subprocess.DEVNULL, capture_output=True, timeout=10, check=True).stdout

    def save(self, text):
        (self.root / "assumption.txt").write_text(text + "\n", encoding="utf-8")
        self.git("add", "assumption.txt")
        self.git("commit", "-q", "-m", text)
        return (self.git("rev-parse", "HEAD").decode().strip(),
                self.git("rev-parse", "HEAD:assumption.txt").decode().strip())

    def test_exact_git_patch_matches_independent_receipt(self):
        self.assertEqual(self.observed, self.expected_bytes)
        self.assertEqual(verify_patch(self.base, self.head, self.observed, self.expected),
                         dict(self.expected, patch_bytes=len(self.expected_bytes)))

    def test_wrong_revision_and_changed_patch_refuse(self):
        with self.assertRaisesRegex(Refused, "^patch_revision_mismatch$"):
            verify_patch(self.head, self.base, self.observed, self.expected)
        with self.assertRaisesRegex(Refused, "^patch_digest_mismatch$"):
            verify_patch(self.base, self.head, self.observed + b"\n", self.expected)

    def test_qualification_never_executes_fixture_plan_for_dirty_source(self):
        (self.root / "assumption.txt").write_text("local change\n", encoding="utf-8")
        with self.assertRaisesRegex(Refused, "^qualification_source_unverified$"):
            qualify(self.head, self.root)


    def test_an_edit_hidden_from_git_status_is_refused(self):
        source = self.root / "platform" / "ci" / "control.py"
        source.parent.mkdir(parents=True)
        source.write_text("GUARD = True\n", encoding="utf-8")
        (self.root / ".gitignore").write_text("shadow.py\n", encoding="utf-8")
        self.git("add", ".")
        self.git("commit", "-q", "-m", "synthetic control")
        head = self.git("rev-parse", "HEAD").decode().strip()
        verify_source(head, self.root)
        for flag in ("assume-unchanged", "skip-worktree"):
            with self.subTest(flag=flag):
                self.git("update-index", f"--{flag}", "platform/ci/control.py")
                source.write_text("GUARD = False\n", encoding="utf-8")
                self.assertEqual(self.git("status", "--porcelain"), b"")
                with self.assertRaisesRegex(Refused, "^qualification_source_unverified$"):
                    verify_source(head, self.root)
                source.write_text("GUARD = True\n", encoding="utf-8")
                self.git("update-index", f"--no-{flag}", "platform/ci/control.py")
        verify_source(head, self.root)
        (source.parent / "shadow.py").write_text("GUARD = False\n", encoding="utf-8")
        self.assertEqual(self.git("status", "--porcelain"), b"")
        with self.assertRaisesRegex(Refused, "^qualification_source_unverified$"):
            verify_source(head, self.root)


class Receipt(unittest.TestCase):
    def test_missing_test_is_blocked_even_if_loader_returns_a_sentinel(self):
        self.assertEqual(run_case("intelligence_knowledge_ci24.Receipt.missing_fixture")["outcome"], "blocked")
