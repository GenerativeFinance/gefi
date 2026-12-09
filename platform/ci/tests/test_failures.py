"""#967: each lane names its first real failure, and Required tells absent evidence from failed assertions."""
import json
import os
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

import failures
import run
from aggregate import assess, classify, report_passed, required_lanes

# Shapes copied from the audited runs (48155408677, 48176539595), trimmed.
TAP = """TAP version 13
# Subtest: pins hold
ok 3 - pins hold
not ok 4 - every declaration in the repository holds against the producers that GF-M admission binds
  ---
  duration_ms: 12.5
  location: 'file:///home/runner/work/gefi/gefi/platform/ci/tests/model-declarations.test.mts:88:1'
  failureType: 'testCodeFailure'
  error: 'declaration_invalid:trade-document-review-1.0.0-input.json:kind'
  code: 'ERR_TEST_FAILURE'
  ...
not ok 5 - later
  ---
  error: 'second'
  ...
"""
TSC = """> @gefi/db@0.0.0 typecheck:integration
##[error]tests/ecl-project-readback.test.ts(170,57): error TS2345: Argument of type '{ tenantId: string; projectId: string; }' is not assignable to parameter
tests/ecl-project-readback.test.ts(178,70): error TS2345: second
ERR_PNPM_RECURSIVE_EXEC_FIRST_FAIL  tsc --noEmit -p tsconfig.integration.json
"""
UNITTEST = """test_a (test_x.T.test_a) ... ok
test_b (test_x.T.test_b) ... FAIL

======================================================================
FAIL: test_b (test_x.T.test_b)
----------------------------------------------------------------------
Traceback (most recent call last):
  File "/nowhere/test_x.py", line 9, in test_b
    self.assertEqual(1, 2)
AssertionError: 1 != 2

----------------------------------------------------------------------
Ran 2 tests in 0.001s
"""


def lane_report(lane, checks, **change):
    report = {"lane": lane, "revision": "candidate", "source_sha256": "same-source", "runtimes": {"python": "test"},
              "dirty": False, "checks": checks, "status": "passed" if all(c["status"] == "passed" for c in checks) else "failed"}
    report.update(change)
    return report


class ParserTests(unittest.TestCase):
    def test_tap_names_the_first_not_ok_test_its_error_and_location(self):
        found = failures.tap_failure(TAP)
        self.assertEqual(found["test_id"], "every declaration in the repository holds against the producers that GF-M admission binds")
        self.assertEqual(found["message"], "declaration_invalid:trade-document-review-1.0.0-input.json:kind")
        self.assertEqual(found["line"], 88)
        self.assertIsNone(failures.tap_failure("ok 1 - fine\n"))

    def test_compiler_errors_are_placed_at_their_repository_file_once(self):
        found = failures.compiler_error(TSC, base=run.ROOT / "packages/db")
        self.assertEqual((found["test_id"], found["line"]), ("TS2345", 170))
        self.assertTrue(found["message"].startswith("tests/ecl-project-readback.test.ts(170,57): TS2345: Argument of type"))
        # The file is placed under packages/db only if it exists there; otherwise the tool's own path is kept.
        expected = "platform/packages/db/tests/ecl-project-readback.test.ts"
        self.assertEqual(found["file"], expected if (run.ROOT.parent / expected).is_file() else "tests/ecl-project-readback.test.ts")
        self.assertEqual(failures.from_output(TSC + TAP)["test_id"], "TS2345", "a compiler error comes before test output")

    def test_unittest_and_vitest_failures(self):
        found = failures.unittest_failure(UNITTEST)
        self.assertEqual((found["test_id"], found["message"], found["line"]), ("test_x.T.test_b", "AssertionError: 1 != 2", 9))
        raw = {"testResults": [{"name": str(run.ROOT / "packages/calc/src/cash-flow.test.ts"), "status": "failed", "assertionResults": [
            {"status": "passed", "fullName": "a"},
            {"status": "failed", "fullName": "cash flow rejects CURRENCY_MISMATCH", "failureMessages": ["AssertionError: expected 1\n at x"],
             "location": {"line": 61, "column": 3}}]}]}
        found = failures.vitest_failure(raw)
        self.assertEqual(found, {"test_id": "cash flow rejects CURRENCY_MISMATCH", "file": "platform/packages/calc/src/cash-flow.test.ts",
                                 "line": 61, "message": "AssertionError: expected 1"})
        self.assertIsNone(failures.vitest_failure({}))
        self.assertEqual(len(failures.clip("x" * 2000)), failures.MESSAGE_LIMIT)


