import copy, json
from pathlib import Path
import unittest
from gefi_quant.cash import NumericalError
from gefi_quant.merger import merger
from record_model_evidence import assert_subset

CASES = json.loads(Path(__file__).with_name("merger-fixtures.json").read_text())[
    "cases"
]


class MergerTests(unittest.TestCase):
    def test_hand_cash_stock_mixed_sources_balances_and_cash_bridge(self):
        for c in CASES:
            r = merger(c["input"])
            assert_subset(c["expected"], r, 0)
            self.assertEqual(r["sourcesUsesResidualMinor"], "0")
            self.assertEqual(r["closingBalanceSheet"]["residualMinor"], "0")
            self.assertEqual(
                r["netIncomeToOperatingCashBridgeMinor"],
                {"numerator": "50", "denominator": "1"},
            )

    def test_partial_leap_year_weights_and_funding_gap(self):
        c = copy.deepcopy(CASES[1]["input"])
        c.update(
            periodStart="2024-01-01",
            periodEndExclusive="2025-01-01",
            closingDate="2024-07-02",
        )
        c["allocation"].update(
            valuationDate="2024-07-02", amortizationStartDate="2024-08-01"
        )
        r = merger(c)
        self.assertEqual(
            r["ownedPeriodFraction"], {"numerator": "1", "denominator": "2"}
        )
        self.assertEqual(
            r["weightedAverageUnitsExact"], {"numerator": "115", "denominator": "1"}
        )
        c = copy.deepcopy(CASES[0]["input"])
        c["existingCashUseMinor"] = "0"
        r = merger(c)
        self.assertEqual(r["fundingGapMinor"], "215")
        self.assertIsNone(r["closingBalanceSheet"])

    def test_unbalanced_or_unknown_accounting_is_not_plugged(self):
        c = copy.deepcopy(CASES[0]["input"])
        c["buyer"]["equityMinor"] = "699"
        with self.assertRaisesRegex(NumericalError, "BALANCE_SHEET"):
            merger(c)
        c = copy.deepcopy(CASES[0]["input"])
        c["allocation"]["assets"][0]["fairValueMinor"] = None
        self.assertEqual(
            merger(c)["computationStatus"], "blocked_purchase_accounting_review"
        )
