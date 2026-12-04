"""GF-M37 follow-up: preferred-round follow-on scenario proceeds and a team reserve ledger.

`preferred_follow_on` compares the follow-on-1.0.0 participation options
(none/half/full of the contractual maximum) when the new round is a preferred
class, computing fund proceeds per declared exit scenario through the unchanged
GF-M35 `distribute_waterfall`. `record_reserve_decision` records the investment
team's own choice against a reserve ledger; it never ranks or recommends.
Not investment advice; scenario weights are user-supplied, not probabilities.
"""

from __future__ import annotations

from fractions import Fraction
from hashlib import sha256
import json

from .cash import NumericalError, day, format_money, integer, round_even
from .follow_on import follow_on
from .reference_common import blocked, fields, identity, metadata, nonnegative, ratio
from .waterfall import distribute_waterfall

MODEL = "GF-M37"
VERSION = "follow-on-preferred-1.0.0"
PPM = 1_000_000
OPTIONS = (("none", 0), ("half", 500_000), ("full", 1_000_000))  # as follow-on-1.0.0
CLASS_FIELDS = "id kind seniority asConvertedShares investedMinor preferenceMultiplePpm participationCapMultiplePpm conversionRight"
ROUND_FIELDS = "classId kind seniority preferenceMultiplePpm participationCapMultiplePpm conversionRight preMoneyMinor roundTotalMinor maxParticipationMinor"
DIGEST_FIELDS = "modelVersion configurationSha256 companyId currency minorDigits decisionDate fundNavMinor currentMarkMinor maxPositionNavPpm options digestSha256"
ENTRY_FIELDS = "sequence companyId optionId amountMinor status reasons decidedBy decidedAt rationale analysisConfigurationSha256 analysisDigestSha256 concentration remainingReservesAfterMinor"
LEDGER_STATUSES = ("recorded_team_decision", "rejected_insufficient_reserves", "rejected_concentration_limit")
UNITS = {
    "money": "integer minor units of the declared currency; *ExactMinor values are exact ratios",
    "ownership": "fraction of post-round as-converted shares",
    "moic": "dimensionless exact ratio",
    "concentration": "(carried mark + cost) / fund NAV, fraction",
    "scenarioWeightPpm": "user-supplied weights in parts per million, NOT probabilities",
}


def _sha(value):
    return sha256(json.dumps(value, sort_keys=True, separators=(",", ":")).encode()).hexdigest()


def _rank(values):
    """Competition ranking, higher value better; None stays unranked."""
    present = [v for v in values.values() if v is not None]
    return {k: None if v is None else 1 + sum(u > v for u in present) for k, v in values.items()}


def _opt(value):
    return None if value is None else ratio(value)


def _frac(value):
    return None if value is None else Fraction(int(value["numerator"]), int(value["denominator"]))


def _scenarios(rows, now):
    if not isinstance(rows, list) or not 1 <= len(rows) <= 5:
        raise NumericalError("SCENARIO_LIMIT", "scenarios")
    out, seen = [], set()
    for s in rows:
        fields(s, "id exitDate exitProceedsMinor scenarioWeightPpm", "scenario")
        sid = identity(s["id"], "scenario.id")
        if sid in seen or day(s["exitDate"], "exitDate") <= now:
            raise NumericalError("SCENARIO_ID_DATE", sid)
        seen.add(sid)
        out.append((sid, nonnegative(s["exitProceedsMinor"], "exitProceedsMinor"),
                    integer(s["scenarioWeightPpm"], 0, PPM, "scenarioWeightPpm")))
    if sum(w for _, _, w in out) != PPM:
        raise NumericalError("SCENARIO_WEIGHTS_SUM", "scenarios")
    return out


