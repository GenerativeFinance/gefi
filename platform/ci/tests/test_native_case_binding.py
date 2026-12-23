"""#1222: the durable-job, resource and genuine readers hold reports to what their producers require.

Before, the job and resource readers counted unique names (9 and 39 + 10), so placeholder names passed, and the
genuine reader accepted a report without `actual-wheel-notice-check`. The compatibility reports' migration lists were
not read, and an admitted report could be edited after its receipt was written. Each refusal here is named.
"""
import json
from pathlib import Path
import tempfile
import unittest
from unittest import mock

import native_profiles
from native_profiles import (ARTIFACTS, DRIZZLE, FROZEN_OWNERS, GENUINE_CHECKS, HISTORICAL_ADMITTED_RECEIPTS, REQUIREMENT,
                             RUNNER_ROOT, Rejected, assess_native, job_inventory, measured_counts, required_set,
                             resource_inventory, sha)
from run import counts
from test_native_profiles import (ADMITTED_OWNER, JOB_OWNER, admitted_cases, job_measurement_mapping, journal_migrations,
                                  producer_cases)

VERIFIER = RUNNER_ROOT / "services/zk-verifier"
# The resource producer's required set at the four retained hosted records' revisions (90d8e4a2, f30412c9, a3d76b68,
# 92d3d038), read from git on 14 Dec: the same 17 names at each. Retained records are held to this, not to whatever
# the producer requires later, so a future producer change cannot fail an unrelated pull request.
RETAINED_RESOURCE_REQUIRED = {
    "production_build_genuine_positive", "production_build_genuine_recovery", "actual_deadline_kills_worker",
    "address_space_exhaustion_enomem", "enforced_cpu_limit", "enforced_cpu_ignore_soft_limit", "caller_task_cancellation",
    "lease_loss_cancellation", "descendant_group_cleanup", "actual_http_lease_after_native_verification",
    "actual_http_deadline_after_native_verification", "actual_http_client_cancel_after_native_verification",
    "old_admission_rejected_before_actual_http_genuine_recovery_after_lease",
    "old_admission_rejected_before_actual_http_genuine_recovery_after_deadline",
    "old_admission_rejected_before_actual_http_genuine_recovery_after_client_cancel",
    "actual_production_service_http_numeric_positive", "actual_parent_sigkill_terminates_and_reaps_worker"}


class Records(unittest.TestCase):
    revision = "a" * 40

    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)

    def write(self, lane, name, data):
        path = self.root / f"{ARTIFACTS[lane]}-{self.revision}" / name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(data if isinstance(data, str) else json.dumps(data))
        return path

    def check(self, lane):
        jobs = {name: {"result": "success"} for name in ARTIFACTS}
        check = next(c for c in assess_native(self.root, jobs, self.revision, "genuine") if c["name"] == lane)
        return check["status"], check["reason"]

    def detail(self):
        return {"sourceRevision": self.revision, "status": "passed", "skipped": 0}


