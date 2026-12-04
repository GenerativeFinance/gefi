"""GF-M63 invariants: expiry ordering, unit alignment, dates and type-specific formulas."""
from copy import deepcopy
import math
import unittest

from gefi_quant.calendar_spread import calendar_spread
from gefi_quant.cash import NumericalError
from reference_study import execute


def futures():
    leg = lambda i, e, s, d, p, q: {"contractId": i, "expiryDate": e, "deliveryStart": s, "deliveryEnd": d, "multiplier": "1000",
                                    "quantity": q, "price": p, "priceBasis": "tradable_contract_price", "sourceId": "settle-" + i}
    return {"currency": "USD", "minorDigits": 2, "contractType": "futures", "underlyingId": "crude", "valuationDate": "2027-01-01",
            "rollDaysBeforeDelivery": 5,
            "near": leg("CLH7", "2027-03-15", "2027-03-15", "2027-03-31", "70", -1),
            "far": leg("CLK7", "2027-05-27", "2027-05-27", "2027-06-10", "71", 1),
            "carry": {"spotPrice": "69", "financingRate": "0.05", "storageCostRate": "0.02", "convenienceYield": "0.01",
                      "seasonalAdjustments": {"near": "0", "far": "0"}, "sourceId": "carry-assumptions-v1"},
            "scenarios": [{"id": "steepen", "nearPriceChange": "1", "farPriceChange": "3"}], "requestedAssurance": "none"}


def options():
    leg = lambda i, e, p, q: {"contractId": i, "expiryDate": e, "multiplier": "100", "quantity": q, "price": p,
                              "priceBasis": "tradable_contract_price", "sourceId": "quote-" + i, "optionType": "call",
                              "strike": "100", "forward": "100", "discountFactor": "1", "volatility": "0.2"}
    return {"currency": "USD", "minorDigits": 2, "contractType": "option", "underlyingId": "idx", "valuationDate": "2027-01-01",
            "rollDaysBeforeDelivery": 0, "near": leg("C100-Mar", "2027-03-15", "3.5", -1), "far": leg("C100-May", "2027-05-27", "5", 1),
            "carry": None, "scenarios": [{"id": "flat", "forwardShift": "0", "volShift": "0", "daysForward": 0}], "requestedAssurance": "none"}


def atm(vol, years):
    # Independent ATM Black76 with unit discount: F*(2N(sigma*sqrt(T)/2)-1) = F*erf(sigma*sqrt(T)/(2*sqrt(2))).
    return 100 * math.erf(vol * math.sqrt(years) / (2 * math.sqrt(2)))


def cases():
    rows = []

    def add(key, supplied, reference, *checks):
        rows.append({"id": key, "input": supplied, "reference": reference, "checks": checks})
    exact = lambda p, n, d=1: {"path": p, "expected": {"numerator": str(n), "denominator": str(d)}}
    tol = lambda p, v, t=1e-9: {"path": p, "expected": v, "absoluteTolerance": t}
    add("futures-carry", futures(), "73 and 146 days = 0.2y/0.4y. Spread 71-70=1; position -70000+71000=1000. Net carry 0.05+0.02-0.01=0.06; "
        "fair 69e^0.012, 69e^0.024; implied ln(71/70)/0.2; spot delta 1000(e^0.024-e^0.012); scenario -1000+3000=2000; roll 2027-03-10.",
        exact("spreadPerUnit.exact", 1), exact("positionValue.exact", 1000), exact("carry.netCarryRate.exact", 3, 50),
        tol("carry.fairSpreadPerUnit", 69 * (math.exp(0.024) - math.exp(0.012))),
        tol("carry.impliedCarryRateBetweenExpiries", math.log(71 / 70) / 0.2),
        tol("sensitivities.spotDeltaCurrencyPerSpotUnit", 1000 * (math.exp(0.024) - math.exp(0.012)), 1e-7),
        exact("scenarios.0.pnl.exact", 2000), {"path": "rollSchedule.rollDate", "expected": "2027-03-10"})
    c = futures(); c["near"].update(multiplier="500", quantity=-2); c["far"].update(multiplier="1000", quantity=1)
    add("contract-size-balanced", c, "-2*500 + 1*1000 = 0 units: accepted; position -2*500*70 + 1000*71 = 1000.", exact("positionValue.exact", 1000))
    c = futures(); c["near"]["multiplier"] = "500"
    add("contract-size-mismatch", c, "-500 + 1000 != 0 units.", {"path": "errorCode", "expected": "UNIT_MISMATCH"})
    c = futures(); c["near"], c["far"] = c["far"], c["near"]
    add("expiry-order", c, "Near after far.", {"path": "errorCode", "expected": "EXPIRY_ORDER"})
    c = futures(); c["far"]["deliveryStart"] = "2027-03-20"; c["far"]["expiryDate"] = "2027-03-20"
    add("delivery-overlap", c, "Far delivery begins inside near delivery window.", {"path": "errorCode", "expected": "DELIVERY_WINDOW_OVERLAP"})
    c = futures(); c["near"]["priceBasis"] = "back_adjusted_continuous"
    add("continuous-series-rejected", c, "Adjusted series are not tradable prices.", {"path": "errorCode", "expected": "CONTINUOUS_SERIES_NOT_TRADABLE"})
    c = futures(); c["carry"]["seasonalAdjustments"] = {"near": "1.5", "far": "-0.5"}
    add("seasonal-reversal", c, "Seasonal spread -0.5-1.5 = -2 changes fair spread by -2.",
        exact("carry.seasonalAdjustmentSpread.exact", -2), tol("carry.fairSpreadPerUnit", 69 * (math.exp(0.024) - math.exp(0.012)) - 2))
    add("option-calendar", options(), "ATM Black76 erf closed form at 0.2y and 0.4y with vol 0.2; position 100*(far-near).",
        tol("modelLegValuesPerUnit.near", atm(0.2, 0.2), 1e-10), tol("modelLegValuesPerUnit.far", atm(0.2, 0.4), 1e-10),
        tol("modelPositionValue", 100 * (atm(0.2, 0.4) - atm(0.2, 0.2)), 1e-8), exact("spreadPerUnit.exact", 3, 2))
    c = options(); c["far"]["strike"] = "105"
    add("option-strike-mismatch", c, "Diagonal spreads are a different model.", {"path": "errorCode", "expected": "CALENDAR_STRIKE_OR_TYPE_MISMATCH"})
    return rows


