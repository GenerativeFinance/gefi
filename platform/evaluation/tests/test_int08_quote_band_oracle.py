"""Independent hand examples and exact elimination checks for quote bands."""

from dataclasses import replace
from datetime import date
from fractions import Fraction as F
from itertools import product
import unittest

from int08_quote_band_oracle import OptionQuote, QuoteScope, check_quote_bands


SCOPE = QuoteScope("USD", date(2025, 1, 1), date(2025, 7, 1), F(100), F(".95"))


def solvable(rows):
    """Fourier-Motzkin elimination: does any x satisfy every row (c0, c1, ..., b), read as c0*x0 + c1*x1 + ... <= b?"""
    while len(rows[0]) > 1:
        upper, lower = [r for r in rows if r[0] > 0], [r for r in rows if r[0] < 0]
        rows = [r[1:] for r in rows if r[0] == 0] + [
            tuple(a / u[0] - b / v[0] for a, b in zip(u[1:], v[1:])) for u in upper for v in lower]
        if not rows:
            return True
    return all(b >= 0 for (b,) in rows)


def quote(strike, bid, ask, kind="call"):
    return OptionQuote(F(strike), kind, F(bid), F(ask))


class TestQuoteBands(unittest.TestCase):
    def test_parity_intersection_and_convex_witness(self):
        quotes = (quote(90, 11, 13), quote(90, 2, 3, "put"), quote(100, 5, 8), quote(120, 1, 3))
        result = check_quote_bands(SCOPE, quotes)
        self.assertEqual(result.status, "feasible_on_grid")
        self.assertEqual((result.bands[0].low, result.bands[0].high), (F("11.5"), F("12.5")))
        self.assertEqual(result.envelope, (F("12.5"), F(8), F(3)))
        self.assertEqual(result, check_quote_bands(SCOPE, tuple(reversed(quotes))))

    def test_empty_bands_distinguish_parity_and_intrinsic_conflict(self):
        for pair in ((quote(90, 11, 11), quote(90, 2, 3, "put")), (quote(90, 8, 9),)):
            with self.subTest(quotes=pair):
                result = check_quote_bands(SCOPE, pair)
                self.assertEqual(result.status, "empty_call_band")
                self.assertEqual(result.violated_strikes, (F(90),))
                self.assertIsNone(result.envelope)

    def test_middle_call_above_nonuniform_butterfly_bound(self):
        result = check_quote_bands(SCOPE, (quote(100, 8, 9), quote(110, "7.25", 8), quote(140, 1, 1)))
        self.assertEqual(result.status, "shape_infeasible")
        # 1/4 of the strike gap has elapsed, so the highest middle price is .75*9 + .25*1.
        self.assertEqual(result.envelope, (F(9), F(7), F(1)))
        self.assertEqual(result.violated_strikes, (F(110),))

    def test_envelope_adjusts_quotes_across_vertical_bounds(self):
        result = check_quote_bands(SCOPE, (quote(100, 1, 1), quote(110, 2, 2)))
        self.assertEqual(result.status, "shape_infeasible")
        self.assertEqual(result.envelope, (F(1), F(1)))
        self.assertEqual(result.violated_strikes, (F(110),))
        result = check_quote_bands(SCOPE, (quote(100, 11, 11), quote(110, 1, 1)))
        # A strike-zero call costs DF = 95. The chord from (0, 95) to (110, 1) is 105/11 at strike 100.
        self.assertEqual(result.envelope, (F(105, 11), F(1)))
        self.assertEqual(result.violated_strikes, (F(100),))

    def test_valid_bid_ask_vector_exists_even_with_inconsistent_midpoints(self):
        result = check_quote_bands(SCOPE, (quote(100, 2, 4), quote(110, 3, 6)))
        self.assertEqual(result.status, "feasible_on_grid")
        self.assertEqual(result.envelope, (F(4), F(4)))

    def test_butterfly_with_the_prepaid_forward(self):
        # With D=1 and F=100, holding 1/6 of the forward and 5/6 of the 60 call costs 250/3 and always pays at
        # least the 50 call. A 50 call at 90 is therefore an arbitrage, although 90 to 80 is a legal vertical spread.
        scope = replace(SCOPE, discount=F(1))
        result = check_quote_bands(scope, (quote(50, 90, 90), quote(60, 80, 80)))
        self.assertEqual((result.status, result.envelope), ("shape_infeasible", (F(250, 3), F(80))))
        # Put parity gives the same calls: P = C - (F - K).
        puts = (quote(50, 40, 40, "put"), quote(60, 40, 40, "put"))
        self.assertEqual(check_quote_bands(scope, puts).status, "shape_infeasible")
        self.assertEqual(check_quote_bands(scope, (quote(50, 83, 83), quote(60, 80, 80))).status, "feasible_on_grid")

    def test_shape_against_exact_elimination(self):
        scope = replace(SCOPE, discount=F(1))
        intervals = ((0, 0), (0, 1), (1, 2), (2, 3))
        outcomes = set()
        for strikes in ((100, 101, 102), (97, 100, 107)):
            x, y, z = map(F, strikes)
            for quote_intervals in product(intervals, repeat=3):
                quotes = tuple(quote(k, low, high) for k, (low, high) in zip(strikes, quote_intervals))
                rows = []
                for n, (k, (low, high)) in enumerate(zip((x, y, z), quote_intervals)):
                    unit = tuple(F(i == n) for i in range(3))
                    rows += [(*unit, F(high)), (*(-u for u in unit), -max(F(low), 100 - k))]
                rows += [(1 / (y - x), -1 / (y - x), F(0), F(1)),  # slopes: at least -D, rising, at most zero
                         (-1 / (y - x), 1 / (y - x) + 1 / (z - y), -1 / (z - y), F(0)),
                         (F(0), -1 / (z - y), 1 / (z - y), F(0)),
                         (1 / x + 1 / (y - x), -1 / (y - x), F(0), 100 / x)]  # and rising from the prepaid forward
                feasible = solvable(rows)
                outcomes.add(feasible)
                with self.subTest(strikes=strikes, quote_intervals=quote_intervals):
                    self.assertEqual(check_quote_bands(scope, quotes).status == "feasible_on_grid", feasible)
        self.assertEqual(outcomes, {True, False})

    def test_invalid_profile_and_quotes_fail(self):
        for scope in (replace(SCOPE, currency="usd"), replace(SCOPE, expiry=SCOPE.as_of),
                      replace(SCOPE, forward=F(0))):
            with self.subTest(scope=scope), self.assertRaises(ValueError):
                check_quote_bands(scope, (quote(100, 1, 2),))
        for quotes in ((), (quote(100, 2, 1),), (quote(0, 1, 1),),
                       (quote(100, 1, 1, "digital"),), (quote(100, 1, 1), quote(100, 2, 2)),
                       tuple(quote(100 + n, 1, 1) for n in range(65))):
            with self.subTest(count=len(quotes)), self.assertRaises(ValueError):
                check_quote_bands(SCOPE, quotes)
