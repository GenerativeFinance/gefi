"""Owner validation for GF-M25 spin-off (#138), GF-M26 carve-out (#139), GF-M29 growth equity (#142)
and GF-M30 IPO (#143).

Every case is one that a plausible implementation error passes in the existing suite, except through
the golden-master snapshot. Each case was checked by removing the guard on a scratch copy. Expected
values are derived by hand in the comments.
"""
import copy, json, unittest
from fractions import Fraction
from pathlib import Path

from gefi_quant.carve_out import carve_out
from gefi_quant.cash import NumericalError
from gefi_quant.growth_equity import growth_equity
from gefi_quant.ipo import ipo
from gefi_quant.spin_off import spin_off

TESTS = Path(__file__).parent


def fixture(name, index=0):
    return copy.deepcopy(json.loads((TESTS / f"{name}-fixtures.json").read_text())["cases"][index]["input"])


def frac(value):
    return Fraction(int(value["numerator"]), int(value["denominator"]))


class SpinOffPerimeter(unittest.TestCase):
    def test_one_pool_outcome_cannot_stand_in_for_another(self):
        # Two pools (it 100, hr 50); reported cost 300 + 200 + 100 + 50 = 650. Supplying the it
        # outcome twice would count it twice and leave hr unaccounted. The count still matches (2 = 2),
        # so only the duplicate check catches it.
        c = fixture("spin-off")
        c["pools"].append({"id": "hr", "costMinor": "50", "basis": "headcount", "parentDriver": "1", "spinDriver": "1"})
        c["history"]["reportedCostMinor"] = "650"
        outcome = c["periods"][0]["poolOutcomes"][0]
        c["periods"][0]["poolOutcomes"] = [outcome, copy.deepcopy(outcome)]
        with self.assertRaisesRegex(NumericalError, "DOUBLE_OR_UNKNOWN_POOL"):
            spin_off(c)

    def test_stranded_cost_cannot_exceed_the_parent_share(self):
        # The parent keeps 70 of the it pool; a stranded subset of 71 would be more than it bears.
        c = fixture("spin-off")
        c["periods"][0]["poolOutcomes"][0]["parentStrandedSubsetMinor"] = "71"
        with self.assertRaisesRegex(NumericalError, "POOL_OUTCOME_CONSERVATION"):
            spin_off(c)

    def test_revenue_basis_drivers_must_be_the_reported_revenues(self):
        # Revenue basis with parent driver 500 against parent revenue 600. Accepting it would split
        # 100 as 100*500/900 instead of 100*600/1000.
        c = fixture("spin-off")
        c["pools"][0]["parentDriver"] = "500"
        with self.assertRaisesRegex(NumericalError, "POOL_DRIVER"):
            spin_off(c)


class CarveOutLedger(unittest.TestCase):
    def test_a_shared_pool_line_must_be_a_cost(self):
        c = fixture("carve-out")
        c["ledgerLines"][4]["kind"] = "revenue"
        with self.assertRaisesRegex(NumericalError, "SHARED_LEDGER_POOL"):
            carve_out(c)

    def test_a_cost_counted_twice_breaks_the_perimeter_reconciliation(self):
        # A second parent cost line of 200 makes ledger parent cost 500 against the 300 history.
        c = fixture("carve-out")
        c["ledgerLines"].append({"id": "sc2", "kind": "cost", "perimeter": "parent", "poolId": None, "amountMinor": "200"})
        with self.assertRaisesRegex(NumericalError, "LEDGER_PERIMETER_RECONCILIATION"):
            carve_out(c)


class OfferingMoneyRouting(unittest.TestCase):
    def test_ipo_dilution_and_lockup_counts(self):
        # Pre-offering 60 + 20*2 = 100 shares; primary 20 + 3 = 23; post 123. Dilution is 23/123,
        # not 23/100. Existing holders keep 100 - (10 + 2) secondary = 88 under lock-up.
        r = ipo(fixture("ipo"))
        self.assertEqual(frac(r["primaryDilutionFraction"]), Fraction(23, 123))
        self.assertEqual(r["lockup"]["retainedShares"], "88")

    def test_ipo_seller_fees_above_seller_proceeds_do_not_touch_issuer_cash(self):
        # At 10/share: secondary 12*10 = 120, underwriting 7% = 8.4 -> 8, fixed 200, so seller net is
        # 120 - 8 - 200 = -88 and the sellers have an 88 fee gap. The issuer is unaffected:
        # 1000 + (230 - 16 - 5) = 1209.
        c = fixture("ipo")
        c.update(sellerFixedFeesMinor="200", issuerOpeningCashMinor="1000")
        row = ipo(c)["priceSensitivity"][0]
        self.assertEqual(row["sellerNetProceedsMinor"], "-88")
        self.assertEqual(row["sellerFeeGapMinor"], "88")
        self.assertEqual(row["issuerClosingCashMinor"], "1209")
        self.assertEqual(row["computationStatus"], "blocked_fee_funding")

    def test_growth_issuer_fees_reduce_issuer_cash_only(self):
        # Mixed round: primary 10 x 10 = 100, secondary 10 x 10 = 100, issuer fees 30. Issuer cash
        # 50 + 100 - 30 = 120. Sellers still receive 100, and the investor still invests 200.
        c = fixture("growth-equity", 2)
        c["issuerFeesMinor"] = "30"
        r = growth_equity(c)
        self.assertEqual(r["issuerClosingCashMinor"], "120")
        self.assertEqual(r["secondarySellerProceedsMinor"], "100")
        self.assertEqual(r["issuerGrossPrimaryMinor"], "100")


if __name__ == "__main__":
    unittest.main()