def _common_equity(c, held, pre_shares):
    """Same options under follow-on-1.0.0 common-equity treatment, if it accepts them."""
    r, f = c["round"], c["fund"]
    config = {
        "currency": c["currency"], "minorDigits": c["minorDigits"], "decisionDate": c["decisionDate"],
        "reservesMinor": f["reservesMinor"], "fundNavMinor": f["fundNavMinor"],
        "maxPositionNavPpm": f["maxPositionNavPpm"],
        "roundPolicy": "common_fixed_round_total_fractional_simulation",
        "objective": "weighted_incremental_net_proceeds_no_discount",
        "scenarios": [{"id": s["id"], "exitDate": s["exitDate"], "objectiveWeightPpm": s["scenarioWeightPpm"]}
                      for s in c["scenarios"]],
        "companies": [{"id": c["companyId"], "heldUnits": str(held), "preRoundUnits": str(pre_shares),
                       "preMoneyMinor": r["preMoneyMinor"], "roundTotalMinor": r["roundTotalMinor"],
                       "maxParticipationMinor": r["maxParticipationMinor"], "currentMarkMinor": f["currentMarkMinor"],
                       "exitEquityByScenarioMinor": [s["exitProceedsMinor"] for s in c["scenarios"]]}],
    }
    try:
        return follow_on(config)["comparisons"][0]["options"], None
    except NumericalError as error:
        return None, {"code": error.code, "field": error.field}


