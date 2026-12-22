"""Independent hand examples and exhaustive integer lattice checks for quote bands."""

from dataclasses import replace
from datetime import date
from fractions import Fraction as F
from itertools import product
import unittest

from int08_quote_band_oracle import OptionQuote, QuoteScope, check_quote_bands


SCOPE = QuoteScope("USD", date(2025, 1, 1), date(2025, 7, 1), F(100), F(".95"))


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
        self.assertEqual(result.envelope, (F("10.5"), F(1)))
        self.assertEqual(result.violated_strikes, (F(100),))

    def test_valid_bid_ask_vector_exists_even_with_inconsistent_midpoints(self):
        result = check_quote_bands(SCOPE, (quote(100, 2, 4), quote(110, 3, 6)))
        self.assertEqual(result.status, "feasible_on_grid")
        self.assertEqual(result.envelope, (F(4), F(4)))

    def test_shape_against_exhaustive_exact_lattice(self):
        # At equal strike spacing and D=1 all possible envelope knots in this
        # three-strike case lie on the half-integer price lattice.
        scope = replace(SCOPE, discount=F(1))
        intervals = ((0, 0), (0, 1), (1, 2), (2, 3))
        for quote_intervals in product(intervals, repeat=3):
            quotes = tuple(quote(100 + n, low, high) for n, (low, high) in enumerate(quote_intervals))
            values = (tuple(F(i, 2) for i in range(2 * low, 2 * high + 1))
                      for low, high in quote_intervals)
            feasible = any(-1 <= b - a <= c - b <= 0 for a, b, c in product(*values))
            observed = check_quote_bands(scope, quotes)
            with self.subTest(quote_intervals=quote_intervals):
                self.assertEqual(observed.status == "feasible_on_grid", feasible)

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
