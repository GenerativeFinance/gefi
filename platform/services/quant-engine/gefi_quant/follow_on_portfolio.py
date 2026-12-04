"""GF-M37 slice 3: preferred-round follow-on allocations competing for one reserve pool.

`portfolio_follow_on` runs the unchanged follow-on-preferred-1.0.0 analysis for each
company (which itself calls the unchanged waterfall-1.0.0 and follow-on-1.0.0), then
enumerates every none/half/full combination across companies against the shared
reserve, reporting reserve depletion, incremental net value, MOIC and dated IRR per
declared scenario, scenario regret, rankings under the reference weights, minimax
regret and declared alternative preference profiles, and the exact point on the
path from reference to each profile's weights at which the leading allocation
changes. Weights are user-supplied, not probabilities. No allocation is selected.
"""

from __future__ import annotations

import copy
from fractions import Fraction
from itertools import product

from .cash import NumericalError, day, format_money, integer
from .follow_on_preferred import VERSION as PREFERRED_VERSION, preferred_follow_on
from .reference_common import blocked, fields, identity, metadata, nonnegative, posted, ratio
from .sparse_dated_returns import sparse_dated_irrs

MODEL = "GF-M37"
VERSION = "follow-on-portfolio-1.0.0"
PPM = 1_000_000
REFERENCE = "reference"
COMPANY_FIELDS = "companyId currentMarkMinor existingCostBasisMinor existingClasses round exits"
UNITS = {
    "money": "integer minor units of the declared currency; *ExactMinor values are exact ratios",
    "incrementalProceeds": "fund proceeds of the allocation minus fund proceeds if every company is 'none'",
    "incrementalNet": "incremental proceeds minus new cash invested, undiscounted",
    "moic": "dimensionless exact ratio",
    "irr": "annual rate, ACT/365F, from incremental flows posted half-even to minor units",
    "reserveDepletion": "new cash invested / reserves, fraction",
    "concentration": "(carried mark + cost) / fund NAV per company, fraction",
    "weightsPpm": "user-supplied weights in parts per million, NOT probabilities",
    "pathFraction": "t in (0, 1]: weights (1 - t) * reference + t * profile",
}


def _frac(value):
    return None if value is None else Fraction(int(value["numerator"]), int(value["denominator"]))


def _opt(value):
    return None if value is None else ratio(value)


def _rank(values):
    """Competition ranking, higher value better; None stays unranked."""
    present = [v for v in values.values() if v is not None]
    return {k: None if v is None else 1 + sum(u > v for u in present) for k, v in values.items()}


def _weights(rows, n, field, sum_code="PROFILE_WEIGHTS_SUM"):
    if not isinstance(rows, list) or len(rows) != n:
        raise NumericalError("PROFILE_ALIGNMENT", field)
    weights = [integer(w, 0, PPM, field) for w in rows]
    if sum(weights) != PPM:
        raise NumericalError(sum_code, field)
    return weights


