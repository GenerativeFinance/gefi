"""#964: invariants any fix to the fork preview cleanup must keep (scope 2, acceptance "Fix PR diff").

The workflow fails at run creation (`startup_failure`) for a reason only the repository owner can read. These offline
checks do not diagnose that; they pin the security shape a fix may not loosen. Stdlib text checks, as
`workflow_bounds.py` does.
"""
from pathlib import Path
import re
import unittest

WORKFLOWS = Path(__file__).resolve().parents[3] / ".github" / "workflows"
CLEANUP = WORKFLOWS / "pages-fork-cleanup.yml"
PUBLISH = WORKFLOWS / "pages-publish.yml"


def block(text, key, indent):
    """The lines under `key:` at `indent` spaces, up to the next key at that indent or less."""
    lines = text.splitlines()
    start = next(i for i, line in enumerate(lines) if line == " " * indent + key + ":")
    body = []
    for line in lines[start + 1:]:
        if line.strip() and len(line) - len(line.lstrip()) <= indent:
            break
        body.append(line)
    return body


def entries(lines):
    return sorted(line.strip() for line in lines if line.strip() and not line.strip().startswith("#"))


class CleanupInvariantTests(unittest.TestCase):
    def setUp(self):
        self.text = CLEANUP.read_text()

    def test_trigger_is_closed_pull_request_target_only(self):
        self.assertEqual(entries(block(self.text, "on", 0)), ["pull_request_target:", "types: [closed]"])

    def test_token_is_least_privilege(self):
        self.assertIn("\npermissions: {}\n", self.text)
        self.assertEqual(entries(block(self.text, "permissions", 4)), ["contents: write", "pull-requests: read"])
        self.assertEqual(self.text.count("permissions:"), 2)

    def test_no_action_and_no_checkout_of_pr_code(self):
        self.assertNotRegex(self.text, r"(?m)^\s*-?\s*uses:")
        self.assertNotIn("checkout", self.text.replace("never checks out PR code", ""))
        self.assertNotIn("head.sha", self.text)
        self.assertNotIn("head.ref", self.text)

    def test_only_fork_closes_run_the_job(self):
        self.assertIn("if: github.event.pull_request.head.repo.id != github.event.repository.id", self.text)

    def test_numeric_pr_and_exact_ref_deletion(self):
        self.assertIn('[[ "$PR" =~ ^[1-9][0-9]*$ ]]', self.text)
        self.assertIn('branch="pages-fork-pr-$PR"', self.text)
        self.assertIn('select(.ref == \\"refs/heads/$branch\\")', self.text)
        self.assertIn('if [[ "$count" == 1 ]]; then', self.text)
        deletes = re.findall(r"--method DELETE \"([^\"]+)\"", self.text)
        self.assertEqual(deletes, ["$refs/refs/heads/$branch"])

    def test_shares_the_publisher_group_and_is_bounded(self):
        self.assertIn("group: gefi-pages-fork-${{ github.event.pull_request.number }}", self.text)
        self.assertIn("cancel-in-progress: false", self.text)
        self.assertIn("group: gefi-pages-fork-${{ matrix.pr }}", PUBLISH.read_text())
        self.assertRegex(self.text, r"(?m)^    timeout-minutes: \d+$")

    def test_helpers_see_a_changed_file(self):
        # Self-check on a synthetic copy: loosening any invariant is caught.
        for old, new in (("contents: write", "contents: write\n      actions: write"), ("permissions: {}", "permissions: write-all"),
                         ("    steps:\n", "    steps:\n      - uses: actions/checkout@v4\n"), ("== 1 ]]", "-ge 1 ]]")):
            with self.subTest(change=new):
                original, self.text = self.text, self.text.replace(old, new, 1)
                try:
                    with self.assertRaises(AssertionError):
                        self.test_token_is_least_privilege()
                        self.test_no_action_and_no_checkout_of_pr_code()
                        self.test_numeric_pr_and_exact_ref_deletion()
                finally:
                    self.text = original


if __name__ == "__main__":
    unittest.main()
