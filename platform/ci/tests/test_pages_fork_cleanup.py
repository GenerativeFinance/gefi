"""#964: invariants any fix to the fork preview cleanup must keep (scope 2, acceptance "Fix PR diff").

The workflow fails at run creation (`startup_failure`) for a reason only the repository owner can read. These offline
checks do not diagnose that; they pin the security shape a fix may not loosen. Stdlib text checks, as
`workflow_bounds.py` does.
"""
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys
import tempfile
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


def run_script(text):
    """The cleanup step's `run: |` body, as GitHub runs it with `bash -eo pipefail`."""
    lines = text.splitlines()
    start = lines.index("        run: |") + 1
    body = []
    for line in lines[start:]:
        if line.strip() and not line.startswith(" " * 10):
            break
        body.append(line[10:])
    return "\n".join(body) + "\n"


# A stand-in for `gh api`: logs each call, serves canned JSON, and applies `--jq` with the real jq.
FAKE_GH = r"""
import json, os, subprocess, sys
args = sys.argv[1:]
with open(os.environ["GH_LOG"], "a") as log:
    log.write(json.dumps(args) + "\n")
assert args[0] == "api", args
rest, path, method = args[1:], None, "GET"
while rest:
    arg = rest.pop(0)
    if arg in ("--jq", "--method"):
        value = rest.pop(0)
        method = value if arg == "--method" else method
    elif not arg.startswith("-"):
        path = path or arg
if method != "GET":
    sys.exit(0)
canned = json.loads(os.environ["GH_CANNED"])
body = json.dumps(canned["pull" if "/pulls/" in path else "refs"])
if "--jq" in args:
    sys.stdout.write(subprocess.run(["jq", "-r", args[args.index("--jq") + 1]], input=body, capture_output=True, text=True, check=True).stdout)
else:
    sys.stdout.write(body)
"""


@unittest.skipUnless(shutil.which("bash") and shutil.which("jq"), "needs bash and jq")
class CleanupBehaviourTests(unittest.TestCase):
    """Runs the step's shell against a fake `gh`: which API calls each fork close makes (06-045 to 06-047)."""

    def run_step(self, pr, state="closed", refs=()):
        with tempfile.TemporaryDirectory() as tmp:
            tmp = Path(tmp)
            (tmp / "gh").write_text(f"#!{sys.executable}\n" + FAKE_GH)
            (tmp / "gh").chmod(0o755)
            env = {"PATH": f"{tmp}:{os.environ['PATH']}", "GH_LOG": str(tmp / "log"), "PR": pr,
                   "GITHUB_REPOSITORY": "owner/repo", "GH_TOKEN": "unused",
                   "GH_CANNED": json.dumps({"pull": {"state": state}, "refs": [{"ref": r} for r in refs]})}
            done = subprocess.run(["bash", "--noprofile", "--norc", "-eo", "pipefail", "-c", run_script(CLEANUP.read_text())],
                                  env=env, capture_output=True, text=True)
            log = tmp / "log"
            calls = [json.loads(line) for line in log.read_text().splitlines()] if log.exists() else []
        return done.returncode, calls

    @staticmethod
    def deletes(calls):
        return [call for call in calls if "DELETE" in call]

    def test_missing_or_non_numeric_pr_refuses_before_any_api_call(self):
        for pr in ("", "0", "12 ", "12;x", "../12", "012"):
            with self.subTest(pr=pr):
                code, calls = self.run_step(pr)
                self.assertNotEqual(code, 0)
                self.assertEqual(calls, [])

    def test_open_pr_exits_without_touching_refs(self):
        code, calls = self.run_step("12", state="open", refs=["refs/heads/pages-fork-pr-12"])
        self.assertEqual(code, 0)
        self.assertEqual([c[1] for c in calls], ["repos/owner/repo/pulls/12"])

    def test_closed_pr_deletes_only_its_exact_ref(self):
        code, calls = self.run_step("12", refs=["refs/heads/pages-fork-pr-12", "refs/heads/pages-fork-pr-123"])
        self.assertEqual(code, 0)
        self.assertEqual(self.deletes(calls), [["api", "--silent", "--method", "DELETE", "repos/owner/repo/git/refs/heads/pages-fork-pr-12"]])
        self.assertIn("repos/owner/repo/git/matching-refs/heads/pages-fork-pr-12", calls[1])

    def test_closed_pr_with_only_a_prefix_match_or_no_ref_deletes_nothing(self):
        for refs in ((), ("refs/heads/pages-fork-pr-123",), ("refs/heads/pages-fork-pr-1234", "refs/heads/pages-fork-pr-120")):
            with self.subTest(refs=refs):
                code, calls = self.run_step("12", refs=refs)
                self.assertEqual(code, 0)
                self.assertEqual(self.deletes(calls), [])
                self.assertEqual(len(calls), 2)


if __name__ == "__main__":
    unittest.main()
