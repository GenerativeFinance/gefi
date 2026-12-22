import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import MagicMock, patch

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


def serialized(totals, files, success=True, failed_suites=0):
    """A report in the shape Vitest 4.1.12's JSON reporter writes; `totals` are its five test totals as observed."""
    keys = ("numTotalTests", "numPassedTests", "numFailedTests", "numPendingTests", "numTodoTests")
    return {**dict(zip(keys, totals)), "numFailedTestSuites": failed_suites, "success": success, "testResults": [
        {"name": f"/repo/packages/calc/src/{name}", "status": status, "message": message, "assertionResults": [
            {"fullName": full_name, "status": outcome, "failureMessages": []} for full_name, outcome in rows]}
        for name, status, message, rows in files]}


def one(*rows, status="passed"):
    return [("a.test.ts", status, "", list(rows))]


# Totals, file status and row status exactly as the pinned Vitest 4.1.12 wrote them for one-purpose test files
# (the same bytes under Node 22.23.5 and 24.22.3), with the counts this reader must report for each.
OBSERVED = {
    "it.each with expanded titles": (serialized([2, 2, 0, 0, 0], one(("math adds 1 to get 1", "passed"), ("math adds 2 to get 2", "passed"))), run.counts(2, 2)),
    "describe.each around one title": (serialized([2, 2, 0, 0, 0], one(("group x works", "passed"), ("group y works", "passed"))), run.counts(2, 2)),
    "one title in two describes": (serialized([2, 2, 0, 0, 0], one(("a works", "passed"), ("b works", "passed"))), run.counts(2, 2)),
    "concurrent suite and test": (serialized([3, 3, 0, 0, 0], one(("group one", "passed"), ("group two", "passed"), ("three", "passed"))), run.counts(3, 3)),
    "name filter": (serialized([2, 1, 0, 1, 0], one(("phase seed writes", "passed"), ("phase restore reads", "skipped"))), run.counts(2, 1, skipped=1)),
    "describe.skipIf": (serialized([3, 1, 0, 2, 0], one(("needs a database one", "skipped"), ("needs a database two", "skipped"), ("works", "passed"))), run.counts(3, 1, skipped=2)),
    "file with only a skipped test": (serialized([2, 1, 0, 1, 0], [("a.test.ts", "passed", "", [("works", "passed")]), ("b.test.ts", "passed", "", [("off", "skipped")])]), run.counts(2, 1, skipped=1)),
    "it.todo": (serialized([2, 1, 0, 0, 1], one(("works", "passed"), ("later", "todo"))), run.counts(2, 1, skipped=1)),
    "todo inside a skipped suite": (serialized([3, 1, 0, 1, 1], one(("works", "passed"), ("off later", "todo"), ("off never", "skipped"))), run.counts(3, 1, skipped=2)),
    "failed assertion": (serialized([2, 1, 1, 0, 0], one(("works", "passed"), ("breaks", "failed"), status="failed"), False, 1), run.counts(2, 1, 1)),
    "beforeAll throws": (serialized([2, 0, 0, 2, 0], one(("group one", "skipped"), ("group two", "skipped"), status="failed"), False, 2), run.counts(0, 0)),
    "afterAll throws": (serialized([1, 1, 0, 0, 0], one(("group one", "passed"), status="failed"), False, 2), run.counts(0, 0)),
    "file without tests beside a passing file": (serialized([1, 1, 0, 0, 0], [("a.test.ts", "failed", "No test suite found in file /repo/packages/calc/src/a.test.ts", []),
                                                                       ("b.test.ts", "passed", "", [("works", "passed")])], False, 1), run.counts(0, 0)),
    "it.each without a placeholder": (serialized([2, 2, 0, 0, 0], one(("works", "passed"), ("works", "passed"))), run.counts(0, 0)),
}
HEALTHY = ("it.each with expanded titles", "describe.each around one title", "one title in two describes", "concurrent suite and test")


