"""#967: each lane names its first real failure, and Required tells absent evidence from failed assertions."""
import fnmatch
import json
import os
from pathlib import Path
import re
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

    def test_tap_keeps_the_text_of_a_multi_line_error(self):
        tap = ("not ok 1 - {name}\n  ---\n  duration_ms: 1\n  location: '/nowhere/a.test.mjs:21:1'\n  failureType: 'testCodeFailure'\n"
               "  error: {marker}\n    Expected values to be equal:\n    \n    {values}\n    location: 'inside the error'\n"
               "  code: 'ERR_ASSERTION'\n  ...\nok 2 - later\n")
        for marker in ("|-", "|", "|+", ">-"):
            found = failures.tap_failure(tap.format(name="t", marker=marker, values="1 !== 2"))
            self.assertEqual((found["message"], found["line"]),
                             ("Expected values to be equal: 1 !== 2 location: 'inside the error'", 21))
        self.assertNotEqual(*(failures.tap_failure(tap.format(name="t", marker="|-", values=values))["message"]
                              for values in ("+ 'a'", "+ 'b'")))
        self.assertEqual(failures.tap_failure("not ok 1 - t\n  ---\n  failureType: 'x'\n  error: |-\n  ...\n")["message"], "x")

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


# A Python lane log shaped like hosted job 148848151337: two tests drive nested unittest and node:test runs that fail
# on purpose, and only then does an outer test really fail.
NESTED_LOG = """test_alpha (test_runner.RunnerTests.test_alpha) ... ok
test_routes_imports (test_runner.RunnerTests.test_routes_imports) ... test_a (test_other.T.test_a) ... ok
test_m62_broken (unittest.loader._FailedTest.test_m62_broken) ... ERROR

======================================================================
ERROR: test_m62_broken (unittest.loader._FailedTest.test_m62_broken)
----------------------------------------------------------------------
ImportError: Failed to import test module: test_m62_broken
ModuleNotFoundError: No module named 'missing_module_for_runner_test'

----------------------------------------------------------------------
Ran 2 tests in 0.000s

FAILED (errors=1)
ok
test_node_summaries (test_runner.RunnerTests.test_node_summaries) ... TAP version 13
not ok 1 - fail
  ---
  error: 'deliberate'
  ...
1..1
# fail 1
ok
test_zeta (test_wire.WireTests.test_zeta) ... FAIL

======================================================================
FAIL: test_zeta (test_wire.WireTests.test_zeta)
----------------------------------------------------------------------
Traceback (most recent call last):
  File "REPO/platform/ci/tests/test_wire.py", line 12, in test_zeta
    self.assertEqual(1, 2)
AssertionError: 1 != 2

----------------------------------------------------------------------
Ran 4 tests in 0.010s

FAILED (failures=1)
""".replace("REPO", str(failures.REPOSITORY))


class NestedOutputTests(unittest.TestCase):
    """#967 task 23: the first actionable failure is the outer run's, not one a test printed from a nested run."""

    def test_nested_runs_are_not_the_first_failure(self):
        found = failures.from_output(NESTED_LOG)
        self.assertEqual(found["test_id"], "test_wire.WireTests.test_zeta")
        self.assertEqual((found["file"], found["line"], found["message"]), ("platform/ci/tests/test_wire.py", 12, "AssertionError: 1 != 2"))
        self.assertEqual(failures.unittest_failure(NESTED_LOG)["test_id"], "test_wire.WireTests.test_zeta")
        self.assertIsNone(failures.tap_failure(NESTED_LOG))

    def test_a_passing_outer_run_names_no_failure(self):
        passing = NESTED_LOG[:NESTED_LOG.index("test_zeta")] + "test_zeta (test_wire.WireTests.test_zeta) ... ok\n\nRan 4 tests\n\nOK\n"
        self.assertIsNone(failures.from_output(passing))

    def test_top_level_tap_and_unclosed_progress_keep_their_failures(self):
        tap = "TAP version 13\nnot ok 1 - real\n  ---\n  error: 'boom'\n  ...\n"
        self.assertEqual(failures.tap_failure(tap)["test_id"], "real")
        unclosed = NESTED_LOG[:NESTED_LOG.index("ok\ntest_node_summaries")]
        self.assertEqual(failures.outer_output(unclosed), unclosed)
        self.assertEqual(failures.unittest_failure(unclosed)["test_id"], "unittest.loader._FailedTest.test_m62_broken")

    def test_outer_output_keeps_every_outer_line(self):
        outer = failures.outer_output(NESTED_LOG).splitlines()
        self.assertIn("test_routes_imports (test_runner.RunnerTests.test_routes_imports) ...", outer)
        self.assertNotIn("not ok 1 - fail", outer)
        self.assertEqual(outer.count("ok"), 2)
        self.assertEqual(outer[-1], "FAILED (failures=1)")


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
        check = self.assert_reason("python", "job_cancelled")
        self.assertEqual((check["job_result"], check["report"]), ("cancelled", "present"))
        self.assertEqual(check["first_failure"]["message"], "job_cancelled (job cancelled)")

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



