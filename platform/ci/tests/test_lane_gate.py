"""#966 scopes 2 and 5: lane applicability (`changes`) and how Platform / Required judges path-filtered lanes."""
import copy
import io
import json
import os
from contextlib import redirect_stderr, redirect_stdout
from pathlib import Path
import subprocess
import tempfile
import unittest
from unittest.mock import patch

import aggregate
import change_range
import containers
import lane_gate
import merge_applicability

SHA = "c" * 40
CONTRACT = json.loads(merge_applicability.CONTRACT.read_text())
NOT_APPLICABLE = "not applicable (0 matched paths)"
COUNTS = {"collected": 3, "passed": 3, "failed": 0, "skipped": 0}


def gated(*lanes):
    """The contract with these lanes' jobs promoted to required_lane (what activation will do)."""
    contract = copy.deepcopy(CONTRACT)
    for lane in lanes:
        workflow, jobs = lane_gate.contract_job(lane)
        for job in jobs:
            contract["workflows"][workflow]["jobs"][job].update(decision="required_lane", gated_by_required=True)
    return contract


def report(lane, revision=SHA, attempt="1", checks=None):
    return {"lane": lane, "revision": revision, "run_attempt": attempt,
            "checks": [{"name": f"{lane}-tests", "status": "passed", "exit_code": 0, "counts": COUNTS}] if checks is None else checks}


def applying(paths):
    return {lane for lane, item in merge_applicability.proposed(paths, contract=CONTRACT).items() if item["applies"]}


class FixtureCases(unittest.TestCase):
    """Focused changed-path sets; each names exactly the lanes that apply."""

    def test_docs_only_applies_no_lane_and_says_why(self):
        changes = lane_gate.changes_report(["README.md", "docs/ci.md"], SHA, CONTRACT)
        self.assertEqual({lane for lane, item in changes["lanes"].items() if item["applies"]}, set())
        self.assertEqual({item["reason"] for item in changes["lanes"].values()}, {NOT_APPLICABLE})
        self.assertEqual(set(lane_gate.callers_to_run(changes).values()), {"false"})

    def test_worker_source_applies_cloudflare_verify_only(self):
        self.assertEqual(applying(["infrastructure/cloudflare/workers/api/src/index.ts"]), {"cloudflare-verify"})

    def test_worker_lockfile_adds_its_audit_root(self):
        self.assertEqual(applying(["infrastructure/cloudflare/pnpm-lock.yaml"]), {"cloudflare-verify", "audit-cloudflare"})

    def test_playground_source_applies_playground_only(self):
        self.assertEqual(applying(["playground/src/App.tsx"]), {"playground"})

    def test_a_single_dependency_root_fans_out_to_its_own_root_only(self):
        self.assertEqual(applying(["playground/pnpm-lock.yaml"]), {"playground", "audit-playground"})
        self.assertEqual(applying(["package-lock.json"]), {"root-tooling", "marketing-site"})
        self.assertEqual(applying(["legacy/compat/shim.js"]), {"archived-advisories"})
        platform = applying(["platform/pnpm-lock.yaml"])
        self.assertIn("audit-platform", platform)
        self.assertFalse(platform & {"audit-cloudflare", "audit-playground", "root-tooling"})

    def test_a_rename_counts_at_both_ends(self):
        with tempfile.TemporaryDirectory() as directory:
            git = lambda *args: subprocess.run(["git", "-c", "user.name=t", "-c", "user.email=t@t", *args], cwd=directory,
                                               check=True, capture_output=True)
            git("init", "-q")
            Path(directory, "playground").mkdir()
            Path(directory, "playground/notes.md").write_text("moved out of playground\n" * 20)
            git("add", "-A")
            git("commit", "-qm", "base")
            git("mv", "playground/notes.md", "docs-notes.md")
            git("commit", "-qm", "rename")
            paths = containers.changed_paths(root=directory)
        self.assertEqual(paths, ["docs-notes.md", "playground/notes.md"])
        self.assertEqual(applying(paths), {"playground"})

    def test_gate_edits_apply_every_lane(self):
        for path in (".github/workflows/platform-ci.yml", "platform/ci/merge-contract.json"):
            with self.subTest(path=path):
                self.assertEqual(applying([path]), set(merge_applicability.LANES))

    def test_a_leaf_workflow_edit_applies_its_lanes(self):
        self.assertEqual(applying([".github/workflows/playground-ci.yml"]), {"playground"})
        self.assertEqual(applying([".github/workflows/dependency-security.yml"]),
                         {"audit-platform", "audit-cloudflare", "audit-playground", "root-tooling", "marketing-site",
                          "archived-advisories"})

    def test_a_callable_leaf_edit_applies_the_lane_it_runs(self):
        # #1155's verify-only interface: once the caller runs it, editing it changes the Cloudflare lane.
        self.assertEqual(applying([".github/workflows/cloudflare-verify.yml"]), {"cloudflare-verify"})

    def test_every_lane_has_a_caller_and_a_contract_decision(self):
        self.assertEqual(set(lane_gate.CALLERS), set(merge_applicability.LANES))
        for lane in merge_applicability.LANES:
            with self.subTest(lane=lane):
                self.assertIn(lane_gate.decision(lane, CONTRACT), ("blocking", "informational"))


