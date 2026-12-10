"""Complete-case competing-risk and linked cash-flow validation for GF-M08."""

from collections import Counter
import re

from .cash import NumericalError, amount, format_money
from .forecast_common import mean, rows, text
from .mortgage_hazard import _month_index, evaluate_hazards
from .reference_common import fields, identity

VERSION = "mortgage-cash-validation-1.0.0"


def evaluate_mortgage_cash(config):
    """Score observed loan months, treating a terminal censor month as unobserved."""
    fields(config, "evaluationVersion currency minorDigits registration split horizons loans cashFlows", "evaluation")
    if config["evaluationVersion"] != VERSION:
        raise NumericalError("EVALUATION_VERSION", "evaluationVersion")
    format_money("0", config["currency"], config["minorDigits"])
    split = config["split"]
    fields(split, "testVintagesFrom testServicers testPeriodsFrom", "split")
    later_vintage = split["testVintagesFrom"]
    if not isinstance(later_vintage, str) or not re.fullmatch(r"[0-9]{4}", later_vintage):
        raise NumericalError("INVALID_PERIOD", "split.testVintagesFrom")
    held_out_servicers = set(identity(value, "split.testServicers") for value in rows(split["testServicers"], "split.testServicers", 100))
    later_time = _month_index(split["testPeriodsFrom"], "split.testPeriodsFrom")
    normalized, windows, seen, membership, censoring = [], {}, set(), Counter(), 0
    for index, loan in enumerate(rows(config["loans"], "loans", 100000, 1)):
        path = f"loans.{index}"
        fields(loan, "loanId servicerId vintage cohort history predicted", path)
        loan_id = identity(loan["loanId"], f"{path}.loanId")
        if loan_id in seen:
            raise NumericalError("DUPLICATE_LOAN", f"{path}.loanId")
        seen.add(loan_id)
        vintage = loan["vintage"]
        if not isinstance(vintage, str) or not re.fullmatch(r"[0-9]{4}", vintage):
            raise NumericalError("INVALID_PERIOD", f"{path}.vintage")
        history = rows(loan["history"], f"{path}.history", 600, 1)
        fields(history[0], "period status", f"{path}.history.0")
        fields(history[-1], "period status", f"{path}.history.{len(history) - 1}")
        start = _month_index(history[0]["period"], f"{path}.history.0.period")
        if history[0]["status"] != "current" or start // 12 < int(vintage):
            raise NumericalError("INVALID_ORIGIN", f"{path}.history.0")
        last = _month_index(history[-1]["period"], f"{path}.history.{len(history) - 1}.period")
        if last - start != len(history) - 1:
            raise NumericalError("NON_CONSECUTIVE_PERIODS", f"{path}.history")
        censored = history[-1]["status"] == "censored"
        if censored:
            # Ensure the removed censor month was consecutive. The legacy
            # evaluator checks every remaining month and all terminal events.
            previous = history[-2]
            fields(previous, "period status", f"{path}.history.{len(history) - 2}")
            if previous["status"] != "current":
                raise NumericalError("EVENT_AFTER_TERMINAL", f"{path}.history")
            if _month_index(previous["period"], f"{path}.history.period") != last - 1:
                raise NumericalError("NON_CONSECUTIVE_PERIODS", f"{path}.history")
        servicer = identity(loan["servicerId"], f"{path}.servicerId")
        if loan["cohort"] == "train" and (vintage >= later_vintage or servicer in held_out_servicers or last >= later_time):
            raise NumericalError("SPLIT_LEAKAGE", path)
        if loan["cohort"] == "test":
            dimensions = [name for name, held_out in (
                ("vintage", vintage >= later_vintage), ("servicer", servicer in held_out_servicers), ("future", start >= later_time),
            ) if held_out]
            if not dimensions:
                raise NumericalError("HOLDOUT_REQUIRED", path)
            membership["+".join(dimensions)] += 1
            censoring += int(censored)
            windows[loan_id] = start, last - int(censored)
        normalized.append({**loan, "history": history[:-1] if censored else history})

    counts, errors, seen_periods, cash = Counter(), [], set(), []
    for index, flow in enumerate(rows(config["cashFlows"], "cashFlows", 1000000)):
        path = f"cashFlows.{index}"
        fields(flow, "loanId period predictedMinor actualMinor predictedScenarioId actualScenarioId", path)
        loan_id = identity(flow["loanId"], f"{path}.loanId")
        period = _month_index(flow["period"], f"{path}.period")
        if loan_id not in windows:
            raise NumericalError("CASH_FLOW_REQUIRES_TEST_LOAN", f"{path}.loanId")
        start, last = windows[loan_id]
        if not start < period <= last:
            raise NumericalError("CASH_FLOW_OUTSIDE_OBSERVATION", f"{path}.period")
        key = loan_id, period
        if key in seen_periods:
            raise NumericalError("DUPLICATE_CASH_FLOW", path)
        seen_periods.add(key)
        predicted = amount(flow["predictedMinor"], f"{path}.predictedMinor")
        actual = amount(flow["actualMinor"], f"{path}.actualMinor")
        expected_scenario = identity(flow["predictedScenarioId"], f"{path}.predictedScenarioId")
        observed_scenario = identity(flow["actualScenarioId"], f"{path}.actualScenarioId")
        matched = expected_scenario == observed_scenario
        counts["matched" if matched else "unmatched"] += 1
        if matched:
            errors.append(predicted - actual)
        cash.append({
            "loanId": loan_id, "period": flow["period"], "predictedMinor": flow["predictedMinor"],
            "actualMinor": flow["actualMinor"], "scenarioMatched": matched,
        })

    report = evaluate_hazards({
        "registration": config["registration"], "split": split, "horizons": config["horizons"],
        "loans": normalized, "cashFlows": cash,
    })
    return {
        **report, "evaluationVersion": VERSION, "currency": config["currency"], "minorDigits": config["minorDigits"],
        "rightCensoredTestLoans": censoring, "holdoutMembership": dict(sorted(membership.items())),
        "cashFlowMatched": counts["matched"], "cashFlowBiasMinor": text(mean(errors)),
        "cashFlowScope": "observed months with matching caller-declared scenario identities",
    }
