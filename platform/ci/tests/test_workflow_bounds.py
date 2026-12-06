from pathlib import Path
import tempfile
import unittest

import workflow_bounds

BOUNDED = """name: ok
on:
  pull_request:
jobs:
  build:
    name: Build
    runs-on: ubuntu-24.04
    timeout-minutes: 10
    steps:
      - run: echo ok
"""

CALLER = BOUNDED + """\
  native:
    uses: ./.github/workflows/w1.yml
"""


class WorkflowBoundsTests(unittest.TestCase):
    def check(self, *texts):
        with tempfile.TemporaryDirectory() as directory:
            for index, text in enumerate(texts):
                (Path(directory) / f"w{index}.yml").write_text(text)
            return workflow_bounds.problems(directory)

    def test_repository_workflows_are_all_bounded(self):
        self.assertEqual(workflow_bounds.problems(), [])

    def test_bounded_jobs_and_reusable_calls_pass(self):
        self.assertEqual(self.check(CALLER, BOUNDED), [])
        unbounded = BOUNDED.replace("    timeout-minutes: 10\n", "")
        self.assertEqual(self.check(CALLER, unbounded), ["w1.yml: job build has no timeout-minutes"])

    def test_unavailable_reusable_workflows_have_unverifiable_bounds(self):
        for target in ("./.github/workflows/w1.yml", "owner/repo/.github/workflows/shared.yml@v1"):
            with self.subTest(target=target):
                text = CALLER.replace("./.github/workflows/w1.yml", target)
                self.assertEqual(self.check(text), [f"w0.yml: job native calls a workflow with unverifiable time bounds: {target}"])

    def test_missing_timeout_fails_by_job(self):
        text = BOUNDED.replace("    timeout-minutes: 10\n", "")
        self.assertEqual(self.check(text), ["w0.yml: job build has no timeout-minutes"])

    def test_timeout_in_a_step_or_strategy_does_not_bound_the_job(self):
        text = BOUNDED.replace("    timeout-minutes: 10\n", "").replace("      - run: echo ok", "      - run: echo ok\n        timeout-minutes: 5")
        self.assertEqual(self.check(text), ["w0.yml: job build has no timeout-minutes"])

    def test_expression_zero_and_excessive_timeouts_fail(self):
        for value in ("${{ inputs.minutes }}", "0", "361"):
            found = self.check(BOUNDED.replace("timeout-minutes: 10", f"timeout-minutes: {value}"))
            self.assertEqual(len(found), 1, value)
            self.assertIn("must be a literal", found[0])

    def test_empty_directory_and_jobless_workflow_fail(self):
        self.assertTrue(self.check())
        self.assertEqual(self.check("name: x\non: push\n"), ["w0.yml: no jobs found"])

    def test_comments_and_blank_lines_do_not_end_a_job(self):
        text = BOUNDED.replace("    runs-on: ubuntu-24.04\n", "    runs-on: ubuntu-24.04\n\n  # note\n")
        self.assertEqual(self.check(text), [])


if __name__ == "__main__":
    unittest.main()
