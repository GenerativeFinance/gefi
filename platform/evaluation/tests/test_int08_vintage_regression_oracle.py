"""Closed-form and mutation checks for the synthetic as-of regression."""

from dataclasses import replace
from datetime import date, datetime, timezone
from fractions import Fraction as F
import unittest

from int08_vintage_regression_oracle import Vintage, fit_as_of


def utc(day: int) -> datetime:
    return datetime(2025, 1, day, tzinfo=timezone.utc)


PERIODS = tuple(date(2024, month, 1) for month in range(1, 5))
ROWS = tuple(
    Vintage(series, day, utc(1), utc(2), f"{series}-original", F(value, 100))
    for day, x, y in zip(PERIODS, (1, 2, 3, 4), (4, 4, 6, 10))
    for series, value in (("factor", x), ("return", y))
)


def fit(rows=ROWS, cutoff=utc(5), periods=PERIODS):
    return fit_as_of(
        rows, factor_series="factor", outcome_series="return", periods=periods,
        cutoff=cutoff, training_ends=PERIODS[-1],
    )


class TestAsOfRegression(unittest.TestCase):
    def test_hand_solution_and_orthogonal_residuals(self):
        result = fit()
        self.assertEqual((result.intercept, result.slope), (F(1, 100), F(2)))
        self.assertEqual(result.historical_mean, F(3, 50))
        self.assertEqual(result.residuals, (F(".01"), F("-.01"), F("-.01"), F(".01")))
        self.assertEqual(result.sum_squared_errors, F(1, 2500))
        self.assertEqual(result.r_squared, F(5, 6))
        self.assertEqual(result.predict(F(".05")), F(".11"))
        self.assertEqual(sum(result.residuals), 0)
        self.assertEqual(sum(F(i, 100) * r for i, r in enumerate(result.residuals, 1)), 0)

    def test_revised_publication_and_delayed_delivery_cannot_change_past_fit(self):
        revision = replace(ROWS[1], published_at=utc(4), available_at=utc(6),
                           revision="return-revised", value=F(".08"))
        unpublished = replace(ROWS[0], published_at=utc(7), available_at=utc(7),
                              revision="factor-unpublished", value=F("4"))
        self.assertEqual(fit(ROWS + (revision, unpublished)), fit())
        self.assertEqual(fit(ROWS + (replace(revision, value=F(-8)), unpublished)), fit())
        visible = fit(ROWS + (revision, unpublished), cutoff=utc(6))
        self.assertEqual(visible.used[0], (PERIODS[0], "factor-original", "return-revised"))
        self.assertEqual((visible.intercept, visible.slope), (F(".05"), F(".8")))

    def test_revisions_are_order_independent_and_latest_missing_is_not_backfilled(self):
        withheld = replace(ROWS[1], published_at=utc(3), available_at=utc(3),
                           revision="return-withdrawn", value=None)
        rows = ROWS + (withheld,)
        result = fit(rows)
        self.assertEqual(result, fit(tuple(reversed(rows))))
        self.assertEqual(result.missing_periods, PERIODS[:1])
        self.assertEqual(result.historical_mean, F(1, 15))
        self.assertEqual(result.slope, F(3))

    def test_ambiguous_visible_stamp_fails_but_identical_delivery_is_idempotent(self):
        self.assertEqual(fit(ROWS + (ROWS[0],)), fit())
        with self.assertRaisesRegex(ValueError, "ambiguous visible"):
            fit(ROWS + (replace(ROWS[0], revision="competing", value=F(2)),))

    def test_missing_and_constant_populations_remain_explicit(self):
        self.assertEqual(fit(ROWS[:-1]).missing_periods, PERIODS[-1:])
        with self.assertRaisesRegex(ValueError, "fewer than two"):
            fit(ROWS[:2])
        constant_factor = tuple(replace(r, value=F(0)) if r.series == "factor" else r for r in ROWS)
        with self.assertRaisesRegex(ValueError, "constant training factor"):
            fit(constant_factor)
        constant_outcome = tuple(replace(r, value=F(".03")) if r.series == "return" else r for r in ROWS)
        result = fit(constant_outcome)
        self.assertEqual((result.intercept, result.slope), (F(".03"), F(0)))
        self.assertIsNone(result.r_squared)

    def test_invalid_window_clock_and_visible_value_fail(self):
        with self.assertRaisesRegex(ValueError, "completed training window"):
            fit(periods=tuple(reversed(PERIODS)))
        with self.assertRaisesRegex(ValueError, "cutoff must be UTC"):
            fit(cutoff=datetime(2025, 1, 5))
        with self.assertRaisesRegex(ValueError, "invalid visible vintage"):
            fit((replace(ROWS[0], published_at=utc(3)),) + ROWS[1:])
        with self.assertRaisesRegex(ValueError, "invalid visible vintage"):
            fit((replace(ROWS[0], value=.01),) + ROWS[1:])
