"""GF-M81 expected credit loss with separate CECL and IFRS 9 policies.

Per period t (1..L) and scenario s the loss contribution is
``PD[s][t] * LGD[s][t] * EAD[t] * DF[t]`` in exact rationals, where PD is the
unconditional marginal default probability in period t, LGD the lifetime loss
given a default in that period and DF = (1 + EIR/m)^-t (periodic compounding).
Scenario results are probability-weighted with weights summing exactly to one.

IFRS 9: stage 1 = 12-month ECL, i.e. lifetime shortfalls from defaults that may
occur within the next twelve months (not twelve months of cash shortfalls);
stages 2 and 3 = lifetime. Credit-impaired (stage 3) exposures recognise
``LGD[s][1] * EAD[1]`` at the reporting date. EIR discounting is required.
CECL: lifetime for every exposure, no stages; supplied forecasts apply for the
reasonable-and-supportable periods, then revert immediately or straight-line to
the historical loss rate. Discounting is ``eir`` or ``undiscounted`` by policy.
Inputs and outputs are not interchangeable between frameworks.
"""

from __future__ import annotations

from fractions import Fraction

from .cash import NumericalError, amount, day, format_money, integer
from .grounding import gid
from .reference_common import blocked, decimal, fields, metadata, posted, ratio

VERSION = "ecl-1.0.0"
POLICY = {
    "ifrs9": "stageAssignment sicrLifetimePdRatio dpdBackstop",
    "cecl": "forecastPeriods reversionPeriods reversion historicalLossRate discounting",
}
EXPOSURE = {
    "ifrs9": "id eadMinor eirPpm marginalPd lgd stage originationLifetimePd daysPastDue creditImpaired",
    "cecl": "id eadMinor eirPpm marginalPd lgd",
}


def _unit(value, field):
    v = decimal(value, field)
    if not 0 <= v <= 1:
        raise NumericalError("PROBABILITY_RANGE", field)
    return v


def _curve(values, length, field):
    if not isinstance(values, list) or len(values) != length:
        raise NumericalError("CURVE_LENGTH", field)
    return [_unit(v, field) for v in values]


