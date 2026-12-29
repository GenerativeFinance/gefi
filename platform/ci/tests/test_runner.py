import fnmatch
import hashlib
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import tempfile
import threading
import time
import unittest
from unittest.mock import patch
import contextlib
import io

import run
from aggregate import BASE_LANES, COMMANDS, MEASURED, assess, contribution_artifact_passed, required_lanes

PR_LANES = required_lanes("pr")


NOT_AFFECTED = {"affected": False, "images": {}, "changed_paths": 1,
                "reason": "not affected: 0 of 1 changed paths in any Docker context"}


def passing_reports(lanes):
    return {lane: {"lane": lane, "revision": "candidate", "source_sha256": "same-source", "runtimes": {"python": "test"},
                   "status": "passed", "dirty": False, "checks": [
                       {"name": name, "status": "passed", "counts": run.counts(1, 1) if name in MEASURED[lane] else None,
                        **({"exit_code": 0} if lane == "financial" else {}),
                        **(NOT_AFFECTED if name == "container-applicability" else {})}
                       for name in sorted(MEASURED[lane] | COMMANDS.get(lane, set()))]} for lane in lanes}


def contribution_report():
    return {"source_revision": "candidate", "method": "exact-uniform-fixed-predictor-coalition-shapley-v1",
            "protocol": {"id": "contribution-fixed-predictors", "version": "v2"},
            "protocol_digest": "9662271e3ea828f711e6ddacb965d62a0421b0c85f983d96575656ecd96ae87c",
            "snapshot_id": "public-synthetic-v1", "snapshot_digest": "a" * 64}


