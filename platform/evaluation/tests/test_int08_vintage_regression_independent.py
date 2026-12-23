"""Independent checks of the #1644 as-of regression on seeded random vintages.

Nothing here reuses the oracle's arithmetic or its selection. The fit is compared with
* the raw-sum normal equations solved by Cramer's rule in exact rationals (tolerance: none, equality), and
* `statistics.linear_regression` in floating point (tolerance: 1e-9 relative or absolute, fixed before the first run).
Selection is compared with a replay that delivers records one at a time, in delivery order.
"""
from dataclasses import replace
from datetime import date, datetime, timedelta, timezone
from fractions import Fraction as F
import math
import random
import statistics
import unittest

from int08_vintage_regression_oracle import Vintage, fit_as_of

SEEDS = range(200)
FLOAT_TOLERANCE = 1e-9
PERIODS = tuple(date(2024, month, 1) for month in range(1, 9))
CUTOFF = datetime(2025, 1, 31, 12, tzinfo=timezone.utc)


def fit(rows, cutoff=CUTOFF):
    return fit_as_of(tuple(rows), factor_series="x", outcome_series="y", periods=PERIODS, cutoff=cutoff, training_ends=PERIODS[-1])


def instant(rng, low, high):
    return CUTOFF + timedelta(seconds=rng.randint(low, high))


def population(rng):
    """Up to three revisions per point, on both sides of the cutoff; every publication instant is distinct."""
    rows, used = [], set()
    for period in PERIODS:
        for series in ("x", "y"):
            for number in range(rng.randint(1, 3)):
                published = instant(rng, -20 * 86400, 5 * 86400)
                while published in used:
                    published += timedelta(seconds=1)
                used.add(published)
                available = published + timedelta(seconds=rng.choice([0, 1, 3600, 4 * 86400]))
                value = None if rng.random() < 0.05 else F(rng.randint(-10**6, 10**6), rng.choice([1, 7, 1000]))
                rows.append(Vintage(series, period, published, available, f"{series}{period.month}-{number}", value))
    rng.shuffle(rows)
    return rows


def replayed(rows, cutoff):
    """What a desk would hold: apply each delivery up to the cutoff, keeping the newest publication per point."""
    held = {}
    for row in sorted(rows, key=lambda row: row.available_at):
        if row.available_at <= cutoff:
            key = row.series, row.period_end
            if key not in held or row.published_at > held[key].published_at:
                held[key] = row
    return held


def pairs(rows, cutoff):
    held = replayed(rows, cutoff)
    found = [(held.get(("x", period)), held.get(("y", period))) for period in PERIODS]
    return [(x, y) for x, y in found if x and y and x.value is not None and y.value is not None]


class IndependentRegression(unittest.TestCase):
    def fits(self):
        """Each seed's rows and fit. Seeds with too few pairs must be refused, and are counted by the caller."""
        for seed in SEEDS:
            rng = random.Random(seed)
            rows = population(rng)
            if len(pairs(rows, CUTOFF)) < 2:
                with self.assertRaisesRegex(ValueError, "fewer than two"):
                    fit(rows)
                continue
            yield seed, rng, rows, fit(rows)

    def test_selection_fit_and_residuals_match_independent_calculations(self):
        checked = 0
        for seed, _, rows, got in self.fits():
            with self.subTest(seed=seed):
                chosen = pairs(rows, CUTOFF)
                self.assertEqual(got.used, tuple((x.period_end, x.revision, y.revision) for x, y in chosen))
                self.assertEqual(set(got.missing_periods), set(PERIODS) - {x.period_end for x, _ in chosen})
                xs, ys, n = [x.value for x, _ in chosen], [y.value for _, y in chosen], len(chosen)
                # [n, Sx; Sx, Sxx] [a; b] = [Sy; Sxy], from raw sums rather than centred ones.
                sx, sy, sxx, sxy = sum(xs), sum(ys), sum(x * x for x in xs), sum(x * y for x, y in zip(xs, ys))
                determinant = n * sxx - sx * sx
                self.assertEqual(got.slope, (n * sxy - sx * sy) / determinant)
                self.assertEqual(got.intercept, (sxx * sy - sx * sxy) / determinant)
                self.assertEqual(got.historical_mean, sy / n)
                self.assertEqual(got.residuals, tuple(y - got.predict(x) for x, y in zip(xs, ys)))
                # Orthogonality identifies the least-squares solution without solving for it.
                self.assertEqual((sum(got.residuals), sum(r * x for r, x in zip(got.residuals, xs))), (0, 0))
                total = sum(y * y for y in ys) - sy * sy / n
                self.assertEqual(got.r_squared, (total - got.sum_squared_errors) / total)
                slope, intercept = statistics.linear_regression([float(x) for x in xs], [float(y) for y in ys])
                for exact, value in ((got.slope, slope), (got.intercept, intercept)):
                    self.assertTrue(math.isclose(float(exact), value, rel_tol=FLOAT_TOLERANCE, abs_tol=FLOAT_TOLERANCE), (exact, value))
            checked += 1
        self.assertGreaterEqual(checked, 190)

    def test_nothing_after_the_cutoff_changes_the_fit(self):
        changed = 0
        for seed, rng, rows, before in self.fits():
            late = [i for i, row in enumerate(rows) if row.available_at > CUTOFF]
            mutated = list(rows)
            for i in late:
                changed += 1
                mutated[i] = replace(rows[i], value=F(rng.randint(-10**9, 10**9)), revision="rewritten")
            extra = [Vintage(series, period, CUTOFF + timedelta(seconds=1), CUTOFF + timedelta(seconds=1), "new", F(10**12))
                     for period in PERIODS for series in ("x", "y")]
            with self.subTest(seed=seed):
                self.assertEqual(fit(mutated + extra), before)
                self.assertEqual(fit([row for i, row in enumerate(rows) if i not in late]), before)
        self.assertGreater(changed, 500)

    def test_publication_and_delivery_each_count_at_the_exact_second(self):
        base = [Vintage(series, period, CUTOFF - timedelta(days=9), CUTOFF - timedelta(days=9), "r1", F(number * scale + 1))
                for number, period in enumerate(PERIODS) for series, scale in (("x", 1), ("y", 2))]
        second = timedelta(seconds=1)
        for published, available, visible in ((CUTOFF, CUTOFF, True), (CUTOFF - second, CUTOFF, True),
                                              (CUTOFF - second, CUTOFF + second, False), (CUTOFF + second, CUTOFF + second, False)):
            with self.subTest(published=published, available=available):
                got = fit(base + [Vintage("y", PERIODS[0], published, available, "r2", F(50))])
                self.assertEqual(got.used[0][2], "r2" if visible else "r1")


if __name__ == "__main__":
    unittest.main()
