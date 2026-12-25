"""Corporate-finance methods and curriculum for the INT-10.01 specialist (#1651).

Every method takes `(arguments, evidence)` and returns exact values, or raises `Refusal`. Conventions:

* Free cash flows fall at the end of periods 1..N, in whole minor units. The rate is per period and above -1.
* WACC = E/(D+E) * cost of equity + D/(D+E) * cost of debt * (1 - tax), on market values.
* A growing perpetuity after period N is worth FCF_N * (1+g) / (r-g) at N, and needs g < r.
* Days ratios use average balances: (opening + closing) / 2 * period days / flow. A zero flow has no ratio.

The curriculum names each topic in teaching order, the method that answers it, and who takes a topic it does not
cover. `route` abstains on every topic that is not listed.
"""
from fractions import Fraction
import json
from pathlib import Path

from ..local_runtime.common import Refusal
from .inputs import currency, exact, fields, minor, name, ratio, rows

CURRICULUM = Path(__file__).with_name("fixtures") / "corporate-curriculum-v1.json"
CURRICULUM_SCHEMA = "gefi.intel.specialist-curriculum.v1"
ESCALATION = "corporate-model-owner"
MAX_PERIODS = 60


def capital_cost(args, _evidence=None):
    equity, debt, equity_cost, debt_cost, tax = fields(
        args, "equity_minor", "debt_minor", "cost_of_equity", "cost_of_debt", "tax_rate")
    equity, debt = minor(equity), minor(debt)
    equity_cost, debt_cost, tax = exact(equity_cost), exact(debt_cost), exact(tax)
    if min(equity, debt) < 0:
        raise Refusal("capital_value_negative")
    if equity + debt == 0:
        raise Refusal("capital_value_zero")
    if not 0 <= tax <= 1:
        raise Refusal("tax_rate_outside_profile")
    after_tax = debt_cost * (1 - tax)
    return {"wacc": ratio((equity * equity_cost + debt * after_tax) / (equity + debt)),
            "equity_weight": ratio(equity / (equity + debt))}


def enterprise_value(args, _evidence=None):
    unit, flows, rate, growth, net_debt = fields(
        args, "currency", "free_cash_flows_minor", "periodic_rate", "terminal_growth", "net_debt_minor")
    unit, net_debt = currency(unit), minor(net_debt)
    flows, rate = [minor(value) for value in rows(flows, MAX_PERIODS)], exact(rate)
    if not -1 < rate <= 10:
        raise Refusal("periodic_rate_outside_profile")
    terminal = Fraction()
    if growth is not None:
        growth = exact(growth)
        if growth <= -1:
            raise Refusal("terminal_growth_outside_profile")
        if growth >= rate:
            raise Refusal("terminal_growth_not_below_rate")
        if flows[-1] <= 0:
            raise Refusal("terminal_flow_not_positive")
        terminal = flows[-1] * (1 + growth) / (rate - growth)
    factor, explicit = Fraction(1), Fraction()
    for flow in flows:
        factor /= 1 + rate
        explicit += flow * factor
    terminal *= factor
    enterprise = explicit + terminal
    equity = enterprise - net_debt
    return {"currency": unit, "unit": "minor", "explicit_value": ratio(explicit),
            "terminal_value": ratio(terminal), "enterprise_value": ratio(enterprise),
            "equity_value": ratio(equity), "equity_state": "deficit" if equity < 0 else "non_negative",
            "terminal_share": ratio(terminal / enterprise) if enterprise > 0 else None}


def cash_conversion(args, _evidence=None):
    days, *legs = fields(args, "period_days", "receivables", "inventory", "payables")
    if type(days) is not int or not 1 <= days <= 366:
        raise Refusal("period_days_invalid")
    result = {}
    for label, leg in zip(("dso", "dio", "dpo"), legs):
        opening, closing, flow = (minor(value) for value in fields(leg, "opening_minor", "closing_minor", "flow_minor"))
        if min(opening, closing, flow) < 0:
            raise Refusal("working_capital_balance_negative")
        result[label] = None if flow == 0 else (opening + closing) * days / (2 * flow)
    complete = None not in result.values()
    cycle = result["dso"] + result["dio"] - result["dpo"] if complete else None
    return {"state": "available" if complete else "unavailable",
            **{label: None if value is None else ratio(value) for label, value in result.items()},
            "cash_conversion_cycle": None if cycle is None else ratio(cycle)}


METHODS = {"capital-cost": capital_cost, "enterprise-value": enterprise_value, "cash-conversion": cash_conversion}
# Answered by version 1 tools of the specialist dispatcher. Named here so that the curriculum stays complete without a copy.
EXTERNAL = {"discount-cash-flows", "working-capital-bridge"}


def load_curriculum(raw=None):
    """Read and check a curriculum. A topic may only build on topics taught before it."""
    try:
        value = json.loads(CURRICULUM.read_bytes() if raw is None else raw)
    except (ValueError, RecursionError):
        raise Refusal("curriculum_unreadable") from None
    schema, version, role, escalation, topics = fields(value, "schema", "version", "role", "escalation", "topics")
    if (schema, role, escalation) != (CURRICULUM_SCHEMA, "corporate-finance", ESCALATION) or type(version) is not int:
        raise Refusal("curriculum_identity_invalid")
    taught = {}
    for row in rows(topics, 64):
        topic, after, method, oracle, tasks = fields(row, "topic", "after", "method", "oracle", "tasks")
        name(topic, "topic"), name(oracle, "oracle")
        if topic in taught:
            raise Refusal("curriculum_topic_duplicate")
        if not isinstance(after, list) or any(not isinstance(item, str) or item not in taught for item in after):
            raise Refusal("curriculum_order_invalid")
        if not isinstance(method, str) or method not in METHODS.keys() | EXTERNAL:
            raise Refusal("curriculum_method_unknown")
        for task in rows(tasks, 32, "curriculum_topic_without_task"):
            name(task, "task")
        taught[topic] = row
    return taught


def route(topic, curriculum):
    """Name the method for a topic, or abstain. A near match is never substituted."""
    row = curriculum.get(topic) if isinstance(topic, str) else None
    if row is None:
        return {"state": "abstained", "reason": "topic_outside_curriculum", "method": None, "escalation": ESCALATION}
    return {"state": "routed", "reason": None, "method": row["method"], "escalation": None}