class RunnerTests(unittest.TestCase):
    def test_financial_rows_need_explicit_integer_success(self):
        from aggregate import classify, report_passed
        report = passing_reports(["financial"])["financial"]
        args = ("candidate", "same-source")
        self.assertTrue(report_passed(report, "financial", *args))
        for check in report["checks"]:
            name = check["name"]
            with self.subTest(name=name):
                del check["exit_code"]
                self.assertFalse(report_passed(report, "financial", *args))
                self.assertEqual(classify("financial", report, "success", *args), f"evidence_absent:{name}")
                for value in (1, -1, None, False, True, 0.0, "0"):
                    check["exit_code"] = value
                    self.assertFalse(report_passed(report, "financial", *args))
                    self.assertEqual(classify("financial", report, "success", *args), f"check_failed:{name}")
                check["exit_code"] = 0
        self.assertTrue(report_passed(report, "financial", *args))
        self.assertTrue(report_passed(passing_reports(["contracts"])["contracts"], "contracts", *args))

    def test_web_tests_run_the_web_packages_own_test_script(self):
        command, files = run.web_test_command()
        script = json.loads((run.ROOT / "apps/web/package.json").read_text())["scripts"]["test"]
        # Every file the package script tests is counted in CI, through its own import hook.
        expected = sorted(str(p.relative_to(run.ROOT / "apps/web")) for pattern in ("src/lib/m8/*.test.mjs", "src/lib/site/*.test.mjs")
                          for p in (run.ROOT / "apps/web").glob(pattern))
        self.assertIn("src/lib/m8/*.test.mjs", script)
        self.assertEqual(sorted(files), expected)
        self.assertIn("src/lib/m8/fixtures.test.mjs", files)
        self.assertGreater(len(files), 1)
        self.assertEqual(command[:command.index("--test") + 2], ["node", "--import", "./scripts/ts-extension-hook.mjs", "--test", "--test-reporter=tap"])
        self.assertEqual(command[command.index("--test-reporter=tap") + 1:], files)

    def test_web_test_command_fails_closed_on_an_unrecognised_script_or_empty_glob(self):
        with tempfile.TemporaryDirectory() as directory:
            web = Path(directory)
            (web / "src").mkdir()
            (web / "src/a.test.mjs").write_text("")
            for script, error in (("vitest run", "web_test_script_unrecognised"), ("node --test src/a.test.mjs && rm -rf x", "web_test_script_unrecognised"),
                                  ("node --test --watch src/a.test.mjs", "web_test_script_unrecognised"), ("node --test src/none/*.test.mjs", "web_test_glob_empty")):
                (web / "package.json").write_text(json.dumps({"scripts": {"test": script}}))
                with self.assertRaisesRegex(ValueError, error):
                    run.web_test_command(web)
            (web / "package.json").write_text(json.dumps({"scripts": {"test": "node --test src/*.test.mjs"}}))
            self.assertEqual(run.web_test_command(web), (["node", "--test", "--test-reporter=tap", "src/a.test.mjs"], ["src/a.test.mjs"]))

    def test_research_contribution_artifact_must_match_the_counted_report(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "research-contribution.json"
            report = contribution_report()
            raw = json.dumps(report).encode()
            check = {"name": "public-contribution-sensitivity", "artifact_sha256": hashlib.sha256(raw).hexdigest(),
                     "artifact_bytes": len(raw), "study": run.contribution_study_identity(report),
                     "assurance": {"proof": "not_run", "privacy": "not_run", "payout": "not_run"}}
            receipt = {"revision": "candidate", "checks": [check]}
            self.assertFalse(contribution_artifact_passed(path, receipt))
            path.write_bytes(raw)
            self.assertTrue(contribution_artifact_passed(path, receipt))
            for changed in (raw + b"\n", raw.replace(b"public-synthetic-v1", b"public-synthetic-v2")):
                with self.subTest(size=len(changed)):
                    path.write_bytes(changed)
                    self.assertFalse(contribution_artifact_passed(path, receipt))
            for changed in ({**report, "source_revision": "different"}, {**report, "protocol_digest": "b" * 64}):
                with self.subTest(changed=changed):
                    altered = json.dumps(changed).encode()
                    path.write_bytes(altered)
                    check.update(artifact_sha256=hashlib.sha256(altered).hexdigest(), artifact_bytes=len(altered))
                    self.assertFalse(contribution_artifact_passed(path, receipt))
            path.write_bytes(raw)
            check.update(artifact_sha256=hashlib.sha256(raw).hexdigest(), artifact_bytes=len(raw))
            check["assurance"]["payout"] = "passed"
            self.assertFalse(contribution_artifact_passed(path, receipt))

    def test_research_contribution_execution_binds_the_reviewed_study_and_no_proof(self):
        scenario_names = ("baseline", "manipulated_count", "duplicate_content_new_identity",
                          "sybil_split_same_total_count", "cohort_without_c")
        report = {**contribution_report(), "scenarios": {
            name: {"efficiency_residual": 0, "evaluation_contract": {"proof_status": "not_run"}} for name in scenario_names},
            "observations": {"count_manipulation_score_delta": 0},
            "access_cost": {"actual_holdout_reads": 5, "immutable_attempts": 5, "private_data_read": False,
                            "holdout_scenarios_predeclared": True, "bootstrap_index_vectors_per_game": 80,
                            "private_epsilon": None, "production_disclosure_authorization": "unavailable"}}

        def execute(argv, *, timeout):
            self.assertEqual(timeout, 120)
            self.assertEqual(argv[2:5], ["--bootstrap", "80", "--out"])
            Path(argv[-1]).write_text(json.dumps(report))
            return 0, ""

        with (tempfile.TemporaryDirectory() as directory, patch.object(run, "RESULTS", Path(directory)),
              patch.object(run, "execute", side_effect=execute),
              patch.object(run.subprocess, "check_output", return_value="candidate\n")):
            check = run.contribution_research()
            self.assertEqual(check["counts"], run.counts(5, 5))
            self.assertEqual(check["status"], "passed")
            self.assertEqual(check["assurance"], {"proof": "not_run", "privacy": "not_run", "payout": "not_run"})
            report["scenarios"]["baseline"]["evaluation_contract"]["proof_status"] = "passed"
            self.assertEqual(run.contribution_research()["status"], "failed")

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
            # Two scripts run at a time, so each writes its own reports only, as the real ones do.
            for name, suite in run.POSTGRES_FIXTURES[command[-1].removeprefix("scripts/")].items():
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

    def test_privacy_restart_phase_is_counted_and_cannot_be_skipped(self):
        # #64: the privacy ledger's seed, restart and restore phases each report the same three tests.
        suite = run.POSTGRES_FIXTURES["test-privacy-ledger.sh"]["postgres-privacy"]
        tests = ("seed", "restart", "restore")
        def phases(written):
            def execute(command, *, env, timeout):
                directory = Path(env["GEFI_POSTGRES_REPORT_DIR"])
                if command[-1] != "scripts/test-privacy-ledger.sh":
                    return 0, ""
                for report, ran in written.items():
                    statuses = {test: "passed" if test == ran else "skipped" for test in tests}
                    (directory / f"{report}.json").write_text(json.dumps({
                        "numTotalTests": 3, "numPassedTests": list(statuses.values()).count("passed"),
                        "numFailedTests": 0, "numPendingTests": list(statuses.values()).count("skipped"),
                        "testResults": [{"name": "/workspace/packages/db/" + suite, "assertionResults": [
                            {"fullName": test, "status": status} for test, status in statuses.items()]}],
                    }))
                return 0, ""
            with patch.object(run, "execute", side_effect=execute):
                return {check["name"]: check for check in run.postgres_checks()}["postgres-privacy"]
        complete = {"postgres-privacy": "seed", "postgres-privacy-restart": "restart", "postgres-privacy-restore": "restore"}
        check = phases(complete)
        self.assertEqual((check["status"], check["counts"]), ("passed", run.counts(3, 3)))
        # A restart phase whose test was skipped, or that wrote no report, leaves the check unpassed.
        check = phases({**complete, "postgres-privacy-restart": None})
        self.assertEqual((check["status"], check["counts"]), ("failed", run.counts(0, 0)))
        check = phases({name: ran for name, ran in complete.items() if name != "postgres-privacy-restart"})
        self.assertEqual((check["status"], check["counts"]), ("failed", run.counts(0, 0)))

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
        jobs = {lane: {"result": "success"} for lane in PR_LANES}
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

    def test_lane_reports_name_their_producer_and_required_marks_reuse_without_changing_decisions(self):
        # #1223 part A: every lane report carries run, attempt, job and creation time; Required copies it and
        # marks a report from an earlier attempt as reused. The decision is the same as without the fields.
        env = {"GITHUB_RUN_ID": "48600667720", "GITHUB_RUN_ATTEMPT": "1", "GITHUB_JOB": "financial", "CI_CHECK_RUN_ID": "151"}
        with tempfile.TemporaryDirectory() as directory, patch.dict(os.environ, env), \
                contextlib.redirect_stdout(io.StringIO()):
            original = run.RESULTS
            try:
                run.RESULTS = Path(directory)
                (run.RESULTS / "financial-conformance").mkdir()
                (run.RESULTS / "financial-conformance" / "summary.json").write_bytes(b'{"x": 1}\n')
                run.write_report("financial", [{"name": "n", "status": "passed", "counts": None}])
                written = json.loads((run.RESULTS / "financial.json").read_text())
                run.write_report("python", [{"name": "n", "status": "passed", "counts": None}])
                python_written = json.loads((run.RESULTS / "python.json").read_text())
            finally:
                run.RESULTS = original
        producer = written["producer"]
        self.assertEqual({k: producer[k] for k in ("run_id", "run_attempt", "job", "job_id")},
                         {"run_id": "48600667720", "run_attempt": "1", "job": "financial", "job_id": "151"})
        self.assertRegex(producer["created_at"], r"^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$")
        self.assertEqual(written["summary_sha256"], hashlib.sha256(b'{"x": 1}\n').hexdigest())
        self.assertNotIn("summary_sha256", python_written)
        self.assertIn("producer", python_written)

        jobs = {lane: {"result": "success"} for lane in PR_LANES}
        bare = passing_reports(jobs)
        baseline = [(c["name"], c["status"], c["reason"]) for c in assess(bare, jobs, "candidate", "same-source", attempt="2")]
        # Reports without producer fields: producer_unknown, nothing else changes.
        self.assertTrue(all(c["producer_status"] == "producer_unknown" and c["reused_from_attempt"] is None
                            for c in assess(bare, jobs, "candidate", "same-source", attempt="2")))
        stamped = passing_reports(jobs)
        for lane, report in stamped.items():
            attempt = "1" if lane == "financial" else "2"
            report["producer"] = {"run_id": "48600667720", "run_attempt": attempt, "job": lane, "created_at": "2026-12-10T17:14:49Z"}
        entries = {c["name"]: c for c in assess(stamped, jobs, "candidate", "same-source", attempt="2")}
        self.assertEqual([(n, entries[n]["status"], entries[n]["reason"]) for n, _, _ in baseline], baseline)
        self.assertEqual((entries["financial"]["producer"]["run_attempt"], entries["financial"]["reused_from_attempt"],
                          entries["financial"]["producer_status"]), ("1", True, "reused"))
        self.assertEqual((entries["python"]["reused_from_attempt"], entries["python"]["producer_status"]), (False, "current_attempt"))
        # A failing lane keeps its failure whether or not its report was reused.
        jobs["rust"]["result"] = "failure"
        self.assertEqual({c["name"]: c["status"] for c in assess(stamped, jobs, "candidate", "same-source", attempt="2")},
                         {c["name"]: c["status"] for c in assess(bare, jobs, "candidate", "same-source", attempt="2")})
        # An incomplete producer block is unknown, not current.
        stamped["python"]["producer"].pop("job")
        self.assertEqual(next(c for c in assess(stamped, jobs, "candidate", "same-source", attempt="2")
                              if c["name"] == "python")["producer_status"], "producer_unknown")

    def test_a_report_of_another_or_an_unknown_run_is_refused_even_at_the_same_revision(self):
        from aggregate import produced

        jobs = {lane: {"result": "success"} for lane in PR_LANES}
        reports = passing_reports(jobs)
        producer = {"run_id": "101", "run_attempt": "2", "job": "financial", "created_at": "2026-12-10T17:14:49Z"}
        reports["financial"]["producer"] = producer
        for attempt in ("1", "2"):
            with self.subTest(attempt=attempt):
                producer["run_attempt"] = attempt
                entries = assess(reports, jobs, "candidate", "same-source", attempt="2", run_id="102")
                check = next(c for c in entries if c["name"] == "financial")
                self.assertEqual((check["status"], check["reason"]), ("failed", "foreign_run"))
                self.assertEqual(check["first_failure"]["message"], "foreign_run (job success)")
                self.assertEqual(check["producer_status"], "foreign_run")
                self.assertIsNone(check["reused_from_attempt"])
                self.assertEqual(produced(check), f" [run 101, attempt {attempt}, foreign]")
        # Every lane of this run passes, also from its earlier attempt; one that does not say where it came from fails.
        for lane, report in reports.items():
            report["producer"] = {**producer, "run_id": "102", "run_attempt": "1", "job": lane}
        self.assertEqual({c["status"] for c in assess(reports, jobs, "candidate", "same-source", attempt="2", run_id="102")}, {"passed"})
        for remove in (lambda r: r.pop("producer"), lambda r: r["producer"].pop("run_id"), lambda r: r["producer"].update(run_id=None)):
            changed = json.loads(json.dumps(reports))
            remove(changed["python"])
            entries = {c["name"]: c for c in assess(changed, jobs, "candidate", "same-source", attempt="2", run_id="102")}
            self.assertEqual((entries["python"]["status"], entries["python"]["reason"]), ("failed", "producer_unknown"))
            self.assertEqual([n for n, c in entries.items() if c["status"] == "failed"], ["python"])
        # A failure of the lane itself is still named first.
        reports["rust"].update(revision="other", producer={**producer, "run_id": "9"})
        self.assertEqual(next(c for c in assess(reports, jobs, "candidate", "same-source", attempt="2", run_id="102") if c["name"] == "rust")["reason"], "report_stale")

    def test_required_summary_lists_the_producing_attempt_per_lane(self):
        from aggregate import produced
        self.assertEqual(produced({"producer_status": "reused", "producer": {"run_attempt": "1"}}), " [attempt 1, reused]")
        self.assertEqual(produced({"producer_status": "current_attempt", "producer": {"run_attempt": "2"}}), " [attempt 2]")
        self.assertEqual(produced({"producer_status": "producer_unknown", "producer": None}), " [producer unknown]")
        self.assertEqual(produced({"name": "aggregate-checkout"}), "")

    def test_the_required_report_names_the_bytes_each_verdict_is_about(self):
        """#1220: the release assessment repeats these digests."""
        import aggregate
        written = {"python": b'{"lane": "python"}', "rust": b"{"}
        with tempfile.TemporaryDirectory() as directory:
            for lane, raw in written.items():
                (Path(directory) / f"{lane}.json").write_bytes(raw)
            with (patch.object(aggregate, "RESULTS", Path(directory)), patch.object(aggregate, "write_report", return_value=1) as report,
                  patch.object(aggregate, "identity", return_value={"source_sha256": "s", "revision": "r", "dirty": False}),
                  patch.dict(os.environ, {"CI_VALIDATION_TIER": "genuine", "GITHUB_SHA": "r", "CI_JOB_RESULTS": "{}"})):
                os.environ.pop("GITHUB_STEP_SUMMARY", None)
                self.assertEqual(aggregate.main(), 1)
        digests = {check["name"]: check["report_sha256"] for check in report.call_args.args[1] if "report_sha256" in check}
        self.assertEqual(digests, {lane: hashlib.sha256(written[lane]).hexdigest() if lane in written else None for lane in BASE_LANES})

    def test_pull_requests_and_main_pushes_require_financial_conformance(self):
        # #617 merged green and #624 then broke the financial tier, because the financial job ran only on a
        # manual dispatch. The "pr" tier (pull requests and pushes to main) now requires it like a base lane.
        self.assertEqual(PR_LANES, (*BASE_LANES, "financial", "containers"))
        self.assertEqual(required_lanes("financial"), (*BASE_LANES, "financial"))
        self.assertEqual(required_lanes("research"), (*BASE_LANES, "research"))
        self.assertEqual(required_lanes("genuine"), BASE_LANES)
        jobs = {lane: {"result": "success"} for lane in PR_LANES}
        self.assertTrue(all(c["status"] == "passed" for c in assess(passing_reports(PR_LANES), jobs, "candidate", "same-source", "pr")))
        for result in ("skipped", "failure", "cancelled"):
            with self.subTest(job=result):
                failed = dict(jobs, financial={"result": result})
                checks = assess(passing_reports(PR_LANES), failed, "candidate", "same-source", "pr")
                self.assertEqual([c["name"] for c in checks if c["status"] == "failed"], ["financial"])
        checks = assess(passing_reports(BASE_LANES), jobs, "candidate", "same-source", "pr")
        self.assertEqual([c["name"] for c in checks if c["status"] == "failed"], ["financial", "containers"])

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
                    self.assertEqual([c["name"] for c in assess(data, jobs, "candidate", "same-source", "pr")], list(PR_LANES))
            jobs[tier]["result"] = "cancelled"
            self.assertEqual(assess(receipt, jobs, "candidate", "same-source", tier)[-1]["status"], "failed")

    def test_pinned_privacy_suites_run_under_their_own_interpreter_or_are_blocked(self):
        pinned = {"python-privacy-accountant-tests": "CI_ACCOUNTANT_PYTHON",
                  "python-privacy-mechanism-tests": "CI_MECHANISM_PYTHON"}
        environment = {key: value for key, value in os.environ.items() if key not in pinned.values()}
        for configured in (set(), {"CI_ACCOUNTANT_PYTHON"}, set(pinned.values())):
            with (self.subTest(configured=sorted(configured)),
                  patch.dict(os.environ, {**environment, **{name: sys.executable for name in configured}}, clear=True),
                  patch.object(run, "run_python_suite", return_value=(0, run.counts(1, 1))) as suite,
                  patch.object(run, "write_report", return_value=0) as report):
                run.python_tests()
                checks = {check["name"]: check for check in report.call_args.args[1]}
                interpreters = {call.kwargs.get("python") for call in suite.call_args_list}
                for name, variable in pinned.items():
                    if variable in configured:
                        self.assertEqual(checks[name]["status"], "passed")
                    else:
                        self.assertEqual(checks[name]["status"], "blocked")
                        self.assertEqual(checks[name]["counts"], run.counts(0, 0))
                self.assertEqual(interpreters, {None} | ({sys.executable} if configured else set()))
        # An interpreter path that does not exist is blocked as well.
        with (patch.dict(os.environ, {**environment, "CI_ACCOUNTANT_PYTHON": "/nonexistent/python"}, clear=True),
              patch.object(run, "run_python_suite", return_value=(0, run.counts(1, 1))),
              patch.object(run, "write_report", return_value=0) as report):
            run.python_tests()
            checks = {check["name"]: check for check in report.call_args.args[1]}
            self.assertEqual(checks["python-privacy-accountant-tests"]["status"], "blocked")

    def test_python_suites_run_two_at_a_time_and_report_in_table_order(self):
        both = threading.Barrier(2, timeout=30)
        lock, running, most, started = threading.Lock(), 0, 0, []

        def suite(folder, pattern, *extra, python=None, log=None):
            nonlocal running, most
            with lock:
                running, most = running + 1, max(most, running + 1)
                started.append((folder, pattern))
                first = len(started) <= 2
            if first:
                both.wait()  # Times out unless a second suite starts while this one runs.
            failed = pattern in ("test_mechanism_path.py", "test_lp_treasury_declaration.py")
            if failed:
                log.append(f"FAIL: test_a ({Path(pattern).stem}.T.test_a)\nAssertionError: 1 != 2\n")
            with lock:
                running -= 1
            return (1, run.counts(1, 0, 1)) if failed else (0, run.counts(1, 1))

        with patch.object(run, "run_python_suite", side_effect=suite), patch.object(run, "write_report", return_value=1) as report:
            self.assertEqual(run.python_tests(), 1)
        checks = report.call_args.args[1]
        self.assertEqual(most, 2)
        names = [check["name"] for check in checks]
        self.assertEqual(names[:3], ["python-ci-tests", "python-service-contract-tests", "python-simulation-boundary-tests"])
        self.assertEqual(names[-2:], ["python-privacy-accountant-tests", "python-privacy-mechanism-tests"])
        self.assertEqual([check["name"] for check in checks if check["status"] == "failed"],
                         ["python-fl-mechanism-tests", "python-lp-treasury-declaration-tests"])

    def test_a_suite_in_parts_runs_every_file_once_and_adds_the_counts(self):
        case = "import unittest\nclass T(unittest.TestCase):\n    def test_a(self): %s\n    def test_b(self): pass\n"
        with tempfile.TemporaryDirectory() as directory:
            folder = Path(directory)
            for name in ("test_big_1.py", "test_big_2.py", "test_other.py"):
                (folder / name).write_text(case % "pass")
            log = []
            self.assertEqual(run.run_python_suite(folder, "test_*.py", (), (), ("test_big_*.py",), log=log), (0, run.counts(6, 6)))
            self.assertEqual("".join(log).count("test_a ("), 3)
            self.assertEqual(run.run_python_suite(folder, "test_*.py", (), ("test_other.py",), ("test_big_1.py",)), (0, run.counts(4, 4)))
            # More of the other files than there are parts for them: each still runs once, and a fault in any of them counts.
            more = [f"test_more_{number}.py" for number in range(11)]
            for name in more:
                (folder / name).write_text(case % "pass")
            log = []
            self.assertEqual(run.run_python_suite(folder, "test_*.py", (), (), ("test_big_*.py",), log=log), (0, run.counts(28, 28)))
            for name in (*more, "test_other.py", "test_big_1.py", "test_big_2.py"):
                self.assertEqual("".join(log).count(f"test_a ({name[:-3]}."), 1, name)
            (folder / more[-1]).write_text(case % "self.fail()")
            self.assertEqual(run.run_python_suite(folder, "test_*.py", (), (), ("test_big_*.py",)), (1, run.counts(28, 27, 1)))
            for name in more:
                (folder / name).unlink()
            (folder / "test_big_2.py").write_text(case % "self.fail()")
            self.assertEqual(run.run_python_suite(folder, "test_*.py", (), (), ("test_big_*.py",)), (1, run.counts(6, 5, 1)))
            # A file that defines no test may not disappear among the others.
            (folder / "test_big_2.py").write_text("")
            self.assertEqual(run.run_python_suite(folder, "test_*.py", (), (), ("test_big_*.py",))[1], run.counts(0, 0))

    def test_two_suites_in_parts_share_one_process_limit(self):
        lock, running, most, order = threading.Lock(), 0, 0, []

        def execute(command, *_, **__):
            nonlocal running, most
            report, folder, excluded = Path(command[3]), Path(command[4]), json.loads(command[6])
            with lock:
                running, most = running + 1, max(most, running + 1)
                order.append((folder.name, sorted({path.name for path in folder.glob("test_*.py")} - set(excluded))))
            time.sleep(0.05)
            with lock:
                running -= 1
            report.write_text(json.dumps(run.counts(1, 1)))
            return 0, ""

        with tempfile.TemporaryDirectory() as directory, patch.object(run, "execute", side_effect=execute):
            folders = [Path(directory) / name for name in ("one", "two")]
            for folder in folders:
                folder.mkdir()
                for name in ("test_a.py", "test_b.py", "test_c.py", "test_d.py", "test_slow_1.py", "test_slow_2.py"):
                    (folder / name).write_text("")
            suites = [threading.Thread(target=run.run_python_suite, args=(folder, "test_*.py", (), (), ("test_slow_*.py",))) for folder in folders]
            for suite in suites:
                suite.start()
            for suite in suites:
                suite.join()
        self.assertEqual(most, run.PYTHON_PROCESS_LIMIT)
        for folder in ("one", "two"):
            parts = [files for name, files in order if name == folder]
            self.assertEqual(sorted(name for files in parts for name in files),
                             ["test_a.py", "test_b.py", "test_c.py", "test_d.py", "test_slow_1.py", "test_slow_2.py"])

    def test_the_slow_files_of_a_suite_start_first(self):
        started = []

        def execute(command, *_, **__):
            started.append(set(path.name for path in Path(command[4]).glob("test_*.py")) - set(json.loads(command[6])))
            Path(command[3]).write_text(json.dumps(run.counts(1, 1)))
            return 0, ""

        with tempfile.TemporaryDirectory() as directory, patch.object(run, "execute", side_effect=execute), \
                patch.object(run, "PYTHON_PROCESS_LIMIT", 1):
            for name in ("test_a.py", "test_b.py", "test_slow_1.py", "test_slow_2.py"):
                (Path(directory) / name).write_text("")
            run.run_python_suite(Path(directory), "test_*.py", (), (), ("test_slow_*.py",))
        self.assertEqual(started, [{"test_slow_1.py"}, {"test_slow_2.py"}, {"test_a.py"}, {"test_b.py"}])

    def test_the_slow_files_named_for_the_lane_exist(self):
        with patch.object(run, "run_python_suite", return_value=(0, run.counts(1, 1))) as suite, patch.object(run, "write_report", return_value=0):
            run.python_tests()
        named = {call.args[0]: call.args[4] for call in suite.call_args_list if len(call.args) > 4}
        self.assertEqual({folder.relative_to(run.ROOT).as_posix() for folder in named}, {"ci/tests", "evaluation/tests"})
        for folder, patterns in named.items():
            for pattern in patterns:
                self.assertTrue(list(folder.glob(pattern)), pattern)

    def test_output_of_suites_running_together_is_not_interleaved(self):
        lines = []

        class Slow(io.TextIOBase):
            """Like a pipe: one long write reaches it in pieces, and another thread can run between them."""

            def write(self, text):
                for line in text.splitlines():
                    lines.append(line)
                    time.sleep(0.001)
                return len(text)

        script = "import sys\nfor n in range(50): print(sys.argv[1])"
        with contextlib.redirect_stdout(Slow()):
            workers = [threading.Thread(target=run.execute, args=([sys.executable, "-c", script, letter],)) for letter in "abc"]
            for worker in workers:
                worker.start()
            for worker in workers:
                worker.join()
        self.assertEqual(len(lines), 150)
        self.assertEqual(sum(one != two for one, two in zip(lines, lines[1:])), 2)

    def test_quant_declaration_modules_have_exactly_one_counted_group(self):
        engine = run.ROOT / "services/quant-engine"
        folder = engine / "declaration-tests"
        with (patch.object(run, "run_python_suite", return_value=(0, run.counts(1, 1))) as suite,
              patch.object(run, "write_report", return_value=0) as report):
            run.python_tests()
        calls = [call.args for call in suite.call_args_list if call.args[0] == folder]
        modules = {path.name for path in folder.glob("test_*.py")}
        expected = {
            "test_fund_cash_dispersion_declaration.py": (engine, engine / "tests"),
            "test_lp_treasury_declaration.py": (engine,),
            "test_s11_version_declarations.py": (engine, engine / "tests"),
            "test_tax_residency_110.py": (engine, engine / "tests"),
            "test_gfm12_decision_authority_110.py": (engine, engine / "tests"),
            "test_vol_arb_width_declaration.py": (engine, engine / "tests"),
        }
        self.assertTrue(expected.keys() <= modules)
        for filename in sorted(modules):
            with self.subTest(module=filename):
                owners = [args for args in calls if fnmatch.fnmatchcase(filename, args[1])
                          and not any(fnmatch.fnmatchcase(filename, rule) for rule in (args[3] if len(args) > 3 else ()))]
                self.assertEqual(len(owners), 1, owners)
                if filename in expected:
                    self.assertEqual(owners[0][1:], (filename, expected[filename]))
        names = [row["name"] for row in report.call_args.args[1]]
        for check in ("python-fund-cash-dispersion-declaration-tests", "python-lp-treasury-declaration-tests",
                      "python-s11-version-declaration-tests",
                      "python-tax-residency-110-declaration-tests",
                      "python-gfm12-decision-authority-declaration-tests",
                      "python-vol-arb-width-declaration-tests"):
            self.assertEqual(names.count(check), 1)
            self.assertIn(check, MEASURED["python"])

    def test_required_python_lanes_reject_each_missing_or_empty_new_suite(self):
        jobs = {lane: {"result": "success"} for lane in PR_LANES}
        suite_names = ("python-quant-engine-tests", "python-fl-mechanism-tests",
                       "python-contribution-evaluation-tests", "python-secure-aggregation-transport-tests",
                       "python-secure-aggregation-packet-tests", "python-zk-verifier-conformance-tests",
                       "python-privacy-accountant-tests", "python-privacy-mechanism-tests",
                       "python-study-execution-declaration-tests", "python-fund-cash-dispersion-declaration-tests",
                       "python-lp-treasury-declaration-tests", "python-s11-version-declaration-tests",
                       "python-tax-residency-110-declaration-tests",
                       "python-gfm12-decision-authority-declaration-tests",
                       "python-vol-arb-width-declaration-tests")
        for name in suite_names:
            for mode in ("missing", "empty", "skipped", "partial"):
                with self.subTest(name=name, mode=mode):
                    reports = passing_reports(jobs)
                    checks = reports["python"]["checks"]
                    check = next(check for check in checks if check["name"] == name)
                    if mode == "missing":
                        checks.remove(check)
                    elif mode == "partial":
                        check["counts"] = run.counts(2, 1, skipped=1)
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
        # The nested suites echo their own unittest output, which must not read as this suite's results.
        with tempfile.TemporaryDirectory() as directory, contextlib.redirect_stdout(io.StringIO()):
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

    def test_a_python_suite_may_run_longer_than_the_default_limit_but_not_past_its_job(self):
        with patch.object(run, "execute", return_value=(124, "required command timed out")) as execute:
            code, value = run.run_python_suite(run.ROOT / "evaluation/tests", "test_*.py")
        self.assertEqual((code, value), (124, run.counts(0, 0)))  # running out of time still fails the suite
        limit = execute.call_args.kwargs["timeout"]
        job = re.search(r"^  python:\n.*?timeout-minutes: (\d+)", (run.ROOT.parent / ".github/workflows/platform-ci.yml").read_text(), re.S | re.M)
        self.assertGreater(limit, 600)
        self.assertLess(limit, int(job[1]) * 60)

    def test_financial_regenerates_the_eng28_handoff_and_runs_its_suite_against_it(self):
        for regenerated in (0, 1):
            with (self.subTest(regenerated=regenerated),
                  patch.object(run, "run_python_suite", return_value=(0, run.counts(1, 1))),
                  patch.object(run, "execute", side_effect=lambda command, *a, **k:
                               (regenerated, "") if command[-1] == "evaluation/eng28_handoff.py" else (0, "")) as execute,
                  patch.object(run, "write_report", return_value=1) as report,
                  tempfile.TemporaryDirectory() as results, patch.object(run, "RESULTS", Path(results))):
                run.financial()
                calls = execute.call_args_list
                self.assertEqual(calls[0].args[0][-1], "evaluation/eng28_handoff.py")
                self.assertIn(str(run.ROOT / "evaluation"), calls[0].kwargs["env"]["PYTHONPATH"])
                handoff = next(call for call in calls if call.args[0][-1].endswith("/gfm-research-handoff.test.mts"))
                self.assertEqual(handoff.kwargs["env"]["ENG28_HANDOFF_ROOT"], str(run.ROOT))
                checks = {check["name"]: check for check in report.call_args.args[1]}
                self.assertEqual(checks["eng28-handoff-regenerate"]["status"], "failed" if regenerated else "passed")
                # Empty TAP output counts as no tests, so the handoff suite itself fails rather than passing on a skip.
                self.assertEqual(checks["gfm-research-handoff-tests"]["status"], "failed")
        self.assertIn("eng28-handoff-regenerate", COMMANDS["financial"])
        self.assertIn("gfm-research-handoff-tests", MEASURED["financial"])
        self.assertIn("contribution-review-tests", MEASURED["typescript"])
        self.assertIn("contribution-allocation-stability-tests", MEASURED["typescript"])
        for name, suite in run.RESEARCH_REFERENCE_SUITES.items():  # #1224: every one of them is a file, and Required measures it.
            self.assertTrue((run.ROOT / "research" / name / suite).is_file())
            self.assertIn(f"research-{name}-tests", MEASURED["typescript"])
        # The Cloudflare studies are local trials that start workerd. They are run by hand, as their README files say.
        trials = {"cloudflare-outputs", "cloudflare-queue", "cloudflare-storage"}
        self.assertEqual({path.parent.name for path in (run.ROOT / "research").glob("*/*.test.mts")}, {*run.RESEARCH_REFERENCE_SUITES, *trials})

    def test_empty_financial_preflight_blocks_full_execution(self):
        with (patch.object(run, "run_python_suite", return_value=(0, run.counts(0, 0))),
              patch.object(run, "execute", return_value=(0, "")) as execute,
              patch.object(run, "write_report", return_value=1) as report,
              tempfile.TemporaryDirectory() as results, patch.object(run, "RESULTS", Path(results))):
            self.assertEqual(run.financial(), 1)
            # #967: the block is recorded as absent evidence, never as a stand-in summary.json.
            absent = json.loads((Path(results) / "financial-conformance/not-run.json").read_text())
            self.assertFalse((Path(results) / "financial-conformance/summary.json").exists())
        # One regeneration of the ENG-28 handoff, then each helper suite; nothing past the preflight.
        self.assertEqual(len(execute.call_args_list), 1 + len(run.FINANCIAL_HELPER_SUITES))
        lane, checks = report.call_args.args
        self.assertEqual(lane, "financial")
        by_name = {check["name"]: check["status"] for check in checks}
        self.assertEqual(by_name["financial-owner-evidence-tests"], "failed")
        self.assertEqual(by_name["financial-typescript"], "blocked")
        self.assertEqual(by_name["financial-python"], "blocked")
        self.assertEqual((absent["stage"], absent["blocking_check"]), ("preflight", "financial-owner-evidence-tests"))
        self.assertEqual(absent["sourceRevision"], subprocess.check_output(["git", "rev-parse", "HEAD"], cwd=run.ROOT, text=True).strip())
        reasons = {check["name"]: check["reason"] for check in checks if check["name"].startswith("financial-")}
        self.assertEqual(reasons["financial-typescript"], "preflight_failed:financial-owner-evidence-tests")
        self.assertEqual(reasons["financial-owner-evidence-tests"], "counts_invalid")

    def test_named_security_gate_cannot_disappear_or_become_skip_only(self):
        self.assertFalse(run.named_gate_passed({}, "apps/api/src/security.test.ts"))
        result = {"testResults": [{"name": "/repo/apps/api/src/security.test.ts", "assertionResults": [{"status": "pending"}]}]}
        self.assertFalse(run.named_gate_passed(result, "apps/api/src/security.test.ts"))
        result["testResults"][0]["assertionResults"][0]["status"] = "passed"
        self.assertTrue(run.named_gate_passed(result, "apps/api/src/security.test.ts"))
