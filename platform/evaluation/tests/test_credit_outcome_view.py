from fractions import Fraction
import json
import unittest
from hashlib import sha256

from credit_outcome_view import PLAN, PLATFORM, STORED, build, changed, encode, pinned, retained_study


def outcome(records, case_id):
    return json.loads(next(case for case in records if case["id"] == case_id)["outcome"]["json"])


def exact(numerator, denominator=1):
    return {"numerator": str(numerator), "denominator": str(denominator)}


class CreditOutcomeViewTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.report = build()
        cls.plan = json.loads(PLAN.read_text())

    def test_the_stored_file_is_a_fresh_replay(self):
        self.assertEqual(STORED.read_text(), encode(self.report))

    def test_each_record_matches_its_digest(self):
        records = [*self.report["exits"], *self.report["workouts"], self.report["admission"]]
        self.assertEqual(len(records), 9)
        for case in records:
            for part in ("input", "outcome"):
                self.assertEqual(case[part]["sha256"], sha256(case[part]["json"].encode()).hexdigest())

    def test_a_digest_that_is_not_the_running_code_is_refused(self):
        self.assertEqual([p["path"] for p in self.report["producers"]][:2], ["evaluation/credit_outcome_validation.py", "evaluation/credit_vintage_admission.py"])
        for producer in self.plan["producers"]:
            self.assertEqual(pinned(producer), producer)
            with self.assertRaisesRegex(ValueError, "Update sourceRevision and sha256"):
                pinned({**producer, "sha256": "0" * 64})

    def test_an_unknown_input_is_not_silently_added(self):
        with self.assertRaisesRegex(ValueError, "Unknown or already present"):
            changed({"asOf": "2025-01-01"}, [{"path": ["asof"], "value": "2025-01-02"}])
        with self.assertRaisesRegex(ValueError, "Unknown or already present"):
            changed({"asOf": "2025-01-01"}, [{"path": ["asOf"], "value": "2025-01-02", "adds": True}])

    def test_hand_worked_exits(self):
        # Worked by hand in tests/test_credit_outcome_validation.py: 20 of 100 default; 20 of the 50 still at risk default.
        result = outcome(self.report["exits"], "complete")["result"]
        self.assertEqual((result["denominator"], result["defaults"], result["prepayments"], result["activeAtHorizon"], result["unknownAtHorizon"]), (100, 20, 50, 30, 0))
        self.assertEqual(result["observedDefaultIncidence"], exact(1, 5))
        self.assertEqual(result["hypotheticalNetDefaultUnderPrepaymentCensoring"], exact(2, 5))
        self.assertEqual([row["atRisk"] for row in result["riskSets"]], [100, 50, 30])

    def test_incomplete_exits_have_no_rate_and_refusals_are_kept(self):
        late = outcome(self.report["exits"], "late-follow-up")["result"]
        self.assertEqual((late["denominator"], late["unknownAtHorizon"], late["incidenceStatus"]), (100, 1, "inconclusive_incomplete_follow_up"))
        self.assertIsNone(late["observedDefaultIncidence"])
        self.assertIsNone(late["hypotheticalNetDefaultUnderPrepaymentCensoring"])
        self.assertEqual(outcome(self.report["exits"], "not-mature"), {"status": "refused", "code": "VINTAGE_NOT_MATURE", "field": "horizonEnd"})
        self.assertEqual(outcome(self.report["exits"], "probability-field"), {"status": "refused", "code": "INPUT_FIELDS", "field": "loans.0"})

    def test_hand_worked_recoveries(self):
        # 6,600 received 365 days late at 10% is worth 6,000 at default; less 1,000 of cost leaves 5,000 against 10,000.
        at_default = outcome(self.report["workouts"], "recovery-at-default")["result"]
        self.assertEqual((at_default["netPresentRecoveryMinor"], at_default["realizedLossMinor"]), (exact(5600), exact(4400)))
        later = outcome(self.report["workouts"], "recovery-a-year-later")["result"]
        self.assertEqual((later["included"][0]["presentValueMinor"], later["realizedLossMinor"], later["realizedLgd"]), (exact(6000), exact(5000), exact(1, 2)))
        self.assertEqual(at_default["nominalRecoveryMinor"], later["nominalRecoveryMinor"])

    def test_an_open_workout_has_no_loss(self):
        unpublished = outcome(self.report["workouts"], "recovery-not-published")["result"]
        self.assertEqual(unpublished["excludedEntryIds"], ["recovery"])
        for case_id in ("recovery-not-published", "workout-open"):
            result = outcome(self.report["workouts"], case_id)["result"]
            self.assertEqual((result["workoutStatus"], result["realizedLossMinor"], result["realizedLgd"]), ("unresolved", None, None))

    def test_admission_keeps_every_row(self):
        result = json.loads(self.report["admission"]["outcome"]["json"])["result"]
        self.assertEqual(len(result["records"]), 9)
        self.assertEqual([row["label"] for row in result["records"]], [0, 1] + [None] * 7)
        self.assertEqual(sum(row["sourceRows"] for row in result["byVintage"]), 9)
        self.assertEqual(sum(row.get("observed", 0) for row in result["byVintage"]), 2)
        self.assertEqual(result["status"], "scoring_population_available")

    def test_the_retained_study_is_the_committed_file(self):
        study = self.report["retainedStudy"]
        self.assertEqual(study["json"].encode(), (PLATFORM / study["path"]).read_bytes())
        self.assertEqual(study["sha256"], sha256(study["json"].encode()).hexdigest())
        attempt = json.loads(study["json"])
        for name in ("protocol", "runner"):
            self.assertEqual(sha256((PLATFORM / study[name]["path"]).read_bytes()).hexdigest(), attempt[f"{name}Sha256"])
            self.assertEqual(study[name]["sha256"], attempt[f"{name}Sha256"])
        self.assertEqual(study["protocol"]["json"].encode(), (PLATFORM / study["protocol"]["path"]).read_bytes())
        self.assertEqual((attempt["status"], len(attempt["cases"])), ("passed", 6))
        for case in attempt["cases"].values():
            self.assertEqual(Fraction(case["exact"]["expectedLoss"]), Fraction(3, 250))
            self.assertEqual(case["status"], "passed")

    def test_a_changed_attempt_or_another_runner_is_refused(self):
        spec = self.plan["retainedStudy"]
        with self.assertRaisesRegex(ValueError, "A retained attempt is never edited"):
            retained_study({**spec, "attempt": {**spec["attempt"], "sha256": "0" * 64}})
        with self.assertRaisesRegex(ValueError, "is not the runner"):
            retained_study({**spec, "runnerPath": spec["protocolPath"]})


if __name__ == "__main__":
    unittest.main()
