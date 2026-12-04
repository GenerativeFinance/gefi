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
from aggregate import COMMANDS, MEASURED, assess


class RunnerTests(unittest.TestCase):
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
        jobs = {lane: {"result": "success"} for lane in MEASURED}
        def reports():
            return {lane: {"lane": lane, "revision": "candidate", "source_sha256": "same-source", "runtimes": {"python": "test"},
                           "status": "passed", "dirty": False, "checks": [
                               {"name": name, "status": "passed", "counts": run.counts(1, 1) if name in MEASURED[lane] else None}
                               for name in sorted(MEASURED[lane] | COMMANDS[lane])]} for lane in jobs}
        self.assertTrue(all(c["status"] == "passed" for c in assess(reports(), jobs, "candidate", "same-source")))
        omitted_replay = reports()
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
            data = reports()
            mutate(data)
            self.assertTrue(any(c["status"] == "failed" for c in assess(data, jobs, "candidate", "same-source")))
        jobs["rust"]["result"] = "failure"
        self.assertTrue(any(c["status"] == "failed" for c in assess(reports(), jobs, "candidate", "same-source")))

    def test_named_security_gate_cannot_disappear_or_become_skip_only(self):
        self.assertFalse(run.named_gate_passed({}, "apps/api/src/security.test.ts"))
        result = {"testResults": [{"name": "/repo/apps/api/src/security.test.ts", "assertionResults": [{"status": "pending"}]}]}
        self.assertFalse(run.named_gate_passed(result, "apps/api/src/security.test.ts"))
        result["testResults"][0]["assertionResults"][0]["status"] = "passed"
        self.assertTrue(run.named_gate_passed(result, "apps/api/src/security.test.ts"))