class DurableJobCases(Records):
    def job(self, cases=None, receipt_changes=(), **changes):
        report = {**self.detail(), "cases": producer_cases(job_inventory(), 9) if cases is None else cases,
                  "executions": ["attempt"] * 5, "normalBinarySha256": "d" * 64, "ownerSourceRevision": JOB_OWNER,
                  "migrations": journal_migrations(15), **changes}
        written = self.write("native_job", "report.json", report)
        receipt = {**self.detail(), "requiredGateSatisfied": True, "cases": len(report["cases"]), "executions": 5,
                   "ownerSourceRevision": JOB_OWNER, "measurementMapping": job_measurement_mapping(),
                   "artifacts": {"report.json": sha(written)}, **dict(receipt_changes)}
        self.write("native_job", "receipt.json", {key: value for key, value in receipt.items() if value is not None})
        return self.check("native_job")

    def test_inventory_is_the_producers_required_set(self):
        self.assertEqual(job_inventory(), {
            "genuine_cancellation_capacity_and_trusted_reap", "genuine_lease_authority_loss", "actual_native_child_sigkill",
            "old_admission_proof_and_key_rejected_before_verification",
            "newly_authorized_genuine_recovery_and_receipt_completion"})

    def test_complete_report_passes(self):
        self.assertEqual(self.job(), ("passed", REQUIREMENT))

    def test_nine_placeholder_names_are_refused_naming_every_missing_case(self):
        placeholders = [{"name": f"case-{index}", "expectedOutcomeSatisfied": True} for index in range(9)]
        self.assertEqual(self.job(placeholders), ("failed", "native_job_cases_missing:" + ",".join(sorted(job_inventory()))))

    def test_each_omitted_required_case_is_named(self):
        for omitted in sorted(job_inventory()):
            with self.subTest(omitted=omitted):
                cases = [case for case in producer_cases(job_inventory(), 10) if case["name"] != omitted]
                self.assertEqual(self.job(cases), ("failed", f"native_job_cases_missing:{omitted}"))

    def test_a_false_or_absent_outcome_is_refused(self):
        for flag in (False, None, "true"):
            with self.subTest(flag=flag):
                cases = producer_cases(job_inventory(), 9)
                cases[0]["expectedOutcomeSatisfied"] = flag
                self.assertEqual(self.job(cases), ("failed", f"native_job_outcome_not_satisfied:{cases[0]['name']}"))

    def test_repeated_case_and_execution_count_are_refused(self):
        cases = producer_cases(job_inventory(), 9)
        self.assertEqual(self.job([*cases, cases[0]])[0], "failed")
        self.assertEqual(self.job(executions=["attempt"] * 4), ("failed", "native_job_executions_mismatch"))

    # S06-T07 (#1222): what the producer copies into its receipt, or asserts before writing it, binds the reader too.
    def test_receipt_must_name_the_owner_its_report_applied(self):
        self.assertEqual(self.job(receipt_changes={"ownerSourceRevision": ADMITTED_OWNER}),
                         ("failed", "native_job_receipt_ownerSourceRevision_mismatch"))
        self.assertEqual(self.job(receipt_changes={"ownerSourceRevision": None}),
                         ("failed", "native_job_receipt_ownerSourceRevision_missing"))

    def test_measurement_mapping_must_be_what_the_producer_asserts(self):
        self.assertEqual(self.job(), ("passed", REQUIREMENT))
        base = job_measurement_mapping()
        for label, mapping in (("absent", None), ("nine tests", {**base, "tests": 9}), ("four attempts", {**base, "attempts": 4}),
                               ("replay failed", {**base, "duplicateReplay": "failed"}),
                               ("out of order not run", {**base, "outOfOrderReplay": None}),
                               ("authority claimed", {**base, "authority": "financial"}), ("no records", {**base, "records": 0}),
                               ("records not an integer", {**base, "records": "12"}), ("not an object", ["passed"])):
            with self.subTest(label):
                self.assertEqual(self.job(receipt_changes={"measurementMapping": mapping}),
                                 ("failed", "native_job_measurement_mapping_mismatch"))

