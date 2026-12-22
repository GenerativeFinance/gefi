"""GF-M63 (#175): date/tenor boundaries, same-expiry refusal, implied volatility and forward-variance observations.

What this pins, against `calendar-spread-1.0.1` and `futures-calendar-marks-1.0.0` as they are on main:

- Same-expiry refusal. Equal near/far expiry is refused with `EXPIRY_ORDER` on all three paths (futures calendar,
  option calendar, futures calendar marks), before any pricing. The existing suite tested only "near after far".
- Date and tenor. ACT/365F year fractions are exact `days/365` (leap days counted as days, so 366 days is 366/365);
  a one-day tenor is accepted and an expiry on the valuation date is refused; only `YYYY-MM-DD` dates are accepted
  (timestamps, unpadded or compact dates are `INVALID_DATE`).
- Implied volatility. The option path takes a supplied volatility per expiry; it does not invert one. This file
  re-prices each leg with an independent Black76 (math.erf, not the producer's pricer) and inverts the implied
  volatility of the producer's own model value by bisection: the round trip returns the supplied volatility.
- Forward variance. Total implied variance must not decrease with expiry (sigma_far^2 T_far >= sigma_near^2 T_near)
  for a calendar to be free of static arbitrage. The producer does not check this: a decreasing-variance input is
  accepted and priced, and the far option is then worth less than the near one. This is pinned as an OBSERVATION of
  current behaviour, not endorsed; refusing or flagging it would be a successor version and is the GF-M63 owner's
  decision.
"""
from copy import deepcopy
from fractions import Fraction
import math
import unittest

from gefi_quant.calendar_spread import calendar_spread
from gefi_quant.cash import NumericalError
from gefi_quant.futures_calendar_marks import COSTS, futures_calendar_marks


def futures():
    leg = lambda i, e, s, d, p, q: {"contractId": i, "expiryDate": e, "deliveryStart": s, "deliveryEnd": d, "multiplier": "1000",
                                    "quantity": q, "price": p, "priceBasis": "tradable_contract_price", "sourceId": "settle-" + i}
    return {"currency": "USD", "minorDigits": 2, "contractType": "futures", "underlyingId": "crude", "valuationDate": "2027-01-01",
            "rollDaysBeforeDelivery": 5,
            "near": leg("CLH7", "2027-03-15", "2027-03-15", "2027-03-31", "70", -1),
            "far": leg("CLK7", "2027-05-27", "2027-05-27", "2027-06-10", "71", 1),
            "carry": {"spotPrice": "69", "financingRate": "0.05", "storageCostRate": "0.02", "convenienceYield": "0.01",
                      "seasonalAdjustments": {"near": "0", "far": "0"}, "sourceId": "carry-assumptions-v1"},
            "scenarios": [], "requestedAssurance": "none"}


def options(near_vol="0.2", far_vol="0.2"):
    leg = lambda i, e, p, q, v: {"contractId": i, "expiryDate": e, "multiplier": "100", "quantity": q, "price": p,
                                 "priceBasis": "tradable_contract_price", "sourceId": "quote-" + i, "optionType": "call",
                                 "strike": "100", "forward": "100", "discountFactor": "1", "volatility": v}
    return {"currency": "USD", "minorDigits": 2, "contractType": "option", "underlyingId": "idx", "valuationDate": "2027-01-01",
            "rollDaysBeforeDelivery": 0, "near": leg("C100-Mar", "2027-03-15", "3.5", -1, near_vol),
            "far": leg("C100-May", "2027-05-27", "5", 1, far_vol), "carry": None, "scenarios": [], "requestedAssurance": "none"}


def marks():
    c = {"currency": "USD", "minorDigits": 2, "underlyingId": "synthetic-oil", "underlyingUnit": "bbl",
         "entryDate": "2026-12-07", "exitDate": "2026-12-09", "maxAbsUnderlyingUnits": "10000",
         "costs": dict(zip(COSTS, ["40", "40", "8", "0", "0", "0"])), "requestedAssurance": "none"}
    shared = {"underlyingId": c["underlyingId"], "underlyingUnit": c["underlyingUnit"], "currency": "USD", "multiplier": "1000",
              "priceBasis": "tradable_contract_price"}
    c["near"] = {**shared, "contractId": "near", "sourceId": "synthetic-near", "quantity": -1, "entryPrice": "70", "exitPrice": "70.50",
                 "expiryDate": "2026-12-31", "deliveryStart": "2027-01-01", "deliveryEnd": "2027-01-31", "exitBeforeDate": "2026-12-20"}
    c["far"] = {**shared, "contractId": "far", "sourceId": "synthetic-far", "quantity": 1, "entryPrice": "71", "exitPrice": "72.30",
                "expiryDate": "2027-01-31", "deliveryStart": "2027-02-01", "deliveryEnd": "2027-02-28", "exitBeforeDate": "2027-01-20"}
    return c


