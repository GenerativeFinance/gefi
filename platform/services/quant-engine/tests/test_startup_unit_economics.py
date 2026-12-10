"""Check the GF-M31 unit economics with supplied expenses and hand calculations."""

from copy import deepcopy
from fractions import Fraction
import json
from pathlib import Path
import unittest

from gefi_quant.cash import NumericalError
from gefi_quant.startup import startup_model
from gefi_quant.startup_unit_economics import project_startup_unit_economics


BASE = json.loads(Path(__file__).with_name("startup-fixtures.json").read_text())["cases"][0]["input"]
BREAKDOWN = [
    {"startDate": "2026-01-01", "acquisitionSpendMinor": "50", "otherVariableOperatingExpenseMinor": "25"},
    {"startDate": "2026-02-01", "acquisitionSpendMinor": "30", "otherVariableOperatingExpenseMinor": "70"},
]


def worked_input():
    return {"requestedAssurance": "none", "startup": deepcopy(BASE),
            "expenseBreakdown": deepcopy(BREAKDOWN), "lifetimeMonths": 3}


def fraction(value):
    return Fraction(int(value["numerator"]), int(value["denominator"]))


class StartupUnitEconomicsTests(unittest.TestCase):
    def test_exact_contribution_cac_and_bounded_lifetime_value(self):
        config = worked_input()
        out = project_startup_unit_economics(config)
        self.assertEqual(config, worked_input())
        self.assertEqual(out["startup"], startup_model(BASE))
        self.assertEqual(out["experimentStatus"], "not_run")
        lifetime = 1 + Fraction(9, 10) + Fraction(81, 100)
        self.assertEqual(fraction(out["expectedActiveCustomerMonths"]), lifetime)
        for row, gross, contribution, revenue, acquisition, active in zip(
            out["periods"], (900, 975), (875, 905), (1200, 1300), (50, 30), (12, 13)
        ):
            self.assertEqual(row["grossProfitMinor"], str(gross))
            self.assertEqual(fraction(row["grossMargin"]["value"]), Fraction(gross, revenue))
            self.assertEqual(row["contributionProfitMinor"]["value"], str(contribution))
            self.assertEqual(fraction(row["contributionMargin"]["value"]), Fraction(contribution, revenue))
            self.assertEqual(fraction(row["acquisitionCostPerNewCustomerMinor"]["value"]), Fraction(acquisition, 2))
            ltv = Fraction(contribution, active) * lifetime
            self.assertEqual(fraction(row["lifetimeContributionPerCustomerMinor"]["value"]), ltv)
            self.assertEqual(fraction(row["lifetimeContributionToAcquisitionCost"]["value"]), ltv / Fraction(acquisition, 2))

    def test_churn_extremes_are_bounded_at_the_declared_horizon(self):
        config = worked_input()
        config["lifetimeMonths"] = 120
        for churn, months in ((0, 120), (1_000_000, 1)):
            config["startup"]["churnPpm"] = churn
            self.assertEqual(fraction(project_startup_unit_economics(config)["expectedActiveCustomerMonths"]), months)

    def test_missing_costs_no_acquisitions_and_zero_revenue_are_explicit(self):
        config = worked_input()
        config["startup"]["openingCustomers"] = 0
        config["startup"]["periods"][0]["leads"] = 0
        config["expenseBreakdown"][0]["otherVariableOperatingExpenseMinor"] = None
        config["expenseBreakdown"][1]["acquisitionSpendMinor"] = None
        january, february = project_startup_unit_economics(config)["periods"]
        self.assertEqual(january["grossMargin"]["reason"], "zero_revenue")
        self.assertEqual(january["acquisitionCostPerNewCustomerMinor"]["reason"], "no_new_customers")
        self.assertEqual(january["lifetimeContributionPerCustomerMinor"]["reason"], "variable_operating_expenses_missing")
        self.assertEqual(february["acquisitionCostPerNewCustomerMinor"]["reason"], "acquisition_spend_missing")

    def test_zero_acquisition_cost_and_negative_contribution_are_supported(self):
        config = worked_input()
        config["startup"]["monthlyPriceMinor"] = "1"
        config["expenseBreakdown"][0]["acquisitionSpendMinor"] = "0"
        january = project_startup_unit_economics(config)["periods"][0]
        self.assertEqual(fraction(january["acquisitionCostPerNewCustomerMinor"]["value"]), 0)
        self.assertLess(fraction(january["lifetimeContributionPerCustomerMinor"]["value"]), 0)
        self.assertEqual(january["lifetimeContributionToAcquisitionCost"]["reason"], "zero_acquisition_cost")

    def test_invalid_cost_allocation_bound_and_period_order_refuse(self):
        config = worked_input()
        config["expenseBreakdown"][0]["acquisitionSpendMinor"] = "101"
        with self.assertRaisesRegex(NumericalError, "EXPENSES_EXCEED_OPERATING_TOTAL"):
            project_startup_unit_economics(config)
        config = worked_input()
        config["expenseBreakdown"].reverse()
        with self.assertRaisesRegex(NumericalError, "EXPENSE_PERIOD_MISMATCH"):
            project_startup_unit_economics(config)
        config["lifetimeMonths"] = 121
        with self.assertRaisesRegex(NumericalError, "INVALID_INTEGER"):
            project_startup_unit_economics(config)

    def test_proof_required_has_no_statements_or_estimates(self):
        config = worked_input()
        config["requestedAssurance"] = "proof_required"
        out = project_startup_unit_economics(config)
        self.assertEqual(out["code"], "UNSUPPORTED_CAPABILITY")
        self.assertNotIn("startup", out)
        self.assertNotIn("periods", out)