class ResourceCases(Records):
    def resources(self, cases=None, executable_cases=10):
        proof = self.write("native_resources", "native/proof.bin", "proof")
        cases = producer_cases(resource_inventory(), 39) if cases is None else cases
        linux = self.write("native_resources", "native/report.json", {**self.detail(), "cases": cases, "actualProofSha256": sha(proof)})
        executable = self.write("native_resources", "executable/report.json",
                                {**self.detail(), "cases": producer_cases(set(), executable_cases)})
        self.write("native_resources", "receipt.json", {
            **self.detail(), "requiredGateSatisfied": True, "actualLinuxCases": len(cases),
            "actualRootExecutableCases": executable_cases,
            "productionWorkerSha256": "b" * 64,
            "artifacts": {"native/report.json": sha(linux), "executable/report.json": sha(executable)}})
        return self.check("native_resources")

    def test_inventory_is_the_producers_17_required_cases(self):
        self.assertEqual(resource_inventory(), RETAINED_RESOURCE_REQUIRED)

    def test_complete_report_passes_and_placeholders_do_not(self):
        self.assertEqual(self.resources(), ("passed", REQUIREMENT))
        status, reason = self.resources([{"name": f"case-{index}", "expectedOutcomeSatisfied": True} for index in range(39)])
        self.assertEqual((status, reason), ("failed", "native_resources_cases_missing:" + ",".join(sorted(resource_inventory()))))

    def test_without_actual_deadline_kills_worker_the_reason_names_it(self):
        cases = [case for case in producer_cases(resource_inventory(), 40) if case["name"] != "actual_deadline_kills_worker"]
        self.assertEqual(self.resources(cases), ("failed", "native_resources_cases_missing:actual_deadline_kills_worker"))

    def test_one_changed_outcome_cannot_pass(self):
        for name in sorted(resource_inventory()):
            with self.subTest(name=name):
                cases = producer_cases(resource_inventory(), 39)
                next(case for case in cases if case["name"] == name)["expectedOutcomeSatisfied"] = False
                self.assertEqual(self.resources(cases), ("failed", f"native_resources_outcome_not_satisfied:{name}"))

    # S06-T07 (#1222): what the producer copies into its receipt, or asserts before writing it, binds the reader too.
    def test_root_executable_report_must_hold_exactly_the_producers_10_cases(self):
        self.assertEqual(self.resources(), ("passed", REQUIREMENT))
        for count in (9, 11):
            with self.subTest(count=count):
                self.assertEqual(self.resources(executable_cases=count),
                                 ("failed", f"native_resources_executable_cases_mismatch:{count}"))

class GenuineChecks(Records):
    def genuine(self, checks):
        self.write("genuine", "native.json", {
            "status": "passed", "revision": self.revision, "runnerRevision": self.revision, "sameCandidateCheckout": True,
            "runnerDirty": False, "runnerSourceSha256": sha(RUNNER_ROOT / "ci/native_gate.py"),
            "evidence": {"wheelSha256": "b" * 64}, "checks": checks})
        return self.check("genuine")

    def complete(self):
        return [{"name": "actual-wheel-notice-check", "status": "passed", "counts": None},
                {"name": "required-native-adapter-tests", "status": "passed", "counts": counts(3, 3)},
                {"name": "genuine-public-fixture", "status": "passed", "counts": None, "exit_code": 0}]

    def test_all_three_checks_are_required(self):
        self.assertEqual(GENUINE_CHECKS, {check["name"] for check in self.complete()})
        self.assertEqual(self.genuine(self.complete()), ("passed", REQUIREMENT))
        for omitted in sorted(GENUINE_CHECKS):
            with self.subTest(omitted=omitted):
                checks = [check for check in self.complete() if check["name"] != omitted]
                self.assertEqual(self.genuine(checks), ("failed", f"genuine_checks_cases_missing:{omitted}"))

    def test_repeated_unknown_and_failed_checks_are_named(self):
        checks = self.complete()
        self.assertEqual(self.genuine([*checks, checks[0]]), ("failed", "genuine_checks_cases_repeated"))
        self.assertEqual(self.genuine([*checks, {"name": "native-wheel-install", "status": "failed", "counts": None}]),
                         ("failed", "genuine_checks_cases_unknown:native-wheel-install"))
        checks[0]["status"] = "failed"
        self.assertEqual(self.genuine(checks), ("failed", "genuine_checks_failed:actual-wheel-notice-check"))


