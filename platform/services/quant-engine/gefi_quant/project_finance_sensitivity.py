"""Deterministic operating-sensitivity and breach attribution for GF-M42.

Each declared scenario edits a copy of a complete `project_finance` input and
re-runs the unchanged kernel. Shocks scale one cash driver by an integer ppm
multiplier, posted half-even per period. A construction delay moves operating
cash drivers later while debt actions and covenant test dates stay on their
contractual dates; drivers moved past the horizon are dropped and counted, and
never become terminal value. Scenarios are not probability weighted and no
assumption is revised to restore compliance.
"""
from copy import deepcopy
from fractions import Fraction

from .cash import NumericalError, round_even
from .project_finance import project_finance
from .reference_common import blocked, fields, identity, integer, metadata, ratio

VERSION = "project-finance-sensitivity-1.0.0"
DRIVERS = {"revenue": "revenueMinor", "cashOperatingCost": "cashOperatingCostMinor", "taxPaid": "taxPaidMinor",
           "maintenanceCapex": "maintenanceCapexMinor", "constructionCapex": "constructionCapexMinor"}
OPERATING_FIELDS = ("revenueMinor", "cashOperatingCostMinor", "taxPaidMinor", "workingCapitalIncreaseMinor", "maintenanceCapexMinor")
LIMITATIONS = [
    "one-at-a-time deterministic scenarios; no joint distribution, probability weighting or calibrated downside case",
    "construction delay shifts operating drivers only; debt terms, test dates and capex timing are not renegotiated",
    "covenant definitions are the kernel's declared portfolio definitions, not a reviewed lender agreement",
]


def _shocked(config, driver, ppm, applies):
    c = deepcopy(config)
    key = DRIVERS[driver]
    for p in c["periods"]:
        if applies in ("all", p["phase"]):
            p[key] = str(round_even(int(p[key]) * ppm, 1_000_000))
    return c


def _delayed(config, shift):
    c = deepcopy(config)
    ops = [i for i, p in enumerate(c["periods"]) if p["phase"] == "operation"]
    values = [{k: c["periods"][i][k] for k in OPERATING_FIELDS} for i in ops]
    zero = {k: "0" for k in OPERATING_FIELDS}
    for position, i in enumerate(ops):
        source = position - shift
        c["periods"][i].update(values[source] if source >= 0 else zero)
    return c, min(shift, len(ops))


def _summary(r):
    rows = r["periods"]
    funding = sum(int(p["fundingShortfallMinor"]) for p in rows)
    reserve = max((int(p["reserveShortfallMinor"]) for p in rows), default=0)
    distributions = sum(int(p["sponsorDistributionMinor"]) for p in rows)
    dscr = r["minimumOperationDscr"]
    return {"computationStatus": r["computationStatus"], "periodsComputed": len(rows),
            "minimumOperationDscr": dscr, "breachDates": r["breachDates"],
            "firstBreachDate": r["breachDates"][0] if r["breachDates"] else None,
            "trappedPeriods": sum(p["cashTrap"] for p in rows),
            "totalFundingShortfallMinor": str(funding), "maxReserveShortfallMinor": str(reserve),
            "debtTailMinor": r["debtTailMinor"], "sponsorDistributionsMinor": str(distributions),
            "sponsorIrr": r["sponsorIrr"], "cashResidualsZero": all(p["cashResidualMinor"] == "0" for p in rows)}


def _dscr(value):
    return None if value is None else Fraction(int(value["numerator"]), int(value["denominator"]))


def project_finance_sensitivity(c):
    if not isinstance(c, dict):
        raise NumericalError("INPUT_FIELDS", "project_finance_sensitivity")
    meta = metadata(c, "GF-M42", VERSION)
    if c.get("requestedAssurance") == "proof_required":
        return blocked(meta)
    fields(c, "base shocks delays requestedAssurance", "project_finance_sensitivity")
    if not isinstance(c["shocks"], list) or not isinstance(c["delays"], list) or not 1 <= len(c["shocks"]) + len(c["delays"]) <= 32:
        raise NumericalError("SCENARIO_LIMIT", "shocks/delays")
    base = _summary(project_finance(deepcopy(c["base"])))
    scenarios, ids = [], set()
    for s in c["shocks"]:
        fields(s, "id driver multiplierPpm appliesTo", "shocks")
        identity(s["id"], "shocks.id")
        if s["driver"] not in DRIVERS or s["appliesTo"] not in ("all", "construction", "operation"):
            raise NumericalError("SHOCK_DOMAIN", "shocks")
        ppm = integer(s["multiplierPpm"], 0, 10_000_000, "multiplierPpm")
        scenarios.append((s["id"], {"type": "driver_multiplier", "driver": s["driver"], "multiplier": ratio(Fraction(ppm, 1_000_000)),
                                    "appliesTo": s["appliesTo"]}, _shocked(c["base"], s["driver"], ppm, s["appliesTo"]), 0))
    for d in c["delays"]:
        fields(d, "id operationStartShiftPeriods", "delays")
        identity(d["id"], "delays.id")
        shift = integer(d["operationStartShiftPeriods"], 1, 120, "operationStartShiftPeriods")
        config, dropped = _delayed(c["base"], shift)
        scenarios.append((d["id"], {"type": "construction_delay", "operationStartShiftPeriods": shift}, config, dropped))
    rows = []
    for key, spec, config, dropped in scenarios:
        if key in ids:
            raise NumericalError("DUPLICATE_ID", "scenario.id")
        ids.add(key)
        out = _summary(project_finance(config))
        b, s = _dscr(base["minimumOperationDscr"]), _dscr(out["minimumOperationDscr"])
        rows.append({"id": key, "scenario": spec, "operatingDriversDroppedBeyondHorizon": dropped, **out,
                     "delta": {"minimumOperationDscr": ratio(s - b) if b is not None and s is not None else None,
                               "totalFundingShortfallMinor": str(int(out["totalFundingShortfallMinor"]) - int(base["totalFundingShortfallMinor"])),
                               "debtTailMinor": str(int(out["debtTailMinor"]) - int(base["debtTailMinor"])),
                               "sponsorDistributionsMinor": str(int(out["sponsorDistributionsMinor"]) - int(base["sponsorDistributionsMinor"])),
                               "newBreachDates": sorted(set(out["breachDates"]) - set(base["breachDates"]))}})

    def severity(r):
        d = r["delta"]["minimumOperationDscr"]
        dscr = Fraction(int(d["numerator"]), int(d["denominator"])) if d else Fraction(0)
        return (r["computationStatus"] == "computed", -int(r["delta"]["totalFundingShortfallMinor"]), dscr, r["id"])
    return {**meta, "artifactType": "project_finance_sensitivity", "artifactVersion": 1, "kernelVersion": "project-finance-1.0.0",
            "currency": c["base"]["currency"], "moneyUnit": "integer_minor_units", "computationStatus": "computed_provisional",
            "base": base, "scenarios": rows, "attributionOrder": [r["id"] for r in sorted(rows, key=severity)],
            "attributionRule": "default_paths_first_then_larger_funding_shortfall_then_lower_min_dscr_change_then_id",
            "probabilityWeighting": "none", "permittedUse": "research_analysis_only", "limitations": LIMITATIONS, "input": deepcopy(c)}
