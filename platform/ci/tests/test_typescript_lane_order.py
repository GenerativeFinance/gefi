"""The TypeScript lane runs its cheapest frequent failure first and still reports every check it reported before."""
import contextlib
import io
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


if __name__ == "__main__":
    unittest.main()
