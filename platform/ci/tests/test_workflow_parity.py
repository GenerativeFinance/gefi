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

    def test_pull_request_only_skip_is_held_to_removal_rules(self):
        rows = {(row["workflow"], row["command"]): row for row in workflow_parity.assess()[0]}
        # The Docker job's api duplicates run on main pushes and dispatches only; every other row still runs on pull requests.
        skipped = {key for key, row in rows.items() if not row["pullRequests"]}
        self.assertEqual(skipped, {("platform-docker.yml", "pnpm --filter @gefi/api typecheck"),
                                   ("platform-docker.yml", "pnpm --filter @gefi/api test")})
        self.assertTrue(all(row["present"] and row["removable"] == "yes" for key, row in rows.items() if key in skipped))
        # always(), !cancelled() and matrix filters are not pull-request skips.
        for command in ("pnpm audit --prod --json", "pnpm typecheck"):
            self.assertTrue(rows[("dependency-security.yml", command)]["pullRequests"], command)
        self.assertTrue(rows[("platform-dependency-security.yml", "pnpm audit:all")]["pullRequests"])
        # A unique step skipped on pull requests loses coverage.
        directory = self.copy(("platform-docker.yml", "      - name: TypeScript configuration and readiness regressions\n",
                               "      - name: TypeScript configuration and readiness regressions\n"
                               "        if: ${{ github.event_name != 'pull_request' }}\n"))
        self.assertEqual(workflow_parity.assess(directory)[1],
                         ["platform-docker.yml:demo-stack: unique command skipped on pull requests: pnpm --filter @gefi/web test:runtime "
                          "(no canonical equivalent)"])
        # So does a Node 22 duplicate whose canonical lane runs Node 24.22.3.
        directory = self.copy(("service-contracts.yml", "      - run: pnpm --filter @gefi/schemas test && pnpm --filter @gefi/api test\n",
                               "      - if: github.event_name != 'pull_request'\n"
                               "        run: pnpm --filter @gefi/schemas test && pnpm --filter @gefi/api test\n"))
        problems = workflow_parity.assess(directory)[1]
        self.assertEqual(len(problems), 1)
        self.assertIn("skipped on pull requests without an equal or stricter canonical equivalent", problems[0])
        self.assertIn("node 22 here, 24.22.3 in typescript", problems[0])
        # And a skipped duplicate whose canonical check leaves the Required contract.
        contract = dict(workflow_parity.canonical_contract())
        contract.pop(("typescript", "typescript-api"))
        problems = workflow_parity.assess(contract=contract)[1]
        self.assertTrue(any("pnpm --filter @gefi/api test" in p and "typescript/typescript-api is not a Required pr-tier check" in p
                            for p in problems), problems)

    def test_a_prerequisite_stays_while_its_consumer_runs(self):
        rows = {row["command"]: row for row in workflow_parity.assess()[0]}
        build = "cargo build --locked --manifest-path services/zk-verifier/Cargo.toml"
        self.assertEqual(rows[build]["removable"],
                         "blocked: required by 'vitest run src/zk-verifier.integration.test.ts', which still runs")
        directory = self.copy(("service-contracts.yml", f"      - run: {build}\n",
                               f"      - if: github.event_name != 'pull_request'\n        run: {build}\n"))
        problems = workflow_parity.assess(directory)[1]
        self.assertEqual(len(problems), 1)
        self.assertIn(f"duplicate command skipped on pull requests without an equal or stricter canonical equivalent: {build}", problems[0])
        self.assertIn("required by", problems[0])

    def test_conditions_stay_with_their_own_step(self):
        text = ("jobs:\n  a:\n    steps:\n      - uses: x\n        if: github.event_name != 'pull_request'\n"
                "      - run: one\n      - if: \"github.event_name != 'pull_request'\"\n        run: two\n"
                "      - name: three\n        if: always()\n        run: |\n          three-a\n          three-b\n"
                "      - name: four\n        if: github.event_name != 'pull_request' && always()\n        run: four\n"
                "      - name: five\n        if: ${{ github.event_name != 'pull_request' }}\n        run: five\n"
                "        env:\n          if: not-a-condition\n"
                "      - if: matrix.name == 'x' || github.event_name != 'pull_request'\n        run: six\n")
        steps = workflow_parity.conditioned_steps(workflow_parity.job_blocks(text)["a"])
        self.assertEqual(steps, [(["one"], False), (["two"], True), (["three-a", "three-b"], False),
                                 (["four"], True), (["five"], True), (["six"], False)])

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
