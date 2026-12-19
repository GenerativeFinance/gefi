"""GEFI-INT-08.04 independent verification of Black-76 pricing, greeks and implied-volatility calibration.

Producers under test: gefi_quant.black76_greeks (black76_greeks, _price, _greeks) and gefi_quant.quote_iv
(black_forward_price, quote_iv). The oracle (int08_derivatives_oracle) is written from published formulae and
imports nothing from gefi_quant. Every fixture is deterministic and synthetic; no market data is used.

Scope: these tests establish mathematical correctness of the implementation against its stated model
(identities, limits, bounds, agreement with an independent reference, refusal of inputs with no answer).
They say nothing about empirical model performance: whether Black-76 prices or hedges any real option well.

"observation:" comments pin what the producer currently does. They record behaviour; they do not endorse it.
"""
from copy import deepcopy
from decimal import Decimal, localcontext
import itertools
import math
from pathlib import Path
import sys
import unittest

EVALUATION = Path(__file__).resolve().parents[1]
QUANT = EVALUATION.parent / "services" / "quant-engine"
for path in (EVALUATION, QUANT):
    if str(path) not in sys.path:
        sys.path.insert(0, str(path))

import int08_derivatives_oracle as oracle  # noqa: E402
from gefi_quant.black76_greeks import GREEKS, _greeks, _price, black76_greeks  # noqa: E402
from gefi_quant.cash import NumericalError  # noqa: E402
from gefi_quant.quote_iv import black_forward_price, quote_iv  # noqa: E402

EPS = 2.0 ** -52  # binary64 unit roundoff times two (one ulp at 1.0)
FORWARDS = (1.0, 50.0, 99.99, 100.0, 100.01, 150.0, 400.0)
YEARS = (1 / 365, 0.25, 1.0, 10.0)
VOLS = (0.01, 0.2, 1.0, 3.0)
DISCOUNTS = (0.9, 1.0, 1.02)
KINDS = ("call", "put")
K = 100.0


def config(**changes):
    c = {"currency": "USD", "forward": "100", "strike": "100", "discountFactor": "0.95", "yearFraction": "1",
         "volatility": "0.2", "optionType": "call", "contractMultiplier": "1", "quantity": "1", "scenarios": [],
         "requestedAssurance": "none"}
    c.update(changes)
    return c


def quote_config(**quote):
    c = {"currency": "USD", "minorDigits": 2, "underlyingId": "synthetic-forward-int08", "valuationDate": "2025-01-01",
         "pricingConvention": "european_black76_forward", "volatilityUnit": "annualized_decimal", "dayCount": "ACT/365F",
         "solver": {"maxVolatility": "5", "priceTolerance": "0.0000000001", "volatilityTolerance": "0.0000000001",
                    "minimumVega": "0.000000001", "maxIterations": 128, "parityTolerance": "0.0000000001"},
         "quotes": [{"id": "q", "sourceId": "synthetic-int08-oracle", "contractType": "european_forward_option",
                     "expiryDate": "2026-01-01", "yearFraction": "1", "strike": "100", "optionType": "call",
                     "forward": "100", "discountFactor": "1", "bid": "8", "ask": "8"}],
         "requestedAssurance": "none"}
    c["quotes"][0].update(quote)
    return c


def first_quote(**quote):
    return quote_iv(quote_config(**quote))["quotes"][0]


def price_error_bound(f, k, d, t, vol, kind):
    """Forward-error bound for a binary64 Black-76 price, in currency.

    The price is a difference of two non-negative terms A = D F N(+-d1) and B = D K N(+-d2). Each term carries a
    few ulps from the products and from erfc, plus the error of N from the rounded argument: d1 is formed from
    ln(F/K) and s with O(eps) absolute error per unit |d1|, and dN/N = |d| dd in the tail, so N(d) carries about
    d^2 eps relative error. Hence |error| <= (64 + 4 d1^2) eps (A + B). The bound is on the absolute error because
    deep out-of-the-money prices are a cancellation of two terms and have no relative-accuracy guarantee in binary64.
    """
    d1, s = oracle._d1(f, k, t, vol)
    sign = 1 if kind == "call" else -1
    scale = d * (f * oracle.norm_cdf(sign * d1) + k * oracle.norm_cdf(sign * (d1 - s)))
    return (64 + 4 * d1 * d1) * EPS * scale


