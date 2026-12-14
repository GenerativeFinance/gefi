"""Floating-rate and sweep scenarios under the revised recapitalization policy."""

from copy import deepcopy

from .cash import NumericalError, integer
from .recapitalization import recapitalization_funding_priority
from .reference_common import blocked, fields, identity, metadata


VERSION = "recapitalization-rate-sweep-1.0.0"


def recapitalization_scenarios(config):
    fields(config, "recapitalization floatingFacilityIds scenarios requestedAssurance", "recapitalizationScenarios")
    meta = metadata(config, "GF-M27", VERSION)
    if config["requestedAssurance"] == "proof_required":
        return blocked(meta)

    original = config["recapitalization"]
    baseline = recapitalization_funding_priority(original)
    debt = original["proposedDebt"]
    facility_ids = {facility["id"] for facility in debt["facilities"]}
    floating = config["floatingFacilityIds"]
    if not isinstance(floating, list) or len(floating) > len(facility_ids):
        raise NumericalError("RECAP_FLOATING_FACILITIES", "floatingFacilityIds")
    selected = {identity(fid, "floatingFacilityIds") for fid in floating}
    if len(selected) != len(floating) or not selected.issubset(facility_ids):
        raise NumericalError("RECAP_FLOATING_FACILITIES", "floatingFacilityIds")
    scenarios = config["scenarios"]
    if not isinstance(scenarios, list) or not 1 <= len(scenarios) <= 20:
        raise NumericalError("RECAP_SCENARIO_LIMIT", "scenarios")

    seen, rows = set(), []
    for scenario in scenarios:
        fields(scenario, "id referenceShockPpm sweepPpm", "scenarios")
        name = identity(scenario["id"], "scenarios.id")
        if name in seen:
            raise NumericalError("DUPLICATE_ID", "scenarios.id")
        seen.add(name)
        shock = integer(scenario["referenceShockPpm"], -2_000_000, 2_000_000, "referenceShockPpm")
        sweep = integer(scenario["sweepPpm"], 0, 1_000_000, "sweepPpm")
        if shock and not selected:
            raise NumericalError("RECAP_SHOCK_WITHOUT_FLOATING_FACILITY", "referenceShockPpm")
        changed = deepcopy(debt)
        changed["sweepPpm"] = sweep
        for facility in changed["facilities"]:
            if facility["id"] in selected:
                facility["ratePath"] = [
                    {**reset, "referenceRatePpm": integer(
                        reset["referenceRatePpm"] + shock, -1_000_000, 1_000_000, "shockedReferenceRatePpm"
                    )}
                    for reset in facility["ratePath"]
                ]
        reference = recapitalization_funding_priority({**original, "proposedDebt": changed})
        rows.append({
            "id": name, "referenceShockPpm": shock, "sweepPpm": sweep,
            "outcome": reference,
        })
    return {
        **meta,
        "currency": baseline["currency"],
        "minorDigits": baseline["minorDigits"],
        "computationStatus": "computed_scenarios",
        "scenarioBasis": "caller_declared_deterministic_parallel_reference_shocks",
        "floatingFacilityIds": sorted(selected),
        "maturities": sorted(
            ({"facilityId": facility["id"], "maturityDate": facility["maturityDate"],
              "refinancedPrincipalMinor": facility["openingPrincipalMinor"]} for facility in debt["facilities"]),
            key=lambda facility: (facility["maturityDate"], facility["facilityId"]),
        ),
        "baseline": baseline,
        "scenarios": rows,
    }
