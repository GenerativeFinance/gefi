import unittest
from unittest.mock import patch

import owner_references as references


class OwnerReferenceTests(unittest.TestCase):
    def test_exact_cash_producer_observations_use_the_complete_owner_population(self):
        report = references.run_profile("cash")
        self.assertEqual(report["status"], "passed")
        self.assertEqual(report["experiment_status"], "not_run")
        self.assertEqual(len(report["observations"]), 15)
        self.assertEqual(report["protocol"]["splits"]["train"], [])
        self.assertTrue(all(metric["matched"] == metric["denominator"] == 15 for metric in report["metrics"].values()))

    def test_portfolio_uses_money_and_exact_rational_criteria(self):
        report = references.run_profile("vc-portfolio")
        self.assertEqual(report["status"], "passed")
        self.assertEqual(report["metrics"]["exact-cash-and-nav"]["matched"], 3)
        self.assertEqual(report["metrics"]["position-units-and-rational-multiples"]["matched"], 2)
        self.assertEqual(report["observations"][0]["result"]["fundMetrics"]["tvpi"], {"status": "finite", "numerator": "5", "denominator": "4"})

    def test_rejects_changed_population_and_records_one_real_criterion_failure(self):
        with self.assertRaisesRegex(ValueError, "fixture identity mismatch"):
            references.run_profile("cash", b'{"cases":[]}')
        actual = references.cash_flow_artifact

        def different(source):
            result = actual(source)
            result["result"]["periods"][0]["closingMinor"] = "9999"
            return result

        with patch.object(references, "cash_flow_artifact", side_effect=different):
            report = references.run_profile("cash")
        self.assertEqual(report["status"], "failed")
        self.assertEqual(report["metrics"]["period-balances"]["matched"], 0)
        self.assertEqual(report["metrics"]["cash-crossing-and-runway-tags"]["matched"], 15)
        self.assertEqual(report["experiment_status"], "not_run")
