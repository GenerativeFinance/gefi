"""GF-M09 vendor-risk-1.1.0: an absent incident feed is a gap, not a clean record.

The scoring rules are those of vendor-risk-1.0.0. Three input meanings and the identity match change:

- operational risk is current only when a declared incident feed covers the whole lookback window and is recent
  enough. 1.0.0 scores a vendor with no feed 0, the same as a vendor with a complete feed and no incidents;
- evidence is admitted by the date it was received, not the date it describes, so a late report is not used early;
- a prior score may be the exact ratio a previous assessment published;
- vendors are paired only on a usable identity. 1.0.0 reads the tax ids "-" and "." as the same empty id, and drops
  every letter outside a-z, so unrelated companies with Cyrillic or Chinese names in one country are paired.

Incidents already known under an incomplete feed still count: they raise the lower bound, and a lower bound at the
threshold sends the vendor to risk review. A composite that would fall below that bound is not computable, so the
mean of the remaining components is never published as if those incidents had not happened. With full coverage and
same-day receipt every score equals 1.0.0.
"""
from datetime import timedelta
from fractions import Fraction as F
from hashlib import sha256
import re
from unicodedata import category, normalize

from .cash import day, format_money
from .reference_common import NumericalError, blocked, fields, identity, integer, metadata, ratio
from .vendor_risk import (ASSURANCE_STATEMENT, COMPONENTS, EVIDENCE_COMPONENTS, MAX_RECORDS, MAX_VENDORS, NAME_SUFFIXES,
                          RULES, UNITS, _assess, _evidence, _incidents, _list, _merge_candidates, _rules, _unit, _vendors)

VERSION = "vendor-risk-1.1.0"
RULES_1_1 = {
    **RULES,
    "pointInTime": "evidence with receivedOn > asOf and incidents with reportedOn > asOf are withheld and counted",
    "evidenceSelection": "latest observedOn per (vendor, component) among evidence with receivedOn <= asOf; "
                         "same-date duplicates among that evidence rejected",
    "operational": "min(1, material*incidentPoints.material + minor*incidentPoints.minor) over incidents with occurredOn "
                   "in (asOf - incidentLookbackDays, asOf] and reportedOn <= asOf, used only when incidentCoverage is "
                   "current",
    "incidentCoverage": "current iff coveredFrom <= asOf - incidentLookbackDays + 1 day and (asOf - coveredThrough).days "
                        "<= evidenceMaxAgeDays.operational; expired if only recency fails; incomplete if the window start "
                        "is not covered; missing if no feed is declared",
    "composite": "sum(w_i*s_i over current components) / sum(w_i over current); null if none current or if that mean is "
                 "below compositeBounds.lower",
    "decomposition": "contribution_i = w_i*s_i / sum(w_current); contributions sum exactly to composite; null when "
                     "composite is null",
    "compositeBounds": "lower: non-current components at 0, except operational at the score of the incidents already "
                       "known; upper: at 1; both over all weights",
    "actions": "risk_review iff composite >= reviewThreshold or the lower bound >= reviewThreshold; evidence_refresh per "
               "non-current component; identity_review iff in a merge-candidate group; monitor iff no other action",
    "identityMerge": "group vendors by normalized taxId, or by normalized legal name + country; a taxId without a letter or "
                     "digit counts as absent; letters of every script are kept in a name, and a name without any letter or "
                     "digit matches nothing; never auto-merged; spend is never combined in scoring",
}


def _rule_set(r):
    fields(r, "version weights evidenceMaxAgeDays incidentLookbackDays incidentPoints reviewThreshold materialChangeDelta",
           "ruleSet")
    ages = r["evidenceMaxAgeDays"]
    fields(ages, "financial cyber operational", "ruleSet.evidenceMaxAgeDays")
    feed_age = integer(ages["operational"], 0, 3660, "ruleSet.evidenceMaxAgeDays.operational")
    return _rules({**r, "evidenceMaxAgeDays": {k: ages[k] for k in EVIDENCE_COMPONENTS}}), feed_age


def _received(records, vendors, as_of):
    """Validated 1.0.0 evidence rows received by asOf, and those received later. A later row cannot conflict with one."""
    admitted, late, ids = [], [], set()
    for e in _list(records, "evidence", MAX_RECORDS):
        fields(e, "id vendorId component observedOn receivedOn riskScore source", "evidence")
        on, row = day(e["receivedOn"], "evidence.receivedOn"), {k: v for k, v in e.items() if k != "receivedOn"}
        parsed = _evidence([row], vendors)[0]
        if parsed["id"] in ids:
            raise NumericalError("DUPLICATE_EVIDENCE_ID", "evidence.id")
        ids.add(parsed["id"])
        if on < parsed["on"]:
            raise NumericalError("RECEIVED_BEFORE_OBSERVED", "evidence.receivedOn")
        if on <= as_of:
            admitted.append(row)
        else:
            late.append(parsed)
    return _evidence(admitted, vendors), late