class GatedLaneTests(unittest.TestCase):
    """A required_lane: applicable failure, missing report, stale source, cancellation, skipped job or zero tests fail."""

    def setUp(self):
        self.contract = gated("playground")
        self.changes = lane_gate.changes_report(["playground/src/App.tsx"], SHA, self.contract)

    def judge(self, result="success", reports=None, changes="default", attempt="1"):
        changes = self.changes if changes == "default" else changes
        reports = {"playground": report("playground")} if reports is None else reports
        jobs = {} if result is None else {"lane_playground": {"result": result}}
        checks = lane_gate.assess(changes, jobs, reports, SHA, attempt, self.contract)
        return next(check for check in checks if check["name"] == "lane:playground"), checks

    def test_applicable_success_with_a_fresh_counted_report_passes(self):
        entry, checks = self.judge()
        self.assertEqual((entry["status"], entry["reason"], entry["gated"]), ("passed", "applies: 1 of 1 changed paths", True))
        self.assertTrue(all(check["status"] == "passed" for check in checks))

    def test_failed_cancelled_skipped_or_missing_caller_fails(self):
        # #967: each runner outcome keeps its own reason; none reads as a failed assertion or as a pass.
        for result, reason in (("failure", "job_failed"), ("cancelled", "job_cancelled"), ("skipped", "job_skipped"),
                               (None, "caller_missing")):
            with self.subTest(result=result):
                entry, _ = self.judge(result)
                self.assertEqual((entry["status"], entry["reason"]), ("failed", reason))
                self.assertEqual(entry["job_result"], result or "missing")
                self.assertEqual(entry["first_failure"]["lane"], "playground")
                self.assertIsNone(entry["first_failure"]["check"])
                self.assertEqual(entry["first_failure"]["message"], f"{reason} (job {result or 'missing'})")

    def test_missing_report_is_missing_evidence_not_a_failed_check(self):
        entry, _ = self.judge(reports={})
        self.assertEqual((entry["status"], entry["reason"]), ("failed", "report_missing"))
        self.assertIsNone(entry["first_failure"]["check"])

    def test_a_report_from_another_commit_or_attempt_is_stale(self):
        for stale in (report("playground", revision="d" * 40), report("playground", attempt="1")):
            with self.subTest(stale=stale["revision"][:4]):
                entry, _ = self.judge(reports={"playground": stale}, attempt="2" if stale["revision"] == SHA else "1")
                self.assertEqual(entry["reason"], "report_stale")

    def test_zero_tests_or_no_counted_check_fails(self):
        empty = {"collected": 0, "passed": 0, "failed": 0, "skipped": 0}
        for checks, reason in (([{"name": "pg", "status": "passed", "counts": empty}], "counts_invalid:pg"),
                               ([], "counts_invalid:<none>"),
                               ([{"name": "lint", "status": "passed", "exit_code": 0}], "counts_invalid:<none>")):
            with self.subTest(reason=reason):
                entry, _ = self.judge(reports={"playground": report("playground", checks=checks)})
                self.assertEqual((entry["status"], entry["reason"]), ("failed", reason))

    def test_a_failed_check_is_the_first_failure_with_its_name(self):
        checks = [{"name": "playground-tests", "status": "failed", "exit_code": 1, "counts": COUNTS}]
        failing = {**report("playground", checks=checks), "first_failure": {"message": "expected 2, got 3"}}
        entry, _ = self.judge(reports={"playground": failing})
        self.assertEqual(entry["reason"], "check_failed:playground-tests")
        self.assertEqual(entry["first_failure"], {"lane": "playground", "check": "playground-tests",
                                                  "message": "expected 2, got 3", "source_sha": SHA})

    def test_an_unaffected_lane_passes_with_its_reason_whatever_its_caller_did(self):
        changes = lane_gate.changes_report(["README.md"], SHA, self.contract)
        for result in ("skipped", None, "success"):
            with self.subTest(result=result):
                entry, _ = self.judge(result, reports={}, changes=changes)
                self.assertEqual((entry["status"], entry["reason"]), ("passed", NOT_APPLICABLE))

    def test_missing_failed_stale_or_edited_changes_fail_closed(self):
        dropped = copy.deepcopy(self.changes)
        dropped["lanes"]["playground"]["applies"] = False
        base = copy.deepcopy(self.changes)
        base["lanes"]["typescript"] = {"applies": False}
        for changes, reason in ((None, "changes_missing"),
                                ({"schema": lane_gate.SCHEMA, "revision": SHA, "error": "cannot diff"}, "changes_failed"),
                                ({**self.changes, "revision": "d" * 40}, "changes_stale"),
                                (dropped, "changes_invalid"), (base, "changes_invalid")):
            with self.subTest(reason=reason):
                entry, _ = self.judge(changes=changes)
                self.assertEqual((entry["status"], entry["reason"]), ("failed", reason))

    def test_malformed_paths_and_lane_details_fail_closed(self):
        for change in (
            lambda report: report["paths"].append({}),
            lambda report: report["lanes"]["playground"].pop("reason"),
            lambda report: report["lanes"]["playground"].update(applies=1),
            lambda report: report["lanes"]["playground"].update(matched=[]),
            lambda report: report["lanes"].update(unexpected=None),
        ):
            with self.subTest(change=change):
                changes = copy.deepcopy(self.changes)
                change(changes)
                entry, _ = self.judge(changes=changes)
                self.assertEqual((entry["status"], entry["reason"]), ("failed", "changes_invalid"))

    def test_shared_caller_fans_out_per_root(self):
        contract = gated("audit-playground", "audit-platform")
        changes = lane_gate.changes_report(["playground/pnpm-lock.yaml"], SHA, contract)
        self.assertEqual(lane_gate.callers_to_run(changes)["lane_dependency_audit"], "true")
        checks = {c["name"]: c for c in lane_gate.assess(changes, {"lane_dependency_audit": {"result": "success"}},
                                                          {"audit-playground": report("audit-playground")}, SHA, "1", contract)}
        self.assertEqual(checks["lane:audit-playground"]["status"], "passed")
        self.assertEqual((checks["lane:audit-platform"]["status"], checks["lane:audit-platform"]["reason"]), ("passed", NOT_APPLICABLE))


