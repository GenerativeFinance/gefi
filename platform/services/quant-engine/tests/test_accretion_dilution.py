import copy, json, unittest
from pathlib import Path
from fractions import Fraction
from gefi_quant.accretion_dilution import accretion_dilution
from record_model_evidence import assert_subset

CASES = json.loads(
    Path(__file__).with_name("accretion-dilution-fixtures.json").read_text()
)["cases"]


class AccretionTests(unittest.TestCase):
    def test_hand_cash_stock_mixed_and_break_even(self):
        for c in CASES:
            assert_subset(c["expected"], accretion_dilution(c["input"]), 0)

    def test_split_invariance_and_zero_negative_baseline(self):
        c = copy.deepcopy(CASES[1]["input"])
        before = accretion_dilution(c)
        c["transaction"]["buyer"].update(units="200", unitPriceNumerator="5")
        after = accretion_dilution(c)
        self.assertEqual(
            before["eps"]["relativeChange"], after["eps"]["relativeChange"]
        )
        self.assertEqual(
            after["eps"]["proForma"], {"numerator": "1347", "denominator": "2600"}
        )
        for earnings, status in [
            ("0", "undefined_zero_baseline"),
            ("-100", "undefined_negative_baseline"),
        ]:
            c["transaction"]["buyer"]["fullPeriodNetIncomeMinor"] = earnings
            r = accretion_dilution(c)
            self.assertIsNone(r["eps"]["relativeChange"])
            self.assertEqual(r["eps"]["relativeChangeStatus"], status)

    def test_stub_period_and_blocked_funding(self):
        c = copy.deepcopy(CASES[1]["input"])
        t = c["transaction"]
        t.update(
            periodStart="2024-01-01",
            periodEndExclusive="2025-01-01",
            closingDate="2024-07-02",
        )
        t["allocation"].update(
            valuationDate="2024-07-02", amortizationStartDate="2024-08-01"
        )
        self.assertEqual(
            accretion_dilution(c)["eps"]["proForma"],
            {"numerator": "2197", "denominator": "2300"},
        )
        c = copy.deepcopy(CASES[0]["input"])
        c["transaction"]["existingCashUseMinor"] = "0"
        self.assertIsNone(accretion_dilution(c)["eps"])
