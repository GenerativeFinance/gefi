"""Boundaries and refusals of the bond spread and option quote models (#1236).

Expected values follow from the inputs and are explained in the comments.
"""

import unittest
from datetime import date

from gefi_quant.cash import NumericalError
from gefi_quant.fixed_income_arb import _bond, bond_state, dirty_price, fixed_income_arb
from gefi_quant.quote_iv import _price_vega, black_forward_price, quote_iv
from quote_iv_reference_inputs import base
from test_fixed_income_arb import config, mark


class Limits(unittest.TestCase):
    def refused(self, code, run, *inputs):
        with self.assertRaises(NumericalError) as caught:
            run(*inputs)
        self.assertEqual(caught.exception.code, code)


class BondSpreadLimits(Limits):
    def bond(self, **changes):
        terms = {"id": "x", "couponRate": "0.06", "frequency": 2}
        terms.update(maturity="2031-08-31", dayCount="30/360")
        return _bond({**terms, **changes}, "bond")

    def path(self, *marks, **entry):
        c = config()
        c["entry"].update(entry)
        c["paths"] = [{"id": "path", "marks": list(marks)}]
        return c

    def test_coupons_at_the_end_of_a_month(self):
        state = bond_state(self.bond(), date(2026, 10, 1))
        self.assertEqual(state["previousCoupon"], date(2026, 8, 31))
        self.assertEqual(state["futureCoupons"][:2], [date(2027, 2, 28), date(2027, 8, 31)])

    def test_annual_coupons(self):
        yearly = self.bond(frequency=1)
        settle = date(2026, 8, 31)
        self.assertEqual(bond_state(yearly, settle)["couponPer100"], 6)
        # A bond costs 100 on a coupon date when its yield equals its coupon.
        self.assertAlmostEqual(dirty_price(yearly, settle, 0.06), 100, places=10)

    def test_refusals(self):
        self.refused("COUPON_RANGE", lambda: self.bond(couponRate="0.26"))
        for settlement in ("2035-11-15", "2035-12-01"):  # the short bond ends first
            self.refused(
                "SETTLEMENT_AFTER_MATURITY", fixed_income_arb, {**config(), "settlement": settlement}
            )
        c = config()
        c["long"]["maturity"] = c["settlement"]
        self.refused("SETTLEMENT_AFTER_MATURITY", fixed_income_arb, c)
        self.refused("HAIRCUT_RANGE", fixed_income_arb, self.path(mark("2026-06-01"), shortHaircut="1"))
        self.refused("HAIRCUT_RANGE", fixed_income_arb, self.path(mark("2026-06-01", ha="1")))

    def test_a_bond_that_no_longer_reacts_to_its_yield(self):
        # In a 30/360 year, 30 July and 31 July are the same day, so nothing is
        # left to discount.
        c = config()
        c["long"]["maturity"] = "2026-07-31"
        c["settlement"] = "2026-07-30"
        self.refused("NONPOSITIVE_DV01", fixed_income_arb, c)

    def test_mark_dates(self):
        for dates in (
            ["2026-03-02"],  # the settlement date
            ["2026-06-01", "2026-06-01"],
            ["2035-11-15"],  # the short bond matures
            ["2035-12-01"],
        ):
            with self.subTest(dates):
                c = self.path(*map(mark, dates))
                self.refused("MARK_DATES", fixed_income_arb, c)

    def test_a_coupon_on_the_mark_date(self):
        flows = fixed_income_arb(self.path(mark("2026-05-15")))["paths"][0]["cashFlows"]
        self.assertEqual([(f["date"], f["leg"]) for f in flows], [("2026-05-15", "short")])

    def test_the_hedge_is_the_nearest_lot(self):
        for millions in range(10, 20):
            c = config()
            c["entry"]["longFace"] = f"{millions}000000"
            leg = fixed_income_arb(c)["legs"]["short"]
            with self.subTest(millions):
                self.assertLessEqual(abs(leg["face"] - leg["exactHedgeFace"]), 50000)

    def test_lending_rate_and_margin(self):
        c = self.path(
            mark("2026-04-01", repo="0", rrepo="0.09"),
            mark("2026-06-01", hb="0.5"),
            repoRate="0",
        )
        result = fixed_income_arb(c)
        short, last = result["legs"]["short"], result["paths"][0]["marks"][-1]
        # 30 days at 3.8%, then 61 days at 9%, on the cash from the short bond.
        cash = short["face"] * short["dirtyPrice"] / 100
        expected = cash * (0.038 * 30 + 0.09 * 61) / 360
        self.assertAlmostEqual(last["financingToDate"], expected, places=6)
        margin = 1e7 * last["dirtyLong"] * 0.02 + short["face"] * last["dirtyShort"] * 0.5
        self.assertAlmostEqual(last["marginDemand"], margin / 100, places=6)

    def test_reaching_the_target(self):
        c = self.path(mark("2026-06-01", "0.045", "0.045"), targetSpreadBps="0")
        self.assertEqual(fixed_income_arb(c)["paths"][0]["convergence"], "converged")

    def test_the_entry_cost_is_a_drawdown(self):
        c = self.path(mark("2026-06-01", "0.041", "0.045"))
        c["costs"]["exitBpsOfPrice"] = "0"
        result = fixed_income_arb(c)
        self.assertGreater(result["paths"][0]["netOutcome"], 0)
        self.assertEqual(result["paths"][0]["maxDrawdown"], result["entryCost"])