class LeafReportTests(unittest.TestCase):
    """`lane_gate.py report`: the leaf's lane-<lane>.json; absent evidence stays distinct from a failed assertion."""

    def setUp(self):
        self.directory = tempfile.TemporaryDirectory()
        self.addCleanup(self.directory.cleanup)
        self.contract = gated("playground")
        self.changes = lane_gate.changes_report(["playground/src/App.tsx"], SHA, self.contract)

    def vitest(self, name, total, passed, failed=0, success=True):
        path = Path(self.directory.name) / f"{name}.json"
        states = ["passed"] * passed + ["failed"] * failed + ["skipped"] * (total - passed - failed)
        rows = [{"fullName": f"case {i}", "status": status, **({"failureMessages": [f"AssertionError: case {i} <file>\n  at x"]} if status == "failed" else {})}
                for i, status in enumerate(states)]
        path.write_text(json.dumps({"numTotalTests": total, "numPassedTests": passed, "numFailedTests": failed,
                                    "numPendingTests": total - passed - failed, "success": success,
                                    "testResults": [{"name": f"/{name}.test.ts", "assertionResults": rows}]}))
        return str(path)

    def judge(self, vitest=(), commands=()):
        body = lane_gate.lane_report("playground", SHA, "1", vitest, commands)
        entry = next(c for c in lane_gate.assess(self.changes, {"lane_playground": {"result": "success"}},
                                                 {"playground": body}, SHA, "1", self.contract) if c["name"] == "lane:playground")
        return body, entry

    def test_counted_tests_and_clean_commands_pass(self):
        body, entry = self.judge([("playground-tests", self.vitest("ok", 12, 12))], [("lint", "0"), ("build", "0")])
        self.assertEqual((body["status"], entry["status"]), ("passed", "passed"))
        self.assertEqual(body["run_attempt"], "1")

    def test_an_applicable_failed_result_is_a_failed_check(self):
        body, entry = self.judge([("playground-tests", self.vitest("bad", 12, 11, failed=1, success=False))])
        self.assertEqual((entry["status"], entry["reason"]), ("failed", "check_failed:playground-tests"))
        # #967: the failed assertion is named, not only the reason.
        self.assertEqual(entry["first_failure"]["message"], "AssertionError: case 11 <file>")
        self.assertEqual(body["checks"][0]["reason"], "test_failed")
        _, entry = self.judge([("playground-tests", self.vitest("ok", 3, 3))], [("build", "1")])
        self.assertEqual(entry["reason"], "check_failed:build")

    def test_a_refused_vitest_report_carries_its_rejection_message(self):
        """#967: a leaf lane's refused report says why it was refused, as the central lanes already do."""
        path = Path(self.directory.name) / "refused.json"
        path.write_text(json.dumps({"numTotalTests": 2, "numPassedTests": 2, "numFailedTests": 0, "numPendingTests": 0, "success": True,
                                    "testResults": [{"name": "/a.test.ts", "assertionResults": [{"fullName": "works", "status": "passed"},
                                                                                                {"fullName": "works", "status": "passed"}]}]}))
        body, entry = self.judge([("playground-tests", str(path))])
        self.assertEqual((entry["status"], entry["reason"], body["checks"][0]["reason"]), ("failed", "counts_invalid:playground-tests", "counts_invalid"))
        self.assertTrue(entry["first_failure"]["message"].startswith("vitest_report_rejected: ambiguous Vitest assertion"),
                        entry["first_failure"]["message"])
        self.assertEqual(entry["first_failure"]["source_sha"], SHA)

    def test_an_applicable_missing_result_is_absent_evidence_not_a_failure(self):
        missing = str(Path(self.directory.name) / "never-written.json")
        _, entry = self.judge([("playground-tests", missing)])
        self.assertEqual((entry["status"], entry["reason"]), ("failed", "evidence_absent:playground-tests"))
        _, entry = self.judge([("playground-tests", self.vitest("ok", 3, 3))], [("build", "")])
        self.assertEqual(entry["reason"], "evidence_absent:build")

    def test_zero_tests_are_counts_invalid(self):
        _, entry = self.judge([("playground-tests", self.vitest("none", 0, 0))])
        self.assertEqual(entry["reason"], "counts_invalid:playground-tests")

    def test_cli_binds_the_report_to_this_commit_and_attempt(self):
        out = Path(self.directory.name) / "lane-playground.json"
        args = ["report", "--lane", "playground", "--out", str(out), "--vitest", f"playground-tests={self.vitest('ok', 4, 4)}",
                "--command", "lint=0"]
        with patch.dict(os.environ, {"GITHUB_SHA": SHA, "GITHUB_RUN_ATTEMPT": "2", "GITHUB_RUN_ID": "77", "GITHUB_JOB": "playground"}), \
                redirect_stdout(io.StringIO()):
            self.assertEqual(lane_gate.main(args), 0)
        written = json.loads(out.read_text())
        self.assertEqual((written["revision"], written["run_attempt"]), (SHA, "2"))
        # #1223 part A: the same producer block as the base lanes; the attempt rule below is unchanged.
        self.assertEqual({k: written["producer"][k] for k in ("run_id", "run_attempt", "job")},
                         {"run_id": "77", "run_attempt": "2", "job": "playground"})
        entry = next(c for c in lane_gate.assess(self.changes, {"lane_playground": {"result": "success"}}, {"playground": written},
                                                 SHA, "1", self.contract) if c["name"] == "lane:playground")
        self.assertEqual(entry["reason"], "report_stale")  # a report from attempt 2 never satisfies attempt 1
        with patch.dict(os.environ, {"GITHUB_SHA": "", "GITHUB_RUN_ATTEMPT": ""}), redirect_stderr(io.StringIO()):
            self.assertEqual(lane_gate.main(args), 2)


