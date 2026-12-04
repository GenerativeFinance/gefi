"""GF-M64 second slice: raw SVI fit, Lee bound, butterfly and calendar diagnostics, holdout."""
import math
import unittest

from gefi_quant.svi_fit import butterfly_g, inner_fit, svi_fit, svi_w
from reference_study import execute

TRUE = {"a": 0.02, "b": 0.15, "rho": -0.4, "m": 0.05, "sigma": 0.2}
STRIKES = [60, 70, 80, 90, 95, 100, 105, 110, 120, 130, 145]


def expiry(eid, t, params, holdout=(3, 7), bump=None, prior=None):
    quotes = []
    for i, k in enumerate(STRIKES):
        iv = math.sqrt(svi_w(params, math.log(k / 100)) / t) + (bump if bump and i == 5 else 0)
        quotes.append({"id": f"{eid}-k{k}", "strike": str(k), "impliedVol": f"{iv:.12f}", "weight": "1",
                       "role": "holdout" if i in holdout else "calibration"})
    return {"id": eid, "timeToExpiryYears": str(t), "forward": "100", "quotes": quotes, "priorFit": prior}


def base():
    return {"underlyingId": "SYN", "quoteArtifactSha256": None, "gridPoints": 101, "gridPadding": "0.25",
            "expiries": [expiry("e1", 0.5, TRUE)], "requestedAssurance": "none"}


def cases():
    rows = []

    def add(key, supplied, reference, *checks):
        rows.append({"id": key, "input": supplied, "reference": reference, "checks": list(checks)})
    tol = lambda p, v, t=1e-7: {"path": p, "expected": v, "absoluteTolerance": t}
    eq = lambda p, v: {"path": p, "expected": v}
    add("recover-known-svi", base(), "Quotes generated from a=0.02, b=0.15, rho=-0.4, m=0.05, sigma=0.2 at T=0.5; two holdout strikes.",
        tol("expiries.0.parameters.a", 0.02), tol("expiries.0.parameters.b", 0.15), tol("expiries.0.parameters.rho", -0.4),
        tol("expiries.0.parameters.m", 0.05), tol("expiries.0.parameters.sigma", 0.2), tol("expiries.0.holdoutRmseVolPoints", 0.0, 1e-6),
        eq("expiries.0.holdoutCount", 2), eq("expiries.0.butterfly.violationCount", 0), eq("arbitrageDiagnostics", "no_violation_on_grid"),
        tol("expiries.0.leeWingBound.value", 0.15 * 1.4), eq("experimentStatus", "not_run"))
    c = base(); c["expiries"][0] = expiry("e1", 0.5, TRUE, holdout=(5,), bump=0.02)
    add("rich-holdout-quote", c, "A 2 vol-point bump on the held-out ATM quote leaves the fit exact and shows -2 points residual there.",
        tol("expiries.0.quotes.5.residualVolPoints", -2.0, 1e-6), tol("expiries.0.calibrationRmseVolPoints", 0.0, 1e-6),
        tol("expiries.0.holdoutRmseVolPoints", 2.0, 1e-6))
    far = dict(TRUE, a=0.005)
    c = base(); c["expiries"].append(expiry("e2", 1.0, far))
    add("calendar-crossing", c, "Far total variance a=0.005 lies below the near smile (a=0.02) everywhere: calendar violation on the full grid.",
        eq("calendar.0.violationCount", 101), tol("calendar.0.minimumTotalVarianceIncrease", -0.015, 1e-6),
        eq("arbitrageDiagnostics", "violations_reported_not_repaired"))
    c = base(); c["expiries"][0]["priorFit"] = {"a": "0.02", "b": "0.15", "rho": "-0.4", "m": "0.05", "sigma": "0.2", "fitId": "fit-prev"}
    add("stable-against-prior", c, "Prior equal to the true parameters: changes are numerically zero.",
        tol("expiries.0.stability.parameterChange.b", 0.0), tol("expiries.0.stability.maxAbsTotalVarianceChangeOnGrid", 0.0, 1e-9),
        eq("expiries.0.stability.priorFitId", "fit-prev"))
    c = base(); c["expiries"][0]["quotes"] = [dict(q, role="holdout") for q in c["expiries"][0]["quotes"]]
    add("insufficient-calibration", c, "At least five distinct calibration strikes are required.", eq("errorCode", "INSUFFICIENT_CALIBRATION_STRIKES"))
    c = base(); c["requestedAssurance"] = "proof_required"
    add("proof-blocked", c, "Proofs unsupported.", eq("computationStatus", "blocked"))
    return rows


class SviFitTests(unittest.TestCase):
    def test_reference_cases(self):
        self.assertEqual(len(execute({"module": "svi_fit", "entry": "svi_fit", "cases": cases()})), 6)

    def test_gatheral_jacquier_counterexample_has_negative_density(self):
        # Gatheral & Jacquier (2014), "Arbitrage-free SVI volatility surfaces", Example 3.1 (Vogt): raw SVI with butterfly arbitrage.
        p = {"a": -0.0410, "b": 0.1331, "rho": 0.3060, "m": 0.3586, "sigma": 0.4153}
        self.assertLess(min(butterfly_g(p, -1.5 + i * 0.01) for i in range(301)), 0)
        self.assertGreater(min(butterfly_g(TRUE, -1.5 + i * 0.01) for i in range(301)), 0)

    def test_inner_fit_respects_lee_bound(self):
        ks = [-0.5, -0.25, 0.0, 0.25, 0.5]
        steep = [6.0 * abs(k) + 0.01 for k in ks]  # wings slope 6 > Lee's bound of 4
        _, p = inner_fit(ks, steep, [1.0] * 5, 0.0, 0.1)
        self.assertLessEqual(p["b"] * (1 + abs(p["rho"])), 4 + 1e-9)
        self.assertGreaterEqual(p["a"], -1e-12)

    def test_deterministic(self):
        self.assertEqual(svi_fit(base())["expiries"], svi_fit(base())["expiries"])


if __name__ == "__main__":
    unittest.main()
