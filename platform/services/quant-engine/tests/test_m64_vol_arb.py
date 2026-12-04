"""GF-M64 invariants: synthetic known-parameter prices, payoff limits, Greeks vs finite differences."""
from copy import deepcopy
import math
import unittest

from gefi_quant.cash import NumericalError
from gefi_quant.quote_iv import black_forward_price
from gefi_quant.vol_arb import greeks, vol_arb
from reference_study import execute

ATM_1Y_20 = 7.965567455406  # mpmath reference retained in quote_iv_reference_inputs.py


def black(f, k, d, t, v, kind):
    """Independent textbook Black76 for fixtures (erf form, no shared code)."""
    s = v * math.sqrt(t); d1 = math.log(f / k) / s + s / 2; d2 = d1 - s
    n = lambda x: 0.5 * (1 + math.erf(x / math.sqrt(2)))
    call = d * (f * n(d1) - k * n(d2))
    return call if kind == "call" else call - d * (f - k)


def quote(i, k, kind="call", vol=0.2, half=0.05, expiry="2026-01-01", years="1"):
    p = black(100, k, 1, float(years), vol, kind)
    return {"id": i, "sourceId": "synthetic-known-vol", "contractType": "european_forward_option", "expiryDate": expiry, "yearFraction": years,
            "strike": str(k), "optionType": kind, "forward": "100", "discountFactor": "1", "bid": f"{p - half:.12f}", "ask": f"{p + half:.12f}"}


def base():
    return {"currency": "USD", "minorDigits": 2, "underlyingId": "synthetic-forward-A", "valuationDate": "2025-01-01",
            "pricingConvention": "european_black76_forward", "volatilityUnit": "annualized_decimal", "dayCount": "ACT/365F",
            "solver": {"maxVolatility": "5", "priceTolerance": "0.0000000001", "volatilityTolerance": "0.0000000001",
                       "minimumVega": "0.000000001", "maxIterations": 128, "parityTolerance": "0.0000000001"},
            "quotes": [quote("c90", 90), quote("c100", 100), quote("c110", 110)],
            "surface": {"model": "black76_per_expiry_volatility", "calibrationId": "cal-1", "sourceId": "fit-2025-01-01",
                        "calibrationQuoteIds": ["c90", "c110"], "fittingObjective": "implied_volatility_least_squares",
                        "expiries": [{"expiryDate": "2026-01-01", "volatility": "0.2"}]},
            "costs": {"transactionCostPerUnit": "0.01", "financingRateAnnual": "0"},
            "hedgeScenarios": [{"id": "up1", "forwardShift": "0.01", "volShift": "0"}], "requestedAssurance": "none"}


def cases():
    rows = []

    def add(key, supplied, reference, *checks):
        rows.append({"id": key, "input": supplied, "reference": reference, "checks": list(checks)})
    tol = lambda p, v, t=1e-9: {"path": p, "expected": v, "absoluteTolerance": t}
    eq = lambda p, v: {"path": p, "expected": v}
    add("known-parameters-zero-residual", base(), "Quotes generated at vol 0.2 with symmetric 0.05 half spread; surface 0.2 => residual ~0 (12-decimal rounding), ATM model = 7.965567455406.",
        tol("quotes.1.modelPrice", ATM_1Y_20, 1e-11), tol("quotes.1.priceResidualMidMinusModel", 0.0, 1e-11),
        tol("quotes.1.volPointResidual", 0.0, 1e-7), eq("quotes.1.role", "holdout"), eq("quotes.0.role", "calibration"),
        eq("quotes.1.classification", "model_inside_bid_ask"), eq("fit.holdoutCount", 1), eq("fit.calibrationCount", 2))
    c = base(); c["quotes"][1] = quote("c100", 100, vol=0.25, half=0.05)
    add("rich-holdout-quote", c, "Holdout quote priced at vol 0.25: model 7.9656 < bid; edge = bid - model; vol residual +5 points.",
        eq("quotes.1.classification", "quote_rich_model_below_bid"),
        tol("quotes.1.grossEdgePerUnit", black(100, 100, 1, 1, .25, "call") - 0.05 - ATM_1Y_20, 1e-9),
        tol("quotes.1.netEdgePerUnit", black(100, 100, 1, 1, .25, "call") - 0.05 - ATM_1Y_20 - 0.01, 1e-9),
        tol("quotes.1.volPointResidual", 5.0, 1e-6))
    c = deepcopy(c); c["costs"]["transactionCostPerUnit"] = "5"
    add("edge-not-surviving-costs", c, "Cost 5 exceeds the ~1.94 gross edge.", eq("quotes.1.classification", "quote_rich_model_below_bid_not_surviving_costs"),
        tol("quotes.1.netEdgePerUnit", black(100, 100, 1, 1, .25, "call") - 0.05 - ATM_1Y_20 - 5, 1e-9))
    c = base(); c["quotes"][1] = quote("c100", 100, half=0.0); c["quotes"][1]["bid"] = c["quotes"][1]["ask"] = "4"
    add("strike-monotonicity-violation", c, "C(110) at vol 0.2 is ~4.26 > C(100)=4: call prices must not increase with strike.",
        eq("arbitrageDiagnostics", [{"type": "strike_monotonicity", "expiryDate": "2026-01-01", "optionType": "call", "quoteIds": ["c100", "c110"]}]))
    c = base(); c["quotes"][1] = quote("c100", 100, half=0.0); c["quotes"][1]["bid"] = c["quotes"][1]["ask"] = "13"
    add("butterfly-convexity-violation", c, "C(100)=13 exceeds (C90+C110)/2 ~ (13.59+3.61)/2 = 8.6.",
        eq("arbitrageDiagnostics.0.type", "butterfly_convexity"))
    c = base(); c["quotes"].append(quote("c100-2y", 100, expiry="2027-01-01", years="2"))
    c["surface"]["expiries"].append({"expiryDate": "2027-01-01", "volatility": "0.1"})
    add("inconsistent-calendar-surface", c, "Total variance 0.04*1 > 0.01*2 across expiries.",
        eq("arbitrageDiagnostics.0.type", "calendar_total_variance_decreasing"))
    c = base(); c["surface"]["calibrationQuoteIds"] = ["missing"]
    add("calibration-id-must-exist", c, "Calibration ids must refer to supplied quotes.", eq("errorCode", "CALIBRATION_ID_NOT_QUOTED"))
    return rows