def greek_rel_tol(f, k, t, vol):
    """Relative tolerance for producer-vs-oracle greeks evaluated by two different binary64 routes.

    The producer forms ln(F/K) with log1p, the oracle with log(F/K); both have absolute error O(eps), which d1
    divides by s = vol sqrt(T). phi(d1) and N(d1) then move by |d1| and 1 times that. 256 eps (1 + d1^2)(1 + 1/s)
    covers it; the worst case in this grid (s = 5.2e-4, F/K = 1.0001) observed about 4.4e-13.
    """
    d1, s = oracle._d1(f, k, t, vol)
    return 256 * EPS * (1 + d1 * d1) * (1 + 1 / s)


def grid():
    return itertools.product(FORWARDS, YEARS, VOLS, KINDS)


class PutCallParityTests(unittest.TestCase):
    def test_producer_prices_satisfy_forward_parity(self):
        # C - P = D (F - K) holds exactly in the model. Each price is computed to a few ulp of D max(F, K) (the
        # producer adds intrinsic to a time value for in-the-money legs), so the residual of a difference of two
        # such values is bounded by 8 ulp of D max(F, K).
        for f, t, vol, d in itertools.product(FORWARDS, YEARS, VOLS, DISCOUNTS):
            bound = 8 * EPS * d * max(f, K)
            for name, fn in (("black_forward_price", black_forward_price), ("black76_greeks._price", _price)):
                residual = fn(f, K, d, t, vol, "call") - fn(f, K, d, t, vol, "put") - d * (f - K)
                self.assertLessEqual(abs(residual), bound, (name, f, t, vol, d, residual))
            out_c = black76_greeks(config(forward=repr(f), discountFactor=repr(d), yearFraction="1", volatility=repr(vol)))
            out_p = black76_greeks(config(forward=repr(f), discountFactor=repr(d), yearFraction="1", volatility=repr(vol),
                                          optionType="put"))
            self.assertLessEqual(abs(out_c["pricePerUnit"] - out_p["pricePerUnit"] - d * (f - K)), bound)
            self.assertLessEqual(abs(out_c["greeksPerUnit"]["deltaForward"] - out_p["greeksPerUnit"]["deltaForward"] - d),
                                 4 * EPS * d)

    def test_oracle_float_and_decimal_parity(self):
        for f, t, vol, d in itertools.product(FORWARDS, YEARS, VOLS, (0.9, 1.0)):
            residual = oracle.black76_price(f, K, d, t, vol, "call") - oracle.black76_price(f, K, d, t, vol, "put") - d * (f - K)
            self.assertLessEqual(abs(residual), 8 * EPS * d * max(f, K))
        # In 50-digit Decimal the identity N(x) + N(-x) = 1 holds to the working precision, so parity holds to
        # about 10^-48 of the price scale.
        for f in (50.0, 100.0, 150.0):
            c = oracle.black76_price_decimal(f, K, 0.9, 1.0, 0.2, "call")
            p = oracle.black76_price_decimal(f, K, 0.9, 1.0, 0.2, "put")
            with localcontext() as ctx:
                ctx.prec = 70
                self.assertLess(abs(c - p - Decimal(0.9) * (Decimal(f) - Decimal(K))), Decimal("1e-45"))


