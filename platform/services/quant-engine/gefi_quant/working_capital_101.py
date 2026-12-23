"""Candidate successor enforcing the declared int64 working-capital cash effect."""

from .cash import amount
from .working_capital import forecast_working_capital, working_capital_period


VERSION = "working-capital-1.0.1"


def _checked_period(result: dict) -> dict:
    amount(result["workingCapitalCashEffectMinor"], "workingCapitalCashEffectMinor")
    return {**result, "modelVersion": VERSION}


def working_capital_period_101(config: dict) -> dict:
    return _checked_period(working_capital_period(config))


def forecast_working_capital_101(config: dict) -> dict:
    result = forecast_working_capital(config)
    return {
        **result,
        "modelVersion": VERSION,
        "periods": [_checked_period(period) for period in result["periods"]],
    }
