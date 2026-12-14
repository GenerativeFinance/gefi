"""Bounded phase spend and timing shocks for the existing development ledger."""

from calendar import monthrange

from .cash import NumericalError, checked, day, integer, month, round_even
from .debt import _nonnegative
from .re_development import re_development
from .reference_common import blocked, fields, identity, metadata


VERSION = "re-development-phase-stress-1.0.0"


def _stage_scenario(development, phase_id, cost_change, completion_delay, absorption_delay):
    phases = []
    for phase in development["phases"]:
        if phase["id"] == phase_id:
            completion = day(phase["completionDate"], "completionDate")
            shifted = month(completion, completion_delay)
            completion = shifted.replace(day=min(completion.day, monthrange(shifted.year, shifted.month)[1]))
            phase = {**phase, "completionDate": completion.isoformat()}
        phases.append(phase)

    origin = day(development["debt"]["periods"][0]["startDate"], "startDate")
    months = [{**line, "contracts": [], "receipts": []} for line in development["months"]]
    affected = {contract["id"] for line in development["months"] for contract in line["contracts"]
                if contract["phaseId"] == phase_id}
    delay = completion_delay + absorption_delay
    deferred_contracts, deferred_receipts = [], []
    base_spend = posted_spend = 0
    for index, line in enumerate(development["months"]):
        adjusted_costs = []
        for cost in line["phaseCosts"]:
            if cost["phaseId"] == phase_id:
                base_spend = checked(base_spend + _nonnegative(cost["amountMinor"], "amountMinor"))
                staged = checked(round_even(base_spend * (1_000_000 + cost_change), 1_000_000))
                cost = {**cost, "amountMinor": str(staged - posted_spend)}
                posted_spend = staged
            adjusted_costs.append(cost)
        months[index]["phaseCosts"] = adjusted_costs
        for contract in line["contracts"]:
            target = index + (delay if contract["id"] in affected else 0)
            if target < len(months):
                months[target]["contracts"].append(contract)
            else:
                deferred_contracts.append({"scheduledMonth": month(origin, target).isoformat(), **contract})
        for receipt in line["receipts"]:
            target = index + (delay if receipt["contractId"] in affected else 0)
            if target < len(months):
                months[target]["receipts"].append(receipt)
            else:
                deferred_receipts.append({"scheduledMonth": month(origin, target).isoformat(), **receipt})
    return {
        "originalPhaseSpendMinor": str(base_spend),
        "stressedPhaseSpendMinor": str(posted_spend),
        "outsideHorizonContracts": deferred_contracts,
        "outsideHorizonReceipts": deferred_receipts,
        "outcome": re_development({**development, "phases": phases, "months": months}),
    }


def re_development_phase_stress(config):
    fields(config, "development scenarios requestedAssurance", "developmentPhaseStress")
    meta = metadata(config, "GF-M45", VERSION)
    if config["requestedAssurance"] == "proof_required":
        return blocked(meta)
    scenarios = config["scenarios"]
    if not isinstance(scenarios, list) or not 1 <= len(scenarios) <= 12:
        raise NumericalError("DEVELOPMENT_SCENARIO_LIMIT", "scenarios")
    development = config["development"]
    baseline = re_development(development)
    phase_ids = {phase["id"] for phase in development["phases"]}
    seen, rows = set(), []
    for scenario in scenarios:
        fields(scenario, "id phaseId costChangePpm completionDelayMonths absorptionDelayMonths", "scenarios")
        name = identity(scenario["id"], "scenarios.id")
        phase = identity(scenario["phaseId"], "scenarios.phaseId")
        if name in seen or phase not in phase_ids:
            raise NumericalError("DEVELOPMENT_SCENARIO_ID_OR_PHASE", "scenarios")
        seen.add(name)
        cost = integer(scenario["costChangePpm"], -1_000_000, 2_000_000, "costChangePpm")
        completion = integer(scenario["completionDelayMonths"], 0, 12, "completionDelayMonths")
        absorption = integer(scenario["absorptionDelayMonths"], 0, 12, "absorptionDelayMonths")
        rows.append({**scenario, **_stage_scenario(development, phase, cost, completion, absorption)})
    return {
        **meta,
        "currency": baseline["currency"],
        "minorDigits": baseline["minorDigits"],
        "computationStatus": "computed_scenarios",
        "scenarioBasis": "caller_declared_monthly_delay_and_construction_cost_scenarios",
        "baseline": baseline,
        "scenarios": rows,
    }