class OptionQuoteLimits(Limits):
    def row(self, solver=None, **quote):
        c = base()
        c["quotes"][0].update(quote)
        c["solver"].update(solver or {})
        return quote_iv(c)["quotes"][0]

    def test_price_and_search_ranges(self):
        for years, volatility in ((-1, 0.2), (1, -0.2)):
            self.refused(
                "PRICING_DOMAIN", black_forward_price, 100, 100, 1, years, volatility, "call"
            )
        for change in ({"maxVolatility": "0"}, {"maxVolatility": "6"}, {"minimumVega": "-1"}):
            c = base()
            c["solver"].update(change)
            self.refused("SOLVER_DOMAIN", quote_iv, c)

    def test_an_expired_option_has_no_sensitivity(self):
        self.assertEqual(_price_vega(100, 80, 1, 0, 0.2, "call"), (20, 0))

    def test_quotes_that_are_not_used(self):
        for change, code in (
            ({"optionType": "straddle"}, "OPTION_TYPE"),
            ({"expiryDate": "2000-01-01"}, "EXPIRY_BEFORE_VALUATION"),
            ({"bid": "-1"}, "QUOTE_DOMAIN"),
            # This call is worth at least 20, and the middle price is 19.5.
            (
                {"forward": "100", "strike": "80", "discountFactor": "1", "bid": "18", "ask": "21"},
                "MID_OUTSIDE_PRICE_BOUNDS",
            ),
        ):
            with self.subTest(code):
                self.assertEqual(self.row(**change)["code"], code)

    def test_a_put_is_worth_at_most_its_strike(self):
        put = {"optionType": "put", "forward": "100", "strike": "80", "discountFactor": "1"}
        self.assertEqual(self.row(**put, bid="81", ask="82")["code"], "BID_ABOVE_UPPER_BOUND")
        row = self.row(**put, bid="80", ask="80")
        self.assertEqual(row["status"], "no_finite_implied_volatility")

    def test_no_sensitivity_is_too_little(self):
        # At its lowest price, this call does not react to a small volatility.
        call = {"forward": "100", "strike": "80", "discountFactor": "1", "bid": "20", "ask": "20"}
        row = self.row({"minimumVega": "0"}, **call)
        self.assertEqual(row["status"], "zero_volatility_boundary")
        self.assertEqual(row["vegaPerAnnualizedVolatility"], 0)
        self.assertFalse(row["acceptedForCalibration"])

    def pair(self, call_price, **put):
        """A call, and a put at 8. Parity is 0, because forward and strike are 100."""
        c = base()
        c["solver"]["parityTolerance"] = "0.0001"
        call = c["quotes"][0]
        call.update(forward="100", strike="100", discountFactor="1", bid=call_price, ask=call_price)
        other = {"id": "put", "optionType": "put", "bid": "8", "ask": "8"}
        c["quotes"].append({**call, **other, **put})
        return quote_iv(c)["parityChecks"]

    def test_put_call_parity(self):
        for price, matched in (("8.0001", True), ("7.9999", True), ("8.00011", False), ("7.99989", False)):
            with self.subTest(price):
                self.assertEqual(self.pair(price)[0]["matched"], matched)
        # The two quotes disagree about the forward, so parity is not checked.
        self.assertEqual(self.pair("8", forward="101"), [])


if __name__ == "__main__":
    unittest.main()
