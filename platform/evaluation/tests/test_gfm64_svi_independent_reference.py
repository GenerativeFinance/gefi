"""GF-M64 S10-T08: independent check of vol-surface-svi-fit-1.0.0 (raw SVI, butterfly g, calibration, holdout).

The reference (`gfm64_svi_reference`) is written from the published formulae and does not import the producer's
math. The producer is only called here to be compared. Findings about producer behaviour are asserted "as
measured" so that a change in behaviour is noticed; such an assertion is not an endorsement.

Cross-runner-image drift is NOT tested here: `drift_report` is unit-tested on synthetic inputs only. Running the
same fit on two runner images and comparing the JSON outputs is an operator task.
"""
from decimal import Decimal, localcontext
from fractions import Fraction
import copy
import json
import math
import os
import tempfile
import unittest

from gefi_quant.cash import NumericalError
from gefi_quant.svi_fit import butterfly_g, fit_expiry, svi_fit, svi_w

import gfm64_svi_reference as ref

EPS = 2.0 ** -52

# Ordinary and near-boundary raw-SVI parameter sets (all with b > 0, |rho| < 1, sigma > 0).
PARAMETER_SETS = [
    {"a": 0.02, "b": 0.15, "rho": -0.4, "m": 0.05, "sigma": 0.2},
    {"a": 0.04, "b": 0.1, "rho": 0.0, "m": 0.0, "sigma": 0.3},
    {"a": 0.01, "b": 0.25, "rho": -0.999999, "m": 0.1, "sigma": 0.1},   # rho near -1
    {"a": 0.01, "b": 0.25, "rho": 0.999999, "m": -0.1, "sigma": 0.1},   # rho near +1
    {"a": 0.03, "b": 0.2, "rho": -0.3, "m": 0.0, "sigma": 1e-4},        # small sigma (kink)
    {"a": 0.001, "b": 1.9, "rho": 0.1, "m": 0.2, "sigma": 0.05},        # steep wings, b(1+|rho|) = 2.09
    {"a": 0.0, "b": 0.5, "rho": 0.5, "m": 0.0, "sigma": 0.5},           # a on its lower boundary
]
# Log-moneyness grid including points far from m (|k - m| up to ~5).
K_GRID = [-5.0, -3.0, -1.5, -0.7, -0.3, -0.1, -0.01, 0.0, 0.01, 0.1, 0.3, 0.7, 1.5, 3.0, 5.0]

STRIKES = [55, 60, 65, 70, 75, 80, 85, 90, 95, 100, 105, 110, 115, 120, 130, 140, 150]


def dec_truth(p, k, prec=60):
    """(w, w', w'', g) in 60-digit Decimal arithmetic from the closed form (the float inputs taken as exact)."""
    with localcontext() as ctx:
        ctx.prec = prec
        q = {n: Decimal(repr(v)) for n, v in p.items()}
        kk = Decimal(repr(k))
        w, w1, w2 = ref.parts(q, kk, sqrt=lambda z: z.sqrt())
        return w, w1, w2, ref.g_of(kk, w, w1, w2)


def g_condition(p, k):
    """Magnitude scale for rounding error in g: sum of |terms|, inflated by the cancellation factor of w.

    w = a + b(rho x + R) can cancel (rho -> -1 with x >> 0, or rho -> +1 with x << 0); its relative rounding error is
    then ~eps * kappa with kappa = (|a| + |b|(|rho x| + R)) / w, and that error enters every term through 1/w."""
    x = k - p["m"]
    r = math.hypot(x, p["sigma"])
    w, w1, w2 = ref.parts(p, k)
    kappa = (abs(p["a"]) + abs(p["b"]) * (abs(p["rho"] * x) + r)) / w
    terms = (1 + abs(k * w1 / (2 * w))) ** 2 + w1 * w1 / 4 * (1 / w + 0.25) + abs(w2) / 2
    return terms * max(kappa, 1.0) * (1 + r / p["sigma"])


def quotes_for(params, t, strikes=STRIKES, holdout=lambda i: False, forward=100):
    rows = []
    for i, k in enumerate(strikes):
        iv = math.sqrt(ref.total_variance(params, math.log(k / forward)) / t)
        rows.append({"id": f"q{i}", "strike": str(k), "impliedVol": f"{iv:.12f}", "weight": "1",
                     "role": "holdout" if holdout(i) else "calibration"})
    return rows


