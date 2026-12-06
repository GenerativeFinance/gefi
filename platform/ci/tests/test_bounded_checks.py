"""The bounded-check wrapper tells a run that executed its cases from one that ran nothing or skipped them."""
import contextlib
import io
import json
import re
import sys
import tempfile
import unittest
from unittest import mock
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import bounded_checks as bc  # noqa: E402

CARGO_OK = """\
     Running unittests src/lib.rs (target/debug/deps/gefi_zk_verifier-c8f6)

running 1 test
test result: ok. 1 passed; 0 failed; 0 ignored; 0 measured; 7 filtered out; finished in 0.00s

     Running tests/linux_observation_sequence.rs (target/debug/deps/linux_observation_sequence-62d6)

running 1 test
test result: ok. 1 passed; 0 failed; 0 ignored; 0 measured; 0 filtered out; finished in 9.21s
"""
# Compiled out (`#![cfg(target_os = "linux")]` elsewhere) or filtered to nothing: exit 0, nothing ran.
CARGO_NOTHING = CARGO_OK.replace("running 1 test\ntest result: ok. 1 passed; 0 failed; 0 ignored",
                                 "running 0 tests\ntest result: ok. 0 passed; 0 failed; 0 ignored")
CARGO_IGNORED = CARGO_OK.replace("1 passed; 0 failed; 0 ignored; 0 measured; 0 filtered",
                                 "0 passed; 0 failed; 1 ignored; 0 measured; 0 filtered")


class BoundedChecks(unittest.TestCase):
    def test_cargo_targets_are_counted_separately(self):
        counts = bc.cargo_counts(CARGO_OK)
        self.assertEqual(counts["unittests src/lib.rs"], {"collected": 1, "passed": 1, "failed": 0, "skipped": 0})
        self.assertEqual(bc.judge(counts["tests/linux_observation_sequence.rs"], 1), "passed")

    def test_coloured_cargo_output_is_parsed(self):
        coloured = CARGO_OK.replace("     Running", "\x1b[1m\x1b[92m     Running\x1b[0m")
        self.assertIn("\x1b[92m", coloured)
        self.assertEqual(bc.cargo_counts(coloured), bc.cargo_counts(CARGO_OK))

    def test_native_target_that_ran_nothing_is_not_run(self):
        self.assertEqual(bc.judge(bc.cargo_counts(CARGO_NOTHING)["tests/linux_observation_sequence.rs"], 1), "not_run")
        self.assertEqual(bc.judge(bc.cargo_counts(CARGO_IGNORED)["tests/linux_observation_sequence.rs"], 1), "not_run")
        self.assertEqual(bc.judge(None, 1), "not_run")

    def test_unittest_skips_failures_and_counts(self):
        ok, skipped, failed = bc.unittest_counts("Ran 10 tests in 0.01s\n\nOK\nRan 10 tests in 0.01s\n\nOK (skipped=2)\n"
                                                 "Ran 10 tests in 0.01s\n\nFAILED (failures=1, errors=1)\n")
        self.assertEqual(bc.judge(ok, 10), "passed")
        self.assertEqual(bc.judge(skipped, 10), "incomplete")
        self.assertEqual(failed, {"collected": 10, "passed": 8, "failed": 2, "skipped": 0})
        self.assertEqual(bc.judge(failed, 10), "failed")
        self.assertEqual(bc.judge(bc.unittest_counts("Ran 9 tests in 0.01s\n\nOK\n")[0], 10), "incomplete")

    def test_vitest_suite_skipped_by_its_guard_is_not_run(self):
        suite = "tests/native-observation-ingestion.integration.ts"
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "report.json"
            for statuses, expected in ((["passed"], "passed"), (["skipped"], "not_run"), (["failed"], "failed"), ([], "not_run")):
                path.write_text(json.dumps({"testResults": [{"name": f"/x/{suite}",
                                                              "assertionResults": [{"status": s} for s in statuses]}]}))
                self.assertEqual(bc.judge(bc.vitest_counts(path, suite), 1), expected, statuses)
            path.write_text(json.dumps({"testResults": []}))
            self.assertIsNone(bc.vitest_counts(path, suite))

    def test_native_observation_inventory_matches_its_suite(self):
        part = bc.CHECKS["native-observations"]["parts"]["postgres-native-observations"]
        source = (bc.ROOT / "packages/db" / part["suite"]).read_text(encoding="utf-8")
        # The suite declares each case directly (no generated cases), so the declaration must equal its `it(` count.
        self.assertEqual(len(re.findall(r"^\s*it(?:\.\w+)?\(", source, re.M)), part["expected"])
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "report.json"
            for passed, verdict in ((part["expected"], "passed"), (part["expected"] - 1, "incomplete")):
                path.write_text(json.dumps({"testResults": [{"name": f"/x/{part['suite']}",
                                                              "assertionResults": [{"status": "passed"}] * passed}]}))
                self.assertEqual(bc.judge(bc.vitest_counts(path, part["suite"]), part["expected"]), verdict, passed)

    def test_expected_sizes_are_declared_for_each_part(self):
        for check in bc.CHECKS.values():
            self.assertTrue((bc.ROOT / check["script"]).name.startswith("test-"))
            self.assertTrue(all(part["expected"] > 0 for part in check["parts"].values()))

    def test_every_declared_script_exists_on_this_revision(self):
        for name, check in bc.CHECKS.items():
            self.assertTrue((bc.ROOT / check["script"]).is_file(), name)

    def test_missing_script_fails_and_is_never_reported_as_not_run(self):
        with tempfile.TemporaryDirectory() as directory, mock.patch.dict(
                bc.CHECKS, {"gone": {"script": "scripts/test-gone.sh", "parts": {"p": {"kind": "unittest", "index": 0, "expected": 1}}}}):
            report = Path(directory) / "gone.json"
            with contextlib.redirect_stdout(io.StringIO()):
                self.assertEqual(bc.run("gone", report), 1)
            result = json.loads(report.read_text())
            self.assertEqual((result["status"], result["parts"]["p"]["status"]), ("failed", "not_run"))
            self.assertIn("**failed**", bc.summary(Path(directory)).split("- gone:")[1].splitlines()[0])
            report.unlink()
            line = bc.summary(Path(directory)).split("- gone:")[1].splitlines()[0]
            self.assertIn("**failed**", line)
            self.assertIn("not present", line)
            self.assertNotIn("not run", line)


if __name__ == "__main__":
    unittest.main()
