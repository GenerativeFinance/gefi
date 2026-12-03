"""GF-M37 bounded exact no/half/full follow-on comparison, not investment advice."""

from __future__ import annotations
from fractions import Fraction
from itertools import product
from .cash import NumericalError, checked, day, format_money, integer, round_even
from .debt import _fields, _nonnegative
from .cap_table import _id
from .discounting import ratio
from .sparse_dated_returns import sparse_dated_irrs


def follow_on(config):
    _fields(
        config,
        {
            "currency",
            "minorDigits",
            "decisionDate",
            "reservesMinor",
            "fundNavMinor",
            "maxPositionNavPpm",
            "roundPolicy",
            "objective",
            "scenarios",
            "companies",
        },
        "followOn",
    )
    format_money("0", config["currency"], config["minorDigits"])
    now = day(config["decisionDate"], "decisionDate")
    if (
        config["roundPolicy"] != "common_fixed_round_total_fractional_simulation"
        or config["objective"] != "weighted_incremental_net_proceeds_no_discount"
    ):
        raise NumericalError("UNSUPPORTED_PREFERENCE_OR_OBJECTIVE", "policy")
    reserve = _nonnegative(config["reservesMinor"], "reservesMinor")
    fund_nav = _nonnegative(config["fundNavMinor"], "fundNavMinor")
    limit = Fraction(
        integer(config["maxPositionNavPpm"], 0, 1000000, "maxPositionNavPpm"), 1000000
    )
    scenarios = config["scenarios"]
    if not isinstance(scenarios, list) or not 1 <= len(scenarios) <= 5:
        raise NumericalError("SCENARIO_LIMIT", "scenarios")
    weights = []
    scenario_ids = set()
    dates = []
    for s in scenarios:
        _fields(s, {"id", "exitDate", "objectiveWeightPpm"}, "scenario")
        identity = _id(s["id"])
        exit_date = day(s["exitDate"], "exitDate")
        if identity in scenario_ids or exit_date <= now:
            raise NumericalError("SCENARIO_ID_DATE", identity)
        scenario_ids.add(identity)
        dates.append(exit_date)
        weights.append(
            integer(s["objectiveWeightPpm"], 0, 1000000, "objectiveWeightPpm")
        )
    if sum(weights) != 1000000:
        raise NumericalError("OBJECTIVE_WEIGHTS_SUM", "scenarios")
    if (
        not isinstance(config["companies"], list)
        or not 1 <= len(config["companies"]) <= 8
    ):
        raise NumericalError("COMPANY_LIMIT", "companies")
    choices = []
    seen = set()
    marks = 0
    for c in config["companies"]:
        _fields(
            c,
            {
                "id",
                "heldUnits",
                "preRoundUnits",
                "preMoneyMinor",
                "roundTotalMinor",
                "maxParticipationMinor",
                "currentMarkMinor",
                "exitEquityByScenarioMinor",
            },
            "company",
        )
        identity = _id(c["id"])
        held = _nonnegative(c["heldUnits"], "heldUnits")
        total = _nonnegative(c["preRoundUnits"], "preRoundUnits")
        pre = _nonnegative(c["preMoneyMinor"], "preMoneyMinor")
        raised = _nonnegative(c["roundTotalMinor"], "roundTotalMinor")
        right = _nonnegative(c["maxParticipationMinor"], "maxParticipationMinor")
        mark = _nonnegative(c["currentMarkMinor"], "currentMarkMinor")
        marks = checked(marks + mark)
        if identity in seen or not total or not pre or held > total or right > raised:
            raise NumericalError("ROUND_UNITS_RIGHTS", identity)
        seen.add(identity)
        exits = c["exitEquityByScenarioMinor"]
        if not isinstance(exits, list) or len(exits) != len(scenarios):
            raise NumericalError("EXIT_SCENARIO_ALIGNMENT", identity)
        exits = [_nonnegative(x, "exitEquityMinor") for x in exits]
        price = Fraction(pre, total)
        post_units = total + Fraction(raised) / price
        no_ownership = Fraction(held) / post_units
        options = []
        for label, ppm in [("none", 0), ("half", 500000), ("full", 1000000)]:
            spend = round_even(right * ppm, 1000000)
            new = Fraction(spend) / price
            ownership = (held + new) / post_units
            concentration = Fraction(mark + spend, fund_nav) if fund_nav else None
            gains = [
                (ownership - no_ownership) * exit_value - spend for exit_value in exits
            ]
            proceeds = [ownership * exit_value for exit_value in exits]
            returns = []
            for j, gain in enumerate(gains):
                incremental_proceeds = gain + spend
                # Exact allocations remain rational; IRR requires integer minor
                # postings, so round only this explicitly labelled return stream.
                posted = checked(
                    round_even(
                        incremental_proceeds.numerator, incremental_proceeds.denominator
                    )
                )
                returns.append(
                    {
                        "scenarioId": scenarios[j]["id"],
                        "totalProceedsExactMinor": ratio(proceeds[j]),
                        "incrementalNetExactMinor": ratio(gain),
                        "incrementalMoic": (
                            ratio(incremental_proceeds / spend) if spend else None
                        ),
                        "incrementalIrr": sparse_dated_irrs(
                            {now: -spend, dates[j]: posted}
                        ),
                    }
                )
            options.append(
                {
                    "choice": label,
                    "spendMinor": str(spend),
                    "ownership": ratio(ownership),
                    "concentration": (
                        ratio(concentration) if concentration is not None else None
                    ),
                    "eligible": spend == 0
                    or concentration is not None
                    and concentration <= limit,
                    "scenarios": returns,
                    "_gains": gains,
                }
            )
        choices.append({"companyId": identity, "options": options})
    if fund_nav < reserve + marks:
        raise NumericalError("FUND_NAV_CASH_MARK_RECONCILIATION", "fundNavMinor")
    feasible = []
    for indices in product(range(3), repeat=len(choices)):
        selected = [c["options"][i] for c, i in zip(choices, indices)]
        spend = sum(int(o["spendMinor"]) for o in selected)
        if spend > reserve or any(not o["eligible"] for o in selected):
            continue
        gains = [
            sum((o["_gains"][j] for o in selected), Fraction(0))
            for j in range(len(scenarios))
        ]
        value = sum(
            (gain * Fraction(weight, 1000000) for gain, weight in zip(gains, weights)),
            Fraction(0),
        )
        feasible.append((value, indices, spend, gains))
    best = sorted(feasible, key=lambda row: (-row[0], row[1]))[0]
    regrets = [
        max(row[3][j] for row in feasible) - best[3][j] for j in range(len(scenarios))
    ]
    for c in choices:
        for o in c["options"]:
            o.pop("_gains")
    return {
        "model": "GF-M37",
        "modelVersion": "follow-on-1.0.0",
        "experimentStatus": "not_run",
        "assurance": "unsupported_complete_workload",
        "currency": config["currency"],
        "minorDigits": config["minorDigits"],
        "comparisons": choices,
        "selectedChoices": [
            {"companyId": c["companyId"], "choice": c["options"][i]["choice"]}
            for c, i in zip(choices, best[1])
        ],
        "committedReserveMinor": str(best[2]),
        "remainingReserveMinor": str(reserve - best[2]),
        "budgetResidualMinor": str(reserve - best[2] - (reserve - best[2])),
        "objectiveExactMinor": ratio(best[0]),
        "scenarioRegretExactMinor": [
            {"scenarioId": s["id"], **ratio(r)} for s, r in zip(scenarios, regrets)
        ],
        "feasibleAllocations": len(feasible),
        "objectiveWeightsAreProbabilities": False,
        "decisionStatus": "scenario_comparison_not_approved_investment",
        "concentrationBasis": "carried_mark_plus_cost_over_unchanged_fund_nav",
    }