def request(quotes, t=0.5):
    return {"underlyingId": "SYN", "quoteArtifactSha256": None, "gridPoints": 101, "gridPadding": "0.25",
            "requestedAssurance": "none",
            "expiries": [{"id": "e1", "timeToExpiryYears": str(t), "forward": "100", "quotes": quotes, "priorFit": None}]}


def parsed(quotes, t, forward=100, role="calibration"):
    """Our own parse of the decimal-string quotes to (k, w), as the producer documents: k = ln(K/F), w = iv^2 T."""
    rows = [(math.log(float(Fraction(q["strike"])) / forward), float(Fraction(q["impliedVol"])) ** 2 * t)
            for q in quotes if q["role"] == role]
    return [k for k, _ in rows], [w for _, w in rows]


class FormulaAgreement(unittest.TestCase):
    """Item 1: closed-form w and g, independently derived, versus the producer."""

    def test_closed_form_derivatives_match_high_precision_central_differences(self):
        # Checks OUR closed-form w', w'' (not the producer). Central differences in 60-digit Decimal with h = 1e-15
        # have truncation ~h^2 |w'''| and rounding ~1e-60/h^2 = 1e-30, so agreement to 1e-20 relative (to
        # 1 + |value|) is a strict check. Small-sigma points use a larger relative allowance: there w''' ~ b/sigma^3
        # (1e12 at sigma = 1e-4), so truncation is ~1e-18.
        worst = 0.0
        for p in PARAMETER_SETS:
            for k in K_GRID:
                with localcontext() as ctx:
                    ctx.prec = 60
                    w, w1, w2, _ = dec_truth(p, k)
                    _, d1, d2 = ref.decimal_parts(p, k, prec=60, h="1e-15")
                    e1 = abs(d1 - w1) / (1 + abs(w1))
                    e2 = abs(d2 - w2) / (1 + abs(w2))
                worst = max(worst, float(e1), float(e2))
                limit = Decimal("1e-12") if p["sigma"] < 1e-3 else Decimal("1e-20")
                self.assertLess(e1, limit, (p, k))
                self.assertLess(e2, limit, (p, k))
        self.assertLess(worst, 1e-12)

    def test_exact_rational_points(self):
        # With rational (m, sigma) and k = m + sigma (t^2 - 1)/(2t), R = sigma (t^2 + 1)/(2t) is rational, so w, w', w''
        # and g are exact Fractions. The producer (float) must agree to a few ulps of the term magnitudes: tolerance
        # 64 eps * scale, where scale is the sum of |terms| (w: |a| + |b|(|rho x| + R); g: g_condition). 64 eps
        # covers ~10-30 floating operations each contributing <= 1 ulp plus input rounding of the Fractions.
        sets = [{"a": Fraction(1, 50), "b": Fraction(3, 20), "rho": Fraction(-2, 5), "m": Fraction(1, 20), "sigma": Fraction(1, 5)},
                {"a": Fraction(1, 100), "b": Fraction(1, 4), "rho": Fraction(-999, 1000), "m": Fraction(1, 10), "sigma": Fraction(1, 10)},
                {"a": Fraction(3, 100), "b": Fraction(1, 5), "rho": Fraction(99, 100), "m": Fraction(0), "sigma": Fraction(1, 1000)}]
        ts = [Fraction(1, 40), Fraction(1, 7), Fraction(1, 2), Fraction(1), Fraction(3, 2), Fraction(5), Fraction(40)]
        for pf in sets:
            pfl = {n: float(v) for n, v in pf.items()}
            for t in ts:
                k, root = ref.pythagorean_point(pf["m"], pf["sigma"], t)
                w, w1, w2 = ref.exact_parts(pf, k, root)
                g = ref.g_of(k, w, w1, w2)
                kf = float(k)
                scale_w = abs(pfl["a"]) + abs(pfl["b"]) * (abs(pfl["rho"] * (kf - pfl["m"])) + float(root))
                self.assertLessEqual(abs(Fraction(svi_w(pfl, kf)) - w), 64 * EPS * Fraction(scale_w), (pf, t))
                self.assertLessEqual(abs(Fraction(butterfly_g(pfl, kf)) - g), 64 * EPS * Fraction(g_condition(pfl, kf)), (pf, t))
                # Our float closed form meets the same bound (sanity of the reference itself).
                self.assertLessEqual(abs(Fraction(ref.butterfly(pfl, kf)) - g), 64 * EPS * Fraction(g_condition(pfl, kf)))

    def test_producer_w_and_g_on_parameter_grid_including_near_boundary(self):
        # Truth: 60-digit Decimal closed form. Tolerances: w within 16 eps * (|a| + |b|(|rho x| + R)) (a handful of
        # operations, each <= 1/2 ulp, on terms of that magnitude); g within 256 eps * g_condition, which carries the
        # cancellation in w (rho -> +-1 far in one wing) and the 1/R^3 growth of w'' at small sigma. Observed worst
        # ratios are reported in the assertion message and are far below 1.
        worst_w = worst_g = 0.0
        for p in PARAMETER_SETS:
            for k in K_GRID:
                w, _, _, g = dec_truth(p, k)
                x = k - p["m"]
                scale_w = abs(p["a"]) + abs(p["b"]) * (abs(p["rho"] * x) + math.hypot(x, p["sigma"]))
                rw = float(abs(Decimal(repr(svi_w(p, k))) - w)) / (16 * EPS * scale_w)
                rg = float(abs(Decimal(repr(butterfly_g(p, k))) - g)) / (256 * EPS * g_condition(p, k))
                worst_w, worst_g = max(worst_w, rw), max(worst_g, rg)
                self.assertLessEqual(rw, 1.0, (p, k))
                self.assertLessEqual(rg, 1.0, (p, k))
                # And our float closed form agrees with the producer to the same bound.
                self.assertLessEqual(abs(ref.butterfly(p, k) - butterfly_g(p, k)), 256 * EPS * g_condition(p, k), (p, k))
        self.assertLess(max(worst_w, worst_g), 1.0)

    def test_known_counterexample_has_negative_g_and_nonpositive_w_returns_minus_inf(self):
        # Gatheral-Jacquier (2014) Example 3.1 (Vogt parameters): g < 0 near k ~ 0.6 in both implementations.
        vogt = {"a": -0.0410, "b": 0.1331, "rho": 0.3060, "m": 0.3586, "sigma": 0.4153}
        ks = [-1.5 + i * 0.01 for i in range(301)]
        mine = min(ref.butterfly(vogt, k) for k in ks)
        theirs = min(butterfly_g(vogt, k) for k in ks)
        self.assertLess(mine, -0.02)  # observed about -0.033 on this grid
        self.assertAlmostEqual(mine, theirs, delta=1e-12)
        # As measured: where w <= 0 (here a = -0.1 makes w(m) < 0) the producer returns -inf rather than raising.
        neg = {"a": -0.1, "b": 0.1, "rho": 0.0, "m": 0.0, "sigma": 0.1}
        self.assertLess(svi_w(neg, 0.0), 0)
        self.assertEqual(butterfly_g(neg, 0.0), -math.inf)


