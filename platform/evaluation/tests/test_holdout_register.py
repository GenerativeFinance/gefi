"""#1547: races use separate processes on one real file, and a restart is a new register object on the same file."""
import math
import multiprocessing
from pathlib import Path
import sqlite3
import statistics
import tempfile
import unittest

from holdout_register import HoldoutRegister, RegisterError, zero_signal_selection

LABELS = {"acme": 1, "beta": 0}


def protocol(**changes):
    return {"benchmarkVersion": "synthetic-1", "cohort": {"entities": ["acme", "beta"], "from": "2026-01-01", "to": "2026-04-01"},
            "metric": "mse", "labelVintage": "2026-05-01", "trialBudget": 3, "exclusions": ["halted"], "stoppingRule": "one final evaluation",
            "attemptIds": ["a1", "a2"], "materialThreshold": "0.01", "priorExposure": [], **changes}


def race(path, digest, attempt, request, barrier, results):
    register = HoldoutRegister(path)
    barrier.wait()
    try:
        results.put((attempt, register.reserve("t", "s", digest, attempt, request, f"job-{attempt}")["delivery"]))
    except RegisterError as error:
        results.put((attempt, error.code))


class Case(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.path = Path(folder.name) / "register.db"
        self.register = HoldoutRegister(self.path)

    def refuses(self, code, call, *args, **kwargs):
        with self.assertRaises(RegisterError) as caught:
            call(*args, **kwargs)
        self.assertEqual(caught.exception.code, code)

    def study(self, name="s", tenant="t", parent=None, by="owner", **changes):
        return self.register.register(tenant, name, protocol(**changes), LABELS, registered_by=by, parent=parent)

    def evaluate(self, name="s", attempt="a1", status="completed", digest=None):
        self.register.reserve("t", name, digest or self.study(name), attempt, f"{name}-{attempt}", "job")
        labels = self.register.read_labels("t", name, attempt, f"{name}-{attempt}", "job")
        self.register.record_outcome("t", name, attempt, status, "job", reason=None if status == "completed" else "stopped")
        return labels


class Freeze(Case):
    def test_protocol_cannot_change_once_registered(self):
        digest = self.study()
        self.assertEqual(self.study(), digest)
        self.refuses("STUDY_IMMUTABLE", self.study, metric="mae")
        self.refuses("STUDY_IMMUTABLE", self.register.register, "t", "s", protocol(), {"acme": 0}, registered_by="owner")

    def test_every_field_is_required_and_exposure_is_stated(self):
        for field in protocol():
            body = protocol()
            del body[field]
            self.refuses("PROTOCOL_FIELDS", self.register.register, "t", "x", body, LABELS, registered_by="owner")
        for code, change in (("ATTEMPTS_INVALID", {"attemptIds": []}), ("ATTEMPTS_INVALID", {"trialBudget": 1}), ("PRIOR_EXPOSURE_INVALID", {"priorExposure": None}),
                             ("COHORT_INVALID", {"cohort": {"entities": ["a"], "from": "2026-02-30", "to": "2026-04-01"}}), ("PROTOCOL_INVALID", {"metric": " "})):
            self.refuses(code, self.study, "x", **change)

    def test_history_cannot_be_edited(self):
        self.study()
        db = sqlite3.connect(self.path)
        self.addCleanup(db.close)
        for statement in ("DELETE FROM history", "UPDATE history SET actor = 'x'", "DELETE FROM studies", "UPDATE studies SET labels = '{}'"):
            with self.assertRaisesRegex(sqlite3.IntegrityError, "append_only"):
                db.execute(statement)


class Reservation(Case):
    def test_racing_processes_get_one_reservation_and_a_repeat_changes_nothing(self):
        digest, context = self.study(), multiprocessing.get_context("spawn")
        barrier, results = context.Barrier(2), context.Queue()
        jobs = [context.Process(target=race, args=(self.path, digest, a, f"r-{a}", barrier, results)) for a in ("a1", "a2")]
        for job in jobs:
            job.start()
        seen = dict(results.get(timeout=60) for _ in jobs)
        for job in jobs:
            job.join(60)
        self.assertEqual(sorted(seen.values()), ["HOLDOUT_ALREADY_RESERVED", "first"])
        winner = next(a for a, r in seen.items() if r == "first")
        register = HoldoutRegister(self.path)  # after a restart
        self.assertEqual(register.reserve("t", "s", digest, winner, f"r-{winner}", f"job-{winner}")["delivery"], "repeated")
        self.assertEqual(register.read_labels("t", "s", winner, f"r-{winner}", f"job-{winner}"), LABELS)
        register.record_outcome("t", "s", winner, "completed", f"job-{winner}")
        report = HoldoutRegister(self.path).report("t", "s")
        self.assertEqual((report["independentEvaluations"], len(report["attempts"]), report["holdoutConsumed"]), (1, 1, True))

    def test_the_write_lock_is_held_before_anything_is_read(self):
        with self.register._write():
            other = sqlite3.connect(self.path, timeout=0, isolation_level=None)
            self.addCleanup(other.close)
            with self.assertRaisesRegex(sqlite3.OperationalError, "locked"):
                other.execute("BEGIN IMMEDIATE")

    def test_mismatched_retry_and_other_tenant_get_no_labels(self):
        digest = self.study()
        self.register.reserve("t", "s", digest, "a1", "r", "job")
        self.refuses("REQUEST_CONFLICT", self.register.reserve, "t", "s", digest, "a2", "r", "job")
        self.refuses("REQUEST_CONFLICT", self.register.reserve, "t", "s", digest, "a1", "r", "other")
        for tenant, attempt, request, actor, code in (("u", "a1", "r", "job", "STUDY_NOT_FOUND"), ("t", "a2", "r", "job", "NO_RESERVATION"),
                                                      ("t", "a1", "x", "job", "NO_RESERVATION"), ("t", "a1", "r", "other", "NO_RESERVATION")):
            self.refuses(code, self.register.read_labels, tenant, "s", attempt, request, actor)
        self.refuses("STUDY_NOT_FOUND", self.register.report, "u", "s")
        self.assertFalse(self.register.report("t", "s")["holdoutConsumed"])

    def test_reservation_needs_the_frozen_protocol_and_a_declared_attempt(self):
        digest = self.study()
        self.refuses("PROTOCOL_MISMATCH", self.register.reserve, "t", "s", "0" * 64, "a1", "r", "job")
        self.refuses("ATTEMPT_NOT_DECLARED", self.register.reserve, "t", "s", digest, "a9", "r", "job")
        self.assertEqual(self.register.report("t", "s")["attempts"], [])


class Outcomes(Case):
    def test_cancelling_after_the_labels_were_read_still_uses_the_holdout(self):
        digest = self.study()
        self.evaluate(status="cancelled")
        self.refuses("HOLDOUT_ALREADY_RESERVED", self.register.reserve, "t", "s", digest, "a2", "r2", "job")
        report = self.register.report("t", "s")
        self.assertEqual((report["holdoutConsumed"], report["independentEvaluations"], report["attempts"][0]["status"]), (True, 0, "cancelled"))

    def test_cancelling_before_reading_gives_the_holdout_back_and_is_kept(self):
        digest = self.study()
        self.register.reserve("t", "s", digest, "a1", "r1", "job")
        self.register.record_outcome("t", "s", "a1", "cancelled", "job", reason="no capacity")
        self.refuses("ATTEMPT_CLOSED", self.register.read_labels, "t", "s", "a1", "r1", "job")
        self.refuses("ATTEMPT_ALREADY_USED", self.register.reserve, "t", "s", digest, "a1", "r9", "job")
        self.evaluate(attempt="a2", digest=digest)
        report = self.register.report("t", "s")
        self.assertEqual([(a["attemptId"], a["status"], a["labelsRead"]) for a in report["attempts"]], [("a1", "cancelled", False), ("a2", "completed", True)])
        self.assertEqual(report["independentEvaluations"], 1)

    def test_unsuccessful_attempts_are_kept_and_hold_the_holdout(self):
        for status in ("failed", "inconclusive", "abandoned"):
            digest = self.study(status, cohort={"entities": [status], "from": "2026-01-01", "to": "2026-04-01"})
            self.evaluate(status, status=status, digest=digest)
            report = self.register.report("t", status)
            self.assertEqual((report["attempts"][0]["status"], report["independentEvaluations"], report["holdoutConsumed"]), (status, 0, True))
        self.refuses("OUTCOME_INVALID", self.register.record_outcome, "t", "failed", "a1", "failed", "job")

    def test_completion_needs_the_labels(self):
        self.register.reserve("t", "s", self.study(), "a1", "r", "job")
        self.refuses("NO_RESERVATION", self.register.record_outcome, "t", "s", "a1", "cancelled", "someone-else", reason="synthetic")
        self.refuses("COMPLETED_WITHOUT_LABELS", self.register.record_outcome, "t", "s", "a1", "completed", "job")

    def test_reproduction_links_to_the_original_and_adds_nothing(self):
        digest = self.study()
        self.refuses("ORIGINAL_NOT_COMPLETED", self.register.reserve, "t", "s", digest, "copy", "rc", "job", reproduces="a1")
        self.evaluate(digest=digest)
        self.register.reserve("t", "s", digest, "copy", "rc", "job", reproduces="a1")
        self.register.read_labels("t", "s", "copy", "rc", "job")
        self.register.record_outcome("t", "s", "copy", "completed", "job")
        report = self.register.report("t", "s")
        self.assertEqual((report["independentEvaluations"], report["attempts"][1]["reproduces"]), (1, "a1"))


class Reuse(Case):
    def test_a_renamed_protocol_on_overlapping_data_is_exploratory(self):
        self.evaluate()
        renamed = self.study("renamed", cohort={"entities": ["beta", "new"], "from": "2026-03-31", "to": "2026-06-01"})
        self.evaluate("renamed", digest=renamed)
        report = self.register.report("t", "renamed")
        self.assertEqual((report["classification"], report["reasons"], report["independentEvaluations"]), ("exploratory", ["overlapping_cohort_read:s"], 0))
        # The first study was read before the second existed, so it keeps its standing.
        self.assertEqual(self.register.report("t", "s")["classification"], "confirmatory")

    def test_adjacent_dates_or_other_entities_do_not_overlap(self):
        self.evaluate()
        for name, cohort in (("later", {"entities": ["acme"], "from": "2026-04-01", "to": "2026-06-01"}),
                             ("others", {"entities": ["zeta"], "from": "2026-01-01", "to": "2026-04-01"})):
            self.study(name, cohort=cohort)
            self.assertEqual(self.register.report("t", name)["classification"], "confirmatory")

    def test_a_follow_up_needs_a_fresh_cohort_and_an_independent_reviewer(self):
        self.evaluate()
        self.study("again", parent="s")
        self.refuses("COHORT_NOT_FRESH", self.register.approve_fresh_cohort, "t", "again", "reviewer")
        self.study("fresh", parent="again", cohort={"entities": ["acme"], "from": "2026-07-01", "to": "2026-09-01"})
        self.assertEqual(self.register.report("t", "fresh")["reasons"], ["adaptive_reuse_without_approval"])
        self.refuses("INDEPENDENT_REVIEWER_REQUIRED", self.register.approve_fresh_cohort, "t", "fresh", "owner")
        self.register.approve_fresh_cohort("t", "fresh", "reviewer")
        self.assertEqual(self.register.report("t", "fresh")["classification"], "confirmatory")
        self.refuses("STUDY_NOT_FOUND", self.study, "orphan", parent="missing")

    def test_unknown_or_declared_exposure_cannot_confirm(self):
        for name, prior, reason in (("u", "unknown", "prior_exposure_unknown"), ("d", ["earlier notebook"], "prior_exposure_declared")):
            self.study(name, priorExposure=prior)
            self.assertEqual(self.register.report("t", name)["reasons"], [reason])

    def test_another_tenants_reads_are_not_disclosed(self):
        self.evaluate()
        self.study("s", tenant="u")
        self.assertEqual(self.register.report("u", "s")["reasons"], [])


class ZeroSignal(unittest.TestCase):
    def test_selection_looks_like_skill_and_untouched_data_does_not(self):
        # Expected maximum of 100 standard normal draws: the integral of x * 100 * pdf(x) * cdf(x)^99, about 2.508.
        # Tolerances are about 5 standard errors over 200 studies (standard deviation about 0.43 and 1 per study).
        normal = statistics.NormalDist()
        expected = sum(x * 100 * normal.pdf(x) * normal.cdf(x) ** 99 * 0.01 for x in (i / 100 for i in range(-800, 801)))
        studies = [zero_signal_selection(seed) for seed in range(200)]
        scale = math.sqrt(50)
        selected = statistics.fmean(s["selectionEstimate"]["mean"] * scale for s in studies)
        untouched = statistics.fmean(s["untouchedEstimate"]["mean"] * scale for s in studies)
        self.assertAlmostEqual(selected, expected, delta=0.16)
        self.assertAlmostEqual(untouched, 0, delta=0.36)

    def test_export_is_complete_and_repeatable(self):
        study = zero_signal_selection(7)
        self.assertEqual(study, zero_signal_selection(7))
        self.assertNotEqual(study["selectionEstimate"], zero_signal_selection(8)["selectionEstimate"])
        self.assertEqual([t["trialId"] for t in study["trials"]], [f"trial-{i:03d}" for i in range(1, 101)])
        best = max(t["selection"]["mean"] for t in study["trials"])
        self.assertEqual(study["selectionEstimate"]["mean"], best)
        for size in ((1, 1), (1, 100, 1), (True, 100)):
            with self.assertRaises(RegisterError):
                zero_signal_selection(*size)


if __name__ == "__main__":
    unittest.main()