class LimitTests(unittest.TestCase):
    def test_zero_volatility_and_zero_time_return_discounted_intrinsic(self):
        for f, d, kind in itertools.product((80.0, 100.0, 120.0), (0.95, 1.0), KINDS):
            expected = d * max(f - K, 0.0) if kind == "call" else d * max(K - f, 0.0)
            for t, vol in ((0.0, 0.2), (1.0, 0.0), (0.0, 0.0)):
                self.assertEqual(oracle.black76_price(f, K, d, t, vol, kind), expected)
                self.assertEqual(black_forward_price(f, K, d, t, vol, kind), expected)
                self.assertEqual(_price(f, K, d, t, vol, kind), expected)
                # observation: black76_greeks prices the limit and refuses the greeks with a status, not an error.
                out = black76_greeks(config(forward=repr(f), discountFactor=repr(d), yearFraction=repr(t),
                                            volatility=repr(vol), optionType=kind))
                self.assertEqual(out["pricePerUnit"], expected)
                self.assertEqual(out["greekStatus"], "unavailable_at_zero_time_or_volatility")
                self.assertEqual(out["greeksPerUnit"], {name: None for name in GREEKS})
                self.assertIsNone(oracle.black76_greeks(f, K, d, t, vol, kind))

    def test_small_volatility_approaches_the_limit(self):
        # Time value of an at-the-money option is D F erf(s / (2 sqrt 2)) <= D F s / sqrt(2 pi); away from the money
        # it vanishes faster than any power of s. Both the producer and the oracle must shrink toward intrinsic.
        for f in (90.0, 100.0, 110.0):
            previous = math.inf
            for vol in (1e-1, 1e-2, 1e-3, 1e-4, 1e-6):
                gap = _price(f, K, 1.0, 1.0, vol, "call") - max(f - K, 0.0)
                self.assertGreaterEqual(gap, -8 * EPS * max(f, K))
                self.assertLessEqual(gap, f * vol / math.sqrt(2 * math.pi) + 8 * EPS * max(f, K))
                self.assertLessEqual(gap, previous)
                previous = gap

    def test_observation_zero_volatility_vega_conventions_differ_between_producers(self):
        # observation: quote_iv reports the right-limit vega D F sqrt(T) phi(0) = 39.894... at vol = 0, F = K, and
        # accepts a zero at-the-money quote as calibrated at implied vol 0.0, while black76_greeks reports every
        # greek as None at vol = 0. The two producers use different conventions at the same kink.
        row = first_quote(bid="0", ask="0")
        self.assertEqual((row["status"], row["acceptedForCalibration"], row["impliedVolatility"]),
                         ("zero_volatility_boundary", True, 0.0))
        self.assertAlmostEqual(row["vegaPerAnnualizedVolatility"], 100 / math.sqrt(2 * math.pi), delta=1e-12)
        self.assertIsNone(black76_greeks(config(volatility="0", discountFactor="1"))["greeksPerUnit"]["vegaPerUnitVol"])


class BoundsAndMonotonicityTests(unittest.TestCase):
    def test_no_arbitrage_bounds(self):
        # D max(F-K, 0) <= C <= D F and D max(K-F, 0) <= P <= D K. Upper side allows 4 ulp of D max(F, K) because
        # C -> D F in binary64 when N(d1) rounds to 1; the lower side is exact by construction in both
        # implementations (intrinsic + non-negative time value, or an erfc tail that cannot go negative).
        for (f, t, vol, kind), d in itertools.product(grid(), DISCOUNTS):
            low, high = oracle.intrinsic(f, K, d, kind), oracle.upper_bound(f, K, d, kind)
            for value in (black_forward_price(f, K, d, t, vol, kind), _price(f, K, d, t, vol, kind),
                          oracle.black76_price(f, K, d, t, vol, kind)):
                self.assertGreaterEqual(value, low - 4 * EPS * d * max(f, K), (f, t, vol, kind, d))
                self.assertLessEqual(value, high + 4 * EPS * d * max(f, K), (f, t, vol, kind, d))

    def test_monotonicity_in_volatility_time_forward_and_strike(self):
        # In the model: dV/dsigma > 0, dV/dT > 0 at fixed D, dC/dF > 0, dP/dF < 0, dC/dK < 0, dP/dK > 0. Allow
        # 4 ulp of price scale for plateaus where binary64 cannot resolve the increment.
        slack = lambda f: 4 * EPS * max(f, K)
        for f, kind in itertools.product(FORWARDS, KINDS):
            prices = [black_forward_price(f, K, 1.0, 1.0, v, kind) for v in (0.0, 0.05, 0.1, 0.2, 0.5, 1.0, 2.0, 5.0)]
            self.assertTrue(all(b >= a - slack(f) for a, b in zip(prices, prices[1:])), (f, kind, prices))
            prices = [black_forward_price(f, K, 1.0, t, 0.3, kind) for t in (0.0, 0.01, 0.25, 1.0, 5.0, 50.0)]
            self.assertTrue(all(b >= a - slack(f) for a, b in zip(prices, prices[1:])), (f, kind, prices))
        for kind, sign in (("call", 1), ("put", -1)):
            series = [_price(f, K, 1.0, 1.0, 0.3, kind) for f in (10.0, 50.0, 90.0, 100.0, 110.0, 200.0)]
            self.assertTrue(all(sign * (b - a) >= -slack(200.0) for a, b in zip(series, series[1:])), (kind, series))
            series = [_price(100.0, k, 1.0, 1.0, 0.3, kind) for k in (10.0, 50.0, 90.0, 100.0, 110.0, 200.0)]
            self.assertTrue(all(sign * (a - b) >= -slack(200.0) for a, b in zip(series, series[1:])), (kind, series))


