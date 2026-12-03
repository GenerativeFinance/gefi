"""Bounded ACT/365F IRR for cash sequences with exactly one sign change."""

from __future__ import annotations

from decimal import Decimal, localcontext


def dated_irr(cash_by_date: dict) -> dict:
    rows = sorted((d, c) for d, c in cash_by_date.items() if c)
    signs = [1 if c > 0 else -1 for _, c in rows]
    changes = sum(a != b for a, b in zip(signs, signs[1:]))
    if not rows:
        return {
            "status": "undefined",
            "reason": "identically_zero_cashflows",
            "annualRate": None,
        }
    if not changes:
        return {
            "status": "undefined",
            "reason": "no_opposite_sign_cashflows",
            "annualRate": None,
        }
    if changes > 1:
        return {
            "status": "unavailable",
            "reason": "nonconventional_cashflows_require_all_root_method",
            "annualRate": None,
            "signChanges": changes,
        }
    with localcontext() as context:
        context.prec = 70
        origin = rows[0][0]
        timed = [(Decimal((d - origin).days) / 365, Decimal(c)) for d, c in rows]

        def value(log_rate):
            return sum((c * (-log_rate * t).exp() for t, c in timed), Decimal(0))

        lo, hi = Decimal(-32), Decimal(32)
        left, right = value(lo), value(hi)
        if left * right > 0:
            return {
                "status": "inconclusive",
                "reason": "root_outside_declared_log_rate_bounds",
                "annualRate": None,
            }
        for iteration in range(256):
            mid = (lo + hi) / 2
            residual = value(mid)
            if left * residual <= 0:
                hi = mid
            else:
                lo = mid
                left = residual
            lower, upper = lo.exp() - 1, hi.exp() - 1
            if upper - lower <= Decimal("1e-12") and abs(residual) <= Decimal("1e-8"):
                return {
                    "status": "unique",
                    "annualRate": float(mid.exp() - 1),
                    "dayCount": "ACT/365F",
                    "lowerAnnualRate": str(lower),
                    "upperAnnualRate": str(upper),
                    "npvResidualMinor": str(residual),
                    "iterations": iteration + 1,
                    "rateAbsoluteTolerance": "1e-12",
                    "npvAbsoluteToleranceMinor": "1e-8",
                    "logOnePlusRateBounds": ["-32", "32"],
                }
        return {
            "status": "inconclusive",
            "reason": "iteration_or_residual_limit",
            "annualRate": None,
        }