def _coverage(records, vendors, as_of, lookback, max_age):
    """{vendor: coverage row}. A feed covers incidents that occurred from coveredFrom, as reported by coveredThrough."""
    start, out = as_of - timedelta(days=lookback - 1), {}
    for x in _list(records, "incidentCoverage", MAX_VENDORS):
        fields(x, "vendorId source coveredFrom coveredThrough", "incidentCoverage")
        vid = identity(x["vendorId"], "incidentCoverage.vendorId")
        if vid not in vendors:
            raise NumericalError("UNKNOWN_VENDOR", "incidentCoverage.vendorId")
        if vid in out:
            raise NumericalError("DUPLICATE_COVERAGE", "incidentCoverage.vendorId")
        first, last = (day(x[k], "incidentCoverage." + k) for k in ("coveredFrom", "coveredThrough"))
        if last < first:
            raise NumericalError("COVERAGE_ORDER", "incidentCoverage.coveredThrough")
        if last > as_of:
            raise NumericalError("COVERAGE_AFTER_ASOF", "incidentCoverage.coveredThrough")
        age = (as_of - last).days
        status = "incomplete" if first > start else "current" if age <= max_age else "expired"
        out[vid] = {"status": status, "source": identity(x["source"], "incidentCoverage.source"),
                    "coveredFrom": x["coveredFrom"], "coveredThrough": x["coveredThrough"], "ageDays": age}
    absent = {"status": "missing", "source": None, "coveredFrom": None, "coveredThrough": None, "ageDays": None}
    return {vid: {**out.get(vid, absent), "requiredFrom": start.isoformat(), "maxAgeDays": max_age} for vid in vendors}


def _prior_score(value):
    field = "priorAssessments.compositeScore"
    if not isinstance(value, dict):
        return _unit(value, field)
    fields(value, "numerator denominator", field)
    if any(not isinstance(v, str) or not re.fullmatch(r"0|[1-9][0-9]{0,199}", v) for v in value.values()):
        raise NumericalError("INVALID_RATIO", field)
    if value["denominator"] == "0":
        raise NumericalError("INVALID_RATIO", field)
    score = F(int(value["numerator"]), int(value["denominator"]))
    if score > 1:
        raise NumericalError("SCORE_RANGE", field)
    return score


def _priors(records, vendors, as_of):
    out = {}
    for p in _list(records, "priorAssessments", MAX_VENDORS):
        fields(p, "vendorId ruleVersion asOf compositeScore", "priorAssessments")
        vid = identity(p["vendorId"], "priorAssessments.vendorId")
        if vid not in vendors:
            raise NumericalError("UNKNOWN_VENDOR", "priorAssessments.vendorId")
        if vid in out:
            raise NumericalError("DUPLICATE_PRIOR", "priorAssessments.vendorId")
        if day(p["asOf"], "priorAssessments.asOf") >= as_of:
            raise NumericalError("PRIOR_NOT_BEFORE_ASOF", "priorAssessments.asOf")
        out[vid] = {"ruleVersion": identity(p["ruleVersion"], "priorAssessments.ruleVersion"), "asOf": p["asOf"],
                    "score": _prior_score(p["compositeScore"])}
    return out


def _name_key(name):
    """1.0.0 key for an ASCII name; for any other name the same rule with the letters, marks and digits of every script."""
    text = "".join(ch if category(ch)[0] in "LMN" else " " for ch in normalize("NFKC", name).casefold())
    tokens = text.split()
    while len(tokens) > 1 and tokens[-1] in NAME_SUFFIXES:
        tokens.pop()
    return "".join(tokens)


def _identity_groups(vendors):
    """1.0.0 merge candidates over usable identities. A stand-in name is longer than any real key, so it matches no other."""
    usable, shown = {}, {}
    for vid, v in vendors.items():
        key, name = _name_key(v["legalName"]), v["legalName"]
        if not (key and name.isascii()):
            name = "x" * 1000 + ("k" + key if key else "v" + vid).encode().hex()
            shown[name + "|" + v["country"]] = key + "|" + v["country"]
        tax = v["taxId"] if v["taxId"] is not None and re.search("[A-Za-z0-9]", v["taxId"]) else None
        usable[vid] = {**v, "legalName": name, "taxId": tax}
    return [{**m, "normalizedKey": shown.get(m["normalizedKey"], m["normalizedKey"])} for m in _merge_candidates(usable)]


