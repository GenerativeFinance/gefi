"""Boundaries and refusals of the convertible bond model (#1236).

Most cases use a three-step tree with one step a year and no interest, so the
expected value is the sum of the payments. A conversion ratio of 0 leaves a
plain bond.
"""

import copy
import math
import unittest

from gefi_quant.cash import NumericalError
from gefi_quant.convertible_arb import convertible_arb, price, straight_bond
from test_convertible_arb import config


def bond(maturity=3.0, ratio=0.0, coupons=(), call=None, put=None):
    return {
        "face": 100.0,
        "ratio": ratio,
        "maturity": maturity,
        "coupons": list(coupons),
        "call": call,
        "put": put,
    }


def tree(terms, spot=100.0, rate=0.0, spread=0.0, dividend=0.0, elapsed=0.0, vol=0.3, steps=3):
    return price(terms, spot, vol, rate, spread, dividend, steps, elapsed)


def plain(ratio="0"):
    """A small full request without costs."""
    c = copy.deepcopy(config(ratio=ratio))
    c["model"]["steps"] = 10
    c["hedge"] = {"stockCostBps": "0", "convertibleCostBps": "0"}
    c["scenarios"] = c["scenarios"][:1]
    return c


class ConvertibleLimits(unittest.TestCase):
    def refused(self, code, run, *inputs):
        with self.assertRaises(NumericalError) as caught:
            run(*inputs)
        self.assertEqual(caught.exception.code, code)

    def test_coupons(self):
        # Two coupons fall in the second step, and one is paid at the end.
        coupons = [(1.2, 5.0), (1.5, 6.0), (3.0, 7.0)]
        self.assertAlmostEqual(tree(bond(coupons=coupons))["value"], 118, places=9)
        self.assertAlmostEqual(
            tree(bond(coupons=coupons), spread=0.1)["value"],
            5 * math.exp(-0.12) + 6 * math.exp(-0.15) + 107 * math.exp(-0.3),
            places=9,
        )

    def test_a_coupon_already_paid(self):
        terms = bond(maturity=4.0, coupons=[(1.0, 5.0), (2.0, 6.0)])
        self.assertAlmostEqual(tree(terms, elapsed=1.0)["value"], 106, places=9)
        self.assertAlmostEqual(straight_bond(terms, 0, 0, 1.0), 106, places=9)

    def test_call_dates(self):
        # From year 2 the bond is called at 90. The coupon of year 1 is still paid.
        terms = bond(coupons=[(1.0, 5.0)], call=(90.0, 2.0))
        result = tree(terms)
        self.assertAlmostEqual(result["value"], 95, places=9)
        self.assertEqual(result["equityComponent"], 0)
        # One year has passed, so the first step of the tree is year 2.
        terms = bond(maturity=4.0, coupons=[(2.5, 5.0)], call=(90.0, 2.0))
        self.assertAlmostEqual(tree(terms, elapsed=1.0)["value"], 90, places=9)

    def test_put_dates(self):
        # From year 2 the holder can sell at 120, two years of credit spread away.
        result = tree(bond(put=(120.0, 2.0)), spread=0.1)
        self.assertAlmostEqual(result["value"], 120 * math.exp(-0.2), places=9)
        self.assertEqual(result["equityComponent"], 0)

    def test_conversion(self):
        called = tree(bond(ratio=1.0, call=(105.0, 0.0)), spot=200.0)
        self.assertEqual((called["value"], called["debtComponent"]), (200, 0))
        # High dividends make waiting expensive, so the holder converts now.
        early = tree(bond(ratio=1.0), spot=1000.0, dividend=0.3, vol=0.5)
        self.assertEqual(early["value"], 1000)

    def test_two_steps_by_hand(self):
        # The shares cost 102 and move to 125% or 80% each year. At the end they cost
        # 159.375, 102 or 65.28: the holder converts twice and else takes 100.
        # Interest is 5%, the credit spread 10% and the dividend 2%.
        p = (math.exp(0.03) - 0.8) / 0.45
        shares, debt = math.exp(-0.05), math.exp(-0.15)
        top = 102 * 1.25  # converting pays more than waiting, because of the dividend
        low_shares, low_debt = shares * p * 102, debt * (1 - p) * 100
        equity = shares * (p * top + (1 - p) * low_shares)
        bonds = debt * (1 - p) * low_debt
        self.assertGreater(equity + bonds, 102)  # waiting is better at the start

        terms = bond(maturity=2.0, ratio=1.0)
        result = tree(terms, 102.0, 0.05, 0.1, 0.02, vol=math.log(1.25), steps=2)
        self.assertAlmostEqual(result["equityComponent"], equity, places=9)
        self.assertAlmostEqual(result["debtComponent"], bonds, places=9)
        low = low_shares + low_debt
        self.assertAlmostEqual(result["treeDelta"], (top - low) / (127.5 - 81.6), places=9)

    def test_probability_and_dates(self):
        self.refused("TREE_PROBABILITY", lambda: tree(bond(), rate=0.5, vol=0.01))
        self.refused("ELAPSED_BEYOND_MATURITY", lambda: tree(bond(), elapsed=3.0))
        for side in ("call", "put"):
            c = plain()
            c["bond"][side] = {"price": "105", "fromYears": "5.5"}
            self.refused("VALUE_RANGE", convertible_arb, c)

    def test_two_trees_are_averaged(self):
        c = plain(ratio="1")
        terms = bond(maturity=5.0, ratio=1.0, coupons=[(float(t), 5.0) for t in range(1, 6)])
        both = [tree(terms, 80.0, 0.03, 0.02, steps=n)["value"] for n in (10, 11)]
        self.assertAlmostEqual(convertible_arb(c)["value"], sum(both) / 2, places=12)

    def test_checks_can_fail(self):
        c = plain(ratio="1")
        c["tolerances"].update(deltaRelative="0.000000001", gammaRelative="0.000000001")
        checks = convertible_arb(c)["checks"]
        self.assertFalse(checks["deltaConsistent"])
        self.assertFalse(checks["gammaConsistent"])

    def test_the_slope_limits_can_fail(self):
        # Shares are discounted without the credit spread and cash with it. With a wide
        # spread, turning cash into shares can add more than the shares are worth.
        c = plain(ratio="1")
        c["market"]["creditSpread"] = "0.1"
        checks = convertible_arb(c)["checks"]
        self.assertGreater(checks["maxSlope"], 1.02)
        self.assertGreater(checks["minSlope"], 0)
        self.assertFalse(checks["continuity"])
        # A call turns shares into cash, so the value can fall when the shares rise.
        c = plain(ratio="2")
        c["market"].update(spot="10", creditSpread="0.1")
        c["model"]["steps"] = 3
        c["bond"]["call"] = {"price": "90", "fromYears": "2"}
        checks = convertible_arb(c)["checks"]
        self.assertLess(checks["maxSlope"], 2)
        self.assertLess(checks["minSlope"], -0.02)
        self.assertFalse(checks["continuity"])

    def test_a_year_with_a_coupon(self):
        c = plain()
        c["scenarios"] = [
            {"id": "year", "stockMove": "0", "spreadShiftBps": "0", "elapsedYears": "1"}
        ]
        # At 5% a year, the bond grows by 5% (continuous), coupon included.
        now = sum(5 * math.exp(-0.05 * t) for t in range(1, 6)) + 100 * math.exp(-0.25)
        row = convertible_arb(c)["scenarios"][0]
        expected = now * (math.exp(0.05) - 1)
        self.assertAlmostEqual(row["hedgedPnlBeforeCosts"], expected, places=9)
        self.assertAlmostEqual(row["decomposition"]["timeAndCoupon"], expected, places=9)

    def test_hedge_and_ratio(self):
        result = convertible_arb(plain(ratio="2"))
        delta = result["checks"]["treeDelta"]
        self.assertAlmostEqual(result["hedgeRatioShares"], delta / 2, places=12)
        row = result["scenarios"][0]  # the shares fall from 80 to 64
        expected = row["convertibleValue"] - result["value"] + delta * 16
        self.assertAlmostEqual(row["hedgedPnlBeforeCosts"], expected, places=9)


if __name__ == "__main__":
    unittest.main()