# #967 scope 7, reporting side: synthetic GF-M component edge cases (no model code runs). Each is how a conformance
# failure in that dimension reaches summary.json: a stage and the failing case's message.
COMPONENT_EDGE_CASES = {
    "wrong-currency": ("typescript-suite", "src/gfm14-quote.test.ts: GF-M14 quote rejects EUR notional on a USD book: expected currency_mismatch, got accepted"),
    "rounding-boundary": ("python-suite", "tests/test_gfm38_runway.py: GF-M38 runway at 0.005 rounds half-even: 12.34 != 12.35"),
    "missing-vs-zero": ("typescript-suite", "src/gfm49-working-capital.test.ts: GF-M49 missing payables days is not 0: expected missing_input, got 0"),
    "versioned-replay": ("python-suite", "tests/test_gfm65_replay.py: GF-M65 v2 fixture replay digest 3f1c... != recorded 9ab0..."),
}


class ComponentEdgeCaseReportingTests(unittest.TestCase):
    """Scope 7 (reporting): edge-case failures, missing reports and failed assertions keep their classes end to end."""

    def revision(self):
        return run.subprocess.check_output(["git", "rev-parse", "HEAD"], cwd=run.ROOT, text=True).strip()

    def financial(self, conformance):
        """The financial lane with a passing preflight, a stubbed conformance step and the real write_report."""
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        results = Path(directory.name)
        # A fixed, clean identity: the real one marks an edited working tree dirty, which Required calls stale.
        clean = {"revision": "candidate", "source_sha256": "same-source", "runtimes": {"python": "test"}, "dirty": False}
        with patch.object(run, "RESULTS", results), patch.object(run, "identity", return_value=clean), \
                patch.object(run, "run_python_suite", return_value=(0, run.counts(1, 1))), \
                patch.object(run, "node_test_counts", return_value=run.counts(1, 1)), \
                patch.object(run, "execute", side_effect=lambda command, *a, **k: conformance(results) if command[-1].endswith("financial-conformance.mts") else (0, "")), \
                patch("builtins.print"):
            code = run.financial()
        report = json.loads((results / "financial.json").read_text())
        first = results / "first-failure.json"
        evidence = results / "financial-conformance"
        return code, report, json.loads(first.read_text()) if first.exists() else None, \
            sorted(path.name for path in evidence.iterdir()) if evidence.is_dir() else [], results

    def summary(self, results, **fields):
        (results / "financial-conformance").mkdir(exist_ok=True)
        document = {"status": "failed", "sourceRevision": self.revision(),
                    "suites": {"typescript": {"collected": 9, "passed": 8, "failed": 1, "skipped": 0},
                               "python": {"collected": 4, "passed": 4, "failed": 0, "skipped": 0}}}
        document.update(fields)
        (results / "financial-conformance/summary.json").write_text(json.dumps(document))

    def required(self, report):
        lanes = required_lanes("pr")
        from test_runner import passing_reports
        reports = passing_reports(lanes)
        reports["financial"] = report
        jobs = {lane: {"result": "success"} for lane in lanes}
        jobs["financial"] = {"result": "failure" if report["status"] != "passed" else "success"}
        return next(check for check in assess(reports, jobs, report["revision"], report["source_sha256"], "pr")
                    if check["name"] == "financial")

    def test_each_component_edge_case_is_a_failed_assertion_with_its_first_failure(self):
        for case, (stage, message) in COMPONENT_EDGE_CASES.items():
            with self.subTest(case=case):
                def conformance(results, stage=stage, message=message):
                    self.summary(results, stage=stage, message=message)
                    return 1, ""
                code, report, first, files, results = self.financial(conformance)
                self.assertEqual((code, report["status"], files), (1, "failed", ["summary.json"]))
                self.assertEqual((first["lane"], first["check"], first["test_id"]), ("financial", "financial-typescript", stage))
                self.assertEqual(first["message"], message)
                self.assertEqual(first["reason"], f"conformance_failed:{stage}: {message}")
                self.assertEqual((first["source_sha"], first["source_sha256"]), (report["revision"], report["source_sha256"]))
                self.assertEqual(classify("financial", report, "failure", report["revision"], report["source_sha256"]),
                                 "check_failed:financial-typescript")
                required = self.required(report)
                self.assertEqual((required["status"], required["reason"]), ("failed", "check_failed:financial-typescript"))
                self.assertEqual(required["first_failure"]["message"], message)
                lines = []
                with patch.dict(os.environ, {"GITHUB_STEP_SUMMARY": str(results / "step.md")}):
                    self.assertEqual(0, failures.annotate("financial", results, out=lines.append))
                self.assertEqual(len(lines), 1)
                self.assertTrue(lines[0].startswith("::error title=financial / financial-typescript::conformance_failed:"))

    def test_two_failing_component_suites_report_the_first_and_keep_both_reasons(self):
        # GF-M14 (TypeScript) and GF-M38 (Python) both fail: the first check in the lane's order is the first failure.
        # summary.json carries one stage and message, so both checks share one reason and Required lists it once; the
        # second component's failure shows only in its own counts (a limit of the summary format, recorded on #967).
        def conformance(results):
            self.summary(results, stage="typescript-suite", message=COMPONENT_EDGE_CASES["wrong-currency"][1],
                         suites={"typescript": {"collected": 9, "passed": 8, "failed": 1, "skipped": 0},
                                 "python": {"collected": 4, "passed": 3, "failed": 1, "skipped": 0}})
            return 1, ""
        _, report, first, _, _ = self.financial(conformance)
        failed = [check["name"] for check in report["checks"] if check["status"] != "passed"]
        self.assertEqual(failed, ["financial-typescript", "financial-python"])
        self.assertEqual((first["check"], first["test_id"]), ("financial-typescript", "typescript-suite"))
        required = self.required(report)
        self.assertEqual(required["reason"], "check_failed:financial-typescript")
        self.assertEqual(required["failure_reasons"], [f"conformance_failed:typescript-suite: {COMPONENT_EDGE_CASES['wrong-currency'][1]}"])
        python = next(check for check in report["checks"] if check["name"] == "financial-python")
        self.assertEqual((python["counts"]["failed"], python["reason"]), (1, required["failure_reasons"][0]))
        self.assertEqual(required["first_failure"]["check"], "financial-typescript")

    def test_a_clean_exit_without_any_report_is_absent_evidence_never_a_pass(self):
        code, report, first, files, _ = self.financial(lambda results: (0, ""))
        self.assertEqual((code, report["status"], files), (1, "failed", ["not-run.json"]))
        self.assertEqual(first["test_id"], "conformance-start")
        self.assertIn("exited 0 without summary.json or not-run.json", first["message"])
        self.assertEqual(classify("financial", report, "failure", report["revision"], report["source_sha256"]),
                         "evidence_absent:financial-typescript")
        self.assertEqual(self.required(report)["reason"], "evidence_absent:financial-typescript")

    def test_a_not_run_record_is_absent_evidence_even_with_a_failing_exit(self):
        def conformance(results):
            (results / "financial-conformance").mkdir()
            (results / "financial-conformance/not-run.json").write_text(json.dumps(
                {"stage": "fixture-load", "message": "GF-M65 v2 replay fixture missing", "sourceRevision": self.revision()}))
            return 1, ""
        _, report, first, files, _ = self.financial(conformance)
        self.assertEqual(files, ["not-run.json"])
        self.assertEqual((first["test_id"], first["reason"]), ("fixture-load", "not_run:fixture-load: GF-M65 v2 replay fixture missing"))
        self.assertEqual(self.required(report)["reason"], "evidence_absent:financial-typescript")

    def test_a_passed_summary_contradicted_by_its_counts_is_counts_invalid(self):
        # Exit 0 and status passed, but the TypeScript suite counts one failure: neither a pass nor absent evidence.
        def conformance(results):
            self.summary(results, status="passed", sourceDigest="a" * 64, environmentDigest="b" * 64)
            return 0, ""
        _, report, first, _, _ = self.financial(conformance)
        self.assertEqual(report["status"], "failed")
        self.assertEqual(first["check"], "financial-typescript")
        self.assertEqual(first["reason"], "counts_invalid")
        self.assertEqual(self.required(report)["reason"], "counts_invalid:financial-typescript")
        python = next(check for check in report["checks"] if check["name"] == "financial-python")
        self.assertEqual(python["status"], "passed")

    def test_a_healthy_lane_writes_the_integer_exit_required_expects_on_every_row(self):
        # Required refuses a required financial row without an exit code. This runs the lane's own row construction
        # (not a hand-built report), so a producer change that drops a field fails here instead of on every PR.
        from aggregate import COMMANDS, MEASURED

        def conformance(results):
            passing = {"collected": 9, "passed": 9, "failed": 0, "skipped": 0}
            self.summary(results, status="passed", sourceDigest="a" * 64, environmentDigest="b" * 64,
                         suites={"typescript": passing, "python": passing})
            return 0, ""
        code, report, first, _, _ = self.financial(conformance)
        self.assertEqual((code, report["status"], first), (0, "passed", None))
        rows = {check["name"]: check for check in report["checks"]}
        self.assertEqual(set(rows), MEASURED["financial"] | COMMANDS["financial"])
        self.assertEqual({type(check.get("exit_code")) for check in rows.values()}, {int})
        self.assertEqual(self.required(report)["status"], "passed")
        for name, check in rows.items():
            with self.subTest(row=name):
                code = check.pop("exit_code")
                self.assertEqual(self.required(report)["reason"], f"evidence_absent:{name}")
                check["exit_code"] = code
        self.assertEqual(self.required(report)["status"], "passed")

    def test_a_summary_from_another_revision_is_reported_as_a_failed_check_today(self):
        # Known gap (#967 scope 6), pinned rather than skipped: the Python lane rejects skipped or expected-failure
        # counts, so this records current behaviour. run.financial() reports a stale, unreadable or non-object
        # summary.json as `conformance_failed:summary: ...`, so Required calls absent evidence a failed assertion.
        # The fix belongs in run.py, which open PRs share; when it lands this test should expect
        # `evidence_absent:financial-typescript` instead.
        def conformance(results):
            self.summary(results, sourceRevision="0" * 40, stage="python-suite", message="stale")
            return 1, ""
        _, report, _, _, _ = self.financial(conformance)
        self.assertEqual(self.required(report)["reason"], "check_failed:financial-typescript")
        self.assertNotEqual(self.required(report)["reason"], "evidence_absent:financial-typescript")

