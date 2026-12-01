"""GF-M32 exact required-return sensitivity; not a prediction of fair value."""

from __future__ import annotations

from fractions import Fraction

from .cash import (
    NumericalError,
    amount,
    checked,
    day,
    format_money,
    integer,
    round_even,
)
from .debt import _fields, _nonnegative
from .discounting import ratio


def vc_valuation(config: dict) -> dict:
    _fields(
        config,
        {
            "currency",
            "minorDigits",
            "valuationDate",
            "exitDate",
            "investmentMinor",
            "exitMetricMinor",
            "metricBasis",
            "exitMultiplePpm",
            "exitNetDebtMinor",
            "equityPolicy",
            "target",
            "dilutionRounds",
        },
        "vcValuation",
    )
    format_money("0", config["currency"], config["minorDigits"])
    start, end = day(config["valuationDate"], "valuationDate"), day(
        config["exitDate"], "exitDate"
    )
    if end <= start:
        raise NumericalError("EXIT_DATE_ORDER", "exitDate")
    if (
        config["metricBasis"] not in ("revenue", "ebitda")
        or config["equityPolicy"] != "enterprise_less_net_debt_floor_zero"
    ):
        raise NumericalError("VALUATION_POLICY", "policy")
    investment = _nonnegative(config["investmentMinor"], "investmentMinor")
    if investment == 0:
        raise NumericalError("POSITIVE_INVESTMENT_REQUIRED", "investmentMinor")
    metric = _nonnegative(config["exitMetricMinor"], "exitMetricMinor")
    multiple = integer(config["exitMultiplePpm"], 1, 1_000_000_000, "exitMultiplePpm")
    enterprise = Fraction(metric * multiple, 1_000_000)
    net_debt = amount(config["exitNetDebtMinor"], "exitNetDebtMinor")
    exit_equity = max(Fraction(0), enterprise - net_debt)
    target = config["target"]
    _fields(target, {"kind", "valuePpm", "dayCount"}, "target")
    if target["kind"] == "moic" and target["dayCount"] == "not_applicable":
        goal = Fraction(
            integer(target["valuePpm"], 1, 1_000_000_000, "targetMoicPpm"), 1_000_000
        )
    elif (
        target["kind"] == "annual_rate" and target["dayCount"] == "ACT/365F_whole_years"
    ):
        days = (end - start).days
        if days % 365 or days > 365 * 50:
            raise NumericalError("WHOLE_365_DAY_YEARS_REQUIRED", "exitDate")
        rate = integer(target["valuePpm"], -999_999, 10_000_000, "annualRatePpm")
        goal = Fraction(1_000_000 + rate, 1_000_000) ** (days // 365)
    else:
        raise NumericalError("TARGET_TERMS_REQUIRED", "target")
    rounds = config["dilutionRounds"]
    if not isinstance(rounds, list) or len(rounds) > 50:
        raise NumericalError("DILUTION_LIMIT", "dilutionRounds")
    retention, previous, path = Fraction(1), start, []
    for row in rounds:
        _fields(row, {"date", "dilutionPpm"}, "dilutionRound")
        when = day(row["date"], "date")
        if not previous < when < end:
            raise NumericalError("DILUTION_DATE_ORDER", "date")
        previous = when
        dilution = integer(row["dilutionPpm"], 0, 1_000_000, "dilutionPpm")
        retention *= Fraction(1_000_000 - dilution, 1_000_000)
        path.append({"date": when.isoformat(), "retention": ratio(retention)})
    metadata = {
        "model": "GF-M32",
        "modelVersion": "vc-valuation-1.0.0",
        "experimentStatus": "not_run",
        "assurance": "unsupported_complete_workload",
        "currency": config["currency"],
        "minorDigits": config["minorDigits"],
        "exitEnterpriseValueExactMinor": ratio(enterprise),
        "exitEquityValueExactMinor": ratio(exit_equity),
        "targetMoic": ratio(goal),
        "retention": ratio(retention),
        "dilutionPath": path,
    }
    if exit_equity == 0 or retention == 0:
        return {
            **metadata,
            "computationStatus": "undefined",
            "reason": "no_exit_equity" if exit_equity == 0 else "full_future_dilution",
            "impliedPreMoneyMinor": None,
            "impliedPostMoneyMinor": None,
            "requiredCurrentOwnership": None,
        }
    post = exit_equity * retention / goal
    pre = post - investment
    current = Fraction(investment) / post
    ownership_at_exit = current * retention
    post_rounded = checked(round_even(post.numerator, post.denominator))
    pre_rounded = checked(post_rounded - investment)
    return {
        **metadata,
        "computationStatus": "computed",
        "feasibility": "feasible" if current <= 1 else "infeasible_ownership_above_one",
        "impliedPostMoneyExactMinor": ratio(post),
        "impliedPreMoneyExactMinor": ratio(pre),
        "impliedPostMoneyMinor": str(post_rounded),
        "impliedPreMoneyMinor": str(pre_rounded),
        "requiredCurrentOwnership": ratio(current),
        "requiredExitOwnership": ratio(ownership_at_exit),
        "prePlusInvestmentResidualMinor": str(pre_rounded + investment - post_rounded),
        "targetProceedsResidualExactMinor": ratio(
            exit_equity * ownership_at_exit - investment * goal
        ),
    }
