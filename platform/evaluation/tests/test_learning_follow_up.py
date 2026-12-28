"""#1532: the follow-up counts, on synthetic records only. Nobody took a lesson for these."""
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import learning_follow_up as f  # noqa: E402

RIGHT = {part: True for part in f.PARTS}


def attempt(on="2026-12-01", case="unseen", **changes):
    return {"case": case, "on": on, "parts": dict(RIGHT), "critical": False, "hint": False, "second": None} | changes


def learner(number, *attempts, follow=None, enrolled="2026-12-01"):
    return {"learner": f"L-{number:03d}", "enrolledOn": enrolled, "attempts": list(attempts), "followUp": follow}


def records(*learners, **changes):
    return {"schemaVersion": 1, "origin": "synthetic", "asOf": "2026-12-24", "lesson": {"id": "cash-timing", "version": "1.0.0"}, "learners": list(learners)} | changes


class LearningFollowUpTest(unittest.TestCase):
    def refuses(self, text, *learners, **changes):
        with self.assertRaisesRegex(f.RecordError, text):
            f.summary(records(*learners, **changes))

    def test_a_person_who_does_not_return_stays_in_the_denominator(self):
        result = f.summary(records(
            learner(1, attempt(), follow=attempt("2026-12-08", "transfer")), learner(2, attempt()),
            learner(3, attempt("2026-12-20")), learner(4)))
        self.assertEqual((result["enrolled"], result["attempted"], result["attempts"]), (4, 3, 3))
        self.assertEqual(result["followUp"], {"notYetDue": 1, "didNotReturn": 1, "returned": f.rate(1, 2), "independent": f.rate(1, 2)})

    def test_outcomes_are_kept_apart(self):
        wrong = RIGHT | {"limit": False}
        rows = [learner(1), learner(2, attempt(parts=wrong)), learner(3, attempt(hint=True)), learner(4, attempt()),
                learner(5, attempt(parts=wrong), attempt("2026-12-02")), learner(6, attempt(critical=True))]
        self.assertEqual(f.summary(records(*rows))["outcomes"], {"viewed": 1, "not_yet": 2, "assisted": 2, "independent": 1})

    def test_the_follow_up_is_another_case_seven_days_later(self):
        self.refuses("seven days", learner(1, attempt(), follow=attempt("2026-12-07", "transfer")))
        self.refuses("another case", learner(1, attempt(), follow=attempt("2026-12-08")))
        self.refuses("earlier attempt", learner(1, follow=attempt("2026-12-08", "transfer")))

    def test_a_hint_in_the_follow_up_is_a_return_but_not_independent(self):
        result = f.summary(records(learner(1, attempt(), follow=attempt("2026-12-08", "transfer", hint=True))))["followUp"]
        self.assertEqual((result["returned"], result["independent"]), (f.rate(1, 1), f.rate(0, 1)))

    def test_a_reconciled_score_replaces_the_first(self):
        other = RIGHT | {"decision": False}
        second = {"parts": other, "reconciled": other, "reason": "Named the wrong month"}
        result = f.summary(records(learner(1, attempt(second=second)), learner(2, attempt(second={"parts": RIGHT, "reconciled": None, "reason": None})), learner(3, attempt())))
        self.assertEqual(result["outcomes"]["not_yet"], 1)
        self.assertEqual(result["secondScorer"], {"sampled": f.rate(2, 3), "agreed": f.rate(1, 2), "differencesByPart": {"inputs": 0, "amount": 0, "decision": 1, "limit": 0}})
        self.refuses("reconciled", learner(1, attempt(second=second | {"reconciled": None})))
        self.refuses("needs a reason", learner(1, attempt(second=second | {"reason": ""})))
        self.refuses("nothing to reconcile", learner(1, attempt(second={"parts": RIGHT, "reconciled": RIGHT, "reason": "x"})))

    def test_nothing_measured_is_unavailable(self):
        result = f.summary(records())
        for value in (result["independentCompletion"], result["followUp"]["returned"], result["secondScorer"]["agreed"]):
            self.assertEqual(value, {"status": "unavailable", "numerator": 0, "denominator": 0})

    def test_names_dates_and_order_are_checked(self):
        self.refuses("pseudonym", learner(1) | {"learner": "Ada"})
        self.refuses("listed twice", learner(1), learner(1))
        self.refuses("calendar date", learner(1, attempt("2026-02-30")))
        self.refuses("after asOf", learner(1, attempt("2027-01-01")))
        self.refuses("out of order", learner(1, attempt("2026-11-30")))
        self.refuses("origin", origin="real")

    def test_the_output_names_no_learner(self):
        self.assertNotIn("L-001", str(f.summary(records(learner(1, attempt())))))


if __name__ == "__main__":
    unittest.main()