class AnnotateTests(unittest.TestCase):
    """Scope 4: the workflow's `if: always()` step surfaces first-failure.json without changing the outcome."""

    DOC = {"lane": "typescript", "check": "typescript-typecheck", "status": "failed",
           "reason": "compile_error:platform/apps/web/a.ts(3,5): TS2322", "test_id": None,
           "file": "platform/apps/web/a,b.ts", "line": 3, "message": "Type 'x' is not\nassignable: 100%",
           "source_sha": "a" * 40, "source_sha256": "b" * 64, "run_id": "1", "job_id": "2"}

    def run_annotate(self, files):
        with tempfile.TemporaryDirectory() as directory:
            results = Path(directory)
            for name, document in files.items():
                (results / name).write_text(document if isinstance(document, str) else json.dumps(document))
            summary = results / "summary.md"
            lines = []
            with patch.dict(os.environ, {"GITHUB_STEP_SUMMARY": str(summary)}):
                code = failures.annotate("typescript", results, out=lines.append)
            copy = results / "first-failure" / "typescript.json"
            return (code, lines, summary.read_text() if summary.exists() else "",
                    json.loads(copy.read_text()) if copy.exists() else None)

    def test_one_escaped_annotation_summary_and_lane_copy(self):
        code, lines, summary, copy = self.run_annotate({"first-failure.json": self.DOC, "typescript.json": {}})
        self.assertEqual(code, 0)
        self.assertEqual(lines, ["::error file=platform/apps/web/a%2Cb.ts,line=3,title=typescript / typescript-typecheck::"
                                 "compile_error:platform/apps/web/a.ts(3,5): TS2322: Type 'x' is not%0Aassignable: 100%25"])
        self.assertIn("| Check | typescript-typecheck |", summary)
        self.assertIn("| Location | platform/apps/web/a,b.ts:3 |", summary)
        self.assertEqual(copy, self.DOC)

    def test_annotation_without_a_line_has_no_file(self):
        line = failures.annotation(dict(self.DOC, line=None, reason=None, message="exit_code:1"))
        self.assertEqual(line, "::error title=typescript / typescript-typecheck::exit_code:1")

    def test_passing_lane_writes_nothing(self):
        self.assertEqual(self.run_annotate({"typescript.json": {"status": "passed"}}), (0, [], "", None))

    def test_missing_lane_report_is_named_not_invented(self):
        code, lines, summary, copy = self.run_annotate({})
        self.assertEqual((code, copy), (0, None))
        self.assertEqual(lines, ["::error title=typescript::No typescript.json lane report was written"])
        self.assertIn("job failed before the lane runner finished", summary)

    def test_unreadable_record_warns_and_still_passes(self):
        code, lines, _, copy = self.run_annotate({"first-failure.json": "{", "typescript.json": {}})
        self.assertEqual((code, copy), (0, None))
        self.assertTrue(lines[0].startswith("::warning title=typescript::first-failure.json is unreadable"))