class VolArbTests(unittest.TestCase):
    def test_reference_cases(self):
        self.assertEqual(len(execute({"module": "vol_arb", "entry": "vol_arb", "cases": cases()})), 7)

    def test_payoff_limits(self):
        for k in (50, 90, 100, 110, 200):
            for t in (0.01, 1, 5):
                for v in (0.01, 0.2, 1.0):
                    call, put = (black_forward_price(100, k, 0.95, t, v, kind) for kind in ("call", "put"))
                    self.assertGreaterEqual(call, 0.95 * max(100 - k, 0) - 1e-12); self.assertLessEqual(call, 0.95 * 100 + 1e-12)
                    self.assertGreaterEqual(put, 0.95 * max(k - 100, 0) - 1e-12); self.assertLessEqual(put, 0.95 * k + 1e-12)
                    self.assertAlmostEqual(call - put, 0.95 * (100 - k), places=9)

    def test_greeks_match_finite_differences(self):
        for k, kind, t, v in [(100, "call", 1, .2), (90, "put", .5, .3), (120, "call", 2, .15)]:
            g = greeks(100, k, .97, t, v, kind); h = 1e-4
            p = lambda f=100, vol=v, tt=t: black_forward_price(f, k, .97, tt, vol, kind)
            self.assertAlmostEqual(g["deltaForward"], (p(100 + h) - p(100 - h)) / (2 * h), places=7)
            self.assertAlmostEqual(g["gammaForward"], (p(100 + 1e-3) - 2 * p() + p(100 - 1e-3)) / 1e-6, places=4)
            self.assertAlmostEqual(g["vegaPerUnitVol"], (p(vol=v + h) - p(vol=v - h)) / (2 * h), places=4)
            self.assertAlmostEqual(g["thetaPerYearFixedDiscount"], -(p(tt=t + h) - p(tt=t - h)) / (2 * h), places=5)

    def test_unit_conversion_and_hedge(self):
        c = base(); c["quotes"][1] = quote("c100", 100, vol=0.21)
        r = vol_arb(c)["quotes"][1]
        self.assertAlmostEqual(r["volPointResidual"], 1.0, places=6)  # 0.01 annualized vol = 1 vol point
        h = r["hedgeScenarios"][0]
        self.assertLess(abs(h["hedgedPnL"]), abs(h["optionPnL"]) / 10)  # delta hedge removes first-order forward P&L

    def test_parity_failure_excluded_and_proof_blocked(self):
        c = base(); put = quote("p100", 100, "put"); put["bid"] = put["ask"] = "20"; c["quotes"].append(put)
        r = vol_arb(c)
        self.assertEqual([q["classification"] for q in r["quotes"] if q["id"] in ("c100", "p100")], ["excluded", "excluded"])
        c = base(); c["requestedAssurance"] = "proof_required"
        self.assertEqual(vol_arb(c)["code"], "UNSUPPORTED_CAPABILITY")
        c = base(); c["surface"]["model"] = "heston"
        with self.assertRaises(NumericalError):
            vol_arb(c)


if __name__ == "__main__":
    unittest.main()
