"""The combined rehearsal (#1514) on a small repository: a clean pair, a pair that breaks together, a lost test and a conflict."""
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "scripts"))
import rehearse_combination as tool  # noqa: E402

# Stand-ins for the two real inventories: every check needs an owner once the policy file exists, and tests are lines of a file.
BROWSER = """import pathlib, sys
rows = [line.split() for line in pathlib.Path("checks.txt").read_text().splitlines()]
bad = [row[0] for row in rows if pathlib.Path("policy.txt").exists() and len(row) < 2]
print(*[f"{name}: no owner" for name in bad], sep="\\n", end="\\n" if bad else "", file=sys.stderr)
sys.exit(1 if bad else 0)
"""
DIFF = """import json, pathlib, subprocess, sys
_, _, base, head, _, repo, _, target, *_ = sys.argv
tests = [set(subprocess.run(["git", "-C", repo, "show", f"{name}:platform/tests.txt"], capture_output=True, text=True).stdout.split()) for name in (base, head)]
gone = sorted(tests[0] - tests[1])
pathlib.Path(target).write_text(json.dumps({"removed_groups": [], "incomplete": {"head": []}, "groups": {"unit": {"removed_files": [], "uncollected_files": [],
    "removed_tests": {"tests.txt": {"removed": gone, "added": 0}} if gone else {}}}}))
"""


class RehearsalTest(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.repo, self.out = Path(folder.name) / "repo", Path(folder.name) / "record.json"
        files = {"ci/browser/inventory.py": BROWSER, "ci/suite_inventory.py": DIFF, "ci/model_example_inventory.py": "print('- known: finding on the base')\n",
                 "checks.txt": "first owner-a\n", "tests.txt": "one\ntwo\n", "shared.txt": "base\n"}
        self.git("init", "--quiet", "--initial-branch=base", str(self.repo), at=None)
        self.commit("base", files, new=False)

    def git(self, *command, at="repo"):
        where = ["-C", str(self.repo)] if at else []
        return subprocess.run(["git", *tool.NAME, *where, *command], check=True, capture_output=True, text=True).stdout.strip()

    def commit(self, branch, files, new=True):
        if new:
            self.git("switch", "--quiet", "-c", branch, "base")
        for name, text in files.items():
            path = self.repo / "platform" / name
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_text(text)
        self.git("add", ".")
        self.git("commit", "--quiet", "-m", branch)

    def rehearse(self, *heads, accepted=None):
        extra = []
        if accepted is not None:
            (self.out.parent / "accepted.json").write_text(json.dumps(accepted))
            extra = ["--accepted", str(self.out.parent / "accepted.json")]
        with patch("builtins.print"):
            code = tool.main(["--repo", str(self.repo), "--base", "base", *[part for head in heads for part in ("--head", head)], "--out", str(self.out), *extra])
        return code, json.loads(self.out.read_text()) if self.out.exists() else None

    def test_two_good_branches_that_break_together_are_stopped_and_named(self):
        self.commit("adds-check", {"checks.txt": "first owner-a\nsecond\n"})
        self.commit("needs-owner", {"policy.txt": "owners required\n"})
        for head in ("adds-check", "needs-owner"):
            self.assertEqual(self.rehearse(head)[0], 0)
        code, record = self.rehearse("adds-check", "needs-owner")
        self.assertEqual((code, record["status"], [row["item"] for row in record["items"]]), (1, "failed", ["browser:second: no owner"]))
        self.assertEqual([head["commit"] for head in record["heads"]], [self.git("rev-parse", name) for name in ("adds-check", "needs-owner")])
        self.assertRegex(record["tree"], "^[0-9a-f]{40}$")
        self.assertEqual(self.git("worktree", "list").count("\n"), 0, "nothing is left behind")

    def test_a_lost_test_needs_a_reason_and_a_reviewer_and_an_unused_one_fails(self):
        self.commit("drops-test", {"tests.txt": "one\n"})
        code, record = self.rehearse("drops-test")
        item = "test_removed:unit:tests.txt:two"
        self.assertEqual((code, [row["item"] for row in record["items"]]), (1, [item]))
        reviewed = {"reason": "replaced by three", "reviewer": "role"}
        self.assertEqual(self.rehearse("drops-test", accepted={item: reviewed})[0], 0)
        self.assertEqual(self.rehearse("drops-test", accepted={item: reviewed, "other": reviewed})[1]["acceptedUnused"], ["other"])
        self.assertEqual(self.rehearse("drops-test", accepted={item: {"reason": "no reviewer"}})[0], 3)

    def test_a_conflict_names_the_branch_and_the_file(self):
        for name in ("left", "right"):
            self.commit(name, {"shared.txt": f"{name}\n"})
        code, record = self.rehearse("left", "right")
        self.assertEqual((code, record["conflict"], record["combined"]), (1, {"head": "right", "files": ["platform/shared.txt"]}, None))


if __name__ == "__main__":
    unittest.main()
