import copy, json
from pathlib import Path
import unittest
from gefi_quant.cash import NumericalError
from gefi_quant.purchase_allocation import purchase_allocation
from record_model_evidence import assert_subset
from reference_study import replay

CASES = json.loads(
    Path(__file__).with_name("purchase-allocation-fixtures.json").read_text()
)["cases"]


class PPATests(unittest.TestCase):
    def test_hand_goodwill_contingent_consideration_and_missing_values(self):
        for c in CASES:
            r = purchase_allocation(c["input"])
            assert_subset(c["expected"], r, 0)
            if r["allocationResidualMinor"] is not None:
                self.assertEqual(r["allocationResidualMinor"], "0")
            for a in r["assets"]:
                self.assertEqual(a["amortizationResidualMinor"], "0")

    def test_cash_stock_equivalence_different_lives_and_expense_exclusion(self):
        c = copy.deepcopy(CASES[0]["input"])
        c.update(cashConsiderationMinor="0", stockFairValueMinor="150")
        self.assertEqual(purchase_allocation(c)["goodwillMinor"], "100")
        c["assets"][0]["usefulLifeMonths"] = 2
        self.assertEqual(
            purchase_allocation(c)["amortizationByMonthMinor"], ["50", "50", "0"]
        )
        c["transactionExpenseMinor"] = "1000"
        self.assertEqual(purchase_allocation(c)["goodwillMinor"], "100")

    def test_missing_life_and_wrong_dates_block(self):
        for mutate in (
            lambda c: c["assets"][0].update(usefulLifeMonths=None),
            lambda c: c.update(amortizationStartDate="2026-01-02"),
            lambda c: c.pop("deferredTaxLiabilityMinor"),
        ):
            c = copy.deepcopy(CASES[0]["input"])
            mutate(c)
            with self.assertRaises(NumericalError):
                purchase_allocation(c)

    def test_versioned_reference_study_replays(self):
        self.assertEqual(len(replay('purchase-allocation-2026-12-04')), 7)
