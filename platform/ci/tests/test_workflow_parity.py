"""#968 scope 1: the parity matrix covers every duplicated step and fails when coverage would be lost."""
import contextlib
import io
from pathlib import Path
import shutil
import tempfile
import unittest

import workflow_parity

WORKFLOWS = workflow_parity.WORKFLOWS


class WorkflowParityTests(unittest.TestCase):
    def copy(self, edit=None):
        directory = Path(self.enterContext(tempfile.TemporaryDirectory()))
        for path in WORKFLOWS.glob("*.y*ml"):
            shutil.copy(path, directory / path.name)
        if edit:
            name, old, new = edit
            text = (directory / name).read_text()
            self.assertIn(old, text)
            (directory / name).write_text(text.replace(old, new, 1))
        return directory

    def test_current_workflows_pass_and_every_row_is_printed(self):
        output = io.StringIO()
        with contextlib.redirect_stdout(output):
            self.assertEqual(workflow_parity.main([]), 0)
        rows, problems = workflow_parity.assess()
        self.assertEqual(problems, [])
        self.assertTrue(all(row["present"] for row in rows))
        for row in rows:
            self.assertIn(f"`{row['command']}`", output.getvalue())
        classes = {row["class"] for row in rows}
        self.assertEqual(classes, {"setup", "unique", "duplicate"})

    def test_dropping_test_security_fails_and_names_it(self):
        directory = self.copy(("platform-dependency-security.yml", "      - run: pnpm test:security\n", ""))
        output = io.StringIO()
        with contextlib.redirect_stdout(output):
            self.assertEqual(workflow_parity.main(["--workflows", str(directory)]), 1)
        self.assertIn("unique command removed: pnpm test:security", output.getvalue())

    def test_dropping_a_covered_duplicate_passes_but_not_one_on_another_runtime(self):
        # Audit platform's typecheck runs on Node 24 and is covered by the canonical 24.22.3 typecheck.
        directory = self.copy(("dependency-security.yml", "        run: pnpm typecheck\n", "        run: echo removed\n"))
        rows, problems = workflow_parity.assess(directory, contract=None)
        self.assertEqual([p for p in problems if "pnpm typecheck" in p], [])
        # service-contracts runs the schema and api tests on Node 22: removing them needs the owner's Node 22 decision.
        directory = self.copy(("service-contracts.yml", "      - run: pnpm --filter @gefi/schemas test && pnpm --filter @gefi/api test\n", ""))
        _, problems = workflow_parity.assess(directory)
        self.assertEqual(len(problems), 1)
        self.assertIn("node 22 here, 24.22.3 in typescript", problems[0])

    def test_removed_duplicate_needs_a_required_counted_check(self):
        directory = self.copy(("platform-docker.yml", "          pnpm --filter @gefi/api test\n", ""))
        contract = workflow_parity.canonical_contract()
        self.assertEqual(workflow_parity.assess(directory, contract=contract)[1], [])
        weaker = dict(contract)
        weaker.pop(("typescript", "typescript-api"))
        problems = workflow_parity.assess(directory, contract=weaker)[1]
        self.assertTrue(any("typescript/typescript-api is not a Required pr-tier check" in p for p in problems), problems)

    def test_unclassified_step_fails(self):
        directory = self.copy(("service-contracts.yml", "      - run: pnpm install --frozen-lockfile\n",
                               "      - run: pnpm install --frozen-lockfile\n      - run: pnpm lint\n"))
        problems = workflow_parity.assess(directory)[1]
        self.assertEqual(problems, ["service-contracts.yml:contracts: unclassified run step 'pnpm lint'; add it to workflow-parity.json"])

    def test_step_parsing_reads_block_scalars_and_skips_defaults(self):
        text = ("jobs:\n  a:\n    defaults:\n      run:\n        working-directory: x\n    steps:\n      - run: one\n"
                "      - name: two\n        run: |\n          first\n\n          second\n      - run: \"three\"\n  b:\n    steps:\n      - run: four\n")
        blocks = workflow_parity.job_blocks(text)
        self.assertEqual(workflow_parity.run_steps(blocks["a"]), [["one"], ["first", "second"], ["three"]])
        self.assertEqual(workflow_parity.run_steps(blocks["b"]), [["four"]])
        self.assertTrue(workflow_parity.covered("24", ["24.22.3"]))
        self.assertFalse(workflow_parity.covered("22", ["24.22.3"]))
        self.assertFalse(workflow_parity.covered("24.22", ["24.2.1"]))


if __name__ == "__main__":
    unittest.main()