class ProducerOracleAgreementTests(unittest.TestCase):
    def test_prices_against_fifty_digit_reference(self):
        # Tolerance: price_error_bound (see its docstring). The 50-digit Decimal reference is exact to binary64
        # output, so the residual is the producer's own rounding. Observed worst case on this grid: 0.07 of the bound.
        for f, t, vol, kind in grid():
            reference = float(oracle.black76_price_decimal(f, K, 0.9, t, vol, kind))
            bound = price_error_bound(f, K, 0.9, t, vol, kind)
            for name, value in (("_price", _price(f, K, 0.9, t, vol, kind)),
                                ("black_forward_price", black_forward_price(f, K, 0.9, t, vol, kind)),
                                ("oracle", oracle.black76_price(f, K, 0.9, t, vol, kind))):
                self.assertLessEqual(abs(value - reference), bound, (name, f, t, vol, kind, value, reference))

    def test_greeks_against_closed_form_oracle(self):
        for f, t, vol, kind in grid():
            produced, status, _ = _greeks(f, K, 0.9, t, vol, kind)
            self.assertEqual(status, "computed")
            expected = oracle.black76_greeks(f, K, 0.9, t, vol, kind)
            # discountFactorSensitivity is V / D, so it inherits the absolute price bound, not a relative one.
            dfs_bound = price_error_bound(f, K, 0.9, t, vol, kind) / 0.9
            self.assertLessEqual(abs(produced.pop("discountFactorSensitivity")
                                     - float(oracle.black76_price_decimal(f, K, 0.9, t, vol, kind)) / 0.9), dfs_bound)
            expected.pop("discountFactorSensitivity")
            self.assertEqual(oracle.compare(produced, expected, greek_rel_tol(f, K, t, vol), 1e-300), [], (f, t, vol, kind))

    def test_public_entry_point_matches_oracle_and_scales_position(self):
        out = black76_greeks(config(forward="110", strike="100", discountFactor="0.97", yearFraction="0.5",
                                    volatility="0.25", optionType="put", contractMultiplier="10", quantity="-3"))
        expected = oracle.black76_greeks(110.0, 100.0, 0.97, 0.5, 0.25, "put")
        self.assertEqual(oracle.compare(out["greeksPerUnit"], expected, 1e-12, 1e-300), [])
        self.assertEqual(oracle.compare(out["positionGreeks"], {k: -30 * v for k, v in expected.items()}, 1e-12, 1e-300), [])
        self.assertLessEqual(abs(out["pricePerUnit"] - float(oracle.black76_price_decimal(110.0, 100.0, 0.97, 0.5, 0.25, "put"))),
                             price_error_bound(110.0, 100.0, 0.97, 0.5, 0.25, "put"))

    def test_oracle_greeks_match_decimal_central_differences(self):
        # Independent check of the oracle's own formulae, not of the producer: central differences of the 50-digit
        # price with h = 1e-12 have truncation error O(h^2) = 1e-24 and rounding error about 1e-50 / h = 1e-38.
        h = Decimal("1e-12")
        F, D, T, V = Decimal("103"), Decimal("0.93"), Decimal("0.75"), Decimal("0.3")
        for kind in KINDS:
            p = lambda f=F, d=D, t=T, v=V: oracle.black76_price_decimal(f, K, d, t, v, kind)
            with localcontext() as ctx:
                ctx.prec = 60
                # Gamma uses a wider step g = 1e-8: a second difference divides rounding by g^2, so g^2 >> 1e-50.
                g = Decimal("1e-8")
                fd = {"deltaForward": (p(f=F + h) - p(f=F - h)) / (2 * h),
                      "gammaForward": (p(f=F + g) - 2 * p() + p(f=F - g)) / (g * g),
                      "vegaPerUnitVol": (p(v=V + h) - p(v=V - h)) / (2 * h),
                      "thetaPerYearFixedForwardDiscount": -(p(t=T + h) - p(t=T - h)) / (2 * h),
                      "discountFactorSensitivity": (p(d=D + h) - p(d=D - h)) / (2 * h)}
            closed = oracle.black76_greeks(103.0, K, 0.93, 0.75, 0.3, kind)
            for key, value in fd.items():
                self.assertTrue(math.isclose(closed[key], float(value), rel_tol=1e-13, abs_tol=1e-15), (kind, key, closed[key], value))


