import json
import tempfile
import unittest
from pathlib import Path

import failures
import run


def report():
    return {
        "numTotalTests": 2, "numPassedTests": 2, "numFailedTests": 0,
        "numPendingTests": 0, "numTodoTests": 0, "success": True,
        "testResults": [{"name": "/workspace/math.test.ts", "status": "passed", "assertionResults": [
            {"fullName": "math case 1", "status": "passed"},
            {"fullName": "math case 2", "status": "passed"},
        ]}],
    }


class VitestEvidenceTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.path = Path(temp.name) / "result.json"

    def read(self, raw):
        self.path.write_text(json.dumps(raw))
        return run.vitest_report(self.path)

    def reject(self, raw):
        self.assertEqual(run.test_status(0, self.read(raw)[1]), "failed")

    def test_expanded_titles_and_repeated_titles_across_files(self):
        raw = report()
        self.assertEqual(self.read(raw)[1], run.counts(2, 2))
        raw["testResults"] = [dict(report()["testResults"][0], name=f"/{key}.ts") for key in ("a", "b")]
        raw.update(numTotalTests=4, numPassedTests=4)
        self.assertEqual(self.read(raw)[1], run.counts(4, 4))

    def test_skipped_missing_and_duplicate_cases_cannot_confirm_two_passes(self):
        for change in ("skipped", "missing", "duplicate"):
            with self.subTest(change=change):
                raw = report()
                rows = raw["testResults"][0]["assertionResults"]
                if change == "skipped":
                    rows[1]["status"] = "skipped"
                elif change == "missing":
                    rows.pop()
                else:
                    rows[1] = rows[0]
                self.reject(raw)

    def test_summary_only_empty_file_and_duplicate_file_are_invalid(self):
        raw = report()
        del raw["testResults"]
        self.reject(raw)
        raw = report()
        raw["testResults"].append({"name": "/empty.ts", "assertionResults": []})
        self.reject(raw)
        raw = report()
        raw["testResults"] *= 2
        raw.update(numTotalTests=4, numPassedTests=4)
        self.reject(raw)

    def test_failed_file_or_run_cannot_be_green(self):
        for raw in (dict(report(), success=False), dict(report(), numFailedTestSuites=1)):
            self.reject(raw)
        raw = report()
        raw["testResults"][0].update(status="failed", message="hook failed")
        self.reject(raw)
        self.assertEqual(failures.vitest_failure(self.read(raw)[0])["message"], "hook failed")

    def test_malformed_reports_and_invalid_types(self):
        for raw in (None, [], {}, dict(report(), testResults=[None]), dict(report(), numFailedTests=False),
                    dict(report(), numTodoTests=0.0), dict(report(), success=1), dict(report(), numPendingTests=-1)):
            self.reject(raw)
        for field, value in (("status", "unknown"), ("status", []), ("fullName", ""), ("fullName", ["bad"])):
            raw = report()
            raw["testResults"][0]["assertionResults"][0][field] = value
            self.reject(raw)

    def test_failure_preserves_first_error(self):
        raw = dict(report(), success=False, numPassedTests=1, numFailedTests=1)
        result = raw["testResults"][0]
        result["status"] = "failed"
        result["assertionResults"][1].update(status="failed", failureMessages=["expected 5"])
        original, counts = self.read(raw)
        self.assertEqual(counts, run.counts(2, 1, 1))
        self.assertEqual(failures.vitest_failure(original)["message"], "expected 5")

    def test_skips_todos_and_pending(self):
        for status in ("skipped", "pending", "todo"):
            raw = dict(report(), numPassedTests=1)
            raw["numTodoTests" if status == "todo" else "numPendingTests"] = 1
            raw["testResults"][0]["assertionResults"][0]["status"] = status
            self.assertEqual(self.read(raw)[1], run.counts(2, 1, skipped=1))
            self.reject(raw)

    def test_complementary_postgres_phases_require_accurate_totals(self):
        phases = []
        for skipped in (0, 1):
            raw = dict(report(), numPassedTests=1, numPendingTests=1)
            raw["testResults"][0]["assertionResults"][skipped]["status"] = "skipped"
            self.read(raw)
            phases.append(run.postgres_phase(self.path, "math.test.ts"))
            raw.update(numPendingTests=0, numTodoTests=1)
            self.read(raw)
            self.assertIsNone(run.postgres_phase(self.path, "math.test.ts"))
        self.assertEqual(run.postgres_counts(phases), run.counts(2, 2))
