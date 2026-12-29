"""The TypeScript lane runs its cheapest frequent failure first and still reports every check it reported before."""
import contextlib
import io
import os
import subprocess
import tempfile
import threading
import unittest
from pathlib import Path
from unittest.mock import patch

import run
from aggregate import COMMANDS, MEASURED


class TypeScriptLaneOrderTests(unittest.TestCase):
    def lane(self):
        calls, written = [], {}

        def execute(command, *args, **kwargs):
            calls.append(" ".join(map(str, command)))
            return 0, ""

        def web_check():
            calls.append("web-tests")
            return {"name": "web-tests", "status": "passed", "exit_code": 0, "counts": run.counts(1, 1)}

        def postgres_checks():
            calls.append("postgres")
            return [{"name": name, "status": "passed", "exit_code": 0, "counts": run.counts(1, 1)} for name in run.POSTGRES_SUITES]

        with patch.object(run, "execute", execute), patch.object(run, "web_check", web_check), \
                patch.object(run, "postgres_checks", postgres_checks), \
                patch.object(run, "write_report", lambda lane, checks: written.update(lane=lane, checks=checks) or 0), \
                contextlib.redirect_stdout(io.StringIO()):
            self.assertEqual(run.typescript(), 0)
        return calls, written

    def test_the_web_tests_run_before_any_other_command(self):
        # They need nothing but the install, and their capability-register assertion fails often: on 10 December it
        # surfaced 107 seconds into the step (job 149418240956), after five Vitest packages had run.
        calls, written = self.lane()
        self.assertEqual(calls[0], "web-tests")
        self.assertEqual(written["checks"][0]["name"], "web-tests")
        self.assertEqual(calls.count("web-tests"), 1)
        self.assertTrue(any("vitest run" in call for call in calls[1:]))
        self.assertLess(calls.index("web-tests"), calls.index("postgres"))

    def test_reordering_drops_and_adds_no_check(self):
        _, written = self.lane()
        names = [check["name"] for check in written["checks"]]
        self.assertEqual(written["lane"], "typescript")
        self.assertEqual(len(names), len(set(names)))
        self.assertEqual(sorted((MEASURED["typescript"] | COMMANDS["typescript"]) - set(names)), [])
        # And the other way: a check the lane runs but Required does not list could disappear without a red result.
        self.assertEqual(sorted(set(names) - (MEASURED["typescript"] | COMMANDS["typescript"])), [])

    def beside_the_database(self, failing=None):
        """The lane with a database step that ends only once the typecheck has started."""
        commands, started, seen, written = [], threading.Event(), [], {}

        def command_check(name, command, cwd=run.ROOT):
            commands.append(name)
            started.set()
            return {"name": name, "status": "failed" if name == failing else "passed", "exit_code": int(name == failing), "counts": None}

        def postgres_checks():
            seen.append(started.wait(10))
            return [{"name": "postgres", "status": "passed", "exit_code": 0, "counts": run.counts(1, 1)}]

        with patch.object(run, "execute", lambda *_, **__: (0, "")), patch.object(run, "command_check", command_check), \
                patch.object(run, "web_check", lambda: {"name": "web-tests", "status": "passed", "counts": run.counts(1, 1)}), \
                patch.object(run, "postgres_checks", postgres_checks), \
                patch.object(run, "write_report", lambda lane, checks: written.update(checks=checks) or 0):
            run.typescript()
        return commands, seen, {check["name"]: check["status"] for check in written["checks"]}

    def test_compiler_lint_and_build_run_in_order_beside_the_database_suites(self):
        commands, seen, checks = self.beside_the_database()
        self.assertEqual(seen, [True])
        self.assertEqual(commands, ["typescript-typecheck", "web-lint", "platform-build"])
        self.assertEqual(list(checks)[-3:], commands)
        self.assertLess(list(checks).index("postgres"), list(checks).index("typescript-typecheck"))

    def test_a_failure_beside_the_database_suites_is_reported(self):
        for name in ("typescript-typecheck", "web-lint", "platform-build"):
            with self.subTest(check=name):
                commands, _, checks = self.beside_the_database(failing=name)
                self.assertEqual(checks[name], "failed")
                self.assertEqual(len(commands), 3)

    def database_scripts(self, during=lambda script: None):
        """Run the collector over scripts that write no report; return each script's order, limit and thread."""
        ran = []

        def execute(command, *, env, timeout):
            script = command[-1].removeprefix("scripts/")
            ran.append((script, timeout, threading.get_ident()))
            during(script)
            return 0, ""

        with patch.object(run, "execute", side_effect=execute):
            checks = run.postgres_checks()
        return ran, checks

    def test_the_longest_database_script_runs_beside_the_others(self):
        # Each side waits for the other: run one after the other, neither wait would end in time.
        longest, another, met = threading.Event(), threading.Event(), []

        def during(script):
            mine, theirs = (longest, another) if script == run.POSTGRES_LONGEST else (another, longest)
            mine.set()
            met.append(theirs.wait(10))

        ran, _ = self.database_scripts(during)
        self.assertEqual(set(met), {True})
        others = [entry for entry in ran if entry[0] != run.POSTGRES_LONGEST]
        self.assertEqual(len({thread for _, _, thread in others}), 1, "the other scripts run one at a time")

    def test_every_database_script_runs_once_and_reports_in_registry_order(self):
        ran, checks = self.database_scripts()
        self.assertEqual(sorted(script for script, _, _ in ran), sorted(run.POSTGRES_FIXTURES))
        self.assertEqual([check["name"] for check in checks], list(run.POSTGRES_SUITES))
        self.assertEqual({check["status"] for check in checks}, {"failed"}, "a script that reports nothing never passes")
        self.assertEqual({script: limit for script, limit, _ in ran if limit != 600}, {run.POSTGRES_LONGEST: 900})

    def test_an_error_in_the_longest_script_is_not_lost(self):
        def during(script):
            if script == run.POSTGRES_LONGEST:
                raise OSError("disk full")

        with self.assertRaisesRegex(OSError, "disk full"):
            self.database_scripts(during)

    def test_a_database_test_gets_thirty_seconds_unless_its_script_says_otherwise(self):
        with tempfile.TemporaryDirectory() as directory:
            pnpm = Path(directory) / "pnpm"
            pnpm.write_text('#!/bin/sh\necho "$@"\n')
            pnpm.chmod(0o755)

            def command(extra):
                result = subprocess.run(["bash", "-euc", f"source scripts/postgres-test-report.sh; run_suite name tests/a.test.ts {extra}"], cwd=run.ROOT,
                                        env={"PATH": f"{directory}:{os.environ['PATH']}"}, capture_output=True, text=True, check=True)
                return [part for part in result.stdout.split() if part.startswith("--testTimeout")]

            self.assertEqual(command(""), ["--testTimeout=30000"])
            self.assertEqual(command("-t 'one case'"), ["--testTimeout=30000"])
            self.assertEqual(command("--reporter=verbose --testTimeout=120000"), ["--testTimeout=120000"])


if __name__ == "__main__":
    unittest.main()