class BinomialConvergenceTests(unittest.TestCase):
    STEPS = (50, 100, 200, 400)

    def test_at_the_money_error_halves_when_steps_double(self):
        # For CRR with an even step count and K = F the leading error is c / n with no oscillating term, so the error
        # ratio between n and 2n is 2 + O(1/n). Observed: n * error is about -1.99 for n = 50..400.
        exact = float(oracle.black76_price_decimal(100.0, 100.0, 1.0, 1.0, 0.2, "call"))
        errors = [oracle.crr_price(100.0, 100.0, 1.0, 1.0, 0.2, "call", n) - exact for n in self.STEPS]
        for a, b in zip(errors, errors[1:]):
            self.assertTrue(1.9 <= a / b <= 2.1, errors)
        for n, e in zip(self.STEPS, errors):
            self.assertTrue(1.8 <= -n * e <= 2.1, (n, e))
        # The producer agrees with the converged tree to the tree's own O(1/n) error.
        self.assertLessEqual(abs(_price(100.0, 100.0, 1.0, 1.0, 0.2, "call") - oracle.crr_price(100.0, 100.0, 1.0, 1.0, 0.2, "call", 400)),
                             2.1 / 400)

    def test_off_the_money_error_stays_inside_a_one_over_n_envelope(self):
        # Away from the money the CRR error oscillates with the position of K between nodes, so it is not monotone in
        # n (K = 90 call: n * error = -0.19, 1.28, 0.85, 0.76 for n = 50..400). It stays within C / n; C = 2 here
        # (observed max |n * error| = 1.70, K = 115 put at n = 400, over n = 50..3200).
        for k, kind, d in ((90.0, "call", 1.0), (115.0, "put", 0.95)):
            exact = float(oracle.black76_price_decimal(100.0, k, d, 1.0, 0.2, kind))
            for n in self.STEPS:
                self.assertLessEqual(abs(oracle.crr_price(100.0, k, d, 1.0, 0.2, kind, n) - exact), 2.0 / n, (k, n))

    def test_tree_preserves_parity_exactly_in_the_model(self):
        # p is chosen so E[F_T] = F on the tree; parity is therefore exact up to the rounding of n + 1 weights.
        for n in self.STEPS:
            c = oracle.crr_price(100.0, 90.0, 0.95, 1.0, 0.2, "call", n)
            p = oracle.crr_price(100.0, 90.0, 0.95, 1.0, 0.2, "put", n)
            self.assertLessEqual(abs(c - p - 0.95 * 10.0), 1e-11)