class LaneReportTests(unittest.TestCase):
    def setUp(self):
        self.directory = tempfile.TemporaryDirectory()
        self.results = Path(self.directory.name)
        patches = [patch.object(run, "RESULTS", self.results),
                   patch.object(run, "identity", return_value={"revision": "candidate", "dirty": False, "source_sha256": "same-source",
                                                                "runtimes": {"python": "test"}}),
                   patch.dict(os.environ, {"GITHUB_RUN_ID": "48155408677", "CI_JOB_ID": "147794640517"}),
                   patch("builtins.print")]
        for item in patches:
            item.start()
            self.addCleanup(item.stop)
        self.addCleanup(self.directory.cleanup)

    def test_failed_lane_writes_first_failure_bound_to_the_candidate(self):
        checks = [{"name": "a", "status": "passed", "counts": run.counts(1, 1)},
                  run.explain({"name": "model-declarations-tests", "status": "failed", "exit_code": 1, "counts": run.counts(5, 4, 1)},
                              failures.tap_failure(TAP)),
                  {"name": "financial-typescript", "status": "failed", "exit_code": 3, "counts": None}]
        self.assertEqual(run.write_report("financial", checks), 1)
        first = json.loads((self.results / "first-failure.json").read_text())
        self.assertEqual({key: first[key] for key in ("lane", "check", "source_sha", "source_sha256", "run_id", "job_id")},
                         {"lane": "financial", "check": "model-declarations-tests", "source_sha": "candidate", "source_sha256": "same-source",
                          "run_id": "48155408677", "job_id": "147794640517"})
        self.assertEqual(first["message"], "declaration_invalid:trade-document-review-1.0.0-input.json:kind")
        self.assertTrue(first["reason"].startswith("test_failed:every declaration"))
        report = json.loads((self.results / "financial.json").read_text())
        self.assertEqual(report["first_failure"], first)
        self.assertEqual(report["checks"][2]["reason"], "exit_code:3", "a non-passed check never lacks a reason")

    def test_passed_lane_writes_no_first_failure(self):
        self.assertEqual(run.write_report("python", [{"name": "a", "status": "passed", "counts": run.counts(1, 1)}]), 0)
        self.assertFalse((self.results / "first-failure.json").exists())
        self.assertNotIn("first_failure", json.loads((self.results / "python.json").read_text()))

    def test_default_reasons(self):
        self.assertEqual(run.default_reason({"status": "blocked", "exit_code": 127}), "tool_missing")
        self.assertEqual(run.default_reason({"status": "blocked"}), "not_run")
        self.assertEqual(run.default_reason({"status": "failed", "exit_code": 0, "counts": run.counts(0, 0)}), "counts_invalid")
        compile_check = run.explain({"name": "typescript-typecheck", "status": "failed", "exit_code": 2, "counts": None},
                                    failures.compiler_error(TSC))
        self.assertTrue(compile_check["reason"].startswith("compile_error:tests/ecl-project-readback.test.ts(170,57): TS2345"))

    def test_a_failed_postgres_script_is_named_once_and_its_suites_classified(self):
        def fake(command, *args, **kwargs):
            script = command[-1].split("/")[-1]
            report_dir = Path(kwargs["env"]["GEFI_POSTGRES_REPORT_DIR"])
            if script == "test-persistence.sh":
                # The script's first suite ran and passed before a later type error stopped it.
                suite = run.POSTGRES_FIXTURES[script]["postgres-persistence"]
                (report_dir / "postgres-persistence.json").write_text(json.dumps({
                    "numTotalTests": 5, "numPassedTests": 5, "numFailedTests": 0, "numPendingTests": 0,
                    "testResults": [{"name": f"/x/{suite}", "assertionResults": [{"fullName": f"t{i}", "status": "passed"} for i in range(5)]}]}))
                return 1, TSC
            return 0, ""
        with patch.object(run, "execute", side_effect=fake):
            checks = {check["name"]: check for check in run.postgres_checks()}
        self.assertEqual(checks["postgres-persistence"]["reason"], "failed_by_shared_script:test-persistence.sh")
        self.assertEqual(checks["postgres-persistence"]["counts"], run.counts(5, 5))
        self.assertEqual(checks["postgres-authorization"]["reason"], "not_run_after:test-persistence.sh")
        self.assertTrue(checks["postgres-authorization"]["failure"]["message"].startswith("test-persistence.sh: tests/ecl-project-readback.test.ts(170,57): TS2345"))
        self.assertEqual(checks["postgres-authorization"]["failure"]["line"], 170)
        # Scripts that exit 0 but collect nothing are not blamed on another script.
        self.assertEqual(checks["postgres-privacy"]["reason"], "counts_invalid")