def refusal(function, config):
    try:
        function(config)
    except NumericalError as error:
        return error.code
    raise AssertionError("accepted")


def black76(forward, strike, discount, years, vol, kind):
    """Independent Black76 from math.erf (the producer prices with its own quote_iv helper)."""
    n = lambda x: 0.5 * (1 + math.erf(x / math.sqrt(2)))
    s = vol * math.sqrt(years)
    d1 = (math.log(forward / strike) + s * s / 2) / s
    d2 = d1 - s
    call = discount * (forward * n(d1) - strike * n(d2))
    return call if kind == "call" else call - discount * (forward - strike)


def implied_vol(price, forward, strike, discount, years, kind):
    lo, hi = 1e-6, 5.0
    for _ in range(200):
        mid = (lo + hi) / 2
        if black76(forward, strike, discount, years, mid, kind) < price:
            lo = mid
        else:
            hi = mid
    return (lo + hi) / 2


class SameExpiryRefusalTests(unittest.TestCase):
    def test_equal_expiry_is_refused_on_every_calendar_path(self):
        c = futures()
        c["far"].update(expiryDate="2027-03-15", deliveryStart="2027-04-01", deliveryEnd="2027-04-30")
        self.assertEqual(refusal(calendar_spread, c), "EXPIRY_ORDER")
        c = options()
        c["far"]["expiryDate"] = c["near"]["expiryDate"]
        self.assertEqual(refusal(calendar_spread, c), "EXPIRY_ORDER")
        c = marks()
        c["far"].update(expiryDate="2026-12-31", exitBeforeDate="2026-12-20")
        self.assertEqual(refusal(futures_calendar_marks, c), "EXPIRY_ORDER")

    def test_equal_expiry_is_refused_before_the_duplicate_contract_check(self):
        # Same contract on both legs with the same expiry: the order rule answers first on the pricing path, the
        # duplicate rule first on the marks path. Both refuse; neither prices.
        c = options()
        c["far"] = deepcopy(c["near"]); c["far"]["quantity"] = 1
        self.assertEqual(refusal(calendar_spread, c), "EXPIRY_ORDER")
        c = marks()
        c["far"] = {**deepcopy(c["near"]), "quantity": 1}
        self.assertEqual(refusal(futures_calendar_marks, c), "DUPLICATE_CONTRACT")

    def test_one_day_apart_is_accepted_with_an_exact_one_day_tenor(self):
        c = futures()
        c["near"].update(expiryDate="2027-03-15", deliveryStart="2027-03-15", deliveryEnd="2027-03-15")
        c["far"].update(expiryDate="2027-03-16", deliveryStart="2027-03-16", deliveryEnd="2027-03-31")
        out = calendar_spread(c)
        # tau = 1/365: implied carry ln(71/70) * 365, exact to float precision.
        self.assertAlmostEqual(out["carry"]["impliedCarryRateBetweenExpiries"], math.log(71 / 70) * 365, places=9)


class DateAndTenorTests(unittest.TestCase):
    def test_expiry_on_the_valuation_date_is_refused_and_one_day_later_accepted(self):
        c = options()
        c["near"]["expiryDate"] = c["valuationDate"]
        self.assertEqual(refusal(calendar_spread, c), "EXPIRY_NOT_AFTER_VALUATION")
        c = options()
        c["near"]["expiryDate"] = "2027-01-02"
        out = calendar_spread(c)
        self.assertAlmostEqual(out["modelLegValuesPerUnit"]["near"], black76(100, 100, 1, 1 / 365, 0.2, "call"), places=10)

    def test_act_365f_counts_a_leap_day_as_a_day(self):
        # 2028-01-01 to 2028-12-31 is 365 days; to 2029-01-01 is 366 days = 366/365 years, not 1.
        c = options()
        c.update(valuationDate="2028-01-01")
        c["near"]["expiryDate"] = "2028-12-31"; c["far"]["expiryDate"] = "2029-01-01"
        out = calendar_spread(c)
        self.assertAlmostEqual(out["modelLegValuesPerUnit"]["near"], black76(100, 100, 1, 365 / 365, 0.2, "call"), places=10)
        self.assertAlmostEqual(out["modelLegValuesPerUnit"]["far"], black76(100, 100, 1, 366 / 365, 0.2, "call"), places=10)
        self.assertEqual(Fraction(366, 365), Fraction((__import__("datetime").date(2029, 1, 1) - __import__("datetime").date(2028, 1, 1)).days, 365))

    def test_only_iso_calendar_dates_are_accepted(self):
        for value in ("2027-03-15T00:00:00Z", "2027-3-15", "20270315", " 2027-03-15", "2027-02-30"):
            with self.subTest(value=value):
                c = options(); c["near"]["expiryDate"] = value
                self.assertEqual(refusal(calendar_spread, c), "INVALID_DATE")