class InvalidInputTests(unittest.TestCase):
    CASES = [  # (change, code, field)
        ({"volatility": "-0.2"}, "VALUE_RANGE", "volatility"),
        ({"volatility": "5.01"}, "VALUE_RANGE", "volatility"),
        ({"volatility": "NaN"}, "INVALID_DECIMAL", "volatility"),
        ({"volatility": "inf"}, "INVALID_DECIMAL", "volatility"),
        ({"volatility": 0.2}, "INVALID_DECIMAL", "volatility"),
        ({"volatility": "0.2000000000001"}, "INVALID_DECIMAL", "volatility"),  # 13 decimals exceeds the 12-place form
        ({"strike": "0"}, "VALUE_RANGE", "strike"),
        ({"strike": "-100"}, "VALUE_RANGE", "strike"),
        ({"strike": "1e2"}, "INVALID_DECIMAL", "strike"),
        ({"strike": " 100"}, "INVALID_DECIMAL", "strike"),
        ({"forward": "-1"}, "VALUE_RANGE", "forward"),
        ({"forward": "NaN"}, "INVALID_DECIMAL", "forward"),
        ({"discountFactor": "0"}, "VALUE_RANGE", "discountFactor"),
        ({"discountFactor": "-0.5"}, "VALUE_RANGE", "discountFactor"),
        ({"discountFactor": "NaN"}, "INVALID_DECIMAL", "discountFactor"),
        ({"yearFraction": "-1"}, "VALUE_RANGE", "yearFraction"),
        ({"optionType": "straddle"}, "OPTION_TYPE", "optionType"),
    ]

    def test_black76_greeks_refusal_codes_and_fields(self):
        for change, code, field in self.CASES:
            c = config(**change)
            before = deepcopy(c)
            with self.assertRaises(NumericalError) as raised:
                black76_greeks(c)
            self.assertEqual((raised.exception.code, raised.exception.field), (code, field), change)
            self.assertEqual(c, before)

    def test_black_forward_price_refuses_with_one_code(self):
        # observation: the float entry point reports every domain failure as PRICING_DOMAIN / black76, without naming
        # the offending argument.
        for args in [(100, 100, 1, 1, -0.2, "call"), (100, 100, 1, 1, float("nan"), "call"), ("100", 100, 1, 1, 0.2, "call"),
                     (100, 100, 0, 1, 0.2, "call"), (100, -1, 1, 1, 0.2, "call"), (-1, 100, 1, 1, 0.2, "call"),
                     (100, 100, 1, -1, 0.2, "call"), (100, 100, 1, 1, True, "call"), (100, 100, 1, 1, 0.2, "straddle"),
                     (100, 100, float("inf"), 1, 0.2, "call")]:
            with self.assertRaises(NumericalError) as raised:
                black_forward_price(*args)
            self.assertEqual((raised.exception.code, raised.exception.field), ("PRICING_DOMAIN", "black76"), args)
            with self.assertRaises(oracle.OracleDomainError):
                oracle.black76_price(*args)