def preferred_follow_on(c):
    """Per-option fund proceeds, MOIC, regret and ranks when the new round is preferred."""
    fields(c, "currency minorDigits requestedAssurance decisionDate companyId existingClasses round fund scenarios",
           "preferredFollowOn")
    meta = metadata(c, MODEL, VERSION)
    if c["requestedAssurance"] == "proof_required":
        return blocked(meta)
    format_money("0", c["currency"], c["minorDigits"])
    now = day(c["decisionDate"], "decisionDate")
    company = identity(c["companyId"], "companyId")
    f = c["fund"]
    fields(f, "reservesMinor fundNavMinor maxPositionNavPpm currentMarkMinor existingCostBasisMinor", "fund")
    reserve, nav, mark, basis = (nonnegative(f[k], k) for k in
                                 ("reservesMinor", "fundNavMinor", "currentMarkMinor", "existingCostBasisMinor"))
    limit = Fraction(integer(f["maxPositionNavPpm"], 0, PPM, "maxPositionNavPpm"), PPM)
    if nav < reserve + mark:  # identical to follow-on-1.0.0
        raise NumericalError("FUND_NAV_CASH_MARK_RECONCILIATION", "fundNavMinor")
    scenarios = _scenarios(c["scenarios"], now)
    existing = c["existingClasses"]
    if not isinstance(existing, list) or not 1 <= len(existing) <= 9:
        raise NumericalError("CLASS_LIMIT", "existingClasses")
    holdings = []  # (classId, class shares, fund shares)
    for row in existing:
        fields(row, CLASS_FIELDS + " fundHeldShares", "existingClass")
        shares = nonnegative(row["asConvertedShares"], "asConvertedShares")
        held = nonnegative(row["fundHeldShares"], "fundHeldShares")
        if held > shares:
            raise NumericalError("FUND_HOLDING_EXCEEDS_CLASS", "fundHeldShares")
        holdings.append((row["id"], shares, held))
    r = c["round"]
    fields(r, ROUND_FIELDS, "round")
    if r["kind"] == "common":
        raise NumericalError("PREFERRED_ROUND_REQUIRED", "round.kind")
    pre_money, raised, right = (nonnegative(r[k], k) for k in ("preMoneyMinor", "roundTotalMinor", "maxParticipationMinor"))
    pre_shares = sum(s for _, s, _ in holdings)
    held_total = sum(h for _, _, h in holdings)
    if not pre_money or not pre_shares or not raised or right > raised:
        raise NumericalError("ROUND_TERMS", "round")
    price = Fraction(pre_money, pre_shares)
    new_shares = raised / price
    # The waterfall needs integer shares and uses only share ratios: scale all classes alike.
    scale = new_shares.denominator
    classes = [{**{k: row[k] for k in CLASS_FIELDS.split()},
                "asConvertedShares": str(int(row["asConvertedShares"]) * scale)} for row in existing]
    classes.append({"id": r["classId"], "kind": r["kind"], "seniority": r["seniority"],
                    "asConvertedShares": str(new_shares.numerator), "investedMinor": str(raised),
                    "preferenceMultiplePpm": r["preferenceMultiplePpm"],
                    "participationCapMultiplePpm": r["participationCapMultiplePpm"],
                    "conversionRight": r["conversionRight"]})
    base = {"currency": c["currency"], "minorDigits": c["minorDigits"],
            "electionPolicy": "class_best_response_preference_on_tie",
            "roundingPolicy": "largest_remainder_id_tie", "classes": classes}
    distribute_waterfall({**base, "proceedsMinor": "0"})  # class terms invalid -> raise, not per-scenario
    payouts, summaries = [], []
    for sid, exit_value, weight in scenarios:
        row = {"scenarioId": sid, "exitProceedsMinor": str(exit_value), "scenarioWeightPpm": weight,
               "status": "computed", "code": None, "newClassElection": None,
               "regretReferenceOptionIds": None, "preferenceChangesRanking": None}
        try:
            result = distribute_waterfall({**base, "proceedsMinor": str(exit_value)})
        except NumericalError as error:  # e.g. no unique stable election at this exit value
            payouts.append(None)
            summaries.append({**row, "status": "unavailable_waterfall", "code": error.code})
            continue
        payouts.append({x["classId"]: _frac(x["payoutExactMinor"]) for x in result["classes"]})
        row["newClassElection"] = next(x["election"] for x in result["classes"] if x["classId"] == r["classId"])
        summaries.append(row)
    common, common_error = _common_equity(c, held_total, pre_shares)

    options = []
    for label, ppm in OPTIONS:
        spend = round_even(right * ppm, PPM)
        ownership = (held_total + spend / price) / (pre_shares + new_shares)
        concentration = Fraction(mark + spend, nav) if nav else None
        reasons = []
        if spend > reserve:
            reasons.append("exceeds_reserves")
        if spend and (concentration is None or concentration > limit):
            reasons.append("exceeds_concentration_limit")
        proceeds = [None if p is None else sum((p[k] * Fraction(h, s) for k, s, h in holdings), Fraction(0))
                    + p[r["classId"]] * Fraction(spend, raised) for p in payouts]
        options.append({"label": label, "ppm": ppm, "spend": spend, "ownership": ownership,
                        "concentration": concentration, "reasons": reasons, "proceeds": proceeds})
    none = options[0]["proceeds"]
    feasible = {o["label"]: not o["reasons"] for o in options}
    keep = lambda d: {k: v if feasible[k] else None for k, v in d.items()}
    common_proceeds, agreement = None, None
    if common is not None:
        agreement = all(o["spend"] == int(x["spendMinor"])
                        and x["eligible"] == ("exceeds_concentration_limit" not in o["reasons"])
                        for o, x in zip(options, common))
        common_proceeds = {o["label"]: [_frac(y["totalProceedsExactMinor"]) for y in x["scenarios"]]
                           for o, x in zip(options, common)}

    # Per-scenario net values (proceeds - new cash invested), ranks and regrets.
    scenario_values = []
    for j, s in enumerate(summaries):
        nets = keep({o["label"]: None if o["proceeds"][j] is None else o["proceeds"][j] - o["spend"]
                     for o in options})
        scenario_values.append(nets)
        ranks, best, common_ranks = _rank(nets), None, None
        if s["status"] == "computed":
            best = max(v for v in nets.values() if v is not None)
            s["regretReferenceOptionIds"] = [k for k, v in nets.items() if v == best]
        if common_proceeds is not None:
            common_ranks = _rank(keep({o["label"]: common_proceeds[o["label"]][j] - o["spend"] for o in options}))
            s["preferenceChangesRanking"] = None if best is None else common_ranks != ranks
        for o in options:
            p, k, spend = o["proceeds"][j], o["label"], o["spend"]
            cp = None if common_proceeds is None else common_proceeds[k][j]
            o.setdefault("rows", []).append({
                "scenarioId": s["scenarioId"],
                "fundProceedsExactMinor": _opt(p),
                "netOfInvestmentExactMinor": _opt(None if p is None else p - spend),
                "positionMoic": _opt(p / (basis + spend) if p is not None and basis + spend else None),
                "incrementalMoic": _opt((p - none[j]) / spend if p is not None and spend else None),
                "regretExactMinor": _opt(None if best is None or nets[k] is None else best - nets[k]),
                "rankFeasible": ranks[k],
                "commonEquityProceedsExactMinor": _opt(cp),
                "preferenceEffectExactMinor": _opt(None if cp is None or p is None else p - cp),
                "commonEquityRankFeasible": None if common_ranks is None else common_ranks[k],
            })

    def weighted(values):
        """Sum of weight * value / 1e6 per option; unavailable if any scenario value is missing."""
        return {k: None if any(v[k] is None for v in values) else
                sum((v[k] * w for v, (_, _, w) in zip(values, scenarios)), Fraction(0)) / PPM
                for k in values[0]}

    per_scenario = lambda metric: [{o["label"]: _frac(o["rows"][j][metric]) for o in options}
                                   for j in range(len(scenarios))]
    wnet = weighted(per_scenario("netOfInvestmentExactMinor"))
    wpos = weighted(per_scenario("positionMoic"))
    winc = weighted(per_scenario("incrementalMoic"))
    bases = [("weighted_net_value", "reserve_and_concentration", keep(wnet)),
             ("weighted_net_value", "unconstrained", wnet),
             ("weighted_position_moic", "reserve_and_concentration", keep(wpos))]
    if common_proceeds is not None:
        wcommon = weighted([{o["label"]: common_proceeds[o["label"]][j] - o["spend"] for o in options}
                            for j in range(len(scenarios))])
        bases.append(("common_equity_weighted_net_value", "reserve_and_concentration", keep(wcommon)))
    bases += [("scenario_net_value:" + sid, "reserve_and_concentration", values)
              for (sid, _, _), values in zip(scenarios, scenario_values)]
    rankings = [{"basis": b, "constraints": k, "ranks": _rank(v)} for b, k, v in bases]
    for row in rankings:
        row["sameRanksAsReference"] = row["ranks"] == rankings[0]["ranks"]

    out_options = [{
        "optionId": o["label"], "participationPpm": o["ppm"], "investedMinor": str(o["spend"]),
        "ownershipAsConverted": ratio(o["ownership"]),
        "fundNewClassShares": ratio(o["spend"] / price),
        "concentration": _opt(o["concentration"]),
        "feasibilityStatus": "feasible" if not o["reasons"] else "infeasible_excluded_from_ranking",
        "reasons": o["reasons"], "scenarios": o["rows"],
        "weightedNetExactMinor": _opt(wnet[o["label"]]), "weightedPositionMoic": _opt(wpos[o["label"]]),
        "weightedIncrementalMoic": _opt(winc[o["label"]]),
        "rankWeightedNetFeasible": rankings[0]["ranks"][o["label"]],
    } for o in options]
    digest = {"modelVersion": VERSION, "configurationSha256": meta["configurationSha256"], "companyId": company,
              "currency": c["currency"], "minorDigits": c["minorDigits"], "decisionDate": c["decisionDate"],
              "fundNavMinor": str(nav), "currentMarkMinor": str(mark), "maxPositionNavPpm": f["maxPositionNavPpm"],
              "options": [{"optionId": o["label"], "investedMinor": str(o["spend"])} for o in options]}
    complete = all(p is not None for p in payouts)
    return {
        **meta,
        "computationStatus": "computed_provisional" if complete else "computed_partial_unavailable_scenarios",
        "currency": c["currency"], "minorDigits": c["minorDigits"], "units": UNITS,
        "capitalization": {"preRoundShares": str(pre_shares), "pricePerShareExactMinor": ratio(price),
                           "newClassId": r["classId"], "newClassShares": ratio(new_shares),
                           "postRoundShares": ratio(pre_shares + new_shares), "waterfallShareScale": scale},
        "scenarios": summaries, "options": out_options, "rankings": rankings,
        "commonEquityComparison": (
            {"status": "unavailable_follow_on_rejected_input", **common_error} if common is None else
            {"status": "computed_by_follow_on-1.0.0", "constraintAgreement": agreement}),
        "scenarioWeightsAreProbabilities": False,
        "decisionStatus": "scenario_comparison_not_approved_investment",
        "decisionDigest": {**digest, "digestSha256": _sha(digest)},
    }


