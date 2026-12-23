"""Exact, single-factor as-of OLS reference for INT-08.06 synthetic fixtures."""

from dataclasses import dataclass
from datetime import date, datetime, timezone
from fractions import Fraction

VERSION = "int08-vintage-regression-1.0.0"


@dataclass(frozen=True)
class Vintage:
    series: str
    period_end: date
    published_at: datetime
    available_at: datetime
    revision: str
    value: Fraction | None


@dataclass(frozen=True)
class Regression:
    factor_series: str
    outcome_series: str
    cutoff: datetime
    training_ends: date
    used: tuple[tuple[date, str, str], ...]
    missing_periods: tuple[date, ...]
    intercept: Fraction
    slope: Fraction
    historical_mean: Fraction
    residuals: tuple[Fraction, ...]
    sum_squared_errors: Fraction
    r_squared: Fraction | None

    def predict(self, factor: Fraction) -> Fraction:
        if not isinstance(factor, Fraction):
            raise ValueError("factor must be an exact rational")
        return self.intercept + self.slope * factor


def _utc(instant: datetime) -> bool:
    return isinstance(instant, datetime) and instant.utcoffset() == timezone.utc.utcoffset(None)


def fit_as_of(
    rows: tuple[Vintage, ...],
    *,
    factor_series: str,
    outcome_series: str,
    periods: tuple[date, ...],
    cutoff: datetime,
    training_ends: date,
) -> Regression:
    """Fit complete periods by the latest published, available revision at cutoff."""
    if not _utc(cutoff):
        raise ValueError("cutoff must be UTC")
    if not factor_series or not outcome_series or factor_series == outcome_series:
        raise ValueError("distinct factor and outcome series are required")
    if type(training_ends) is not date or not periods or any(type(day) is not date for day in periods):
        raise ValueError("training period dates are required")
    if (training_ends >= cutoff.date() or tuple(sorted(set(periods))) != periods
            or periods[-1] > training_ends):
        raise ValueError("periods must be unique, sorted, and within the completed training window")

    chosen: dict[tuple[str, date], list[Vintage]] = {}
    eligible = set(periods)
    for row in rows:
        if row.series not in (factor_series, outcome_series) or row.period_end not in eligible:
            continue
        if not _utc(row.published_at) or not _utc(row.available_at):
            raise ValueError("publication and availability must be UTC")
        if row.published_at > cutoff or row.available_at > cutoff:
            continue
        if (row.published_at > row.available_at or row.period_end > row.published_at.date()
                or not row.revision or (row.value is not None and not isinstance(row.value, Fraction))):
            raise ValueError("invalid visible vintage")
        chosen.setdefault((row.series, row.period_end), []).append(row)

    def latest(series: str, day: date) -> Vintage | None:
        candidates = chosen.get((series, day), [])
        if not candidates:
            return None
        stamp = max((row.published_at, row.available_at) for row in candidates)
        revisions = {row for row in candidates if (row.published_at, row.available_at) == stamp}
        if len(revisions) != 1:
            raise ValueError("ambiguous visible vintage")
        return revisions.pop()

    used, missing, xs, ys = [], [], [], []
    for period in periods:
        factor, outcome = latest(factor_series, period), latest(outcome_series, period)
        if factor is None or outcome is None or factor.value is None or outcome.value is None:
            missing.append(period)
            continue
        used.append((period, factor.revision, outcome.revision))
        xs.append(factor.value)
        ys.append(outcome.value)
    if len(xs) < 2:
        raise ValueError("fewer than two complete training periods")

    mean_x, mean_y = sum(xs) / len(xs), sum(ys) / len(ys)
    variance_x = sum((x - mean_x) ** 2 for x in xs)
    if variance_x == 0:
        raise ValueError("constant training factor")
    slope = sum((x - mean_x) * (y - mean_y) for x, y in zip(xs, ys)) / variance_x
    intercept = mean_y - slope * mean_x
    residuals = tuple(y - intercept - slope * x for x, y in zip(xs, ys))
    sse = sum(r * r for r in residuals)
    sst = sum((y - mean_y) ** 2 for y in ys)
    return Regression(
        factor_series, outcome_series, cutoff, training_ends, tuple(used), tuple(missing),
        intercept, slope, mean_y, residuals, sse, 1 - sse / sst if sst else None,
    )