class IndependentCalibration(unittest.TestCase):
    """Item 2: a separate solver recovers the generating parameters; compared with the producer's fitter."""

    def test_exact_inner_solve_over_fractions(self):
        # At the true (m, sigma), exact normal equations over Fractions return (a, b rho, b) with zero error.
        p = {"a": Fraction(1, 50), "b": Fraction(3, 20), "rho": Fraction(-2, 5), "m": Fraction(1, 20), "sigma": Fraction(1, 5)}
        pts = [ref.pythagorean_point(p["m"], p["sigma"], t) for t in (Fraction(1, 5), Fraction(1, 2), Fraction(1), Fraction(2), Fraction(3), Fraction(7))]
        ks, roots = [k for k, _ in pts], [r for _, r in pts]
        ws = [ref.exact_parts(p, k, r)[0] for k, r in zip(ks, roots)]
        self.assertEqual(ref.exact_linear_fit(ks, ws, roots, p["m"], p["sigma"]), (p["a"], p["b"] * p["rho"], p["b"]))

    def test_recovery_and_agreement_with_producer_fitter(self):
        # Noise-free total variance on 11 log-moneyness points. Both solvers should reach SSE ~ 1e-28 or below;
        # parameter error is then ~ sqrt(SSE) / (smallest singular value of the Jacobian), observed <= 1e-11.
        # Tolerances: 1e-8 on parameters (generous for the near-kink sigma = 0.02 set), 1e-12 on total variance
        # evaluated at the calibration points AND on a dense extrapolation grid [-1.5, 1.5].
        ks = [math.log(k / 100) for k in (60, 70, 80, 90, 95, 100, 105, 110, 120, 130, 145)]
        dense = [-1.5 + i * 0.03 for i in range(101)]
        sets = [{"a": 0.02, "b": 0.15, "rho": -0.4, "m": 0.05, "sigma": 0.2},
                {"a": 0.02, "b": 0.15, "rho": -0.95, "m": 0.05, "sigma": 0.02},
                {"a": 0.01, "b": 0.4, "rho": 0.9, "m": -0.1, "sigma": 0.05},  # has g < 0; recovery only
                {"a": 0.04, "b": 0.1, "rho": 0.0, "m": 0.0, "sigma": 0.3}]
        for p in sets:
            ws = [ref.total_variance(p, k) for k in ks]
            _, mine = ref.independent_fit(ks, ws)
            theirs, opt = fit_expiry(ks, ws, [1.0] * len(ks))
            for n in ref.PARAMS:
                self.assertAlmostEqual(mine[n], p[n], delta=1e-8, msg=(p, n, "reference"))
                self.assertAlmostEqual(theirs[n], p[n], delta=1e-8, msg=(p, n, "producer"))
                self.assertAlmostEqual(theirs[n], mine[n], delta=1e-8, msg=(p, n))
            for k in ks + dense:
                self.assertAlmostEqual(ref.total_variance(mine, k), ref.total_variance(p, k), delta=1e-12)
                self.assertAlmostEqual(svi_w(theirs, k), ref.total_variance(mine, k), delta=1e-12)
            self.assertLess(opt["weightedSquaredError"], 1e-24)

    def test_negative_a_is_recovered_by_reference_but_not_by_producer(self):
        # Characterisation, not a defect claim: the producer constrains 0 <= a <= max w (documented domain), so a
        # generating set with a < 0 (Vogt) cannot be reproduced; our unconstrained solver recovers it exactly.
        vogt = {"a": -0.0410, "b": 0.1331, "rho": 0.3060, "m": 0.3586, "sigma": 0.4153}
        ks = [-0.6 + 0.1 * i for i in range(13)]
        ws = [ref.total_variance(vogt, k) for k in ks]
        _, mine = ref.independent_fit(ks, ws)
        for n in ref.PARAMS:
            self.assertAlmostEqual(mine[n], vogt[n], delta=1e-8)
        theirs, _ = fit_expiry(ks, ws, [1.0] * len(ks))
        self.assertGreaterEqual(theirs["a"], -1e-12)
        miss = max(abs(svi_w(theirs, k) - w) for k, w in zip(ks, ws))
        self.assertGreater(miss, 1e-4)  # observed ~1.8e-3 total variance
        self.assertLess(miss, 1e-2)