class UngatedLaneTests(unittest.TestCase):
    """Today's contract: every path-filtered lane is proposed (blocking) or informational, so none can fail Required."""

    def test_no_lane_is_gated_yet_and_none_fails_on_anything(self):
        for changes in (None, lane_gate.changes_report(["playground/src/App.tsx", "README.md"], SHA, CONTRACT)):
            with self.subTest(changes=changes is not None):
                checks = lane_gate.assess(changes, {"lane_playground": {"result": "failure"}}, {}, SHA, "1", CONTRACT)
                self.assertEqual(len(checks), len(merge_applicability.LANES))
                self.assertTrue(all(check["status"] == "passed" and not check["gated"] for check in checks))
        playground = next(check for check in checks if check["name"] == "lane:playground")
        self.assertEqual(playground["reason"], "not gated (blocking): job_failed")

    def test_with_no_caller_job_an_applicable_lane_says_caller_missing_not_job_failed(self):
        """#966 step A item 2: today no caller job exists, so `job_failed` was the wrong word for it."""
        changes = lane_gate.changes_report(["platform/pnpm-lock.yaml"], SHA, CONTRACT)
        checks = {c["name"]: c for c in lane_gate.assess(changes, {}, {}, SHA, "1", CONTRACT)}
        entry = checks["lane:audit-platform"]
        self.assertEqual((entry["status"], entry["job_result"], entry["reason"]),
                         ("passed", "missing", "not gated (blocking): caller_missing"))
        self.assertEqual(entry["first_failure_if_gated"]["message"], "caller_missing (job missing)")
        self.assertNotIn("first_failure", entry)


