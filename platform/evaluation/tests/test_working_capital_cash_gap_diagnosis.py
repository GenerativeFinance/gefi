"""Independent cash-path cases for the GF-M49-FA forecast diagnosis."""

from datetime import date
import unittest

from working_capital_cash_gap_diagnosis import (
    DEVELOPMENT,
    DEVELOPMENT_SHA256,
    cash_path,
    compare_shortfall,
    pinned_json,
    trace_retained_paths,
)
from working_capital_forecast_experiment import actual, baseline_forecast, model_forecast


class CashGapDiagnosisTest(unittest.TestCase):
    def test_aged_bill_reconciles_but_suppresses_a_real_shortfall(self):
        origin = date(2024, 7, 1).toordinal()
        receipts = [{"index": 0, "due": origin, "paid": origin, "amount": 30}]
        bills = [
            {"index": 0, "due": origin - 6, "paid": origin + 9, "amount": 120},
            {"index": 1, "due": origin + 1, "paid": origin + 4, "amount": 20},
        ]
        _, ageing, model_payments = model_forecast(bills, origin, 3, 2, "payables", "witness")
        _, _, model_collections = model_forecast(receipts, origin, 0, 2, "receivables", "witness")
        self.assertEqual(ageing["ageingReconciliationResidualMinor"], "0")
        self.assertEqual(ageing["amountByStatusMinor"]["overdue_unresolved"], "120")
        self.assertEqual(ageing["amountByStatusMinor"]["scheduled"], "20")
        self.assertEqual(model_payments, [20, 0])
        actual_path = cash_path(100, actual(receipts, origin, 2), actual(bills, origin, 2))
        model_path = cash_path(100, model_collections, model_payments)
        baseline_path = cash_path(100, baseline_forecast(receipts, origin, 2), baseline_forecast(bills, origin, 2))
        self.assertEqual(actual_path["balancesMinor"], [100, 110, -10])
        self.assertEqual(model_path["balancesMinor"], [100, 110, 110])
        self.assertEqual(baseline_path["balancesMinor"], [100, -10, -10])
        self.assertEqual([actual_path["gapMinor"], model_path["gapMinor"], baseline_path["gapMinor"]], [10, 0, 10])
        self.assertEqual([actual_path["firstShortfallWeek"], model_path["firstShortfallWeek"], baseline_path["firstShortfallWeek"]],
                         [2, None, 1])
        self.assertEqual(compare_shortfall(2, None), "missed")
        self.assertEqual(compare_shortfall(2, 1), "early")

    def test_development_reconciliation_and_forecast_accuracy_remain_distinct(self):
        rows = pinned_json(DEVELOPMENT, DEVELOPMENT_SHA256)["units"]
        diagnostic = trace_retained_paths(rows, 13)
        self.assertEqual(diagnostic["accounting"], {
            "rollForwards": 19_305, "schedules": 990, "maxClosingResidualMinor": 0,
            "maxAgeingResidualMinor": 0, "maxScheduledBucketResidualMinor": 0,
        })
        model, baseline = (diagnostic["forecastErrorsMinor"][name] for name in ("model", "baseline"))
        self.assertLess(model["weeklyCollectionsMae"], baseline["weeklyCollectionsMae"])
        self.assertLess(model["weeklyPaymentsMae"], baseline["weeklyPaymentsMae"])
        self.assertAlmostEqual(model["cashGapMae"] - baseline["cashGapMae"], 129_315.43232323232, places=7)
        self.assertEqual(model["firstShortfallTiming"]["missed"], 42)

    def test_zero_is_not_a_shortfall_and_opening_can_already_be_negative(self):
        self.assertEqual(cash_path(10, [0, 0], [10, 1])["firstShortfallWeek"], 2)
        self.assertEqual(cash_path(-10, [15], [0])["firstShortfallWeek"], 0)
        with self.assertRaisesRegex(ValueError, "same weeks"):
            cash_path(10, [0], [])