class ImpliedVolatilityTests(unittest.TestCase):
    def test_independent_black76_and_implied_volatility_round_trip_each_leg(self):
        for near_vol, far_vol, strike, kind in (("0.2", "0.25", "100", "call"), ("0.35", "0.3", "90", "put"),
                                                 ("0.05", "0.6", "110", "call")):
            with self.subTest(near_vol=near_vol, far_vol=far_vol, strike=strike, kind=kind):
                c = options(near_vol, far_vol)
                for leg in ("near", "far"):
                    c[leg].update(strike=strike, optionType=kind)
                out = calendar_spread(c)
                for leg, years, vol in (("near", 73 / 365, float(near_vol)), ("far", 146 / 365, float(far_vol))):
                    model = out["modelLegValuesPerUnit"][leg]
                    self.assertAlmostEqual(model, black76(100, float(strike), 1, years, vol, kind), places=9)
                    self.assertAlmostEqual(implied_vol(model, 100, float(strike), 1, years, kind), vol, places=7)

    def test_observed_minus_model_uses_the_tradable_prices(self):
        c = options()
        out = calendar_spread(c)
        expected = 100 * 5 - 100 * 3.5 - out["modelPositionValue"]
        self.assertAlmostEqual(out["observedMinusModelPositionValue"], expected, places=9)


class ForwardVarianceObservationTests(unittest.TestCase):
    def test_decreasing_total_variance_is_accepted_and_not_flagged(self):
        # sigma_near^2 T_near = 0.16 * 0.2 = 0.032 > sigma_far^2 T_far = 0.04 * 0.4 = 0.016: negative forward variance.
        c = options("0.4", "0.2")
        out = calendar_spread(c)
        near, far = out["modelLegValuesPerUnit"]["near"], out["modelLegValuesPerUnit"]["far"]
        self.assertLess(far, near)  # the longer-dated option is priced below the shorter one: a static-arbitrage input
        self.assertEqual(out["computationStatus"], "computed_provisional")
        text = repr(out).lower()
        for word in ("forward variance", "forwardvariance", "arbitrage", "variance_order"):
            self.assertNotIn(word, text)

    def test_equal_total_variance_is_the_boundary(self):
        # sigma_far = sigma_near * sqrt(T_near/T_far): forward variance exactly 0; far ATM value equals near ATM value.
        vol_far = f"{0.3 * math.sqrt(73 / 146):.12f}"
        c = options("0.3", vol_far)
        out = calendar_spread(c)
        self.assertAlmostEqual(out["modelLegValuesPerUnit"]["far"], out["modelLegValuesPerUnit"]["near"], places=8)


class SettlementAndPriceFaultTests(unittest.TestCase):
    def test_zero_or_negative_prices_and_untradable_bases_are_refused(self):
        cases = [(futures, "near", {"price": "0"}, "LEG_DOMAIN"), (futures, "far", {"price": "-1"}, "LEG_DOMAIN"),
                 (options, "near", {"price": "-0.01"}, "LEG_DOMAIN"),
                 (options, "far", {"priceBasis": "mid_estimate"}, "CONTINUOUS_SERIES_NOT_TRADABLE"),
                 (options, "near", {"volatility": "0"}, "OPTION_DOMAIN"), (options, "near", {"discountFactor": "1.01"}, "OPTION_DOMAIN")]
        for make, leg, change, code in cases:
            with self.subTest(leg=leg, change=change):
                c = make(); c[leg].update(change)
                self.assertEqual(refusal(calendar_spread, c), code)

    def test_a_zero_option_price_is_accepted_as_a_tradable_mark(self):
        # Observation: options (unlike futures) accept a zero tradable price; the model value is still reported.
        c = options(); c["near"]["price"] = "0"
        out = calendar_spread(c)
        self.assertEqual(out["spreadPerUnit"]["exact"], {"numerator": "5", "denominator": "1"})


if __name__ == "__main__":
    unittest.main()