class TypedEvidenceTests(unittest.TestCase):
    """#966 step A item 1 and its negative checks (S02-T05, T06): a lane report is exactly the evidence its lane
    declares, from this commit, attempt, run and root, or it is rejected with a reason of its own."""

    RUN = "4242"

    def setUp(self):
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.repository = Path(directory.name)
        for lane in lane_gate.EVIDENCE.values():
            if lane["lockfile"]:
                path = self.repository / lane["lockfile"]
                path.parent.mkdir(parents=True, exist_ok=True)
                path.write_text(f"lockfile {lane['lockfile']}\n")
        self.vitest = self.repository / "vitest.json"
        self.vitest.write_text(json.dumps({"numTotalTests": 2, "numPassedTests": 2, "numFailedTests": 0, "numPendingTests": 0,
                                           "success": True, "testResults": [{"name": "/a.test.ts", "assertionResults": [
                                               {"fullName": "one", "status": "passed"}, {"fullName": "two", "status": "passed"}]}]}))

    def conforming(self, lane, attempt="1", revision=SHA):
        """What the leaf's `lane_gate.py report` step writes for a clean run that carried every declared check."""
        declared = lane_gate.EVIDENCE[lane]["checks"]
        body = lane_gate.lane_report(
            lane, revision, attempt,
            vitest=[(name, str(self.vitest)) for name, kind in declared.items() if kind == lane_gate.TESTS],
            commands=[(name, "0") for name, kind in declared.items() if kind == lane_gate.COMMAND],
            scans=[(name, "0") for name, kind in declared.items() if kind == lane_gate.SCAN], repository=self.repository)
        body["producer"] = {"run_id": self.RUN, "run_attempt": str(attempt), "job": "leaf", "created_at": "2026-12-15T00:00:00Z"}
        return body

    def problem(self, lane, body, attempt="1"):
        return lane_gate.typed_problem(lane, body, SHA, attempt, self.RUN, repository=self.repository)[0]

    def test_every_lane_declares_a_root_and_typed_checks(self):
        self.assertEqual(set(lane_gate.EVIDENCE), set(merge_applicability.LANES))
        for lane, declared in lane_gate.EVIDENCE.items():
            with self.subTest(lane=lane):
                self.assertTrue(declared["checks"])
                self.assertTrue(set(declared["checks"].values()) <= {lane_gate.TESTS, lane_gate.COMMAND, lane_gate.SCAN})
                scans = lane_gate.SCAN in declared["checks"].values()
                self.assertEqual(bool(declared["lockfile"]), scans)  # a scan is always bound to an inventory
                if declared["lockfile"] and declared["root"] != ".":
                    self.assertTrue(declared["lockfile"].startswith(declared["root"] + "/"))

    def test_a_conforming_report_passes_for_every_lane(self):
        for lane in lane_gate.EVIDENCE:
            with self.subTest(lane=lane):
                self.assertIsNone(self.problem(lane, self.conforming(lane)))

    def test_a_lane_whose_evidence_is_commands_needs_no_test_count(self):
        """The old rule failed an all-command lane (an audit has no test count) as counts_invalid:<none>."""
        body = self.conforming("root-tooling")
        self.assertIsNone(self.problem("root-tooling", body))
        self.assertEqual(lane_gate._report_problem("root-tooling", body, SHA, "1")[0], "counts_invalid:<none>")

    def test_each_wrong_report_is_rejected_with_its_own_reason(self):
        def edit(lane, change):
            body = self.conforming(lane)
            change(body)
            return body
        by_name = lambda body, name: next(c for c in body["checks"] if c["name"] == name)
        cases = {
            # missing: a declared check the report does not carry
            "missing": ("playground", lambda b: b["checks"].remove(by_name(b, "lint")), "evidence_absent:lint"),
            # duplicate: one check name twice
            "duplicate": ("playground", lambda b: b["checks"].append(dict(by_name(b, "lint"))), "check_duplicate:lint"),
            # unrelated: a counted test the lane never declared (it used to satisfy "at least one counted check")
            "unrelated": ("playground", lambda b: b["checks"].append(
                {"name": "playground-tests", "status": "passed", "counts": COUNTS}), "check_unexpected:playground-tests"),
            # stale: another commit
            "stale": ("playground", lambda b: b.update(revision="d" * 40), "report_stale"),
            # wrong root: another root's report (the shared audit job fans out per root)
            "wrong root": ("audit-playground", lambda b: b.update(root="platform"), "report_wrong_root"),
            "wrong inventory": ("audit-playground", lambda b: by_name(b, "audit-all").update(lockfile="platform/pnpm-lock.yaml"),
                                "inventory_mismatch:audit-all"),
            "edited inventory": ("audit-playground", lambda b: by_name(b, "audit-all").update(lockfile_sha256="0" * 64),
                                 "inventory_mismatch:audit-all"),
            # cross-attempt: written in one attempt and labelled with another, or from another run
            "relabelled attempt": ("playground", lambda b: b["producer"].update(run_attempt="2"), "report_other_attempt"),
            "other run": ("playground", lambda b: b["producer"].update(run_id="1"), "report_other_run"),
            "no producer": ("playground", lambda b: b.pop("producer"), "producer_unknown"),
            # undeclared schema: unknown fields are refused, not ignored
            "no schema": ("playground", lambda b: b.pop("schema"), "report_schema:schema"),
            "undeclared field": ("playground", lambda b: b.update(image="ubuntu-22.04"), "report_schema:image"),
            "undeclared check field": ("playground", lambda b: by_name(b, "lint").update(workflow_sha="x"),
                                       "report_schema:lint.workflow_sha"),
            # a command with no exit code did not prove it ran
            "no exit code": ("playground", lambda b: by_name(b, "lint").pop("exit_code"), "evidence_absent:lint"),
            "zero tests": ("cloudflare-verify", lambda b: by_name(b, "unit-tests").update(
                counts={"collected": 0, "passed": 0, "failed": 0, "skipped": 0}), "counts_invalid:unit-tests"),
        }
        for case, (lane, change, reason) in cases.items():
            with self.subTest(case=case):
                self.assertEqual(self.problem(lane, edit(lane, change)), reason)

    def test_a_report_from_another_attempt_is_cross_attempt_not_stale(self):
        self.assertEqual(self.problem("playground", self.conforming("playground", attempt="1"), attempt="2"),
                         "report_other_attempt")

    def test_failed_and_absent_checks_keep_their_reasons(self):
        body = lane_gate.lane_report("playground", SHA, "1", commands=[("tokens", "0"), ("lint", "1"), ("typecheck", "")])
        body["root"], body["producer"] = "playground", {"run_id": self.RUN, "run_attempt": "1"}
        self.assertEqual(self.problem("playground", body), "check_failed:lint")
        body["checks"][1].update(status="passed", exit_code=0)
        self.assertEqual(self.problem("playground", body), "evidence_absent:typecheck")

    def test_the_verdict_is_informational_until_a_promotion_adopts_it(self):
        """Ungated: the typed reason is shown with the first failure it would report; status never changes. Gated: the
        existing rule still decides (the owner adopts the typed rule with each promotion), and `evidence` shows both."""
        changes = lane_gate.changes_report(["playground/src/App.tsx"], SHA, CONTRACT)
        unrelated = self.conforming("playground")
        unrelated["checks"].append({"name": "playground-tests", "status": "passed", "counts": COUNTS})
        jobs = {"lane_playground": {"result": "success"}}
        entry = next(c for c in lane_gate.assess(changes, jobs, {"playground": unrelated}, SHA, "1", CONTRACT, run_id=self.RUN,
                                                 repository=self.repository) if c["name"] == "lane:playground")
        self.assertEqual((entry["status"], entry["gated"], entry["reason"]),
                         ("passed", False, "not gated (blocking): check_unexpected:playground-tests"))
        self.assertEqual(entry["evidence"], {"status": "rejected", "reason": "check_unexpected:playground-tests"})
        self.assertEqual(entry["first_failure_if_gated"]["check"], "playground-tests")
        contract = gated("playground")
        changes = lane_gate.changes_report(["playground/src/App.tsx"], SHA, contract)
        entry = next(c for c in lane_gate.assess(changes, jobs, {"playground": unrelated}, SHA, "1", contract, run_id=self.RUN,
                                                 repository=self.repository) if c["name"] == "lane:playground")
        self.assertEqual((entry["status"], entry["reason"], entry["evidence"]["status"]),
                         ("passed", "applies: 1 of 1 changed paths", "rejected"))
        entry = next(c for c in lane_gate.assess(changes, jobs, {"playground": self.conforming("playground")}, SHA, "1", contract,
                                                 run_id=self.RUN, repository=self.repository) if c["name"] == "lane:playground")
        self.assertEqual(entry["evidence"], {"status": "conforms", "reason": "declared checks present"})

    def test_cli_scan_binds_the_lockfile_digest(self):
        out = self.repository / "lane-audit-playground.json"
        env = {"GITHUB_SHA": SHA, "GITHUB_RUN_ATTEMPT": "1", "GITHUB_RUN_ID": self.RUN, "GITHUB_JOB": "pnpm"}
        with patch.dict(os.environ, env), patch.object(lane_gate, "REPOSITORY", self.repository), redirect_stdout(io.StringIO()):
            self.assertEqual(lane_gate.main(["report", "--lane", "audit-playground", "--out", str(out),
                                             "--scan", "audit-all=0", "--scan", "audit-production=0"]), 0)
        written = json.loads(out.read_text())
        self.assertEqual((written["schema"], written["root"]), (lane_gate.REPORT_SCHEMA, "playground"))
        self.assertEqual(written["checks"][0]["lockfile"], "playground/pnpm-lock.yaml")
        self.assertIsNone(self.problem("audit-playground", written))