class ObservedVitestReportTests(unittest.TestCase):
    setUp, read = VitestEvidenceTests.setUp, VitestEvidenceTests.read

    def test_reports_written_by_the_pinned_vitest_keep_their_decisions(self):
        for label, (raw, expected) in OBSERVED.items():
            with self.subTest(label=label):
                value = self.read(raw)[1]
                self.assertEqual(value, expected)
                self.assertEqual(run.test_status(0, value), "passed" if label in HEALTHY else "failed")
        self.assertLess(set(HEALTHY), set(OBSERVED))

    def test_a_refused_report_says_what_was_refused(self):
        raw, value = self.read(OBSERVED["it.each without a placeholder"][0])
        detail = failures.vitest_failure(raw)
        self.assertEqual(detail["message"], "vitest_report_rejected: ambiguous Vitest assertion: a.test.ts has a blank or repeated test name 'works'")
        # As run.typescript() builds the check: the reason names the refusal, not a bare counts_invalid.
        check = run.explain({"name": "typescript-calc", "status": run.test_status(0, value), "exit_code": 0, "counts": value}, detail)
        self.assertEqual((check["status"], check["counts"]), ("failed", run.counts(0, 0)))
        self.assertIn("ambiguous Vitest assertion: a.test.ts", check["reason"])
        # A file inside the checkout is named by its repository path, as the other first-failure records are.
        inside = serialized([2, 2, 0, 0, 0], one(("works", "passed"), ("works", "passed")))
        inside["testResults"][0]["name"] = str(run.ROOT / "packages/calc/src/index.test.ts")
        self.assertIn("platform/packages/calc/src/index.test.ts has a blank or repeated test name 'works'",
                      failures.vitest_failure(self.read(inside)[0])["message"])
        for label, change in (("Vitest assertion totals disagree", lambda r: r.update(numPassedTests=3, numTotalTests=3)),
                              ("malformed Vitest report (KeyError)", lambda r: r["testResults"][0]["assertionResults"][0].pop("fullName")),
                              ("malformed Vitest report (TypeError)", lambda r: r.update(testResults=[None])),
                              ("missing Vitest files", lambda r: r.pop("testResults"))):
            with self.subTest(label=label):
                broken = report()
                change(broken)
                self.assertEqual(failures.vitest_failure(self.read(broken)[0])["message"], f"vitest_report_rejected: {label}")

    def test_a_refused_report_is_neither_a_named_gate_a_database_phase_nor_absent_evidence(self):
        import lane_gate
        raw, _ = self.read(OBSERVED["it.each without a placeholder"][0])
        self.assertFalse(run.named_gate_passed(raw, "a.test.ts"))
        self.assertFalse(run.named_gate_passed(raw, ""))
        self.assertIsNone(run.postgres_phase(self.path, "a.test.ts"))
        leaf = lane_gate.lane_report("pages", "candidate", "1", vitest=[("unit", str(self.path))])["checks"][0]
        self.assertEqual((leaf["status"], leaf["reason"]), ("failed", "counts_invalid"))
        # A report that was never written stays absent evidence.
        self.path.unlink()
        self.assertEqual(run.vitest_report(self.path), ({}, run.counts(0, 0)))
        leaf = lane_gate.lane_report("pages", "candidate", "1", vitest=[("unit", str(self.path))])["checks"][0]
        self.assertEqual((leaf["status"], leaf["reason"]), ("blocked", "not_run"))

    def test_unparseable_report_is_refused_but_missing_report_is_absent(self):
        import lane_gate
        for contents in (b"", b'{"testResults":', bytes([255])):
            with self.subTest(contents=contents):
                self.path.write_bytes(contents)
                raw, value = run.vitest_report(self.path)
                self.assertEqual(value, run.counts(0, 0))
                self.assertIn("vitest_report_rejected:", failures.vitest_failure(raw)["message"])
                leaf = lane_gate.lane_report("pages", "candidate", "1", vitest=[("unit", str(self.path))])
                check = leaf["checks"][0]
                self.assertEqual((check["status"], check["reason"]), ("failed", "counts_invalid"))
                self.assertIn("vitest_report_rejected:", leaf["first_failure"]["message"])
        self.path.unlink()
        self.assertEqual(run.vitest_report(self.path), ({}, run.counts(0, 0)))

    def test_failed_hooks_and_files_keep_the_report_for_the_first_failure(self):
        raw, value = self.read(OBSERVED["file without tests beside a passing file"][0])
        self.assertEqual(value, run.counts(0, 0))
        self.assertEqual(failures.vitest_failure(raw)["message"], "No test suite found in file /repo/packages/calc/src/a.test.ts")
        for label in ("beforeAll throws", "afterAll throws"):
            with self.subTest(label=label):
                raw, value = self.read(OBSERVED[label][0])
                self.assertEqual((raw["success"], value), (False, run.counts(0, 0)))

    def test_a_name_filtered_phase_is_still_a_database_phase(self):
        self.read(OBSERVED["name filter"][0])
        self.assertEqual(run.postgres_phase(self.path, "a.test.ts"), {"phase seed writes": "passed", "phase restore reads": "skipped"})
        # The phase merge compares totals with ==, so a Boolean total must be refused before it reaches the merge.
        self.read(serialized([True, True, 0, 0, 0], one(("phase seed writes", "passed"))))
        self.assertIsNone(run.postgres_phase(self.path, "a.test.ts"))
        self.read(serialized([1, 1, 0, 0, 0], one(("phase seed writes", "passed"))))
        self.assertEqual(run.postgres_phase(self.path, "a.test.ts"), {"phase seed writes": "passed"})

    def live_contract(self, raw, code=0):
        """run.contracts() with the verifier build, process and readiness stubbed; Vitest 'writes' `raw` (None: writes nothing)."""
        def vitest(command, *args, **kwargs):
            if raw is not None:
                Path(command[-1].split("=", 1)[1]).write_text(json.dumps(raw))
            return code, ""
        ready = MagicMock()
        ready.__enter__.return_value.status = 200
        with (patch.object(run, "command_check", return_value={"name": "verifier-build", "status": "passed", "exit_code": 0, "counts": None}),
              patch.object(run.subprocess, "Popen") as process, patch.object(run.urllib.request, "urlopen", return_value=ready),
              patch.object(run, "execute", side_effect=vitest), patch.object(run, "write_report", return_value=0) as written):
            process.return_value.poll.return_value = None
            run.contracts()
        lane, checks = written.call_args.args
        self.assertEqual((lane, [check["name"] for check in checks]), ("contracts", ["verifier-build", "live-typescript-rust"]))
        return checks[-1]

    def test_an_unwritten_live_contract_report_is_absent_evidence_not_a_failed_assertion(self):
        """#967: Vitest that writes no report (crash, killed, setup error) ran no assertion we can count."""
        for code in (0, 1):
            with self.subTest(exit_code=code):
                live = self.live_contract(None, code)
                self.assertEqual((live["status"], live["reason"], live["exit_code"]),
                                 ("blocked", "not_run:live contract report was not written", code))
                self.assertIn(live["reason"].split(":", 1)[0], run.ABSENT_REASONS)
                # Required reads it as absent evidence for that check, not a failed check.
                from aggregate import classify
                from test_runner import passing_reports
                report = passing_reports(["contracts"])["contracts"]
                report["checks"] = [live if c["name"] == "live-typescript-rust" else c for c in report["checks"]]
                self.assertEqual(classify("contracts", report, "failure", report["revision"], report["source_sha256"]),
                                 "evidence_absent:live-typescript-rust")

    def test_the_live_contract_check_reconciles_rows_and_states_a_refusal(self):
        live = self.live_contract(report())
        self.assertEqual((live["status"], live["counts"]), ("passed", run.counts(2, 2)))
        self.assertNotIn("reason", live)
        totals_only = report()
        totals_only["testResults"][0]["assertionResults"].pop()
        live = self.live_contract(totals_only)
        self.assertEqual((live["status"], live["counts"]), ("failed", run.counts(0, 0)))
        self.assertIn("vitest_report_rejected: Vitest assertion totals disagree", live["reason"])
