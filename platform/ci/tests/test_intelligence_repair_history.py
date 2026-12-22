import hashlib
import json
from pathlib import Path
import tempfile
import unittest

from intelligence import canonical, manifest
from intelligence.repair.history import Target, observe, repair, replay, verify_repair

TARGET = Target("python", "python-ci-tests", "oracle-fixture-build", "platform/ci/tests/test_oracle_report_reproducibility.py",
                "FixtureSet.test_committed_fixtures_are_reproduced_byte_for_byte")
ATTRIBUTION = {"repository": "GenerativeFinance/gefi", "sha": "a" * 40, "run_id": "1935000",
               "run_attempt": 2, "job": "python", "job_id": "12345"}
FIXTURE = "1" * 64
ENVIRONMENT = "2" * 64
PASS = {"collected": 1, "passed": 1, "failed": 0, "skipped": 0}
FAIL = {"collected": 1, "passed": 0, "failed": 1, "skipped": 0}
SKIP = {"collected": 1, "passed": 0, "failed": 0, "skipped": 1}


def reproduced(revision, counts, **overrides):
    args = dict(target=TARGET, revision=revision, fixture_sha256=FIXTURE, environment_sha256=ENVIRONMENT,
                evidence_sha256="3" * 64, executor="review-team", counts=counts)
    return replay(**(args | overrides))


class HistoricalObservation(unittest.TestCase):
    def setUp(self):
        temporary = tempfile.TemporaryDirectory()
        self.addCleanup(temporary.cleanup)
        self.root = Path(temporary.name)

    def write(self, attribution=ATTRIBUTION, **check):
        check = {"name": TARGET.check, "status": "failed", **check}
        producer = {key: str(attribution[key]) for key in ("run_id", "run_attempt", "job", "job_id")}
        report = {"lane": "python", "revision": attribution["sha"], "dirty": False, "source_sha256": "f" * 64,
                  "checks": [check], "status": "passed" if check["status"] == "passed" else "failed", "producer": producer}
        (self.root / "python.json").write_text(json.dumps(report), encoding="utf-8")
        receipt = manifest.build(self.root, "python", attribution)
        (self.root / manifest.MANIFEST_NAME).write_text(json.dumps(receipt), encoding="utf-8")

    def test_failure_fingerprint_is_stable_but_events_are_distinct(self):
        self.write(reason="test_failed: first build")
        first = observe(self.root, ATTRIBUTION, TARGET, conclusion="failure")
        self.assertEqual(first["state"], "observed_failure")
        # Independent golden identity, with the textual failure deliberately excluded.
        expected = ["gefi.ci-intel.history-symptom.v1", "GenerativeFinance/gefi", {
            "lane": "python", "check": "python-ci-tests", "assertion": "oracle-fixture-build",
            "path": "platform/ci/tests/test_oracle_report_reproducibility.py",
            "symbol": "FixtureSet.test_committed_fixtures_are_reproduced_byte_for_byte",
        }, "test_failed"]
        encoded = json.dumps(expected, sort_keys=True, separators=(",", ":")).encode()
        self.assertEqual(first["symptom_sha256"], hashlib.sha256(encoded).hexdigest())
        retry = {**ATTRIBUTION, "sha": "e" * 40, "run_attempt": 3}
        self.write(retry, reason="test_failed: second revision")
        second = observe(self.root, retry, TARGET, conclusion="failure")
        self.assertEqual(first["symptom_sha256"], second["symptom_sha256"])
        self.assertNotEqual(first["receipt_sha256"], second["receipt_sha256"])
        self.write(retry, reason="compile_error: import")
        self.assertNotEqual(first["symptom_sha256"], observe(self.root, retry, TARGET, conclusion="failure")["symptom_sha256"])

    def test_pass_missing_cancelled_and_preflight_are_distinct(self):
        self.assertEqual(observe(self.root, ATTRIBUTION, TARGET, conclusion="cancelled")["state"], "cancelled")
        self.assertEqual(observe(self.root, ATTRIBUTION, TARGET, conclusion="failure")["state"], "evidence_missing")
        self.write(reason="preflight_failed: environment")
        self.assertEqual(observe(self.root, ATTRIBUTION, TARGET, conclusion="failure")["state"], "evidence_missing")
        self.write(status="passed", counts=SKIP)
        self.assertEqual(observe(self.root, ATTRIBUTION, TARGET, conclusion="success")["state"], "evidence_missing")
        self.write(status="passed", counts=PASS)
        self.assertEqual(observe(self.root, ATTRIBUTION, TARGET, conclusion="success")["state"], "observed_pass")

    def test_log_fields_and_unregistered_identifiers_do_not_enter_history(self):
        private = "fictional credential and unadmitted owner explanation"
        self.write(reason=private, failure={"test_id": private, "file": private, "message": private})
        observed = observe(self.root, ATTRIBUTION, TARGET, conclusion="failure")
        self.assertEqual(observed["signal"], "unclassified")
        self.assertNotIn(private, json.dumps(observed))
        self.assertNotIn("normalized_message", observed)

    def test_artifact_and_attempt_substitution_fail_closed(self):
        self.write()
        with self.assertRaisesRegex(ValueError, "bundle_rejected"):
            observe(self.root, {**ATTRIBUTION, "run_attempt": 1}, TARGET, conclusion="failure")
        (self.root / "python.json").write_text("{}")
        with self.assertRaisesRegex(ValueError, "bundle_rejected"):
            observe(self.root, ATTRIBUTION, TARGET, conclusion="failure")


