"""Exact regular-grid discounting and distinct real IRRs via rational Sturm counts."""

from __future__ import annotations

from fractions import Fraction

from .cash import NumericalError, integer


def ratio(value: Fraction) -> dict:
    return {"numerator": str(value.numerator), "denominator": str(value.denominator)}


def npv(flows: list[int], rate_ppm: int) -> Fraction:
    integer(rate_ppm, -999_999, 10_000_000, "discountRatePpmPerPeriod")
    factor = Fraction(1_000_000 + rate_ppm, 1_000_000)
    return sum((Fraction(c) / factor**i for i, c in enumerate(flows)), Fraction(0))


def _trim(p):
    p = list(p)
    while len(p) > 1 and p[-1] == 0:
        p.pop()
    return p


def _remainder(a, b):
    a = _trim(a)
    while len(a) >= len(b) and any(a):
        factor, shift = a[-1] / b[-1], len(a) - len(b)
        for i, value in enumerate(b):
            a[i + shift] -= factor * value
        a = _trim(a)
    return a


def _quotient(a, b):
    a = list(a)
    q = [Fraction(0)] * (len(a) - len(b) + 1)
    while len(a) >= len(b) and any(a):
        factor, shift = a[-1] / b[-1], len(a) - len(b)
        q[shift] = factor
        for i, value in enumerate(b):
            a[i + shift] -= factor * value
        a = _trim(a)
    assert not any(a)
    return _trim(q)


def _value(p, x):
    total = Fraction(0)
    for c in reversed(p):
        total = total * x + c
    return total


def periodic_irrs(flows: list[int], *, rate_decimal_places: int = 12) -> dict:
    integer(rate_decimal_places, 12, 48, "rateDecimalPlaces")
    rate_tolerance = Fraction(1, 10**rate_decimal_places)
    if not 1 <= len(flows) <= 13:
        raise NumericalError("IRR_DEGREE_LIMIT", "cashFlowsMinor")
    original = [Fraction(c) for c in flows]
    p = _trim(original)
    if not any(p):
        return {"status": "undefined", "reason": "identically_zero_npv", "roots": []}
    while len(p) > 1 and p[0] == 0:
        p.pop(0)  # x=0 is an infinite rate, outside r > -1.
    if len(p) == 1:
        return {"status": "none", "reason": "no_finite_real_irr", "roots": []}

    def sturm(poly):
        sequence = [poly, [i * poly[i] for i in range(1, len(poly))]]
        while True:
            remainder = _remainder(sequence[-2], sequence[-1])
            if not any(remainder):
                return sequence
            # Positive normalization preserves variations and controls growth.
            scale = abs(remainder[-1])
            sequence.append([-c / scale for c in remainder])

    sequence = sturm(p)
    if len(sequence[-1]) > 1:
        p = _quotient(p, sequence[-1])
        sequence = sturm(p)  # Square-free boundaries have well-defined variations.

    def variations(x):
        signs = [1 if v > 0 else -1 for row in sequence if (v := _value(row, x)) != 0]
        return sum(a != b for a, b in zip(signs, signs[1:]))

    # Cauchy bound strictly exceeds every positive polynomial root.
    upper = 1 + max(abs(c / p[-1]) for c in p[:-1])
    pending = [(Fraction(0), upper, variations(0), variations(upper), 0)]
    roots = []
    while pending:
        lo, hi, va, vb, depth = pending.pop()
        count = va - vb
        if count == 0:
            continue
        if depth > 256:
            raise NumericalError("IRR_ISOLATION_LIMIT", "cashFlowsMinor")
        if count == 1 and lo > 0 and 1 / lo - 1 / hi <= rate_tolerance:
            x = (lo + hi) / 2
            roots.append(
                {
                    "ratePerPeriod": float(1 / x - 1),
                    "lowerRate": ratio(1 / hi - 1),
                    "upperRate": ratio(1 / lo - 1),
                    "npvResidualMinorAtMidpoint": ratio(_value(original, x)),
                }
            )
            continue
        middle = (lo + hi) / 2
        vm = variations(middle)
        pending.extend(
            [(lo, middle, va, vm, depth + 1), (middle, hi, vm, vb, depth + 1)]
        )
    roots.sort(key=lambda row: row["ratePerPeriod"])
    return {
        "status": "unique" if len(roots) == 1 else "multiple" if roots else "none",
        "reason": None if roots else "no_finite_real_irr",
        "roots": roots,
        "domain": "all_finite_real_rates_greater_than_minus_one",
        "rateUnit": "ratio_per_period",
        "distinctRoots": True,
        "rateBracketTolerance": "0." + "0" * (rate_decimal_places - 1) + "1",
    }