class FinancialEvidenceTests(unittest.TestCase):
    def financial(self, conformance):
        """Run the financial lane with a passing preflight and a stubbed conformance step."""
        with tempfile.TemporaryDirectory() as directory, \
                patch.object(run, "RESULTS", Path(directory)), \
                patch.object(run, "run_python_suite", return_value=(0, run.counts(1, 1))), \
                patch.object(run, "node_test_counts", return_value=run.counts(1, 1)), \
                patch.object(run, "execute", side_effect=lambda command, *a, **k: conformance(Path(directory)) if command[-1].endswith("financial-conformance.mts") else (0, "")), \
                patch.object(run, "write_report", return_value=1) as report:
            run.financial()
            evidence = Path(directory) / "financial-conformance"
            files = sorted(path.name for path in evidence.iterdir()) if evidence.is_dir() else []
        return {check["name"]: check for check in report.call_args.args[1]}, files

    def revision(self):
        return run.subprocess.check_output(["git", "rev-parse", "HEAD"], cwd=run.ROOT, text=True).strip()

    def test_failed_assertion_is_a_failed_check_with_stage_and_message(self):
        def conformance(results):
            (results / "financial-conformance").mkdir()
            (results / "financial-conformance/summary.json").write_text(json.dumps({
                "status": "failed", "sourceRevision": self.revision(), "stage": "typescript-suite",
                "message": "src/cash-flow.test.ts: cash flow v1 fixture: expected 120 to be 121",
                "suites": {"typescript": {"collected": 9, "passed": 8, "failed": 1, "skipped": 0}, "python": None}}))
            return 1, ""
        checks, files = self.financial(conformance)
        self.assertEqual(files, ["summary.json"])
        self.assertEqual(checks["financial-typescript"]["status"], "failed")
        self.assertEqual(checks["financial-typescript"]["reason"],
                         "conformance_failed:typescript-suite: src/cash-flow.test.ts: cash flow v1 fixture: expected 120 to be 121")
        report = lane_report("financial", list(checks.values()))
        self.assertEqual(classify("financial", report, "failure", "candidate", "same-source"), "check_failed:financial-typescript")

    def test_failure_before_the_revision_is_absent_evidence(self):
        def conformance(results):
            (results / "financial-conformance").mkdir()
            (results / "financial-conformance/not-run.json").write_text(json.dumps({
                "stage": "checkout", "message": "financial conformance requires a clean checkout", "sourceRevision": self.revision()}))
            return 1, ""
        checks, files = self.financial(conformance)
        self.assertEqual(files, ["not-run.json"])
        self.assertEqual(checks["financial-typescript"]["reason"], "not_run:checkout: financial conformance requires a clean checkout")
        report = lane_report("financial", list(checks.values()))
        self.assertEqual(classify("financial", report, "failure", "candidate", "same-source"), "evidence_absent:financial-typescript")

    def test_a_crash_without_any_file_records_not_run(self):
        checks, files = self.financial(lambda results: (1, ""))
        self.assertEqual(files, ["not-run.json"])
        self.assertTrue(checks["financial-python"]["reason"].startswith("not_run:conformance-start: financial-conformance.mts exited 1"))