class CalibrationTests(unittest.TestCase):
    def test_round_trip_price_to_iv_to_price(self):
        for k, kind, vol, d in itertools.product((80.0, 100.0, 125.0), KINDS, (0.05, 0.2, 0.6, 1.5), (0.97, 1.0)):
            price = oracle.black76_price(100.0, k, d, 1.0, vol, kind)
            mid = f"{price:.12f}"
            row = first_quote(strike=f"{k:g}", optionType=kind, discountFactor=repr(d), bid=mid, ask=mid)
            self.assertEqual(row["status"], "converged", (k, kind, vol, d))
            self.assertTrue(row["acceptedForCalibration"])
            iv = row["impliedVolatility"]
            # price -> iv -> price closes to the producer's own price tolerance (1e-10) ...
            self.assertLessEqual(abs(oracle.black76_price(100.0, k, d, 1.0, iv, kind) - float(mid)), 1e-10 + price_error_bound(100.0, k, d, 1.0, iv, kind))
            # ... and the recovered vol differs from the generating vol by at most (12-decimal quote rounding +
            # producer price tolerance + oracle rounding) / vega, plus the producer's vol tolerance.
            vega = oracle.black76_greeks(100.0, k, d, 1.0, vol, kind)["vegaPerUnitVol"]
            self.assertLessEqual(abs(iv - vol), (0.5e-12 + 1e-10 + 1e-12) / vega + 1e-10, (k, kind, vol, d, iv))
            status, oracle_iv = oracle.implied_vol(float(mid), 100.0, k, d, 1.0, kind)
            self.assertEqual(status, "converged")
            self.assertLessEqual(abs(iv - oracle_iv), (1e-10 + 1e-12) / vega + 1e-10)

    def test_quotes_outside_no_arbitrage_bounds_have_no_implied_vol(self):
        cases = [  # (quote fields, producer status, code, field, oracle input mid, oracle status)
            ({"strike": "80", "bid": "19", "ask": "19.5"}, "excluded_invalid_quote", "ASK_BELOW_INTRINSIC_BOUND", "ask", 19.25, "outside_no_arbitrage_bounds"),
            ({"bid": "100.5", "ask": "101"}, "excluded_invalid_quote", "BID_ABOVE_UPPER_BOUND", "bid", 100.75, "outside_no_arbitrage_bounds"),
            ({"bid": "99", "ask": "102"}, "excluded_invalid_quote", "MID_OUTSIDE_PRICE_BOUNDS", "bid/ask", 100.5, "outside_no_arbitrage_bounds"),
            ({"strike": "120", "optionType": "put", "bid": "19.5", "ask": "19.9"}, "excluded_invalid_quote", "ASK_BELOW_INTRINSIC_BOUND", "ask", 19.7, "outside_no_arbitrage_bounds"),
        ]
        for quote, status, code, field, mid, oracle_status in cases:
            row = first_quote(**quote)
            self.assertEqual((row["status"], row["code"], row["field"], row["acceptedForCalibration"]), (status, code, field, False), quote)
            self.assertNotIn("impliedVolatility", row)
            k, kind = float(quote.get("strike", "100")), quote.get("optionType", "call")
            self.assertEqual(oracle.implied_vol(mid, 100.0, k, 1.0, 1.0, kind), (oracle_status, None))

    def test_boundary_quotes_are_refused_not_clamped(self):
        # mid == D F: the call is worth the forward only as vol -> infinity, so no finite vol exists.
        row = first_quote(bid="100", ask="100")
        self.assertEqual((row["status"], row["acceptedForCalibration"], row["impliedVolatility"]), ("no_finite_implied_volatility", False, None))
        # mid within the price tolerance of D F: unidentifiable.
        row = first_quote(bid="99.99999999995", ask="99.99999999995")
        self.assertEqual((row["status"], row["impliedVolatility"]), ("upper_boundary_unidentifiable", None))
        # mid above the price at the solver's max vol (5): outside the bracket for both implementations.
        high = black_forward_price(100, 100, 1, 1, 5, "call")
        mid = f"{(high + 99.999999) / 2:.12f}"
        row = first_quote(bid=mid, ask=mid)
        self.assertEqual((row["status"], row["impliedVolatility"]), ("outside_solver_volatility_bracket", None))
        self.assertEqual(oracle.implied_vol(float(mid), 100.0, 100.0, 1.0, 1.0, "call"), ("outside_volatility_bracket", None))
        # observation: a quote exactly at discounted intrinsic away from the money is reported as
        # zero_volatility_boundary with illConditioned true (vega is exactly 0 there) and is not accepted; the status
        # string is not changed to ill_conditioned.
        row = first_quote(strike="80", bid="20", ask="20")
        self.assertEqual((row["status"], row["acceptedForCalibration"], row["illConditioned"], row["candidateImpliedVolatility"],
                          row["vegaPerAnnualizedVolatility"]), ("zero_volatility_boundary", False, True, 0.0, 0.0))
        self.assertEqual(oracle.implied_vol(20.0, 100.0, 80.0, 1.0, 1.0, "call"), ("zero_volatility_boundary", 0.0))
        # Expired quotes carry no volatility information.
        row = first_quote(expiryDate="2025-01-01", yearFraction="0", strike="80", bid="20", ask="20")
        self.assertEqual((row["status"], row["impliedVolatility"]), ("expired_no_identifiable_volatility", None))
        row = first_quote(expiryDate="2025-01-01", yearFraction="0", strike="80", bid="21", ask="21")
        self.assertEqual((row["status"], row["impliedVolatility"]), ("expired_price_mismatch", None))
        self.assertEqual(oracle.implied_vol(20.0, 100.0, 80.0, 1.0, 0.0, "call"), ("expired_no_volatility", None))

    def test_vega_near_zero_deep_otm_quote_is_ill_conditioned(self):
        # A deep out-of-the-money call (K = 3 F) quoted at 1e-12, the smallest positive 12-decimal price. A price
        # solution exists, but vega there is about 3.6e-10, so one quote quantum moves the vol by
        # 1e-12 / 3.6e-10 ~ 0.003. The producer flags this with minimumVega = 1e-9 and withholds the vol.
        row = first_quote(strike="300", bid="0.000000000001", ask="0.000000000001")
        self.assertEqual((row["status"], row["acceptedForCalibration"], row["illConditioned"], row["impliedVolatility"]),
                         ("ill_conditioned", False, True, None))
        candidate = row["candidateImpliedVolatility"]
        self.assertLess(row["vegaPerAnnualizedVolatility"], 1e-9)
        status, oracle_iv = oracle.implied_vol(1e-12, 100.0, 300.0, 1.0, 1.0, "call", price_tol=1e-22, vol_tol=1e-13)
        self.assertEqual(status, "converged")
        vega = oracle.black76_greeks(100.0, 300.0, 1.0, 1.0, oracle_iv, "call")["vegaPerUnitVol"]
        self.assertLess(vega, 1e-9)
        self.assertGreater(1e-12 / vega, 1e-3)  # vol uncertainty from one quote quantum: why refusal is justified
        # The producer's candidate still reproduces the quote: it is a valid root, only an unstable one.
        self.assertLessEqual(abs(oracle.black76_price(100.0, 300.0, 1.0, 1.0, candidate, "call") - 1e-12), 1e-10)
        self.assertLessEqual(abs(candidate - oracle_iv), 1e-10 / vega)