def ecl(c: dict) -> dict:
    fields(c, "requestedAssurance framework currency minorDigits reportingDate periodsPerYear policy scenarios exposures priorAllowances", "ecl")
    meta = metadata(c, "GF-M81", VERSION)
    if c["requestedAssurance"] == "proof_required":
        return blocked(meta)
    fw = c["framework"]
    if fw not in POLICY:
        raise NumericalError("FRAMEWORK", "framework")
    format_money("0", c["currency"], c["minorDigits"])
    day(c["reportingDate"], "reportingDate")
    m = c["periodsPerYear"]
    if m not in (1, 4, 12):
        raise NumericalError("PERIODS_PER_YEAR", "periodsPerYear")
    p = c["policy"]
    fields(p, POLICY[fw], "policy")  # framework crossover is rejected here

    if not isinstance(c["scenarios"], list) or not 1 <= len(c["scenarios"]) <= 16:
        raise NumericalError("SCENARIO_LIMIT", "scenarios")
    weights = {}
    for s in c["scenarios"]:
        fields(s, "id weight", "scenario")
        sid = gid(s["id"], "scenario.id")
        if sid in weights:
            raise NumericalError("DUPLICATE_SCENARIO", sid)
        weights[sid] = _unit(s["weight"], sid)
    if sum(weights.values()) != 1:
        raise NumericalError("SCENARIO_WEIGHTS_SUM", "scenarios")

    if fw == "ifrs9":
        if p["stageAssignment"] not in ("supplied", "lifetime_pd_ratio_rule"):
            raise NumericalError("STAGE_POLICY", "stageAssignment")
        sicr = decimal(p["sicrLifetimePdRatio"], "sicrLifetimePdRatio")
        backstop = integer(p["dpdBackstop"], 1, 365, "dpdBackstop")
        if sicr <= 1:
            raise NumericalError("STAGE_POLICY", "sicrLifetimePdRatio")
        twelve = m  # periods in twelve months
    else:
        forecast = integer(p["forecastPeriods"], 1, 1200, "forecastPeriods")
        reversion = integer(p["reversionPeriods"], 0, 1200, "reversionPeriods")
        if p["reversion"] not in ("immediate", "straight_line") or (p["reversion"] == "immediate") != (reversion == 0):
            raise NumericalError("REVERSION_POLICY", "reversion")
        historical = _unit(p["historicalLossRate"], "historicalLossRate")
        if p["discounting"] not in ("eir", "undiscounted"):
            raise NumericalError("DISCOUNT_POLICY", "discounting")

    if not isinstance(c["exposures"], list) or not 1 <= len(c["exposures"]) <= 2000:
        raise NumericalError("EXPOSURE_LIMIT", "exposures")
    rows, ids = [], set()
    exact_total = Fraction(0)
    by_scenario = {s: Fraction(0) for s in weights}
    for e in c["exposures"]:
        fields(e, EXPOSURE[fw], "exposure")
        eid = gid(e["id"], "exposure.id")
        if eid in ids:
            raise NumericalError("DUPLICATE_EXPOSURE", eid)
        ids.add(eid)
        if not isinstance(e["eadMinor"], list) or not 1 <= len(e["eadMinor"]) <= 1200:
            raise NumericalError("EAD_SCHEDULE", eid)
        ead = [amount(x, f"{eid}.eadMinor") for x in e["eadMinor"]]
        if min(ead) < 0:
            raise NumericalError("NEGATIVE_DOMAIN", f"{eid}.eadMinor")
        life = len(ead)
        eir = Fraction(integer(e["eirPpm"], 0, 1_000_000, f"{eid}.eirPpm"), 1_000_000)
        for key in ("marginalPd", "lgd"):
            if not isinstance(e[key], dict) or set(e[key]) != set(weights):
                raise NumericalError("SCENARIO_CURVES", f"{eid}.{key}")
        pd = {s: _curve(e["marginalPd"][s], life, f"{eid}.marginalPd.{s}") for s in weights}
        lgd = {s: _curve(e["lgd"][s], life, f"{eid}.lgd.{s}") for s in weights}
        for s in weights:
            if sum(pd[s]) > 1:
                raise NumericalError("CUMULATIVE_PD", f"{eid}.{s}")
        lifetime_pd = sum(weights[s] * sum(pd[s]) for s in weights)
        discount = [Fraction(1)] + [None] * life
        for t in range(1, life + 1):
            discount[t] = discount[t - 1] / (1 + eir / m)

        stage, horizon, reasons = None, life, []
        if fw == "ifrs9":
            dpd = integer(e["daysPastDue"], 0, 36500, f"{eid}.daysPastDue")
            if type(e["creditImpaired"]) is not bool:
                raise NumericalError("CREDIT_IMPAIRED", eid)
            if p["stageAssignment"] == "supplied":
                stage = integer(e["stage"], 1, 3, f"{eid}.stage")
                if e["originationLifetimePd"] is not None:
                    raise NumericalError("STAGE_INPUTS", eid)
                if (stage == 3) != e["creditImpaired"]:
                    raise NumericalError("STAGE_CREDIT_IMPAIRED_CONFLICT", eid)
                reasons.append("supplied_stage")
            else:
                if e["stage"] is not None:
                    raise NumericalError("STAGE_INPUTS", eid)
                origin = _unit(e["originationLifetimePd"], f"{eid}.originationLifetimePd")
                if e["creditImpaired"]:
                    stage, reasons = 3, ["credit_impaired"]
                else:
                    if origin == 0 and lifetime_pd > 0 or origin > 0 and lifetime_pd / origin >= sicr:
                        reasons.append("lifetime_pd_ratio")
                    if dpd >= backstop:
                        reasons.append("days_past_due_backstop")
                    stage = 2 if reasons else 1
                    reasons = reasons or ["no_significant_increase"]
            if stage == 1:
                horizon = min(twelve, life)

        per_scenario = {}
        for s in weights:
            if fw == "ifrs9" and stage == 3:
                loss = lgd[s][0] * ead[0]
            elif fw == "ifrs9":
                loss = sum(pd[s][t] * lgd[s][t] * ead[t] * discount[t + 1] for t in range(horizon))
            else:
                loss = Fraction(0)
                last = pd[s][min(forecast, life) - 1] * lgd[s][min(forecast, life) - 1]
                for t in range(life):
                    k = t + 1  # period number
                    if k <= forecast:
                        rate = pd[s][t] * lgd[s][t]
                    elif k <= forecast + reversion:
                        w = Fraction(k - forecast, reversion + 1)
                        rate = last + (historical - last) * w
                    else:
                        rate = historical
                    df = discount[k] if p["discounting"] == "eir" else 1
                    loss += rate * ead[t] * df
            per_scenario[s] = loss
            by_scenario[s] += loss
        weighted = sum(weights[s] * per_scenario[s] for s in weights)
        exact_total += weighted
        rows.append({
            "id": eid,
            "stage": stage,
            "stageReasons": reasons if fw == "ifrs9" else None,
            "measurement": ("twelve_month" if stage == 1 else "lifetime_credit_impaired" if stage == 3 else "lifetime")
            if fw == "ifrs9" else "lifetime",
            "horizonPeriods": horizon if not (fw == "ifrs9" and stage == 3) else 0,
            "weightedLifetimePd": ratio(lifetime_pd),
            "scenarioEcl": {s: ratio(v) for s, v in per_scenario.items()},
            "weightedEcl": ratio(weighted),
            "allowanceMinor": str(posted(weighted)),
        })

    closing = {r["id"]: int(r["allowanceMinor"]) for r in rows}
    stages = {r["id"]: r["stage"] for r in rows}
    # Opening -> closing allowance bridge; every category reconciles exactly.
    if not isinstance(c["priorAllowances"], list) or len(c["priorAllowances"]) > 2000:
        raise NumericalError("PRIOR_LIMIT", "priorAllowances")
    opening, prior_stage = {}, {}
    for a in c["priorAllowances"]:
        fields(a, "id allowanceMinor stage", "priorAllowance")
        aid = gid(a["id"], "priorAllowance.id")
        if aid in opening:
            raise NumericalError("DUPLICATE_PRIOR", aid)
        opening[aid] = amount(a["allowanceMinor"], aid)
        if opening[aid] < 0:
            raise NumericalError("NEGATIVE_DOMAIN", aid)
        if fw == "ifrs9":
            prior_stage[aid] = integer(a["stage"], 1, 3, f"{aid}.stage")
        elif a["stage"] is not None:
            raise NumericalError("CECL_HAS_NO_STAGES", aid)
    bridge = {}

    def add(key, v):
        bridge[key] = bridge.get(key, 0) + v

    for i, v in closing.items():
        if i not in opening:
            add("new_exposures", v)
        elif fw == "ifrs9" and prior_stage[i] != stages[i]:
            add(f"transfer_stage_{prior_stage[i]}_to_{stages[i]}", v - opening[i])
        else:
            add("remeasurement", v - opening[i])
    for i, v in opening.items():
        if i not in closing:
            add("derecognised", -v)
    total_open, total_close = sum(opening.values()), sum(closing.values())
    residual = total_open + sum(bridge.values()) - total_close
    stage_totals = None
    if fw == "ifrs9":
        stage_totals = {str(k): str(sum(v for i, v in closing.items() if stages[i] == k)) for k in (1, 2, 3)}
    return {
        **meta,
        "computationStatus": "computed",
        "framework": fw,
        "currency": c["currency"],
        "minorDigits": c["minorDigits"],
        "reportingDate": c["reportingDate"],
        "exposures": rows,
        "allowanceMinor": str(total_close),
        "exactWeightedEcl": ratio(exact_total),
        "postingRoundingResidual": ratio(total_close - exact_total),
        "stageAllowancesMinor": stage_totals,
        "scenarioOnlyEcl": {s: ratio(v) for s, v in by_scenario.items()},
        "bridge": {"openingMinor": str(total_open),
                   "movements": {k: str(v) for k, v in sorted(bridge.items())},
                   "closingMinor": str(total_close), "residualMinor": str(residual)},
        "calibration": "supplied_pd_lgd_not_validated",
        "accountingPolicyCompliance": "not_established",
    }