class CalendarSpreadTests(unittest.TestCase):
    def test_reference_cases(self):
        self.assertEqual(len(execute({"module": "calendar_spread", "entry": "calendar_spread", "cases": cases()})), 9)

    def test_option_calendar_greek_signs(self):
        s = calendar_spread(options())["sensitivities"]
        self.assertGreater(s["vegaPerVolPoint"], 0)  # long far vega exceeds short near vega
        self.assertGreater(s["thetaPerCalendarDay"], 0)  # short near decays faster at the money
        self.assertAlmostEqual(s["vegaPerVolPoint"], 100 * (atm(0.2001, 0.4) - atm(0.1999, 0.4) - atm(0.2001, 0.2) + atm(0.1999, 0.2)) / 0.0002 / 100, places=6)

    def test_option_scenario_past_near_expiry(self):
        c = options(); c["scenarios"] = [{"id": "after-near", "forwardShift": "0", "volShift": "0", "daysForward": 80}]
        r = calendar_spread(c)
        self.assertTrue(r["scenarios"][0]["nearExpired"])
        # Near ATM call expires worthless; far has 66 days left.
        self.assertAlmostEqual(r["scenarios"][0]["pnl"], 100 * atm(0.2, 66 / 365) - r["modelPositionValue"], places=8)

    def test_roll_window_passed_and_validation(self):
        c = futures(); c["valuationDate"] = "2027-03-12"
        self.assertEqual(calendar_spread(c)["rollSchedule"]["status"], "roll_window_passed")
        for mutate, code in [(lambda c: c["near"].update(deliveryStart="2027-03-14"), "DELIVERY_WINDOW"),
                             (lambda c: c.update(valuationDate="2027-03-15"), "EXPIRY_NOT_AFTER_VALUATION"),
                             (lambda c: c["near"].update(expiryDate="2027-02-30"), "INVALID_DATE"),
                             (lambda c: c.update(carry=None), "INPUT_FIELDS")]:
            c = deepcopy(futures()); mutate(c)
            with self.assertRaises(NumericalError) as ctx:
                calendar_spread(c)
            self.assertEqual(ctx.exception.code, code)

    def test_model_identity_is_not_overwritten_by_pricing_model(self):
        for config, pricing in ((futures(), "cost_of_carry_continuous"), (options(), "black76_per_expiry_volatility")):
            r = calendar_spread(config)
            self.assertEqual((r["model"], r["modelVersion"], r["pricingModel"]), ("GF-M63", "calendar-spread-1.0.1", pricing))

    def test_proof_required_blocked(self):
        c = futures(); c["requestedAssurance"] = "proof_required"
        self.assertEqual(calendar_spread(c)["code"], "UNSUPPORTED_CAPABILITY")


if __name__ == "__main__":
    unittest.main()
