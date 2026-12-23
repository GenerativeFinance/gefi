"""GF-M40 ACT/365F performance with an authoritative decimal IRR."""

from datetime import date
from decimal import Decimal, localcontext

from .fund_performance import fund_performance as measure


def _decimal_irr(irr: dict, cash_dates: list[dict]) -> dict:
    if irr["status"] != "unique":
        return irr

    # The original solver's accepted log-midpoint is one endpoint of its final
    # bracket. Reprice both decimal endpoints against the original dated cash.
    cash = [
        (date.fromisoformat(row["date"]), int(row["netAmountMinor"]))
        for row in cash_dates
        if int(row["netAmountMinor"])
    ]
    origin = cash[0][0]
    with localcontext() as context:
        context.prec = 90
        timed = [(Decimal((when - origin).days) / 365, amount) for when, amount in cash]

        def residual(rate):
            return sum((amount / (1 + rate) ** years for years, amount in timed), Decimal(0))

        endpoints = (Decimal(irr["lowerAnnualRate"]), Decimal(irr["upperAnnualRate"]))
        candidates = [(rate, residual(rate)) for rate in endpoints]
        rate, npv = min(candidates, key=lambda candidate: abs(candidate[1]))
        if abs(npv) > Decimal(irr["npvAbsoluteToleranceMinor"]):
            return {
                "status": "inconclusive",
                "reason": "decimal_export_residual_outside_tolerance",
                "annualRate": None,
            }
        return {**irr, "annualRate": str(rate), "npvResidualMinor": str(npv)}


def fund_performance(config: dict) -> dict:
    result = measure(config)
    for name in ("gross", "net"):
        series = result[name]
        series["irr"] = _decimal_irr(series["irr"], series["cashDates"])
    result["modelVersion"] = "fund-performance-1.0.1"
    return result