class NegativeControlTests(unittest.TestCase):
    """The comparator must reject corrupted producer outputs; otherwise agreement above would mean nothing."""

    def setUp(self):
        self.args = (110.0, 100.0, 0.97, 0.5, 0.25, "put")
        self.produced, _, _ = _greeks(*self.args)
        self.expected = oracle.black76_greeks(*self.args)
        self.tol = greek_rel_tol(110.0, 100.0, 0.5, 0.25)

    def test_clean_output_passes(self):
        self.assertEqual(oracle.compare(self.produced, self.expected, self.tol, 1e-300), [])

    def test_each_corruption_is_flagged_on_the_right_field(self):
        corruptions = {
            "flipped_delta_sign": ("deltaForward", lambda v: -v, "difference"),
            "call_delta_for_put": ("deltaForward", lambda v: v + 0.97, "difference"),
            "vega_relative_1e-6": ("vegaPerUnitVol", lambda v: v * (1 + 1e-6), "difference"),
            "gamma_dropped_discount": ("gammaForward", lambda v: v / 0.97, "difference"),
            "theta_nan": ("thetaPerYearFixedForwardDiscount", lambda v: float("nan"), "non_finite"),
            "theta_none": ("thetaPerYearFixedForwardDiscount", lambda v: None, "none_mismatch"),
        }
        for name, (key, corrupt, kind) in corruptions.items():
            bad = dict(self.produced)
            bad[key] = corrupt(bad[key])
            issues = oracle.compare(bad, self.expected, self.tol, 1e-300)
            self.assertEqual([(i[0], i[1]) for i in issues], [(key, kind)], name)
        bad = dict(self.produced)
        del bad["gammaForward"]
        self.assertEqual([(i[0], i[1]) for i in oracle.compare(bad, self.expected, self.tol, 1e-300)], [("gammaForward", "missing")])

    def test_corrupted_prices_fail_parity_and_reference_checks(self):
        f, k, d, t, vol = 110.0, 100.0, 0.97, 0.5, 0.25
        call, put = _price(f, k, d, t, vol, "call"), _price(f, k, d, t, vol, "put")
        bound = 8 * EPS * d * max(f, k)
        self.assertLessEqual(abs(call - put - d * (f - k)), bound)
        # Swapped legs, a dropped discount factor and an undiscounted put each break parity by far more than the bound.
        for c, p in ((put, call), (call / d, put / d), (call, put / d)):
            self.assertGreater(abs(c - p - d * (f - k)), 1e6 * bound)
        reference = float(oracle.black76_price_decimal(f, k, d, t, vol, "call"))
        bound = price_error_bound(f, k, d, t, vol, "call")
        self.assertGreater(abs(call * (1 + 1e-9) - reference), bound)
        self.assertGreater(abs(oracle.crr_price(f, k, d, t, vol, "call", 50) - reference), bound)


if __name__ == "__main__":
    unittest.main()
