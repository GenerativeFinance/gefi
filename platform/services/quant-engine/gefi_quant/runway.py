"""GF-M38 numerical slice: dated hiring/funding over the exact cash component."""
from __future__ import annotations

from copy import deepcopy
from datetime import timedelta
import re

from .cash import NumericalError, amount, checked, day, integer, month, project_cash, round_even


def plan_runway(config: dict) -> dict:
    required = {"cash", "hires", "funding", "fundingScenarioId", "sourceObservedOn", "maxAgeDays", "stalePolicy"}
    if not isinstance(config, dict) or set(config) != required:
        raise NumericalError("INPUT_FIELDS", "runway")
    cash = deepcopy(config["cash"])
    # Validate the unmodified financial base before extending its dated ledger.
    project_cash(cash)
    start = day(cash["startDate"], "startDate")
    horizon = integer(cash["horizonMonths"], 1, 120, "horizonMonths")
    end = month(start, horizon)
    observed = day(config["sourceObservedOn"], "sourceObservedOn")
    age = (start - observed).days
    if age < 0:
        raise NumericalError("FUTURE_OBSERVATION", "sourceObservedOn")
    limit = integer(config["maxAgeDays"], 0, 3660, "maxAgeDays")
    if config["stalePolicy"] not in ("block", "allow_with_warning"):
        raise NumericalError("STALE_POLICY", "stalePolicy")
    stale = age > limit
    if stale and config["stalePolicy"] == "block":
        raise NumericalError("STALE_INPUT", "sourceObservedOn")
    scenario = config["fundingScenarioId"]
    if not isinstance(scenario, str) or not re.fullmatch(r"[A-Za-z0-9_-]{1,64}", scenario):
        raise NumericalError("SCENARIO_ID", "fundingScenarioId")
    if not isinstance(config["hires"], list) or len(config["hires"]) > 50:
        raise NumericalError("HIRING_LIMIT", "hires")
    if not isinstance(config["funding"], list) or len(config["funding"]) > 100:
        raise NumericalError("FUNDING_LIMIT", "funding")
    identifiers = set()
    hiring = [0] * horizon
    for hire in config["hires"]:
        if not isinstance(hire, dict) or set(hire) != {"id", "startDate", "endExclusive", "monthlyCostMinor"}:
            raise NumericalError("HIRING_FIELDS", "hires")
        identity = hire["id"]
        if not isinstance(identity, str) or not re.fullmatch(r"[A-Za-z0-9_-]{1,64}", identity) or identity in identifiers:
            raise NumericalError("HIRING_ID", "hires")
        identifiers.add(identity)
        first = day(hire["startDate"], identity)
        last = day(hire["endExclusive"], identity) if hire["endExclusive"] is not None else end
        if first >= last or first >= end or last <= start:
            raise NumericalError("HIRING_DATES", identity)
        cost = amount(hire["monthlyCostMinor"], identity)
        if cost < 0:
            raise NumericalError("NEGATIVE_DOMAIN", identity)
        for i in range(horizon):
            a, b = month(start, i), month(start, i + 1)
            active = max(0, (min(b, last) - max(a, first)).days)
            charge = checked(round_even(cost * active, (b - a).days), "hiringCostMinor")
            hiring[i] = checked(hiring[i] + charge, "hiringCostMinor")
            cash["events"].append({"id": f"hire_{identity}_{i}", "date": (b - timedelta(days=1)).isoformat(), "amountMinor": str(-charge), "currency": cash["currency"]})
    identifiers = set()
    for funding in config["funding"]:
        if not isinstance(funding, dict) or set(funding) != {"id", "date", "amountMinor"}:
            raise NumericalError("FUNDING_FIELDS", "funding")
        identity = funding["id"]
        if not isinstance(identity, str) or not re.fullmatch(r"[A-Za-z0-9_-]{1,64}", identity) or identity in identifiers:
            raise NumericalError("FUNDING_ID", "funding")
        identifiers.add(identity)
        value = amount(funding["amountMinor"], identity)
        if value <= 0:
            raise NumericalError("FUNDING_AMOUNT", identity)
        cash["events"].append({"id": f"funding_{identity}", "date": funding["date"], "amountMinor": str(value), "currency": cash["currency"]})
    projection = project_cash(cash)
    return {"model": "GF-M38", "modelVersion": "runway-1.0.0", "experimentStatus": "not_run", "assurance": "unsupported_complete_workload", "fundingScenarioId": scenario, "staticRunwayBasis": "base_recurring_inputs_excludes_hiring_and_funding",
            "dataFreshness": {"ageDays": age, "maxAgeDays": limit, "sourceObservedOn": observed.isoformat(), "status": "stale" if stale else "fresh"},
            "hiringCostByPeriodMinor": [str(n) for n in hiring], "projection": projection,
            "warnings": ["stale_source_observation"] if stale else [], "alertDeliveryStatus": "not_measured"}