class ChangesCommandTests(unittest.TestCase):
    def run_cli(self, directory, side_effect):
        out, outputs = Path(directory) / "changes.json", Path(directory) / "outputs"
        # The range is fixed here, so the runner's own event (a pull request or push in CI) cannot decide these cases.
        with patch.object(containers, "changed_paths", side_effect=side_effect), \
                patch.object(change_range, "resolve", return_value=change_range.Range("HEAD^1", "HEAD", "test")), \
                redirect_stdout(io.StringIO()), redirect_stderr(io.StringIO()):
            code = lane_gate.main(["changes", "--out", str(out), "--revision", SHA, "--github-output", str(outputs)])
        return code, json.loads(out.read_text()), outputs.read_text() if outputs.exists() else ""

    def test_writes_the_report_and_caller_outputs(self):
        with tempfile.TemporaryDirectory() as directory:
            code, written, outputs = self.run_cli(directory, lambda *a, **k: ["playground/pnpm-lock.yaml"])
        self.assertEqual(code, 0)
        self.assertEqual(written["revision"], SHA)
        self.assertIn("lane_playground=true\n", outputs)
        self.assertIn("lane_cloudflare_verify=false\n", outputs)

    def test_a_diff_that_fails_exits_1_with_an_error_report(self):
        with tempfile.TemporaryDirectory() as directory:
            code, written, outputs = self.run_cli(directory, containers.MapError("cannot diff HEAD^1..HEAD"))
        self.assertEqual(code, 1)
        self.assertEqual(written["error"], "cannot diff HEAD^1..HEAD")
        self.assertEqual(outputs, "")
        self.assertEqual(lane_gate._changes_problem(written, SHA, CONTRACT, merge_applicability.LANES), "changes_failed")