class RepairLifecycle(unittest.TestCase):
    def setUp(self):
        self.before = reproduced("a" * 40, FAIL)
        self.candidate = "b" * 40
        self.merge = {"pull_request": 1701, "revision": "c" * 40, "record_sha256": "4" * 64}

    def candidate_receipt(self, **values):
        return repair(self.before, candidate_revision=self.candidate, author="author", **values)

    def test_proposed_and_merge_only_remain_unverified(self):
        self.assertEqual(self.candidate_receipt()["state"], "proposed_fix")
        self.assertEqual(self.candidate_receipt(merge=self.merge)["state"], "merged_fix")
        unreviewed = self.candidate_receipt(merge=self.merge, after=reproduced(self.merge["revision"], PASS))
        self.assertEqual(unreviewed["state"], "merged_fix")
        candidate_only = self.candidate_receipt(merge=self.merge, after=reproduced(self.candidate, PASS), reviewer="reviewer")
        self.assertEqual(candidate_only["state"], "merged_fix")

    def test_negative_approach_remains_visible_even_if_merged(self):
        rejected = self.candidate_receipt(merge=self.merge, after=reproduced(self.merge["revision"], FAIL), reviewer="reviewer")
        self.assertEqual(verify_repair(rejected)["state"], "unsuccessful_repair")

    def test_same_fixture_independent_before_and_after_can_establish_correction(self):
        fixed = self.candidate_receipt(merge=self.merge, after=reproduced(self.merge["revision"], PASS), reviewer="reviewer",
                                       cause={"category": "module_resolution", "evidence_sha256": "5" * 64})
        self.assertEqual(verify_repair(fixed)["state"], "independently_reproduced_correction")
        self.assertEqual(fixed["before"]["revision"], "a" * 40)
        self.assertEqual(fixed["after"]["revision"], self.merge["revision"])

    def test_self_review_unrelated_revision_or_changed_replay_refused(self):
        for output, review, reason in (
            (reproduced(self.candidate, PASS), "author", "reviewer_not_independent"),
            (reproduced("d" * 40, PASS), "reviewer", "fix_revision_mismatch"),
            (reproduced(self.candidate, PASS, fixture_sha256="8" * 64), "reviewer", "replay_not_comparable"),
            (reproduced(self.candidate, PASS, environment_sha256="8" * 64), "reviewer", "replay_not_comparable"),
        ):
            with self.subTest(reason=reason), self.assertRaisesRegex(ValueError, reason):
                self.candidate_receipt(after=output, reviewer=review)
        self.assertEqual(self.candidate_receipt(after=reproduced(self.candidate, PASS, executor="author"),
                                                reviewer="reviewer")["state"], "proposed_fix")

    def test_resealed_status_and_unreviewed_cause_are_refused(self):
        tentative = self.candidate_receipt()
        tentative["state"] = "independently_reproduced_correction"
        tentative["receipt_sha256"] = canonical.digest({k: v for k, v in tentative.items() if k != "receipt_sha256"})
        with self.assertRaisesRegex(ValueError, "repair_state_invalid"):
            verify_repair(tentative)
        with self.assertRaisesRegex(ValueError, "reviewed_cause_required"):
            self.candidate_receipt(cause={"category": "module_resolution", "evidence_sha256": "5" * 64})

    def test_zero_all_skipped_and_malformed_counts_are_never_passes(self):
        self.assertEqual(reproduced(self.candidate, SKIP)["state"], "incomplete")
        self.assertEqual(reproduced(self.candidate, dict.fromkeys(PASS, 0))["state"], "incomplete")
        with self.assertRaisesRegex(ValueError, "replay_counts_invalid"):
            reproduced(self.candidate, {**PASS, "failed": 1})