class ReasonTests(unittest.TestCase):
    """#967: the Required reason names what happened to the job, not only that the lane failed. A passing report can be
    an earlier attempt's artifact that a failed or cancelled rerun did not replace; it must never read as a pass or as a
    missing report."""

    def test_a_failed_or_cancelled_job_with_a_passing_report_is_job_failed_or_job_cancelled(self):
        from test_runner import passing_reports
        report = passing_reports(["python"])["python"]
        for result, reason in (("failure", "job_failed"), ("cancelled", "job_cancelled"), ("skipped", "job_skipped")):
            with self.subTest(job=result):
                self.assertEqual(classify("python", report, result, "candidate", "same-source"), reason)
                jobs = {lane: {"result": "success"} for lane in required_lanes("pr")}
                jobs["python"] = {"result": result}
                checks = {c["name"]: c for c in assess(passing_reports(required_lanes("pr")), jobs, "candidate", "same-source", "pr")}
                # The report was uploaded and is complete: the entry says so, and still fails on the job's own result.
                self.assertEqual((checks["python"]["status"], checks["python"]["reason"], checks["python"]["job_result"], checks["python"]["report"]),
                                 ("failed", reason, result, "present"))

    def test_no_report_is_report_missing_after_success_and_names_the_job_result_otherwise(self):
        self.assertEqual(classify("python", None, "success", "candidate", "same-source"), "report_missing")
        self.assertEqual(classify("python", None, "cancelled", "candidate", "same-source"), "job_cancelled")
        self.assertEqual(classify("python", None, "failure", "candidate", "same-source"), "job_failed")

    def test_the_entry_says_whether_a_report_was_present_whatever_the_job_did(self):
        from test_runner import passing_reports
        for result in ("success", "failure", "cancelled"):
            jobs = {lane: {"result": "success"} for lane in required_lanes("pr")}
            jobs["python"] = {"result": result}
            reports = passing_reports(required_lanes("pr"))
            del reports["python"]
            with self.subTest(job=result):
                check = next(c for c in assess(reports, jobs, "candidate", "same-source", "pr") if c["name"] == "python")
                self.assertEqual((check["status"], check["report"]), ("failed", "missing"))
                self.assertEqual(check["reason"], {"success": "report_missing", "failure": "job_failed", "cancelled": "job_cancelled"}[result])
        # A report for another lane, or without a checks list, is not this lane's report.
        reports = passing_reports(required_lanes("pr"))
        reports["python"] = dict(reports["python"], lane="rust")
        check = next(c for c in assess(reports, {lane: {"result": "success"} for lane in required_lanes("pr")}, "candidate", "same-source", "pr") if c["name"] == "python")
        self.assertEqual((check["report"], check["reason"]), ("missing", "report_missing"))