def _score(row, coverage, rules, in_merge_group):
    """Rebuild the composite of one 1.0.0 row once the operational component has a freshness status."""
    w, known, feed = rules["weights"], row["_comp"], coverage["status"]
    score = {**known, "operational": known["operational"] if feed == "current" else None}
    status = {k: v["status"] for k, v in row["components"].items()} | {"operational": feed}
    current = [k for k in COMPONENTS if score[k] is not None]
    wc, wall = sum((w[k] for k in current), F(0)), sum(w.values(), F(0))
    weighted = sum((w[k] * score[k] for k in current), F(0))
    composite = weighted / wc if wc else None
    floor = weighted if feed == "current" else weighted + w["operational"] * known["operational"]
    lower, upper = floor / wall, (weighted + wall - wc) / wall
    if composite is not None and composite < lower:
        composite = None
    gaps = [k for k in COMPONENTS if score[k] is None]
    review = lower >= rules["threshold"] or (composite is not None and composite >= rules["threshold"])
    actions = ["risk_review"] if review else []
    actions += ["evidence_refresh:" + k for k in gaps] + (["identity_review"] if in_merge_group else [])
    return composite, {
        **{k: v for k, v in row.items() if not k.startswith("_")},
        "components": {k: {"status": status[k], "score": None if score[k] is None else ratio(score[k]),
                           "weight": ratio(w[k]),
                           "contribution": None if score[k] is None or composite is None else ratio(w[k] * score[k] / wc)}
                       for k in COMPONENTS},
        "incidentCoverage": coverage, "knownIncidentScore": ratio(known["operational"]),
        "compositeScore": None if composite is None else ratio(composite), "weightCoverage": ratio(wc / wall),
        "nonCurrentComponents": gaps, "compositeBounds": {"lower": ratio(lower), "upper": ratio(upper)},
        "actions": actions or ["monitor"]}


def assess_vendors_with_coverage(c):
    """Assess approved vendors at asOf; material changes open a case and hold the published score."""
    fields(c, "asOf currency minorDigits ruleSet vendors evidence incidents incidentCoverage priorAssessments "
              "requestedAssurance", "vendorRisk")
    meta = metadata(c, "GF-M09", VERSION)
    if c["requestedAssurance"] == "proof_required":
        return blocked(meta)
    as_of = day(c["asOf"], "asOf")
    format_money("0", c["currency"], c["minorDigits"])
    vendors = _vendors(c["vendors"])
    rules, feed_age = _rule_set(c["ruleSet"])
    try:
        as_of - timedelta(days=rules["lookback"])
    except OverflowError as error:
        raise NumericalError("DATE_RANGE", "asOf") from error
    admitted, received_later = _received(c["evidence"], vendors, as_of)
    incidents = _incidents(c["incidents"], vendors)
    coverage = _coverage(c["incidentCoverage"], vendors, as_of, rules["lookback"], feed_age)
    priors = _priors(c["priorAssessments"], vendors, as_of)
    merges = _identity_groups(vendors)
    merge_ids = {i for m in merges for i in m["vendorIds"]}
    late = sum(vendors[e["vendorId"]]["approved"] for e in received_later)
    scored, withheld, total, hhi = _assess(rules, vendors, admitted, incidents, as_of)
    rows, cases = [], []
    for vid, base in scored.items():
        proposed, row = _score(base, coverage[vid], rules, vid in merge_ids)
        prior, reasons = priors.get(vid), []
        if prior is not None:
            if proposed is None:
                reasons.append("composite_not_computable")
            elif abs(proposed - prior["score"]) >= rules["delta"]:
                reasons.append("score_delta_at_or_above_threshold")
            if prior["ruleVersion"] != rules["version"]:
                reasons.append("rule_version_changed")
        published = prior["score"] if reasons else proposed
        if reasons:
            digest = sha256("|".join((vid, c["asOf"], rules["version"])).encode()).hexdigest()[:16]
            cases.append({"caseId": "VR-" + digest, "vendorId": vid, "openedOn": c["asOf"], "status": "open",
                          "reasons": reasons, "priorAsOf": prior["asOf"], "priorRuleVersion": prior["ruleVersion"],
                          "ruleVersion": rules["version"], "priorScore": ratio(prior["score"]),
                          "proposedScore": row["compositeScore"],
                          "delta": None if proposed is None else ratio(proposed - prior["score"]),
                          "componentSnapshot": {k: {"status": v["status"], "score": v["score"]}
                                                for k, v in row["components"].items()}})
        rows.append({**row, "priorScore": ratio(prior["score"]) if prior else None,
                     "publishedScore": None if published is None else ratio(published),
                     "scoreState": "initial" if prior is None else "held_pending_case" if reasons else "updated",
                     "caseOpened": bool(reasons)})
    return {**meta, "computationStatus": "computed_provisional", "units": dict(UNITS), "rules": dict(RULES_1_1),
            "assuranceStatements": ASSURANCE_STATEMENT, "asOf": c["asOf"], "ruleVersion": rules["version"],
            "currency": c["currency"], "minorDigits": c["minorDigits"], "approvedSpendMinor": str(total),
            "spendConcentrationHhi": None if hhi is None else ratio(hhi), "vendors": rows, "materialChangeCases": cases,
            "mergeCandidates": merges, "excludedNotApprovedVendors": sorted(v for v in vendors if not vendors[v]["approved"]),
            "withheld": {"evidenceReceivedAfterAsOf": late,
                         "incidentsReportedAfterAsOf": withheld["incidentsReportedAfterAsOf"]},
            "reviewQueue": [r["vendorId"] for r in rows if r["actions"] != ["monitor"]]}
