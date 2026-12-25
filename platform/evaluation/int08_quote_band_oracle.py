"""Single-expiry exact quote-band consistency for INT-08.04 reference fixtures."""

from dataclasses import dataclass
from datetime import date
from fractions import Fraction
from itertools import combinations
from typing import Literal

VERSION = "int08-quote-band-1.1.0"
MAX_STRIKES = 64


@dataclass(frozen=True)
class QuoteScope:
    currency: str
    as_of: date
    expiry: date
    forward: Fraction
    discount: Fraction


@dataclass(frozen=True)
class OptionQuote:
    strike: Fraction
    kind: Literal["call", "put"]
    bid: Fraction
    ask: Fraction


@dataclass(frozen=True)
class CallBand:
    strike: Fraction
    low: Fraction
    high: Fraction


@dataclass(frozen=True)
class QuoteBandResult:
    scope: QuoteScope
    status: Literal["feasible_on_grid", "empty_call_band", "shape_infeasible"]
    bands: tuple[CallBand, ...]
    envelope: tuple[Fraction, ...] | None
    violated_strikes: tuple[Fraction, ...]


def check_quote_bands(scope: QuoteScope, quotes: tuple[OptionQuote, ...]) -> QuoteBandResult:
    """Find a finite-grid convex call-price witness or prove the constraints infeasible."""
    if (len(scope.currency) != 3 or not scope.currency.isascii() or not scope.currency.isalpha()
            or not scope.currency.isupper()):
        raise ValueError("a single uppercase currency code is required")
    if type(scope.as_of) is not date or type(scope.expiry) is not date or scope.as_of >= scope.expiry:
        raise ValueError("expiry must follow the quote date")
    if not all(isinstance(value, Fraction) and value > 0 for value in (scope.forward, scope.discount)):
        raise ValueError("forward and discount must be positive exact rationals")
    if not 0 < len(quotes) <= 2 * MAX_STRIKES:
        raise ValueError("quote population exceeds the profile or is empty")

    limits: dict[Fraction, tuple[Fraction, Fraction]] = {}
    seen: set[tuple[Fraction, str]] = set()
    for quote in quotes:
        if quote.kind not in ("call", "put"):
            raise ValueError("unsupported option kind")
        if not all(isinstance(value, Fraction) for value in (quote.strike, quote.bid, quote.ask)):
            raise ValueError("strikes and quote prices must be exact rationals")
        if quote.strike <= 0 or not 0 <= quote.bid <= quote.ask:
            raise ValueError("invalid strike or quote band")
        key = (quote.strike, quote.kind)
        if key in seen:
            raise ValueError("duplicate strike and option kind")
        seen.add(key)
        parity = scope.discount * (scope.forward - quote.strike)
        low, high = limits.get(quote.strike, (max(0, parity), scope.discount * scope.forward))
        offset = parity if quote.kind == "put" else 0
        limits[quote.strike] = max(low, quote.bid + offset), min(high, quote.ask + offset)
    if len(limits) > MAX_STRIKES:
        raise ValueError("too many distinct strikes")

    bands = tuple(CallBand(k, *limits[k]) for k in sorted(limits))
    empty = tuple(band.strike for band in bands if band.low > band.high)
    if empty:
        return QuoteBandResult(scope, "empty_call_band", bands, None, empty)

    # For each slope the highest line below all upper quotes has this intercept.
    # Its maximum at a fixed strike is attained at a slope endpoint or line crossing.
    # A strike-zero call is the prepaid forward, so it joins the shape constraints without being a quote.
    prepaid = scope.discount * scope.forward
    grid = (CallBand(Fraction(0), prepaid, prepaid), *bands)
    slopes = {Fraction(0), -scope.discount}
    for left, right in combinations(grid, 2):
        slope = (right.high - left.high) / (right.strike - left.strike)
        if -scope.discount < slope < 0:
            slopes.add(slope)
    supports = tuple(
        (slope, min(band.high - slope * band.strike for band in grid)) for slope in slopes
    )
    envelope = tuple(max(b + slope * band.strike for slope, b in supports) for band in bands)
    violated = tuple(band.strike for band, call in zip(bands, envelope) if call < band.low)
    status = "shape_infeasible" if violated else "feasible_on_grid"
    return QuoteBandResult(scope, status, bands, envelope, violated)
