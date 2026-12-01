"""All distinct dated IRRs on exact sparse day grids of polynomial degree <= 12."""

from __future__ import annotations

from datetime import date
from decimal import Decimal, localcontext
from fractions import Fraction
from functools import reduce
from math import gcd, isfinite

from .cash import NumericalError, checked
from .dated_returns import dated_irr
from .debt import _fields
from .discounting import periodic_irrs
from .fund_performance import fund_performance


def _fraction(value: dict) -> Fraction:
    return Fraction(int(value["numerator"]), int(value["denominator"]))


def sparse_dated_irrs(cash_by_date: dict[date, int]) -> dict:
    """Domain helper over validated same-currency, same-date-netted cash values."""
    if not isinstance(cash_by_date, dict) or len(cash_by_date) > 1001:
        raise NumericalError("DATED_FLOW_LIMIT", "cashByDate")
    for when, value in cash_by_date.items():
        if type(when) is not date or type(value) is not int:
            raise NumericalError("DATED_CASH_TYPE", "cashByDate")
        checked(value)
    rows = sorted((when, value) for when, value in cash_by_date.items() if value)
    signs = [1 if value > 0 else -1 for _, value in rows]
    changes = sum(a != b for a, b in zip(signs, signs[1:]))
    if changes <= 1:
        return {**dated_irr(cash_by_date), "method": "single_sign_change_ACT_365F"}
    origin = rows[0][0]
    offsets = [(when - origin).days for when, _ in rows]
    grid_days = reduce(gcd, offsets)
    degree = offsets[-1] // grid_days
    metadata = {
        "method": "all_roots_exact_sparse_day_polynomial",
        "dayCount": "ACT/365F",
        "gridDays": grid_days,
        "polynomialDegree": degree,
        "signChanges": changes,
        "distinctRoots": True,
        "annualRateUnit": "annual_ratio",
        "domain": "all_finite_real_rates_greater_than_minus_one",
    }
    if degree > 12:
        return {
            **metadata,
            "status": "unavailable",
            "reason": "sparse_day_polynomial_degree_limit",
            "annualRate": None,
            "roots": [],
        }
    flows = [0] * (degree + 1)
    for offset, (_, value) in zip(offsets, rows):
        flows[offset // grid_days] = value
    try:
        grid = periodic_irrs(flows, rate_decimal_places=36)
    except NumericalError as error:
        if error.code != "IRR_ISOLATION_LIMIT":
            raise
        return {
            **metadata,
            "status": "inconclusive",
            "reason": "exact_root_isolation_limit",
            "annualRate": None,
            "roots": [],
        }
    roots, acceptable = [], True
    with localcontext() as context:
        context.prec = 80
        exponent = Decimal(365) / grid_days

        def annualize(value: Fraction) -> Decimal:
            base = Decimal(value.numerator + value.denominator) / value.denominator
            return (base.ln() * exponent).exp() - 1

        for root in grid["roots"]:
            lower, upper = _fraction(root["lowerRate"]), _fraction(root["upperRate"])
            # Use the identical discount-factor midpoint as the exact residual.
            discount_midpoint = (1 / (1 + upper) + 1 / (1 + lower)) / 2
            grid_midpoint = 1 / discount_midpoint - 1
            annual = annualize(grid_midpoint)
            annual_low, annual_high = annualize(lower), annualize(upper)
            residual = _fraction(root["npvResidualMinorAtMidpoint"])
            width = annual_high - annual_low
            precision_ok = (
                annual > -1
                and width <= Decimal("1e-10")
                and abs(residual) <= Fraction(1, 10**8)
            )
            acceptable = acceptable and precision_ok
            displayed = float(annual)
            float_accurate = (
                isfinite(displayed)
                and displayed > -1
                and abs(Decimal.from_float(displayed) - annual) <= Decimal("1e-10")
            )
            roots.append(
                {
                    "annualRate": displayed if float_accurate else None,
                    "annualRateApproxDecimal": str(annual) if annual > -1 else None,
                    "logOnePlusAnnualRateApprox": str(
                        (
                            Decimal(grid_midpoint.numerator + grid_midpoint.denominator)
                            / grid_midpoint.denominator
                        ).ln()
                        * exponent
                    ),
                    "rateDisplayEncoding": (
                        "json_number_and_decimal" if float_accurate else "decimal_only"
                    ),
                    "annualLowerApproxDecimal": str(annual_low),
                    "annualUpperApproxDecimal": str(annual_high),
                    "annualRangeWidthApprox": str(width),
                    "annualizationPrecisionDigits": 80,
                    "annualizationIsNumericalApproximation": True,
                    "gridRateLowerExact": root["lowerRate"],
                    "gridRateUpperExact": root["upperRate"],
                    "npvResidualExactMinor": root["npvResidualMinorAtMidpoint"],
                    "precisionStatus": (
                        "within_declared_limits" if precision_ok else "inconclusive"
                    ),
                }
            )
    roots.sort(key=lambda root: Decimal(root["logOnePlusAnnualRateApprox"]))
    status = grid["status"] if acceptable else "inconclusive"
    return {
        **metadata,
        "status": status,
        "reason": (
            grid["reason"]
            if acceptable
            else "annualization_or_residual_precision_limit"
        ),
        "annualRate": roots[0]["annualRate"] if status == "unique" else None,
        "roots": roots,
        "exactDistinctRootCount": len(roots),
        "gridRateBracketTolerance": grid["rateBracketTolerance"],
        "annualRangeWidthLimit": "1e-10",
        "npvResidualAbsoluteLimitMinor": "1e-8",
    }


def fund_performance_with_sparse_irrs(config: dict) -> dict:
    _fields(config, {"performance", "irrPolicy"}, "fundPerformanceSparseIrr")
    if (
        config["irrPolicy"]
        != "all_roots_on_exact_sparse_day_grid_degree_at_most_twelve"
    ):
        raise NumericalError("UNSUPPORTED_DATED_IRR_POLICY", "irrPolicy")
    result = fund_performance(config["performance"])
    for basis in ("gross", "net"):
        cash = {
            date.fromisoformat(row["date"]): int(row["netAmountMinor"])
            for row in result[basis]["cashDates"]
        }
        result[basis]["irr"] = sparse_dated_irrs(cash)
    return {
        **result,
        "modelVersion": "fund-performance-sparse-irr-1.0.0",
        "irrPolicy": config["irrPolicy"],
    }