class CompatibilityMigrations(Records):
    def admitted(self, owner=ADMITTED_OWNER, migrations=None, digest=True, edit_after_receipt=False, receipt_changes=()):
        verified, _ = native_profiles.admitted_inventory()
        proof = self.write("native_artifact", "public-proof.bin", "proof")
        applied = journal_migrations(15) if migrations is None else migrations
        report = {**self.detail(), "cases": admitted_cases(), "verificationDispatches": len(verified),
                  "normalBinarySha256": "c" * 64, "artifactSha256": sha(proof), "ownerSourceRevision": owner,
                  "migrations": applied}
        if owner == self.revision:
            journal = DRIZZLE / "meta/_journal.json"
            report["migrationJournal"] = {"entries": len(json.loads(journal.read_text(encoding="utf-8"))["entries"]),
                                          "sha256": sha(journal)}
        written = self.write("native_artifact", "report.json", report)
        receipt = {**self.detail(), "requiredGateSatisfied": True, "cases": len(report["cases"]), "ownerSourceRevision": owner,
                   "migrations": len(report["migrations"])}
        if digest:
            receipt["artifacts"] = {"report.json": sha(written)}
        receipt.update(receipt_changes)
        self.write("native_artifact", "receipt.json", {key: value for key, value in receipt.items() if value is not None})
        if edit_after_receipt:
            self.write("native_artifact", "report.json", {**report, "verificationDispatches": len(verified)} | {"note": "edited"})
        return self.check("native_artifact")

    def test_frozen_owner_list_must_equal_its_journal(self):
        self.assertEqual(FROZEN_OWNERS, {ADMITTED_OWNER: 15, JOB_OWNER: 15})
        self.assertEqual(self.admitted(), ("passed", REQUIREMENT))
        full = journal_migrations()
        self.assertGreater(len(full), 15)
        changed = [dict(entry) for entry in journal_migrations(15)]
        changed[3]["hash"] = "0" * 64
        for label, migrations in (("one missing", journal_migrations(14)), ("candidate's whole journal", full),
                                  ("one hash changed", changed), ("reordered", list(reversed(journal_migrations(15))))):
            with self.subTest(label):
                self.assertEqual(self.admitted(migrations=migrations), ("failed", f"native_artifact_migrations_mismatch:{ADMITTED_OWNER}"))

    def test_current_owner_run_applies_the_candidates_whole_journal(self):
        self.assertEqual(self.admitted(owner=self.revision, migrations=journal_migrations()), ("passed", REQUIREMENT))
        self.assertEqual(self.admitted(owner=self.revision, migrations=journal_migrations(15)),
                         ("failed", f"native_artifact_migrations_mismatch:{self.revision}"))

    def test_an_owner_whose_journal_this_checkout_cannot_read_is_refused(self):
        self.assertEqual(self.admitted(owner="b" * 40), ("failed", "native_artifact_owner_journal_unknown:" + "b" * 40))

    def test_report_edited_after_a_digest_carrying_receipt_is_refused(self):
        self.assertEqual(self.admitted(edit_after_receipt=True), ("failed", "native_artifact_report_digest_mismatch"))

    def test_new_receipts_must_carry_the_report_digest(self):
        self.assertNotIn(self.revision, HISTORICAL_ADMITTED_RECEIPTS)
        self.assertEqual(self.admitted(digest=False), ("failed", "native_artifact_report_digest_missing"))

    def test_durable_job_migrations_are_checked_too(self):
        report = {**self.detail(), "cases": producer_cases(job_inventory(), 9), "executions": ["attempt"] * 5,
                  "normalBinarySha256": "d" * 64, "ownerSourceRevision": JOB_OWNER, "migrations": journal_migrations(14)}
        written = self.write("native_job", "report.json", report)
        self.write("native_job", "receipt.json", {**self.detail(), "requiredGateSatisfied": True, "cases": 9,
                                                  "ownerSourceRevision": JOB_OWNER, "measurementMapping": job_measurement_mapping(),
                                                  "artifacts": {"report.json": sha(written)}})
        self.assertEqual(self.check("native_job"), ("failed", f"native_job_migrations_mismatch:{JOB_OWNER}"))

    # S06-T07 (#1222): what the producer copies into its receipt, or asserts before writing it, binds the reader too.
    def test_receipts_naming_another_owner_or_count_are_refused(self):
        self.assertEqual(self.admitted(receipt_changes={"ownerSourceRevision": JOB_OWNER}),
                         ("failed", "native_artifact_receipt_ownerSourceRevision_mismatch"))
        self.assertEqual(self.admitted(receipt_changes={"migrations": 14}),
                         ("failed", "native_artifact_receipt_migrations_mismatch"))
        self.assertEqual(self.admitted(owner=self.revision, migrations=journal_migrations(),
                                       receipt_changes={"migrations": 15}),
                         ("failed", "native_artifact_receipt_migrations_mismatch"))

    def test_new_receipts_must_carry_the_fields_their_producer_writes(self):
        for field in ("ownerSourceRevision", "migrations"):
            with self.subTest(field=field):
                self.assertEqual(self.admitted(receipt_changes={field: None}),
                                 ("failed", f"native_artifact_receipt_{field}_missing"))

    def test_historical_admitted_receipts_are_accepted_without_the_new_fields(self):
        self.revision = sorted(HISTORICAL_ADMITTED_RECEIPTS)[0]
        self.assertEqual(self.admitted(digest=False, receipt_changes={"ownerSourceRevision": None, "migrations": None}),
                         ("passed", REQUIREMENT))
        # A historical receipt that does name an owner must still name the right one.
        self.assertEqual(self.admitted(digest=False, receipt_changes={"ownerSourceRevision": JOB_OWNER}),
                         ("failed", "native_artifact_receipt_ownerSourceRevision_mismatch"))


