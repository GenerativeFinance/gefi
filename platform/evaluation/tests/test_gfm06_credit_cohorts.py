import copy
import json
from pathlib import Path
import unittest

from gefi_quant.cash import NumericalError
from gefi_quant.credit_cohort_validation import evaluate_credit_cohorts
from gefi_quant.credit_oracle import score_borrower

EVALUATION = Path(__file__).resolve().parents[1]
FIXTURE = EVALUATION / "fixtures/gfm06-cohort-validation-v1.json"
EXAMPLE = EVALUATION.parent / "services/quant-engine/declarations/credit-oracle-1.0.0-example.json"


class CreditCohortTests(unittest.TestCase):
    def setUp(self):
        self.fixture = json.loads(FIXTURE.read_text())
        self.config = self.fixture["input"]

    def test_exact_hand_scores_and_denominators(self):
        report = evaluate_credit_cohorts(self.config)
        self.assertEqual(report["baseline"], self.fixture["expected"]["baseline"])
        self.assertEqual(report["population"], self.fixture["expected"]["population"])
        for cohort, expected in self.fixture["expected"]["scores"].items():
            summary = report["holdouts"][cohort]
            self.assertEqual({key: summary[key] for key in expected}, expected)
            self.assertEqual(sum(band["count"] for band in summary["calibration"]), summary["count"])
            self.assertEqual(sum(group["count"] for group in summary["bySubgroup"].values()), summary["count"])
        self.assertEqual(report["experimentStatus"], "not_run")

    def test_order_does_not_change_populations_or_ties(self):
        first = evaluate_credit_cohorts(self.config)
        self.config["rows"].reverse()
        self.assertEqual(evaluate_credit_cohorts(self.config), first)

    def test_late_training_labels_do_not_change_the_baseline(self):
        original = evaluate_credit_cohorts(self.config)["baseline"]
        immature = next(row for row in self.config["rows"] if row["loanId"] == "train-immature")
        immature["defaultDate"] = None
        self.assertEqual(evaluate_credit_cohorts(self.config)["baseline"], original)

    def test_contradictory_or_unavailable_inputs(self):
        cases = [
            ({"defaultDate": "2024-01-02"}, "LABEL_WINDOW"),
            ({"observedThrough": "2024-02-01"}, "OBSERVATION_WINDOW"),
            ({"featuresObservedBy": "2023-01-01"}, "FEATURE_AFTER_DECISION"),
            ({"pd": "1.01"}, "DECIMAL_RANGE"),
        ]
        for replacements, code in cases:
            with self.subTest(code=code), self.assertRaises(NumericalError) as caught:
                config = copy.deepcopy(self.config)
                config["rows"][0].update(replacements)
                evaluate_credit_cohorts(config)
            self.assertEqual(caught.exception.code, code)

    def test_loan_ids_cannot_leak_between_holdouts(self):
        loan = dict(self.config["rows"][0], lenderId="held")
        self.config["rows"].append(loan)
        with self.assertRaises(NumericalError) as caught:
            evaluate_credit_cohorts(self.config)
        self.assertEqual(caught.exception.code, "DUPLICATE_LOAN")

    def test_versioned_score_trace_and_required_input(self):
        example = json.loads(EXAMPLE.read_text())
        self.assertEqual(score_borrower(example["input"]), example["output"])
        config = copy.deepcopy(example["input"])
        required = next(feature["name"] for feature in config["scorecard"]["features"] if feature["required"])
        del config["applicant"]["features"][required]
        unavailable = score_borrower(config)
        self.assertIn(required, unavailable["missingRequired"])
        self.assertIsNone(unavailable["probabilityOfDefault"])
        self.assertEqual(unavailable["policyCandidate"], "manual_escalation")
        config["ead"]["amountMinor"] = "-1"
        with self.assertRaises(NumericalError) as caught:
            score_borrower(config)
        self.assertEqual(caught.exception.code, "NEGATIVE_DOMAIN")