class Holdout(unittest.TestCase):
    """Item 3: fit on a subset of strikes, evaluate on held-out strikes."""

    def test_noise_free_holdout_both_solvers(self):
        # Every third strike held out (6 of 17). Implied vols are rounded to 12 decimals by the request format, which
        # perturbs w by <= 2 iv T 5e-13 ~ 3e-13; held-out total-variance error is therefore bounded at 1e-10 and the
        # producer's holdout RMSE at 1e-6 vol points.
        t = 0.5
        for p in ({"a": 0.02, "b": 0.15, "rho": -0.4, "m": 0.05, "sigma": 0.2},
                  {"a": 0.02, "b": 0.15, "rho": -0.95, "m": 0.05, "sigma": 0.02}):  # both have g > 0 (checked below)
            self.assertGreater(min(ref.butterfly(p, -1 + i * 0.005) for i in range(401)), 0)
            quotes = quotes_for(p, t, holdout=lambda i: i % 3 == 1)
            out = svi_fit(request(quotes, t))["expiries"][0]
            self.assertEqual((out["calibrationCount"], out["holdoutCount"]), (11, 6))
            self.assertLess(out["holdoutRmseVolPoints"], 1e-6)
            ks, ws = parsed(quotes, t)
            hk, hw = parsed(quotes, t, role="holdout")
            _, mine = ref.independent_fit(ks, ws)
            for k, w in zip(hk, hw):
                self.assertAlmostEqual(ref.total_variance(mine, k), w, delta=1e-10)
                self.assertAlmostEqual(svi_w(out["parameters"], k), w, delta=1e-10)
            for row in out["quotes"]:
                if row["role"] == "holdout":
                    self.assertLess(abs(row["totalVarianceResidual"]), 1e-10)
            self.assertEqual(out["butterfly"]["violationCount"], 0)

    def test_arbitrageable_parameters_are_fitted_and_flagged_not_refused(self):
        # As measured: a generating set inside the producer's domain (a >= 0, b(1 + |rho|) = 2.85 <= 4) but with
        # g < 0 near the money is reproduced exactly; the producer reports butterfly violations and
        # "violations_reported_not_repaired" and still returns computationStatus "computed_provisional".
        p = {"a": 0.001, "b": 1.5, "rho": 0.9, "m": 0.0, "sigma": 0.05}
        self.assertLess(min(ref.butterfly(p, -1 + i * 0.01) for i in range(201)), -1.0)
        t = 1.0
        quotes = quotes_for(p, t, holdout=lambda i: i % 3 == 1)
        res = svi_fit(request(quotes, t))
        out = res["expiries"][0]
        self.assertEqual(res["computationStatus"], "computed_provisional")
        self.assertEqual(res["arbitrageDiagnostics"], "violations_reported_not_repaired")
        self.assertGreater(out["butterfly"]["violationCount"], 0)
        self.assertLess(out["butterfly"]["minimumG"], -1.0)
        self.assertLess(out["holdoutRmseVolPoints"], 1e-6)
        for n in ref.PARAMS:
            self.assertAlmostEqual(out["parameters"][n], p[n], delta=1e-8)
        # Our independent g on the producer's grid has the same sign pattern (violations where g < -1e-10).
        grid = res["grid"]
        ks = [grid["from"] + i * (grid["to"] - grid["from"]) / (grid["points"] - 1) for i in range(grid["points"])]
        self.assertEqual(sum(ref.butterfly(out["parameters"], k) < -1e-10 for k in ks), out["butterfly"]["violationCount"])

    def test_negative_a_generating_surface_is_not_reproduced_and_holdout_shows_it(self):
        # As measured on the Vogt set (a < 0, outside the producer's a >= 0 domain): no refusal; the fit is inexact
        # and the miss is visible in calibration RMSE (~0.10 vol points) and holdout RMSE (~0.38 vol points). The
        # fitted surface itself has no butterfly violation on the grid, so the generating set's arbitrage is not
        # reported: the producer diagnoses its fit, not the data.
        vogt = {"a": -0.0410, "b": 0.1331, "rho": 0.3060, "m": 0.3586, "sigma": 0.4153}
        t = 1.0
        quotes = quotes_for(vogt, t, holdout=lambda i: i % 3 == 1)
        res = svi_fit(request(quotes, t))
        out = res["expiries"][0]
        self.assertEqual(res["computationStatus"], "computed_provisional")
        self.assertGreater(out["calibrationRmseVolPoints"], 0.05)
        self.assertGreater(out["holdoutRmseVolPoints"], 0.2)
        self.assertEqual(out["butterfly"]["violationCount"], 0)
        self.assertEqual(res["arbitrageDiagnostics"], "no_violation_on_grid")
        self.assertGreaterEqual(out["parameters"]["a"], -1e-12)


