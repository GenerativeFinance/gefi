"""GF-M41 bounded regular-date project appraisal and exact exhaustive selection."""

from __future__ import annotations

from datetime import timedelta
from fractions import Fraction
import re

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
from .discounting import npv, periodic_irrs, ratio


def appraise(flows: list[int], rate_ppm: int) -> dict:
    value = npv(flows, rate_ppm)
    benefits = npv([max(0, c) for c in flows], rate_ppm)
    costs = -npv([min(0, c) for c in flows], rate_ppm)
    cumulative, payback, invested = 0, None, False
    for i, c in enumerate(flows):
        cumulative += c
        invested = invested or cumulative < 0
        if invested and cumulative >= 0 and payback is None:
            payback = i
    return {
        "npvExactMinor": ratio(value),
        "npvMinor": str(checked(round_even(value.numerator, value.denominator))),
        "profitabilityIndex": (
            {"status": "finite", **ratio(benefits / costs)}
            if costs
            else {"status": "undefined", "reason": "no_discounted_cost"}
        ),
        "payback": (
            {"status": "observed", "periodIndex": payback}
            if payback is not None
            else {
                "status": "not_reached" if invested else "undefined",
                "periodIndex": None,
            }
        ),
        "irr": periodic_irrs(flows),
    }


def capital_budget(config: dict) -> dict:
    _fields(
        config,
        {
            "currency",
            "minorDigits",
            "valuationDate",
            "periodDays",
            "discountRatePpmPerPeriod",
            "cashFlowBasis",
            "paybackConvention",
            "capitalBudgetMinor",
            "projects",
        },
        "capitalBudget",
    )
    format_money("0", config["currency"], config["minorDigits"])
    start = day(config["valuationDate"], "valuationDate")
    period_days = integer(config["periodDays"], 1, 366, "periodDays")
    if (
        config["cashFlowBasis"] not in ("nominal_after_tax", "real_after_tax")
        or config["paybackConvention"]
        != "first_nonnegative_observation_after_investment"
    ):
        raise NumericalError("APPRAISAL_POLICY", "policy")
    budget = _nonnegative(config["capitalBudgetMinor"], "capitalBudgetMinor")
    if (
        not isinstance(config["projects"], list)
        or not 1 <= len(config["projects"]) <= 16
    ):
        raise NumericalError("PROJECT_LIMIT", "projects")
    projects, ids = [], set()
    for project in config["projects"]:
        _fields(
            project,
            {"id", "capitalCommitmentMinor", "requires", "exclusionGroup", "cashFlows"},
            "project",
        )
        identity = project["id"]
        if (
            not isinstance(identity, str)
            or not re.fullmatch(r"[A-Za-z0-9_-]{1,64}", identity)
            or identity in ids
        ):
            raise NumericalError("PROJECT_ID", "id")
        ids.add(identity)
        commitment = _nonnegative(
            project["capitalCommitmentMinor"], "capitalCommitmentMinor"
        )
        if project["exclusionGroup"] is not None and (
            not isinstance(project["exclusionGroup"], str)
            or not re.fullmatch(r"[A-Za-z0-9_-]{1,64}", project["exclusionGroup"])
        ):
            raise NumericalError("EXCLUSION_GROUP", identity)
        flows = project["cashFlows"]
        if not isinstance(flows, list) or not 1 <= len(flows) <= 13:
            raise NumericalError("CASH_FLOW_LIMIT", identity)
        amounts = []
        for i, row in enumerate(flows):
            _fields(row, {"date", "amountMinor"}, "cashFlow")
            try:
                expected = start + timedelta(days=period_days * i)
            except OverflowError as error:
                raise NumericalError("DATE_RANGE", "cashFlows") from error
            if day(row["date"], "date") != expected:
                raise NumericalError("REGULAR_DATE_GRID_REQUIRED", identity)
            amounts.append(amount(row["amountMinor"]))
        metrics = appraise(amounts, config["discountRatePpmPerPeriod"])
        projects.append(
            {
                "id": identity,
                "capitalCommitmentMinor": str(commitment),
                "requires": project["requires"],
                "exclusionGroup": project["exclusionGroup"],
                **metrics,
            }
        )
    for p in projects:
        if (
            not isinstance(p["requires"], list)
            or any(
                not isinstance(x, str) or x not in ids or x == p["id"]
                for x in p["requires"]
            )
            or len(set(p["requires"])) != len(p["requires"])
        ):
            raise NumericalError("PROJECT_DEPENDENCY", p["id"])
    best, selected, best_cost = Fraction(0), (), 0
    feasible = 0
    for mask in range(1 << len(projects)):
        chosen = [p for i, p in enumerate(projects) if mask & (1 << i)]
        selected_ids = {p["id"] for p in chosen}
        cost = sum(int(p["capitalCommitmentMinor"]) for p in chosen)
        groups = [
            p["exclusionGroup"] for p in chosen if p["exclusionGroup"] is not None
        ]
        if (
            cost > budget
            or len(groups) != len(set(groups))
            or any(not set(p["requires"]) <= selected_ids for p in chosen)
        ):
            continue
        feasible += 1
        objective = sum(
            (
                Fraction(
                    int(p["npvExactMinor"]["numerator"]),
                    int(p["npvExactMinor"]["denominator"]),
                )
                for p in chosen
            ),
            Fraction(0),
        )
        names = tuple(sorted(selected_ids))
        if objective > best or (objective == best and names < selected):
            best, selected, best_cost = objective, names, cost
    return {
        "model": "GF-M41",
        "modelVersion": "capital-budgeting-1.0.0",
        "experimentStatus": "not_run",
        "assurance": "unsupported_complete_workload",
        "currency": config["currency"],
        "minorDigits": config["minorDigits"],
        "rateUnit": "ratio_per_explicit_period",
        "projects": projects,
        "selectedProjectIds": list(selected),
        "selectedNpvExactMinor": ratio(best),
        "committedCapitalMinor": str(best_cost),
        "unusedCapitalMinor": str(budget - best_cost),
        "capitalResidualMinor": str(budget - best_cost - (budget - best_cost)),
        "selectionMethod": "exhaustive_exact_npv_maximum_lexicographic_tie",
        "feasibleSubsetsEvaluated": feasible,
    }
