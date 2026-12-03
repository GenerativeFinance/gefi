import copy, json
from pathlib import Path
import unittest
from gefi_quant.cash import NumericalError
from gefi_quant.vc_portfolio import vc_portfolio
from record_model_evidence import assert_subset

CASES = json.loads(Path(__file__).with_name("vc-portfolio-fixtures.json").read_text())[
    "cases"
]


class PortfolioTests(unittest.TestCase):
    def test_hand_followon_exit_writeoff_fx_and_fund_reconciliation(self):
        for c in CASES:
            r = vc_portfolio(c["input"])
            assert_subset(c["expected"], r, 0)
            self.assertEqual(r["cashResidualMinor"], "0")
            self.assertEqual(r["navResidualMinor"], "0")
            self.assertEqual(r["fundMetrics"]["tvpiResidual"]["numerator"], "0")

    def test_stale_mark_missing_fx_and_overselling(self):
        c = copy.deepcopy(CASES[0]["input"])
        c["asOfDate"] = "2027-02-01"
        with self.assertRaisesRegex(NumericalError, "STALE"):
            vc_portfolio(c)
        c["stalePolicy"] = "allow_with_warning"
        self.assertEqual(vc_portfolio(c)["staleHoldingNavShare"]["numerator"], "1")
        c = copy.deepcopy(CASES[1]["input"])
        c["fxQuotes"].pop()
        with self.assertRaisesRegex(NumericalError, "FX_REQUIRED"):
            vc_portfolio(c)
        c = copy.deepcopy(CASES[0]["input"])
        c["positions"][0]["events"][2]["shares"] = "151"
        with self.assertRaises(NumericalError):
            vc_portfolio(c)

    def test_early_funding_deficit_not_erased_by_later_call(self):
        c = copy.deepcopy(CASES[0]["input"])
        c["openingCashMinor"] = "0"
        c["fundingEvents"] = [dict(id="later", date="2026-12-31", amountMinor="1000")]
        r = vc_portfolio(c)
        self.assertEqual(r["fundCashMinor"], "770")
        self.assertEqual(r["fundingStatus"], "unfunded")
        self.assertEqual(r["benchmark"]["status"], "unavailable")