class RequiredReasonTests(unittest.TestCase):
    lanes = required_lanes("pr")

    def setUp(self):
        from test_runner import passing_reports
        self.reports = passing_reports(self.lanes)
        self.jobs = {lane: {"result": "success"} for lane in self.lanes}

    def lane(self, name):
        return next(check for check in assess(self.reports, self.jobs, "candidate", "same-source", "pr") if check["name"] == name)

    def assert_reason(self, lane, reason):
        before = report_passed(self.reports.get(lane), lane, "candidate", "same-source") and self.jobs[lane]["result"] == "success"
        check = self.lane(lane)
        self.assertEqual(check["reason"], reason)
        self.assertEqual(check["status"], "passed" if before else "failed", "reasons never change the outcome")
        return check

    def test_passing_lanes_say_passed(self):
        self.assertEqual({c["name"]: c["status"] for c in assess(self.reports, self.jobs, "candidate", "same-source", "pr")},
                         {lane: "passed" for lane in self.lanes})
        self.assertEqual(self.lane("typescript")["reason"], "passed")
        self.assertNotIn("first_failure", self.lane("typescript"))

    def test_each_reason_class(self):
        self.jobs["rust"] = {"result": "failure"}
        self.reports.pop("rust")
        self.assert_reason("rust", "job_failed")
        self.jobs["contracts"] = {"result": "success"}
        self.reports.pop("contracts")
        self.assert_reason("contracts", "report_missing")
        self.reports["python"]["revision"] = "stale"
        self.assert_reason("python", "report_stale")
        typescript = self.reports["typescript"]
        typescript["checks"][0].update(status="failed", reason="test_failed:x: boom", exit_code=1)
        typescript["first_failure"] = {"lane": "typescript", "check": typescript["checks"][0]["name"], "message": "boom"}
        check = self.assert_reason("typescript", f"check_failed:{typescript['checks'][0]['name']}")
        self.assertEqual(check["first_failure"]["message"], "boom")
        self.assertEqual(check["failure_reasons"], ["test_failed:x: boom"])
        financial = self.reports["financial"]
        blocked = next(c for c in financial["checks"] if c["name"] == "financial-typescript")
        blocked.update(status="blocked", reason="preflight_failed:model-declarations-tests")
        self.assert_reason("financial", "evidence_absent:financial-typescript")

    def test_absent_evidence_and_failed_assertions_never_swap(self):
        financial = self.reports["financial"]
        target = next(c for c in financial["checks"] if c["name"] == "financial-python")
        for status, reason, expected in (("failed", "conformance_failed:python-suite: AssertionError", "check_failed"),
                                         ("failed", "failed_by_shared_script:test-persistence.sh", "check_failed"),
                                         ("failed", "not_run:checkout: dirty", "evidence_absent"),
                                         ("failed", "not_run_after:test-persistence.sh", "evidence_absent"),
                                         ("blocked", "preflight_failed:x", "evidence_absent"),
                                         ("blocked", None, "evidence_absent"),
                                         ("failed", "counts_invalid", "counts_invalid")):
            with self.subTest(status=status, reason=reason):
                target.update(status=status, reason=reason)
                self.assert_reason("financial", f"{expected}:financial-python")

    def test_missing_check_or_counts_on_a_passed_report(self):
        python = self.reports["python"]
        python["checks"] = [c for c in python["checks"] if c["name"] != "python-ci-tests"]
        self.assert_reason("python", "evidence_absent:python-ci-tests")
        self.setUp()
        self.reports["python"]["checks"][0]["counts"] = run.counts(0, 0)
        self.assert_reason("python", f"counts_invalid:{self.reports['python']['checks'][0]['name']}")
        self.setUp()
        self.jobs["python"] = {"result": "cancelled"}
        check = self.assert_reason("python", "job_failed")
        self.assertEqual(check["job_result"], "cancelled")
        self.assertEqual(check["first_failure"]["message"], "job_failed (job cancelled)")

    def test_required_report_copies_the_first_failure(self):
        typescript = self.reports["typescript"]
        typescript["checks"][0].update(status="failed", reason="compile_error:x", exit_code=2)
        typescript["first_failure"] = {"lane": "typescript", "check": "x", "file": "platform/a.ts", "line": 3, "message": "TS2345"}
        checks = assess(self.reports, self.jobs, "candidate", "same-source", "pr")
        with tempfile.TemporaryDirectory() as directory, patch.object(run, "RESULTS", Path(directory)), patch("builtins.print"):
            run.write_report("required", checks)
            required = json.loads((Path(directory) / "required.json").read_text())
        self.assertEqual(required["first_failure"]["file"], "platform/a.ts")
        self.assertEqual(required["first_failure"]["required_reason"], "check_failed:" + typescript["checks"][0]["name"])


if __name__ == "__main__":
    unittest.main()
