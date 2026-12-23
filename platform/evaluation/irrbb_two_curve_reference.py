"""Exact two-curve IRRBB research reference for run-off bullet books."""

from dataclasses import dataclass
from fractions import Fraction
from typing import Literal, Sequence

VERSION = "irrbb-two-curve-reference-1.0.0"
PPM = 1_000_000


@dataclass(frozen=True)
class Bullet:
    instrument_id: str
    side: Literal["asset", "liability"]
    notional_minor: int
    maturity_periods: int
    current_coupon_ppm: int
    floating_margin_ppm: int | None = None


@dataclass(frozen=True)
class InterestRateResult:
    eve: Fraction
    nii: Fraction


def _bounded_integer(value: int, low: int, high: int, label: str) -> None:
    if type(value) is not int or not low <= value <= high:
        raise ValueError(f"{label} outside supported bounds")


def _factors(zeros: Sequence[int], shocks: Sequence[int], periods_per_year: int) -> list[Fraction]:
    scale = PPM * periods_per_year
    factors = [Fraction(1)]
    for t, (zero, shock) in enumerate(zip(zeros, shocks, strict=True), 1):
        _bounded_integer(zero, -50_000, 500_000, "annual nominal zero ppm")
        _bounded_integer(shock, -1000, 1000, "annual nominal shock bps")
        factors.append(Fraction(scale, scale + zero + 100 * shock) ** t)
    return factors


def run_off_two_curve(
    book: Sequence[Bullet], *, periods_per_year: int, nii_horizon_periods: int,
    discount_zeros_ppm: Sequence[int], projection_zeros_ppm: Sequence[int],
    discount_shock_bps: Sequence[int], projection_shock_bps: Sequence[int],
) -> dict[str, InterestRateResult]:
    """Return each signed EVE and NII and the exact portfolio total.

    The discount and single projection index have aligned periodic tenors.
    The first floating coupon is already fixed; later coupons use the implied
    one-period projection forward plus the annual nominal margin.
    """
    if type(periods_per_year) is not int or periods_per_year not in (1, 2, 4, 12):
        raise ValueError("unsupported periods per year")
    count = len(discount_zeros_ppm)
    _bounded_integer(count, 1, 120, "curve length")
    if any(len(vector) != count for vector in
           (projection_zeros_ppm, discount_shock_bps, projection_shock_bps)):
        raise ValueError("curves and shocks must share the same tenors")
    _bounded_integer(len(book), 1, 500, "book size")
    _bounded_integer(nii_horizon_periods, 1, count, "NII horizon")
    discount = _factors(discount_zeros_ppm, discount_shock_bps, periods_per_year)
    projection = _factors(projection_zeros_ppm, projection_shock_bps, periods_per_year)
    scale = PPM * periods_per_year
    rows = {}
    for instrument in book:
        key = instrument.instrument_id
        if not isinstance(key, str) or not key.strip() or key in rows or key == "portfolio":
            raise ValueError("invalid or duplicate instrument identity")
        if instrument.side not in ("asset", "liability"):
            raise ValueError("invalid instrument side")
        _bounded_integer(instrument.notional_minor, 1, 10**18, "notional minor")
        _bounded_integer(instrument.maturity_periods, 1, count, "maturity")
        _bounded_integer(instrument.current_coupon_ppm, -50_000, 500_000, "coupon ppm")
        margin = instrument.floating_margin_ppm
        if margin is not None:
            _bounded_integer(margin, -50_000, 500_000, "floating margin ppm")
        signed_notional = instrument.notional_minor * (1 if instrument.side == "asset" else -1)
        eve = signed_notional * discount[instrument.maturity_periods]
        nii = Fraction(0)
        for t in range(1, instrument.maturity_periods + 1):
            if t == 1 or margin is None:
                rate = Fraction(instrument.current_coupon_ppm, scale)
            else:
                rate = projection[t - 1] / projection[t] - 1 + Fraction(margin, scale)
            interest = signed_notional * rate
            eve += interest * discount[t]
            if t <= nii_horizon_periods:
                nii += interest
        rows[key] = InterestRateResult(eve, nii)
    rows["portfolio"] = InterestRateResult(
        sum(row.eve for row in rows.values()), sum(row.nii for row in rows.values())
    )
    return rows