class WorkflowWiringTests(unittest.TestCase):
    """Scope 4 wiring in platform-ci.yml, checked as text so it runs in every lane."""

    TEXT = (failures.REPOSITORY / ".github/workflows/platform-ci.yml").read_text()

    def test_each_pr_lane_annotates_and_uploads_its_copy(self):
        for lane in ("typescript", "python", "rust", "contracts", "containers", "financial"):
            with self.subTest(lane=lane):
                runner = self.TEXT.index(f"run: python ci/run.py {lane}\n")
                step = self.TEXT[self.TEXT.rfind("      - ", 0, runner):runner]
                self.assertIn("CI_JOB_ID: ${{ job.check_run_id }}", step)
                after = self.TEXT[runner:self.TEXT.index("upload-artifact", runner)]
                self.assertIn(f"if: always()\n        run: python3 ci/failures.py annotate {lane}\n", after)
                self.assertIn(f"platform/ci-results/first-failure/{lane}.json", self.TEXT)

    def test_financial_evidence_is_the_summary_set_or_not_run_never_both(self):
        has = "hashFiles('platform/ci-results/financial-conformance/summary.json')"
        self.assertEqual(self.TEXT.count(f"if: always() && {has} != ''"), 1)
        self.assertEqual(self.TEXT.count(f"if: always() && {has} == ''"), 1)
        not_run = self.TEXT.index(f"{has} == ''")
        block = self.TEXT[not_run:self.TEXT.index("retention-days", not_run)]
        self.assertIn("path: platform/ci-results/financial-conformance/not-run.json", block)
        self.assertIn("if-no-files-found: error", block)

    def test_every_artifact_required_or_a_job_downloads_is_replaced_on_rerun(self):
        """GitHub keeps one artifact per name per run across attempts: without `overwrite` a re-run job fails at its
        upload (409), and one that skips the upload leaves the earlier attempt's bytes for the next download."""
        uploads, downloaded = {}, set()
        for step in re.split(r"\n(?=      - )", self.TEXT):
            action = re.search(r"uses: actions/(upload|download)-artifact@", step)
            if not action:
                continue
            name = re.search(r"\n {10}(?:name|pattern): (.+)", step).group(1).strip()
            if action.group(1) == "upload":
                job = re.findall(r"\n  ([a-z_]+):\n", self.TEXT[:self.TEXT.index(step)])[-1]
                overwrite = re.search(r"\n {10}overwrite: (\w+)", step)
                uploads.setdefault(name, []).append((job, overwrite and overwrite.group(1) == "true"))
            else:
                braces = re.fullmatch(r"([^{}]*)\{([^{}]+)\}([^{}]*)", name)  # the action also expands {a,b}
                downloaded.update([braces[1] + part + braces[3] for part in braces[2].split(",")] if braces else [name])
        consumed = {artifact for artifact in uploads
                    if artifact in downloaded or any(fnmatch.fnmatchcase(artifact, p) for p in downloaded if p)}
        # The genuine tier's native proof (dispatch only, next to FZKML) keeps its own discipline and is out of scope.
        consumed.discard("native-proof-${{ github.sha }}")
        self.assertGreaterEqual(consumed, {"platform-typescript", "platform-python", "platform-rust", "platform-contracts",
                                           "platform-containers", "platform-financial", "platform-changes",
                                           "financial-conformance-summary",
                                           "research-summary"})
        for artifact in sorted(consumed):
            for job, overwrite in uploads[artifact]:
                with self.subTest(artifact=artifact, job=job):
                    self.assertTrue(overwrite)

    def test_financial_evidence_download_is_bound_to_this_attempt(self):
        hashed = self.TEXT.index("> uploaded-sha256.txt")
        written = self.TEXT.rindex("ci/financial_provenance.py write provenance.json", 0, hashed)
        self.assertIn('"$SOURCE_SHA" "$GITHUB_RUN_ID" "$GITHUB_RUN_ATTEMPT"', self.TEXT[written:hashed])
        self.assertIn("sha256sum provenance.json summary.json", self.TEXT[written:hashed + 30])
        self.assertIn("platform/ci-results/financial-conformance/provenance.json", self.TEXT)
        verify = self.TEXT.index("- name: Verify downloaded financial evidence bytes")
        block = self.TEXT[verify:self.TEXT.index("\n\n", verify)]
        self.assertLess(block.index("sha256sum --check --strict uploaded-sha256.txt"),
                        block.index('financial_provenance.py" check provenance.json "$SOURCE_SHA" "$GITHUB_RUN_ID" "$GITHUB_RUN_ATTEMPT"'))
        self.assertIn("SOURCE_SHA: ${{ github.sha }}", block)


