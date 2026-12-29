"""The TypeScript lane runs its cheapest frequent failure first and still reports every check it reported before."""
import contextlib
import io
import threading
import unittest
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

    def scripts(self, execute):
        with patch.object(run, "execute", execute):
            return run.postgres_scripts({})

    def test_the_largest_database_script_runs_beside_the_others(self):
        names, first, others, order = list(run.POSTGRES_FIXTURES), threading.Event(), threading.Event(), []

        def execute(command, env=None, timeout=None):
            script = command[1].removeprefix("scripts/")
            # Each side waits for the other to start, which only happens when they overlap.
            (first if script == names[0] else others).set()
            self.assertTrue((others if script == names[0] else first).wait(10))
            order.append(script)
            return int(script == names[2]), script

        results = self.scripts(execute)
        self.assertEqual(names[0], "test-persistence.sh")
        self.assertEqual([(script, output) for script, _, _, output in results], [(name, name) for name in names])
        self.assertEqual([script for script, _, code, _ in results if code], [names[2]])
        self.assertEqual([script for script in order if script != names[0]], names[1:])

    def test_a_script_has_its_own_limit_below_the_limit_of_the_job(self):
        limits = []
        self.scripts(lambda command, env=None, timeout=None: limits.append(timeout) or (0, ""))
        self.assertEqual(set(limits), {run.POSTGRES_SCRIPT_SECONDS})
        workflow = (run.ROOT.parent / ".github/workflows/platform-ci.yml").read_text()
        minutes = int(workflow.split("name: Platform / TypeScript")[1].split("timeout-minutes: ")[1].split()[0])
        self.assertLess(run.POSTGRES_SCRIPT_SECONDS, minutes * 60)


if __name__ == "__main__":
    unittest.main()
