import hashlib
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch
import contextlib
import io

import run
from aggregate import BASE_LANES, COMMANDS, MEASURED, assess, contribution_artifact_passed


def passing_reports(lanes):
    return {lane: {"lane": lane, "revision": "candidate", "source_sha256": "same-source", "runtimes": {"python": "test"},
                   "status": "passed", "dirty": False, "checks": [
                       {"name": name, "status": "passed", "counts": run.counts(1, 1) if name in MEASURED[lane] else None}
                       for name in sorted(MEASURED[lane] | COMMANDS.get(lane, set()))]} for lane in lanes}


class RunnerTests(unittest.TestCase):
    def test_research_contribution_artifact_must_match_the_counted_report(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "research-contribution.json"
            raw = b'{"snapshot_id":"public-synthetic-v1"}\n'
            receipt = {"checks": [{"name": "public-contribution-sensitivity", "artifact_sha256": hashlib.sha256(raw).hexdigest(),
                                   "artifact_bytes": len(raw)}]}
            self.assertFalse(contribution_artifact_passed(path, receipt))
            path.write_bytes(raw)
            self.assertTrue(contribution_artifact_passed(path, receipt))
            path.write_bytes(raw.replace(b"v1", b"v2"))
            self.assertFalse(contribution_artifact_passed(path, receipt))

    def test_real_node_summaries_preserve_empty_failed_and_skipped_suites(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "case.test.mjs"
            for source, expected in [
                ("", run.counts(0, 0)),
                ("import {test} from 'node:test'; test('pass',()=>{});", run.counts(1, 1)),
                ("import {test} from 'node:test'; test('fail',()=>{throw Error('deliberate')});", run.counts(1, 0, 1)),
                ("import {test} from 'node:test'; test.skip('skip',()=>{});", run.counts(1, 0, skipped=1)),
            ]:
                with self.subTest(expected=expected):
                    path.write_text(source)
                    code, output = run.execute(["node", "--test", "--test-reporter=tap", str(path)])
                    self.assertEqual(run.node_test_counts(output, path), expected)
                    self.assertEqual(run.test_status(code, expected), "passed" if expected["passed"] else "failed")
        self.assertEqual(run.node_test_counts("# tests 1\n# pass 1\n", "case.test.mjs"), run.counts(0, 0))

    def test_postgres_phase_cannot_disappear_from_reports(self):
        def one_phase(command, *, env, timeout):
            directory = Path(env["GEFI_POSTGRES_REPORT_DIR"])
            for name, suite in run.POSTGRES_SUITES.items():
                if name == "postgres-restore":
                    continue
                (directory / f"{name}.json").write_text(json.dumps({
                    "numTotalTests": 1, "numPassedTests": 1, "numFailedTests": 0,
                    "numPendingTests": 0,
                    "testResults": [{"name": "/workspace/" + suite,
                                     "assertionResults": [{"fullName": "test passes", "status": "passed"}]}],
                }))
            return 0, ""
        with patch.object(run, "execute", side_effect=one_phase):
            checks = {check["name"]: check for check in run.postgres_checks()}
        self.assertEqual(checks["postgres-persistence"]["status"], "passed")
        self.assertEqual(checks["postgres-datasets"]["status"], "passed")
        self.assertEqual(checks["postgres-cash"]["status"], "failed")
        self.assertEqual(checks["postgres-restore"]["status"], "failed")
        self.assertEqual(checks["postgres-restore"]["counts"], run.counts(0, 0))

    def test_postgres_restore_phases_must_execute_every_discovered_test_once(self):
        initial = {"persist": "passed", "restore": "skipped"}
        restored = {"persist": "skipped", "restore": "passed"}
        self.assertEqual(run.postgres_counts([initial, restored]), run.counts(2, 2))
        self.assertEqual(run.postgres_counts([initial, None]), run.counts(0, 0))
        self.assertEqual(run.postgres_counts([initial, {"restore": "passed"}]), run.counts(0, 0))
        self.assertEqual(run.postgres_counts([initial, {**restored, "persist": "passed"}]), run.counts(2, 1, 1))
        self.assertEqual(run.postgres_counts([initial]), run.counts(2, 1, skipped=1))

    def test_passing_candidate_has_nonzero_counts(self):
        self.assertEqual(run.test_status(0, run.counts(3, 3)), "passed")

    def test_deliberate_failure_does_not_aggregate_as_success(self):
        code, _ = run.execute([sys.executable, "-c", "raise SystemExit(7)"])
        self.assertEqual(code, 7)
        self.assertEqual(run.test_status(code, run.counts(1, 0, 1)), "failed")

    def test_zero_tests_and_skip_only_are_failures(self):
        self.assertEqual(run.test_status(0, run.counts(0, 0)), "failed")
        self.assertEqual(run.test_status(0, run.counts(1, 0, skipped=1)), "failed")

    def test_missing_tool_is_not_success(self):
        code, _ = run.execute(["gefi-nonexistent-ci-tool"])
        self.assertEqual(code, 127)

    def test_malformed_test_counts_fail_closed(self):
        self.assertFalse(run.valid_counts(run.counts(3, 2)))

    def test_release_cannot_substitute_stub_or_missing_backend(self):
        with tempfile.TemporaryDirectory() as directory:
            original = run.RESULTS
            try:
                run.RESULTS = Path(directory)
                with contextlib.redirect_stdout(io.StringIO()):
                    self.assertEqual(run.release(), 1)
                report = json.loads((run.RESULTS / "release.json").read_text())
                self.assertEqual(report["status"], "failed")
                gate = next(c for c in report["checks"] if c["name"] == "genuine-exact-artifact-proof")
                self.assertEqual(gate["status"], "blocked")
            finally:
                run.RESULTS = original

    def test_required_check_rejects_failed_job_missing_report_zero_tests_and_stale_revision(self):
        jobs = {lane: {"result": "success"} for lane in BASE_LANES}
        self.assertTrue(all(c["status"] == "passed" for c in assess(passing_reports(jobs), jobs, "candidate", "same-source")))
        omitted_replay = passing_reports(jobs)
        omitted_replay["typescript"]["checks"] = [
            check for check in omitted_replay["typescript"]["checks"] if check["name"] != "postgres-financial-replay-consumer"
        ]
        self.assertEqual(assess(omitted_replay, jobs, "candidate", "same-source")[0]["status"], "failed")
        for mutate in [lambda r: r.pop("rust"),
                       lambda r: r["python"].update(revision="stale"),
                       lambda r: r["python"]["checks"][0].update(counts=run.counts(0, 0)),
                       lambda r: r["python"]["checks"][0].update(counts=None),
                       lambda r: r["python"]["checks"][0].update(counts=[]),
                       lambda r: r["python"]["checks"][0].update(exit_code=7),
                       lambda r: r["typescript"]["checks"].pop(),
                       lambda r: r["contracts"]["checks"].append(r["contracts"]["checks"][0]),
                       lambda r: r["rust"].update(dirty=True),
                       lambda r: r["rust"].update(source_sha256="different-source")]:
            data = passing_reports(jobs)
            mutate(data)
            self.assertTrue(any(c["status"] == "failed" for c in assess(data, jobs, "candidate", "same-source")))
        jobs["rust"]["result"] = "failure"
        self.assertTrue(any(c["status"] == "failed" for c in assess(passing_reports(jobs), jobs, "candidate", "same-source")))

    def test_only_selected_profile_requires_a_successful_counted_receipt(self):
        for tier in ("financial", "research"):
            lanes = (*BASE_LANES, tier)
            jobs = {lane: {"result": "success"} for lane in lanes}
            receipt = passing_reports(lanes)
            self.assertEqual(assess(receipt, jobs, "candidate", "same-source", tier)[-1]["status"], "passed")
            for mutate in (
                lambda data: data.pop(tier),
                lambda data: data[tier].update(source_sha256="stale"),
                lambda data: data[tier]["checks"].pop(),
                lambda data: data[tier]["checks"][0].update(counts=run.counts(0, 0)),
                lambda data: data[tier]["checks"][0].update(counts=run.counts(1, 0, skipped=1)),
            ):
                data = passing_reports(lanes)
                mutate(data)
                with self.subTest(tier=tier, report=data.get(tier)):
                    self.assertEqual(assess(data, jobs, "candidate", "same-source", tier)[-1]["status"], "failed")
                    self.assertEqual(len(assess(data, jobs, "candidate", "same-source", "pr")), len(BASE_LANES))
            jobs[tier]["result"] = "cancelled"
            self.assertEqual(assess(receipt, jobs, "candidate", "same-source", tier)[-1]["status"], "failed")

    def test_required_python_lanes_reject_each_missing_or_empty_new_suite(self):
        jobs = {lane: {"result": "success"} for lane in BASE_LANES}
        suite_names = ("python-quant-engine-tests", "python-fl-mechanism-tests",
                       "python-contribution-evaluation-tests", "python-secure-aggregation-transport-tests")
        for name in suite_names:
            for mode in ("missing", "empty", "skipped"):
                with self.subTest(name=name, mode=mode):
                    reports = passing_reports(jobs)
                    checks = reports["python"]["checks"]
                    check = next(check for check in checks if check["name"] == name)
                    if mode == "missing":
                        checks.remove(check)
                    else:
                        check["counts"] = run.counts(1, 0, skipped=1) if mode == "skipped" else run.counts(0, 0)
                    failures = [item["name"] for item in assess(reports, jobs, "candidate", "same-source")
                                if item["status"] == "failed"]
                    self.assertEqual(failures, ["python"])

    def test_financial_receipt_rejects_missing_malformed_or_stale_evidence(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "summary.json"
            self.assertEqual(run.financial_report(path, "candidate"), (False, {}))
            suites = {"typescript": run.counts(3, 3), "python": run.counts(4, 4)}
            body = {"status": "passed", "sourceRevision": "candidate", "sourceDigest": "a" * 64,
                    "environmentDigest": "b" * 64, "suites": suites}
            path.write_text(json.dumps(body))
            self.assertEqual(run.financial_report(path, "candidate"), (True, suites))
            self.assertEqual(run.financial_report(path, "foreign"), (False, {}))
            path.write_text(json.dumps({**body, "environmentDigest": None, "status": "failed",
                                        "suites": {"typescript": run.counts(3, 2, 1), "python": None}}))
            self.assertEqual(run.financial_report(path, "candidate"), (False, {"typescript": run.counts(3, 2, 1)}))
            path.write_text("{")
            self.assertEqual(run.financial_report(path, "candidate"), (False, {}))

    def test_python_exclusion_routes_tests_and_import_errors_to_the_owning_suite(self):
        with tempfile.TemporaryDirectory() as directory:
            folder = Path(directory)
            (folder / "test_m61_counted.py").write_text("import unittest\nclass T(unittest.TestCase):\n    def test_a(self): pass\n")
            (folder / "test_other.py").write_text("import unittest\nclass T(unittest.TestCase):\n    def test_a(self): pass\n    def test_b(self): pass\n")
            code, value = run.run_python_suite(folder, "test_*.py", (), ("test_m6[1-8]_*.py",))
            self.assertEqual((code, value), (0, run.counts(2, 2)))
            (folder / "test_m62_broken.py").write_text("import missing_module_for_runner_test\n")
            code, value = run.run_python_suite(folder, "test_*.py", (), ("test_m6[1-8]_*.py",))
            self.assertEqual((code, value), (0, run.counts(2, 2)))
            code, value = run.run_python_suite(folder, "test_m6[1-8]_*.py")
            self.assertEqual((code, value), (1, run.counts(2, 1, 1)))
            (folder / "test_other_broken.py").write_text("import missing_module_for_runner_test\n")
            code, value = run.run_python_suite(folder, "test_*.py", (), ("test_m6[1-8]_*.py",))
            self.assertEqual((code, value), (1, run.counts(3, 2, 1)))

    def test_empty_financial_preflight_blocks_full_execution(self):
        with (patch.object(run, "run_python_suite", return_value=(0, run.counts(0, 0))),
              patch.object(run, "execute", return_value=(0, "")) as execute,
              patch.object(run, "write_report", return_value=1) as report):
            self.assertEqual(run.financial(), 1)
        self.assertEqual(len(execute.call_args_list), len(run.FINANCIAL_HELPER_SUITES))
        lane, checks = report.call_args.args
        self.assertEqual(lane, "financial")
        by_name = {check["name"]: check["status"] for check in checks}
        self.assertEqual(by_name["financial-owner-evidence-tests"], "failed")
        self.assertEqual(by_name["financial-typescript"], "blocked")
        self.assertEqual(by_name["financial-python"], "blocked")

    def test_named_security_gate_cannot_disappear_or_become_skip_only(self):
        self.assertFalse(run.named_gate_passed({}, "apps/api/src/security.test.ts"))
        result = {"testResults": [{"name": "/repo/apps/api/src/security.test.ts", "assertionResults": [{"status": "pending"}]}]}
        self.assertFalse(run.named_gate_passed(result, "apps/api/src/security.test.ts"))
        result["testResults"][0]["assertionResults"][0]["status"] = "passed"
        self.assertTrue(run.named_gate_passed(result, "apps/api/src/security.test.ts"))