class TruncatedSummaryTests(unittest.TestCase):
    """#967 task 19: when several lanes fail and their messages and reason lists are cut, the Required step summary still
    opens with the first actionable error, the cut keeps each message's head, and no failing lane drops out of the list."""

    IDENTITY = {"revision": "candidate", "source_sha256": "same-source", "runtimes": {"python": "test"}, "dirty": False}

    def test_first_actionable_error_survives_message_and_reason_truncation(self):
        import aggregate
        from test_runner import passing_reports
        reports = passing_reports(required_lanes("pr"))
        head = "platform/apps/web/a.ts(3,5): TS2322 Type 'x' is not assignable"
        typescript = reports["typescript"]
        reasons = [failures.clip(f"compile_error:{head} #{index} " + "x" * 2000) for index in range(aggregate.FAILURE_REASONS_SHOWN + 5)]
        for index, reason in enumerate(reasons):
            typescript["checks"].append({"name": f"typescript-extra-{index:02}", "status": "failed", "reason": reason, "exit_code": 2, "counts": None})
        typescript.update(status="failed", first_failure={"lane": "typescript", "check": "typescript-extra-00", "file": "platform/apps/web/a.ts",
                                                          "line": 3, "message": failures.clip(head + " " + "y" * 2000)})
        python = reports["python"]
        python["checks"][0].update(status="failed", reason=failures.clip("test_failed:tests/test_x.py: " + "z" * 2000))
        python.update(status="failed", first_failure={"lane": "python", "check": python["checks"][0]["name"], "message": "later lane"})
        jobs = {lane: {"result": "failure" if lane in ("typescript", "python") else "success"} for lane in required_lanes("pr")}
        with tempfile.TemporaryDirectory() as directory:
            results = Path(directory)
            for lane, report in reports.items():
                (results / f"{lane}.json").write_text(json.dumps(report))
            with patch.object(run, "RESULTS", results), patch.object(aggregate, "RESULTS", results), \
                    patch.object(aggregate, "identity", return_value=dict(self.IDENTITY)), patch("builtins.print"), \
                    patch.dict(os.environ, {"GITHUB_SHA": "candidate", "CI_VALIDATION_TIER": "pr", "CI_JOB_RESULTS": json.dumps(jobs),
                                            "GITHUB_STEP_SUMMARY": str(results / "step.md")}):
                code = aggregate.main()
            summary = (results / "step.md").read_text().splitlines()
            required = json.loads((results / "required.json").read_text())
        self.assertEqual(code, 1)
        first = next(line for line in summary if line.startswith("**First failure:**"))
        self.assertLess(summary.index(first), min(index for index, line in enumerate(summary) if line.startswith("- ")))
        self.assertTrue(first.startswith(f"**First failure:** typescript / typescript-extra-00 at platform/apps/web/a.ts:3: {head}"), first)
        self.assertLessEqual(len(required["first_failure"]["message"]), failures.MESSAGE_LIMIT)
        entry = next(check for check in required["checks"] if check["name"] == "typescript")
        self.assertEqual(len(entry["failure_reasons"]), aggregate.FAILURE_REASONS_SHOWN)
        self.assertEqual(entry["failure_reasons"][0], reasons[0])
        self.assertTrue(all(reason.startswith(f"compile_error:{head}") for reason in entry["failure_reasons"]))
        listed = [line for line in summary if line.startswith("- ")]
        self.assertTrue(any(line.startswith("- typescript: failed") for line in listed))
        self.assertTrue(any(line.startswith("- python: failed") for line in listed))


class SummaryEscapingTests(unittest.TestCase):
    """#967: a message is shown literally in the job summary, never read as HTML or table syntax."""

    def test_markup_in_a_message_is_escaped_in_both_summaries(self):
        from aggregate import summary_lines
        message = "expected <file> & got a|b\nsecond line"
        first = {"lane": "python", "check": "python-ci-tests", "file": "platform/<x>.py", "line": 3, "message": message}
        text = summary_lines([{"name": "python", "status": "failed", "reason": "check_failed:<file>"}], first)
        self.assertIn("expected &lt;file&gt; &amp; got a|b second line", text)
        self.assertIn("at platform/&lt;x&gt;.py:3", text)
        self.assertIn("- python: failed (check_failed:&lt;file&gt;)", text)
        self.assertNotIn("<file>", text)
        table = failures.summary(dict(first, reason="test_failed"))
        self.assertIn("| Message | expected &lt;file&gt; &amp; got a\\|b second line |", table)
        self.assertNotIn("<file>", table)
        # A passing run lists only the lanes.
        self.assertEqual(summary_lines([{"name": "rust", "status": "passed", "reason": "passed"}], None), "- rust: passed\n")


if __name__ == "__main__":
    unittest.main()