def record_reserve_decision(c):
    """Append the team's own decision to a reserve ledger after reserve/concentration checks."""
    fields(c, "currency minorDigits requestedAssurance analysisDigest decision ledger", "reserveDecision")
    meta = metadata(c, MODEL, VERSION)
    if c["requestedAssurance"] == "proof_required":
        return blocked(meta)
    format_money("0", c["currency"], c["minorDigits"])
    d = c["analysisDigest"]
    fields(d, DIGEST_FIELDS, "analysisDigest")
    if d["modelVersion"] != VERSION:
        raise NumericalError("DIGEST_VERSION", "analysisDigest.modelVersion")
    if _sha({k: v for k, v in d.items() if k != "digestSha256"}) != d["digestSha256"]:
        raise NumericalError("DIGEST_INTEGRITY", "analysisDigest.digestSha256")
    if d["currency"] != c["currency"] or d["minorDigits"] != c["minorDigits"]:
        raise NumericalError("CURRENCY_MISMATCH", "analysisDigest.currency")
    nav, mark = nonnegative(d["fundNavMinor"], "fundNavMinor"), nonnegative(d["currentMarkMinor"], "currentMarkMinor")
    limit = Fraction(integer(d["maxPositionNavPpm"], 0, PPM, "maxPositionNavPpm"), PPM)
    if not isinstance(d["options"], list):
        raise NumericalError("INPUT_FIELDS", "analysisDigest.options")
    options = {}
    for o in d["options"]:
        fields(o, "optionId investedMinor", "analysisDigest.option")
        options[o["optionId"]] = nonnegative(o["investedMinor"], "investedMinor")
    decision = c["decision"]
    fields(decision, "optionId decidedBy decidedAt rationale", "decision")
    if decision["optionId"] not in options:
        raise NumericalError("UNKNOWN_OPTION", "decision.optionId")
    identity(decision["decidedBy"], "decision.decidedBy")
    if day(decision["decidedAt"], "decision.decidedAt") < day(d["decisionDate"], "decisionDate"):
        raise NumericalError("DECISION_BEFORE_ANALYSIS", "decision.decidedAt")
    rationale = decision["rationale"]
    if not isinstance(rationale, str) or not rationale.strip() or len(rationale) > 4000:
        raise NumericalError("RATIONALE_REQUIRED", "decision.rationale")
    ledger = c["ledger"]
    fields(ledger, "fundId reservesMinor commitments", "ledger")
    fund_id = identity(ledger["fundId"], "ledger.fundId")
    reserves = nonnegative(ledger["reservesMinor"], "ledger.reservesMinor")
    prior = ledger["commitments"]
    if not isinstance(prior, list) or len(prior) > 1000:
        raise NumericalError("LEDGER_LIMIT", "ledger.commitments")
    committed = same_company = 0
    for i, e in enumerate(prior):
        fields(e, ENTRY_FIELDS, "ledger.commitment")
        integer(e["sequence"], i + 1, i + 1, "ledger.commitment.sequence")
        if e["status"] not in LEDGER_STATUSES:
            raise NumericalError("LEDGER_STATUS", "ledger.commitment.status")
        value = nonnegative(e["amountMinor"], "ledger.commitment.amountMinor")
        if e["status"] == "recorded_team_decision":
            committed += value
            same_company += value if identity(e["companyId"], "ledger.commitment.companyId") == d["companyId"] else 0
    if committed > reserves:
        raise NumericalError("LEDGER_OVERCOMMITTED", "ledger.commitments")
    remaining = reserves - committed
    spend = options[decision["optionId"]]
    # Concentration as follow-on-1.0.0, plus this company's earlier recorded commitments.
    concentration = Fraction(mark + same_company + spend, nav) if nav else None
    reasons = []
    if spend > remaining:
        reasons.append("exceeds_remaining_reserves")
    if spend and (concentration is None or concentration > limit):
        reasons.append("exceeds_concentration_limit")
    status = ("recorded_team_decision" if not reasons else "rejected_insufficient_reserves"
              if "exceeds_remaining_reserves" in reasons else "rejected_concentration_limit")
    after = remaining - spend if not reasons else remaining
    entry = {"sequence": len(prior) + 1, "companyId": d["companyId"], "optionId": decision["optionId"],
             "amountMinor": str(spend), "status": status, "reasons": reasons,
             "decidedBy": decision["decidedBy"], "decidedAt": decision["decidedAt"], "rationale": rationale,
             "analysisConfigurationSha256": d["configurationSha256"], "analysisDigestSha256": d["digestSha256"],
             "concentration": _opt(concentration), "remainingReservesAfterMinor": str(after)}
    return {
        **meta, "computationStatus": "computed_provisional", "status": status,
        "recommendation": "none_team_decision_recorded", "rationaleHandling": "stored_verbatim_not_interpreted",
        "currency": c["currency"], "minorDigits": c["minorDigits"], "units": UNITS, "entry": entry,
        "ledger": {"fundId": fund_id, "reservesMinor": str(reserves),
                   "commitments": [json.loads(json.dumps(e)) for e in prior] + [entry],
                   "committedMinor": str(reserves - after), "remainingReservesMinor": str(after)},
    }