def _company(c, row, scenario_ids):
    """Validate one company and run follow-on-preferred-1.0.0 on it with the reference weights."""
    cid = row["companyId"]  # fields and id validated by the caller
    exits = row["exits"]
    if not isinstance(exits, list) or len(exits) != len(scenario_ids):
        raise NumericalError("EXIT_SCENARIO_ALIGNMENT", cid)
    for e, sid in zip(exits, scenario_ids):
        fields(e, "scenarioId exitDate exitProceedsMinor", "company.exit")
        if e["scenarioId"] != sid:
            raise NumericalError("EXIT_SCENARIO_ALIGNMENT", cid)
    f = c["fund"]
    config = {
        "currency": c["currency"], "minorDigits": c["minorDigits"], "requestedAssurance": "none",
        "decisionDate": c["decisionDate"], "companyId": cid,
        "existingClasses": copy.deepcopy(row["existingClasses"]), "round": copy.deepcopy(row["round"]),
        "fund": {"reservesMinor": f["reservesMinor"], "fundNavMinor": f["fundNavMinor"],
                 "maxPositionNavPpm": f["maxPositionNavPpm"], "currentMarkMinor": row["currentMarkMinor"],
                 "existingCostBasisMinor": row["existingCostBasisMinor"]},
        "scenarios": [{"id": s["id"], "exitDate": e["exitDate"], "exitProceedsMinor": e["exitProceedsMinor"],
                       "scenarioWeightPpm": s["scenarioWeightPpm"]} for s, e in zip(c["scenarios"], exits)],
    }
    try:
        result = preferred_follow_on(config)
    except NumericalError as error:
        raise NumericalError(error.code, cid + ":" + error.field) from error
    none = [_frac(s["fundProceedsExactMinor"]) for s in result["options"][0]["scenarios"]]
    options = []
    for o in result["options"]:
        proceeds = [_frac(s["fundProceedsExactMinor"]) for s in o["scenarios"]]
        options.append({"optionId": o["optionId"], "spend": int(o["investedMinor"]),
                        "concentrationOk": "exceeds_concentration_limit" not in o["reasons"],
                        "concentration": o["concentration"],
                        "increments": [None if p is None else p - q for p, q in zip(proceeds, none)]})
    return {"companyId": cid, "dates": [day(e["exitDate"], "exitDate") for e in exits],
            "unavailable": [s["status"] != "computed" for s in result["scenarios"]],
            "options": options, "result": result}


def _path_change(reference, profile, ids):
    """First t in (0,1] at which an allocation outside the reference top set ties or
    overtakes every reference top allocation along (1-t)*reference + t*profile."""
    best = max(reference[k] for k in ids)
    top = [k for k in ids if reference[k] == best]
    first, who = None, []
    for a in ids:
        if a in top:
            continue
        ts = []
        for b in top:
            d0, d1 = reference[b] - reference[a], profile[b] - profile[a]
            if d1 > 0:
                break
            ts.append(d0 / (d0 - d1))
        else:
            t = max(ts)
            if first is None or t < first:
                first, who = t, [a]
            elif t == first:
                who.append(a)
    return top, first, who