class AdversarialInputs(unittest.TestCase):
    """Item 4: producer refusal behaviour on malformed quotes (characterised from the code; not changed)."""

    T = 0.5
    P = {"a": 0.02, "b": 0.15, "rho": -0.4, "m": 0.05, "sigma": 0.2}

    def base_quotes(self):
        return quotes_for(self.P, self.T)

    def assert_code(self, quotes, code, t=None):
        with self.assertRaises(NumericalError) as ctx:
            svi_fit(request(quotes, t or self.T))
        self.assertEqual(ctx.exception.code, code)

    def test_non_finite_and_non_string_numbers_are_refused(self):
        # Strings that are not plain decimals, and non-string numbers, are INVALID_DECIMAL. A float NaN/inf is caught
        # earlier, by the configuration digest (json.dumps with allow_nan=False): INVALID_JSON_INPUT.
        for bad in ("nan", "NaN", "inf", "-inf", "Infinity", "1e-2", " 0.2", 0.2, 1, None):
            for field in ("impliedVol", "strike"):
                q = self.base_quotes(); q[3][field] = bad
                self.assert_code(q, "INVALID_DECIMAL")
        for bad in (float("nan"), float("inf"), float("-inf")):
            for field in ("impliedVol", "strike"):
                q = self.base_quotes(); q[3][field] = bad
                self.assert_code(q, "INVALID_JSON_INPUT")

    def test_nonpositive_vol_strike_weight_and_time_are_refused(self):
        # Total variance enters only as iv^2 T, so "negative total variance" can only be attempted via a negative or
        # zero vol, or a non-positive expiry time; all are refused.
        for field, value, code in (("impliedVol", "-0.2", "QUOTE_DOMAIN"), ("impliedVol", "0", "QUOTE_DOMAIN"),
                                   ("impliedVol", "10.000000000001", "QUOTE_DOMAIN"), ("strike", "0", "QUOTE_DOMAIN"),
                                   ("strike", "-100", "QUOTE_DOMAIN"), ("weight", "0", "QUOTE_DOMAIN"),
                                   ("role", "train", "QUOTE_DOMAIN")):
            q = self.base_quotes(); q[3][field] = value
            self.assert_code(q, code)
        for t in ("0", "-0.5"):
            with self.assertRaises(NumericalError) as ctx:
                svi_fit(request(self.base_quotes(), t))
            self.assertEqual(ctx.exception.code, "EXPIRY_DOMAIN")

    def test_single_and_too_few_strikes(self):
        self.assert_code(self.base_quotes()[:1], "INSUFFICIENT_CALIBRATION_STRIKES")
        self.assert_code(self.base_quotes()[:4], "INSUFFICIENT_CALIBRATION_STRIKES")
        self.assert_code([], "QUOTE_LIMIT")
        self.assertEqual(svi_fit(request(self.base_quotes()[:5]))["computationStatus"], "computed_provisional")

    def test_duplicated_strikes(self):
        # Duplicate quote id: refused.
        q = self.base_quotes(); q[4]["id"] = q[3]["id"]
        self.assert_code(q, "QUOTE_DOMAIN")
        # Four distinct strikes padded with duplicates (distinct ids) to 8 quotes: refused (distinct-strike rule).
        q = self.base_quotes()[:4]
        q += [dict(r, id=r["id"] + "dup") for r in q]
        self.assert_code(q, "INSUFFICIENT_CALIBRATION_STRIKES")
        # As measured: duplicated strikes with CONFLICTING vols are accepted (no refusal); the fit is least squares,
        # so the duplicate pair splits the residual. Here +1 vol point on one copy gives residuals of opposite sign.
        q = self.base_quotes()
        dup = dict(q[8], id="dup", impliedVol=f"{float(q[8]['impliedVol']) + 0.01:.12f}")
        out = svi_fit(request(q + [dup]))["expiries"][0]
        res = {r["id"]: r["residualVolPoints"] for r in out["quotes"]}
        self.assertEqual(out["calibrationCount"], len(q) + 1)
        self.assertLess(res["q8"] * res["dup"], 0)
        self.assertGreater(out["calibrationRmseVolPoints"], 0.1)

    def test_unsorted_strikes_give_the_same_fit(self):
        # Order of quotes should not matter. Tolerance 1e-10 on parameters: summation order in the normal equations
        # changes the rounding, which the outer search can amplify slightly. Observed bit-identity is not required.
        q = self.base_quotes()
        shuffled = [q[i] for i in (7, 2, 15, 0, 11, 4, 13, 9, 1, 16, 5, 10, 3, 14, 8, 6, 12)]
        a = svi_fit(request(q))["expiries"][0]["parameters"]
        b = svi_fit(request(shuffled))["expiries"][0]["parameters"]
        for n in ref.PARAMS:
            self.assertAlmostEqual(a[n], b[n], delta=1e-10)

    def test_internal_fitter_has_no_input_guard(self):
        # As measured: fit_expiry (internal; svi_fit validates before calling it) propagates NaN/inf into NaN
        # parameters without raising, and raises SVI_INNER_INFEASIBLE when every total variance is negative.
        ks = [-0.5 + 0.1 * i for i in range(11)]
        ws = [ref.total_variance(self.P, k) for k in ks]
        params, opt = fit_expiry(ks, [math.nan] + ws[1:], [1.0] * 11)
        self.assertTrue(math.isnan(params["a"]) and math.isnan(opt["weightedSquaredError"]))
        self.assertFalse(opt["converged"])
        with self.assertRaises(NumericalError) as ctx:
            fit_expiry(ks, [-w for w in ws], [1.0] * 11)
        self.assertEqual(ctx.exception.code, "SVI_INNER_INFEASIBLE")


