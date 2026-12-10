"""GF-M42 paired construction and operating stress under a declared joint law."""

from bisect import bisect_right
from fractions import Fraction
from itertools import accumulate
from random import Random

from .cash import NumericalError
from .project_finance import project_finance
from .project_finance_sensitivity import _delayed, _shocked, _summary
from .reference_common import blocked, fields, identity, integer, metadata, ratio


VERSION = "project-finance-joint-stress-1.0.0"
PPM = 1_000_000
DRIVERS = ("constructionCapexMultiplierPpm", "operatingRevenueMultiplierPpm", "operationDelayPeriods")
LIMITATIONS = [
    "Probabilities are conditional on the supplied joint scenario weights; empirical calibration is unavailable.",
    "Delays move the operating cash drivers; financing dates, repayment, capex timing and reserve rules are fixed.",
    "Post-default outcomes beyond the computed project prefix are unavailable.",
]


def _covariance(scenarios, first, second):
    weighted_product = sum(s["weightPpm"] * s[first] * s[second] for s in scenarios)
    first_total = sum(s["weightPpm"] * s[first] for s in scenarios)
    second_total = sum(s["weightPpm"] * s[second] for s in scenarios)
    return ratio(Fraction(weighted_product * PPM - first_total * second_total, PPM * PPM))


def project_finance_joint_stress(config):
    fields(config, "base scenarios seed draws requestedAssurance", "project_finance_joint_stress")
    meta = metadata(config, "GF-M42", VERSION)
    if config["requestedAssurance"] == "proof_required":
        return blocked(meta)
    draws = integer(config["draws"], 1, 10_000, "draws")
    seed = integer(config["seed"], 0, 2**32 - 1, "seed")
    supplied = config["scenarios"]
    if not isinstance(supplied, list) or not 1 <= len(supplied) <= 32:
        raise NumericalError("JOINT_SCENARIO_LIMIT", "scenarios")
    scenarios, seen = [], set()
    for scenario in supplied:
        fields(scenario, "id weightPpm " + " ".join(DRIVERS), "scenario")
        scenario_id = identity(scenario["id"], "scenario.id")
        if scenario_id in seen:
            raise NumericalError("DUPLICATE_ID", "scenario.id")
        seen.add(scenario_id)
        scenarios.append({
            "id": scenario_id,
            "weightPpm": integer(scenario["weightPpm"], 1, PPM, "weightPpm"),
            "constructionCapexMultiplierPpm": integer(scenario[DRIVERS[0]], PPM, 10 * PPM, DRIVERS[0]),
            "operatingRevenueMultiplierPpm": integer(scenario[DRIVERS[1]], 0, 10 * PPM, DRIVERS[1]),
            "operationDelayPeriods": integer(scenario[DRIVERS[2]], 0, 120, DRIVERS[2]),
        })
    scenarios.sort(key=lambda scenario: scenario["id"])
    bounds = list(accumulate(scenario["weightPpm"] for scenario in scenarios))
    if bounds[-1] != PPM:
        raise NumericalError("JOINT_WEIGHT_TOTAL", "scenarios.weightPpm")

    base_config = config["base"]
    base = _summary(project_finance(base_config))
    if {period["phase"] for period in base_config["periods"]} != {"construction", "operation"}:
        raise NumericalError("JOINT_STRESS_REQUIRES_BOTH_PHASES", "base.periods")

    rng = Random(seed)
    sampled = [0] * len(scenarios)
    for _ in range(draws):
        sampled[bisect_right(bounds, rng.randrange(PPM))] += 1
    rows = []
    for scenario, count in zip(scenarios, sampled):
        stressed = _shocked(base_config, "constructionCapex", scenario[DRIVERS[0]], "construction")
        stressed = _shocked(stressed, "revenue", scenario[DRIVERS[1]], "operation")
        stressed, dropped = _delayed(stressed, scenario[DRIVERS[2]])
        outcome = _summary(project_finance(stressed))
        rows.append({**scenario, "drawCount": count, "operatingDriversDroppedBeyondHorizon": dropped, **outcome})

    blocked_rows = [row for row in rows if row["computationStatus"] != "computed"]
    shortfall_rows = [row for row in rows if int(row["totalFundingShortfallMinor"]) > 0]
    breach_rows = [row for row in rows if row["breachDates"]]

    def incidence(events):
        count = sum(row["drawCount"] for row in events)
        return {"exactConditionalWeightPpm": sum(row["weightPpm"] for row in events),
                "sampleCount": count, "sampleFraction": ratio(Fraction(count, draws))}

    return {
        **meta, "currency": base_config["currency"], "minorDigits": base_config["minorDigits"],
        "computationStatus": "computed_provisional", "seed": seed, "draws": draws,
        "samplingMethod": "mt19937_uniform_ppm_by_sorted_scenario_id",
        "base": base, "scenarios": rows,
        "incidence": {"blockedPath": incidence(blocked_rows), "observedFundingShortfall": incidence(shortfall_rows),
                      "observedCovenantBreach": incidence(breach_rows)},
        "weightedCovariance": {
            "capexRevenuePpmSquared": _covariance(scenarios, DRIVERS[0], DRIVERS[1]),
            "capexDelayPpmPeriods": _covariance(scenarios, DRIVERS[0], DRIVERS[2]),
            "revenueDelayPpmPeriods": _covariance(scenarios, DRIVERS[1], DRIVERS[2]),
        },
        "permittedUse": "caller_supplied_conditional_research_stress", "limitations": LIMITATIONS,
    }