class ProducerInventories(unittest.TestCase):
    def test_unreadable_or_ambiguous_required_sets_refuse_every_record(self):
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder) / "run.py"
            for source in ("", "required = None\n", "required = {'a', 1}\n", "required = {'a'}\nrequired = {'b'}\n", "def (:\n"):
                with self.subTest(source=source):
                    path.write_text(source)
                    with self.assertRaises(Rejected) as refused:
                        required_set(path)
                    self.assertEqual(str(refused.exception), f"case_inventory_unreadable:{Path(folder).name}/run.py")


class RetainedHostedRecords(unittest.TestCase):
    """Real hosted records kept in the repository, held to the case sets they were produced with."""

    def test_resource_records_contain_their_own_required_cases_and_still_count_49(self):
        resources = sorted(path.parent for path in (VERIFIER / "evidence").glob("*/hosted-*/**/receipt.json")
                           if (path.parent / "native/report.json").is_file())
        self.assertEqual(len(resources), 4)
        with mock.patch.object(native_profiles, "resource_inventory", return_value=RETAINED_RESOURCE_REQUIRED):
            for folder in resources:
                with self.subTest(folder=folder.name):
                    report = json.loads((folder / "native/report.json").read_text())
                    names = {case["name"] for case in report["cases"]}
                    self.assertTrue(RETAINED_RESOURCE_REQUIRED <= names)
                    self.assertTrue(all(case["expectedOutcomeSatisfied"] is True for case in report["cases"]))
                    revision = json.loads((folder / "receipt.json").read_text())["sourceRevision"]
                    self.assertEqual(measured_counts(folder, revision, "native_resources"), counts(49, 49))

    def test_admitted_records_keep_15_frozen_migrations_and_no_fabricated_digest(self):
        admitted = sorted((VERIFIER / "evidence").glob("*/hosted-*/admitted"))
        self.assertEqual(len(admitted), 2)
        for folder in admitted:
            with self.subTest(folder=folder.parent.name):
                receipt = json.loads((folder / "receipt.json").read_text())
                report = json.loads((folder / "report.json").read_text())
                self.assertIn(receipt["sourceRevision"], HISTORICAL_ADMITTED_RECEIPTS)
                self.assertNotIn("artifacts", receipt)
                self.assertEqual((report["ownerSourceRevision"], len(report["migrations"])), (ADMITTED_OWNER, 15))
                self.assertEqual(report["migrations"], journal_migrations(15))


if __name__ == "__main__":
    unittest.main()