class DriftReview(unittest.TestCase):
    """Drift comparator, synthetic inputs only. Cross-runner-image comparison is an operator task, not run here."""

    def test_identical_and_ulp_differences(self):
        left = {"expiries": [{"parameters": {"a": 0.02, "b": 0.15}, "id": "e1"}], "n": 3}
        self.assertEqual(ref.drift_report(left, copy.deepcopy(left)),
                         {"firstDifferencePath": None, "structuralDifference": None, "maxUlp": 0, "maxUlpPath": None,
                          "floatDifferences": 0})
        right = copy.deepcopy(left)
        right["expiries"][0]["parameters"]["a"] = math.nextafter(math.nextafter(0.02, 1), 1)
        right["expiries"][0]["parameters"]["b"] = math.nextafter(0.15, 0)
        rep = ref.drift_report(left, right)
        self.assertEqual(rep["firstDifferencePath"], "expiries.0.parameters.a")
        self.assertEqual((rep["maxUlp"], rep["maxUlpPath"], rep["floatDifferences"]), (2, "expiries.0.parameters.a", 2))
        self.assertIsNone(rep["structuralDifference"])

    def test_ulp_distance_edges(self):
        self.assertEqual(ref.ulp_distance(0.0, -0.0), 0)
        self.assertEqual(ref.ulp_distance(5e-324, -5e-324), 2)
        self.assertEqual(ref.ulp_distance(1.0, math.nextafter(1.0, 2)), 1)
        self.assertEqual(ref.ulp_distance(math.nan, math.nan), 0)
        self.assertEqual(ref.ulp_distance(1.0, math.nan), math.inf)

    def test_structural_differences(self):
        left = {"a": [1.0, 2.0], "s": "x", "b": {"c": 1}}
        rep = ref.drift_report(left, {"a": [1.0], "s": "x", "b": {"c": 1}})
        self.assertEqual((rep["firstDifferencePath"], rep["structuralDifference"]), ("a", "a"))
        rep = ref.drift_report(left, {"a": [1.0, 2.0], "s": "y", "b": {"c": 1}})
        self.assertEqual(rep["structuralDifference"], "s")
        rep = ref.drift_report(left, {"a": [1.0, 2.0], "s": "x", "b": {"d": 1}})
        self.assertEqual(rep["structuralDifference"], "b")
        rep = ref.drift_report({"v": None}, {"v": 0.0})
        self.assertEqual(rep["structuralDifference"], "v")

    def test_files_and_same_image_rerun(self):
        # Two runs of the same fit on THIS image are bit-identical (0 ULP). This says nothing about another image.
        req = request(quotes_for({"a": 0.02, "b": 0.15, "rho": -0.4, "m": 0.05, "sigma": 0.2}, 0.5, holdout=lambda i: i % 3 == 1))
        with tempfile.TemporaryDirectory() as tmp:
            paths = []
            for name in ("left.json", "right.json"):
                path = os.path.join(tmp, name)
                with open(path, "w") as f:
                    json.dump(svi_fit(copy.deepcopy(req)), f)
                paths.append(path)
            rep = ref.drift_report_files(*paths)
        self.assertEqual((rep["firstDifferencePath"], rep["maxUlp"]), (None, 0))


if __name__ == "__main__":
    unittest.main()