def portfolio_follow_on(c):
    """All none/half/full combinations across companies under one reserve; no selection."""
    fields(c, "currency minorDigits requestedAssurance decisionDate fund scenarios preferenceProfiles companies",
           "portfolioFollowOn")
    meta = metadata(c, MODEL, VERSION)
    if c["requestedAssurance"] == "proof_required":
        return blocked(meta)
    format_money("0", c["currency"], c["minorDigits"])
    now = day(c["decisionDate"], "decisionDate")
    f = c["fund"]
    fields(f, "reservesMinor fundNavMinor maxPositionNavPpm", "fund")
    reserve, nav = nonnegative(f["reservesMinor"], "reservesMinor"), nonnegative(f["fundNavMinor"], "fundNavMinor")
    integer(f["maxPositionNavPpm"], 0, PPM, "maxPositionNavPpm")
    rows = c["scenarios"]
    if not isinstance(rows, list) or not 1 <= len(rows) <= 5:
        raise NumericalError("SCENARIO_LIMIT", "scenarios")
    sids = []
    for s in rows:
        fields(s, "id scenarioWeightPpm", "scenario")
        sid = identity(s["id"], "scenario.id")
        if sid in sids:
            raise NumericalError("DUPLICATE_SCENARIO", sid)
        sids.append(sid)
    profiles = {REFERENCE: _weights([s["scenarioWeightPpm"] for s in rows], len(rows), "scenarioWeightPpm",
                                     "SCENARIO_WEIGHTS_SUM")}
    declared = c["preferenceProfiles"]
    if not isinstance(declared, list) or len(declared) > 4:
        raise NumericalError("PROFILE_LIMIT", "preferenceProfiles")
    for p in declared:
        fields(p, "id scenarioWeightsPpm", "preferenceProfile")
        pid = identity(p["id"], "preferenceProfile.id")
        if pid in profiles:
            raise NumericalError("DUPLICATE_PROFILE", pid)
        profiles[pid] = _weights(p["scenarioWeightsPpm"], len(rows), "scenarioWeightsPpm")
    companies = c["companies"]
    if not isinstance(companies, list) or not 1 <= len(companies) <= 4:
        raise NumericalError("COMPANY_LIMIT", "companies")
    marks, seen = 0, set()
    for row in companies:
        fields(row, COMPANY_FIELDS, "company")
        cid = identity(row["companyId"], "company.companyId")
        if cid in seen:
            raise NumericalError("DUPLICATE_COMPANY", cid)
        seen.add(cid)
        marks += nonnegative(row["currentMarkMinor"], "currentMarkMinor")
    if nav < reserve + marks:  # portfolio form of the follow-on-1.0.0 reconciliation
        raise NumericalError("FUND_NAV_CASH_MARK_RECONCILIATION", "fundNavMinor")
    analyses = [_company(c, row, sids) for row in companies]
    unavailable = [[a["companyId"] for a in analyses if a["unavailable"][j]] for j in range(len(sids))]

    allocations = []
    for picks in product(*[a["options"] for a in analyses]):
        aid = "|".join(a["companyId"] + "=" + o["optionId"] for a, o in zip(analyses, picks))
        spend = sum(o["spend"] for o in picks)
        reasons = (["exceeds_reserves"] if spend > reserve else []) + [
            "exceeds_concentration_limit:" + a["companyId"]
            for a, o in zip(analyses, picks) if not o["concentrationOk"]]
        nets, cells = [], []
        for j, sid in enumerate(sids):
            if unavailable[j]:
                nets.append(None)
                cells.append({"scenarioId": sid, "status": "unavailable_waterfall", "incrementalProceedsExactMinor": None,
                              "incrementalNetExactMinor": None, "incrementalMoic": None, "incrementalIrr": None})
                continue
            gain = sum((o["increments"][j] for o in picks), Fraction(0))
            nets.append(gain - spend)
            if spend:
                cash = {now: -spend}
                for a, o in zip(analyses, picks):
                    cash[a["dates"][j]] = cash.get(a["dates"][j], Fraction(0)) + o["increments"][j]
                irr = sparse_dated_irrs({d: v if d == now else posted(v) for d, v in cash.items()})
            else:
                irr = {"status": "unavailable_zero_investment", "annualRate": None}
            cells.append({"scenarioId": sid, "status": "computed", "incrementalProceedsExactMinor": ratio(gain),
                          "incrementalNetExactMinor": ratio(gain - spend),
                          "incrementalMoic": _opt(gain / spend if spend else None), "incrementalIrr": irr})
        allocations.append({"id": aid, "picks": picks, "spend": spend, "reasons": reasons, "nets": nets,
                            "cells": cells})
    feasible = [x for x in allocations if not x["reasons"]]  # all-'none' always is
    best = [None if unavailable[j] else max(x["nets"][j] for x in feasible) for j in range(len(sids))]
    for x in allocations:
        regrets = [None if x["reasons"] or b is None else b - n for b, n in zip(best, x["nets"])]
        for cell, r in zip(x["cells"], regrets):
            cell["regretExactMinor"] = _opt(r)
        x["maxRegret"] = None if any(r is None for r in regrets) else max(regrets)
        x["weighted"] = {pid: None if any(n is None and w for n, w in zip(x["nets"], ws)) else
                         sum((n * w for n, w in zip(x["nets"], ws) if w), Fraction(0)) / PPM
                         for pid, ws in profiles.items()}

    def keep(values):
        return {x["id"]: None if x["reasons"] else values[x["id"]] for x in allocations}

    ref = {x["id"]: x["weighted"][REFERENCE] for x in allocations}
    bases = [("weighted_incremental_net:" + REFERENCE, "reserve_and_concentration", keep(ref)),
             ("weighted_incremental_net:" + REFERENCE, "unconstrained", ref),
             ("minimax_regret", "reserve_and_concentration",
              {x["id"]: None if x["maxRegret"] is None else -x["maxRegret"] for x in allocations})]
    bases += [("weighted_incremental_net:" + pid, "reserve_and_concentration",
               keep({x["id"]: x["weighted"][pid] for x in allocations})) for pid in profiles if pid != REFERENCE]
    rankings = []
    for basis, constraint, values in bases:
        ranks = _rank(values)
        rankings.append({"basis": basis, "constraints": constraint, "ranks": ranks,
                         "topAllocationIds": [k for k, v in ranks.items() if v == 1]})
    for row in rankings:
        row["sameRanksAsReference"] = row["ranks"] == rankings[0]["ranks"]
        reference_top = rankings[0]["topAllocationIds"]
        row["sameTopAsReference"] = (None if not row["topAllocationIds"] or not reference_top
                                     else row["topAllocationIds"] == reference_top)

    ids = [x["id"] for x in feasible]
    sensitivity = []
    for pid in profiles:
        if pid == REFERENCE:
            continue
        values = {x["id"]: x["weighted"][pid] for x in feasible}
        if any(ref[k] is None or values[k] is None for k in ids):
            sensitivity.append({"profileId": pid, "status": "unavailable_weighted_values",
                                "referenceTopAllocationIds": None, "firstChangePathFraction": None,
                                "overtakingAllocationIds": []})
            continue
        top, first, who = _path_change(ref, values, ids)
        sensitivity.append({"profileId": pid,
                            "status": "reference_top_not_overtaken" if first is None else "top_changes_along_path",
                            "referenceTopAllocationIds": top, "firstChangePathFraction": _opt(first),
                            "overtakingAllocationIds": who})

    complete = not any(unavailable)
    return {
        **meta,
        "computationStatus": "computed_provisional" if complete else "computed_partial_unavailable_scenarios",
        "currency": c["currency"], "minorDigits": c["minorDigits"], "units": UNITS,
        "reservesMinor": str(reserve),
        "companies": [{"companyId": a["companyId"], "analysisModelVersion": PREFERRED_VERSION,
                       "analysisStatus": a["result"]["computationStatus"],
                       "analysisConfigurationSha256": a["result"]["configurationSha256"],
                       "unavailableScenarioIds": [s for s, u in zip(sids, a["unavailable"]) if u],
                       "options": [{"optionId": o["optionId"], "investedMinor": str(o["spend"]),
                                    "concentration": o["concentration"],
                                    "concentrationFeasible": o["concentrationOk"]} for o in a["options"]],
                       "decisionDigest": a["result"]["decisionDigest"]} for a in analyses],
        "scenarios": [{"scenarioId": sid, "referenceWeightPpm": profiles[REFERENCE][j],
                       "status": "unavailable_waterfall" if unavailable[j] else "computed",
                       "unavailableCompanyIds": unavailable[j],
                       "regretReferenceAllocationIds": None if best[j] is None else
                       [x["id"] for x in feasible if x["nets"][j] == best[j]]} for j, sid in enumerate(sids)],
        "preferenceProfiles": [{"profileId": pid, "scenarioWeightsPpm": ws} for pid, ws in profiles.items()],
        "allocations": [{
            "allocationId": x["id"],
            "choices": [{"companyId": a["companyId"], "optionId": o["optionId"]} for a, o in zip(analyses, x["picks"])],
            "investedMinor": str(x["spend"]),
            "remainingReservesMinor": None if x["spend"] > reserve else str(reserve - x["spend"]),
            "reserveShortfallMinor": str(max(0, x["spend"] - reserve)),
            "reserveDepletion": _opt(Fraction(x["spend"], reserve) if reserve else None),
            "feasibilityStatus": "infeasible_excluded_from_ranking" if x["reasons"] else "feasible",
            "reasons": x["reasons"], "scenarios": x["cells"], "maxRegretExactMinor": _opt(x["maxRegret"]),
            "weightedIncrementalNetExactMinor": {pid: _opt(v) for pid, v in x["weighted"].items()},
        } for x in allocations],
        "feasibleAllocationCount": len(feasible),
        "rankings": rankings,
        "preferenceSensitivity": sensitivity,
        "scenarioWeightsAreProbabilities": False,
        "decisionStatus": "scenario_comparison_not_approved_investment",
        "recommendation": "none_team_records_decisions_with_record_reserve_decision",
    }