class RequiredEntryPointTests(unittest.TestCase):
    """aggregate.main appends the lane checks on the pr tier and fails on a gated lane."""

    def run_main(self, contract, lane_reports, jobs):
        with tempfile.TemporaryDirectory() as directory:
            results, path = Path(directory), Path(directory) / "contract.json"
            path.write_text(json.dumps(contract))
            (results / "changes.json").write_text(json.dumps(lane_gate.changes_report(["playground/src/App.tsx"], SHA, contract)))
            for lane, body in lane_reports.items():
                (results / f"lane-{lane}.json").write_text(json.dumps(body))
            env = {"GITHUB_SHA": SHA, "GITHUB_RUN_ATTEMPT": "1", "CI_VALIDATION_TIER": "pr", "CI_JOB_RESULTS": json.dumps(jobs)}
            with patch.dict(os.environ, env), patch.object(aggregate, "RESULTS", results), \
                    patch.object(aggregate, "assess", return_value=[]), patch.object(aggregate, "assess_native", return_value=[]), \
                    patch.object(aggregate, "identity", return_value={"revision": SHA, "dirty": False, "source_sha256": "s"}), \
                    patch.object(aggregate, "write_report", side_effect=lambda lane, checks: 0 if all(c["status"] == "passed" for c in checks) else 1) as write, \
                    patch.object(merge_applicability, "CONTRACT", path), redirect_stdout(io.StringIO()):
                code = aggregate.main()
            return code, {c["name"]: c for c in write.call_args[0][1]}

    def test_ungated_lanes_are_listed_and_required_still_passes(self):
        code, checks = self.run_main(CONTRACT, {}, {"lane_playground": {"result": "skipped"}})
        self.assertEqual(code, 0)
        self.assertEqual(checks["lane:playground"]["reason"], "not gated (blocking): job_skipped")

    def test_a_gated_applicable_lane_without_a_report_fails_required(self):
        code, checks = self.run_main(gated("playground"), {}, {"lane_playground": {"result": "success"}})
        self.assertEqual(code, 1)
        self.assertEqual(checks["lane:playground"]["reason"], "report_missing")
        code, checks = self.run_main(gated("playground"), {"playground": report("playground")}, {"lane_playground": {"result": "success"}})
        self.assertEqual(code, 0)


class WiringTests(unittest.TestCase):
    TEXT = (merge_applicability.CONTRACT.parents[2] / ".github/workflows/platform-ci.yml").read_text()

    def test_changes_job_feeds_required_and_its_report_reaches_it(self):
        self.assertIn("  changes:\n    name: Platform / Lane applicability\n", self.TEXT)
        needs = next(line for line in self.TEXT.splitlines() if line.startswith("    needs: [typescript"))
        self.assertIn(" changes,", needs)
        job = self.TEXT[self.TEXT.index("  changes:\n"):self.TEXT.index("  containers:\n")]
        self.assertIn("fetch-depth: 2", job)
        self.assertIn("run: python3 ci/lane_gate.py changes --out ci-results/changes.json", job)
        self.assertIn("name: platform-changes\n          overwrite: true", job)
        for caller in sorted(set(lane_gate.CALLERS.values())):
            self.assertIn(f"{caller}: ${{{{ steps.lanes.outputs.{caller} }}}}", job)

    def test_every_gated_lane_has_its_caller_in_required_needs(self):
        needs = next(line for line in self.TEXT.splitlines() if line.startswith("    needs: [typescript"))
        for lane in merge_applicability.LANES:
            if lane_gate.decision(lane, CONTRACT) == lane_gate.GATED:
                self.assertIn(lane_gate.CALLERS[lane], needs, lane)


if __name__ == "__main__":
    unittest.main()
