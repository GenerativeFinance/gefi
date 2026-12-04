"""GF-M18 ESG materiality assessment under a pinned taxonomy and framework.

Financial materiality and impact materiality are separate axes, combined only by
the framework's declared rule with three-valued logic: a topic with no in-scope
evidence is ``insufficient_evidence`` and can never become immaterial or
favourable by omission. Reviewer scores must cite in-scope evidence for the same
topic and axis. Measurements are unit-checked against the taxonomy's canonical
unit using supplied conversion factors only. Conflicting measurements and
claim-versus-measurement inconsistencies are evidence-backed flags, not findings
of greenwashing. A weighted composite, when the framework declares weights, is
reported with its rank sensitivity to the weights. No score is objective truth
independent of the selected framework, and no certification follows.
"""

from __future__ import annotations

from fractions import Fraction

from .cash import NumericalError, day, integer
from .grounding import gid
from .reference_common import blocked, decimal, fields, identity, metadata, ratio

VERSION = "esg-materiality-1.0.0"
AXES = ("financial", "impact")
RULES = ("either_axis", "both_axes", "financial_only", "impact_only")


def _median(values):
    v = sorted(values)
    n = len(v)
    return Fraction(v[n // 2]) if n % 2 else Fraction(v[n // 2 - 1] + v[n // 2], 2)


def _combine(rule, f, i):
    if rule == "financial_only":
        return f
    if rule == "impact_only":
        return i
    if rule == "either_axis":
        return True if True in (f, i) else False if (f, i) == (False, False) else None
    return False if False in (f, i) else True if (f, i) == (True, True) else None


def _kappa(pairs, categories):
    n = len(pairs)
    po = Fraction(sum(a == b for a, b in pairs), n)
    pe = sum(Fraction(sum(a == k for a, _ in pairs), n) * Fraction(sum(b == k for _, b in pairs), n) for k in categories)
    return po, (None if pe == 1 else (po - pe) / (1 - pe))


def esg_materiality(c: dict) -> dict:
    fields(c, "requestedAssurance taxonomy framework boundary unitConversions evidence assessments", "esgMateriality")
    meta = metadata(c, "GF-M18", VERSION)
    if c["requestedAssurance"] == "proof_required":
        return blocked(meta)
    tax = c["taxonomy"]
    fields(tax, "id version topics metrics", "taxonomy")
    gid(tax["id"], "taxonomy.id"), identity(tax["version"], "taxonomy.version")
    b = c["boundary"]
    fields(b, "entityId industry periodStart periodEnd", "boundary")
    gid(b["entityId"], "entityId"), gid(b["industry"], "industry")
    start, end = day(b["periodStart"], "periodStart"), day(b["periodEnd"], "periodEnd")
    if end < start:
        raise NumericalError("INVALID_PERIOD", "boundary")
    topics, applicable = set(), []
    for t in tax["topics"]:
        fields(t, "id industries", "topic")
        tid = gid(t["id"], "topic.id")
        if tid in topics:
            raise NumericalError("DUPLICATE_TOPIC", tid)
        topics.add(tid)
        if "*" in t["industries"] or b["industry"] in t["industries"]:
            applicable.append(tid)
    metrics = {}
    for m in tax["metrics"]:
        fields(m, "id topic canonicalUnit", "metric")
        if gid(m["topic"], "metric.topic") not in topics or gid(m["id"], "metric.id") in metrics:
            raise NumericalError("METRIC_TERMS", m["id"])
        metrics[m["id"]] = {"topic": m["topic"], "unit": gid(m["canonicalUnit"], "canonicalUnit")}

    fw = c["framework"]
    fields(fw, "id version scaleMax materialityThreshold combination weights sensitivityDelta", "framework")
    gid(fw["id"], "framework.id"), identity(fw["version"], "framework.version")
    scale = integer(fw["scaleMax"], 1, 100, "scaleMax")
    threshold = integer(fw["materialityThreshold"], 0, scale, "materialityThreshold")
    if fw["combination"] not in RULES:
        raise NumericalError("COMBINATION_RULE", "combination")
    weights = None
    if fw["weights"] is not None:
        fields(fw["weights"], "financial impact", "weights")
        weights = {a: decimal(fw["weights"][a], f"weights.{a}") for a in AXES}
        if min(weights.values()) < 0 or sum(weights.values()) != 1:
            raise NumericalError("WEIGHTS_SUM", "weights")
        delta = decimal(fw["sensitivityDelta"], "sensitivityDelta")
        if not 0 < delta < 1:
            raise NumericalError("SENSITIVITY_DELTA", "sensitivityDelta")
    elif fw["sensitivityDelta"] is not None:
        raise NumericalError("SENSITIVITY_WITHOUT_WEIGHTS", "sensitivityDelta")

    conversions = {}
    for u in c["unitConversions"]:
        fields(u, "from to factor", "unitConversion")
        f = decimal(u["factor"], "factor")
        if f <= 0:
            raise NumericalError("CONVERSION_FACTOR", "factor")
        conversions[(gid(u["from"], "from"), gid(u["to"], "to"))] = f

    in_scope, excluded, ids = {}, [], set()
    measurements, claims, unit_errors = [], [], []
    for e in c["evidence"]:
        fields(e, "id topic axis kind sourceId date metric value unit claimDirection", "evidence")
        eid = gid(e["id"], "evidence.id")
        if eid in ids or e["topic"] not in topics or e["axis"] not in AXES or e["kind"] not in ("statement", "measurement", "claim"):
            raise NumericalError("EVIDENCE_TERMS", eid)
        ids.add(eid)
        gid(e["sourceId"], "sourceId")
        when = day(e["date"], f"{eid}.date")
        if e["topic"] not in applicable:
            excluded.append({"evidenceId": eid, "reason": "topic_not_applicable_to_industry"})
            continue
        if not start <= when <= end:
            excluded.append({"evidenceId": eid, "reason": "outside_reporting_boundary"})
            continue
        if e["kind"] == "statement":
            if any(e[k] is not None for k in ("metric", "value", "unit", "claimDirection")):
                raise NumericalError("STATEMENT_TERMS", eid)
        else:
            m = metrics.get(e["metric"])
            if m is None or m["topic"] != e["topic"]:
                raise NumericalError("METRIC_NOT_IN_TAXONOMY", eid)
            if e["kind"] == "claim":
                if e["claimDirection"] not in ("increase", "decrease") or e["value"] is not None or e["unit"] is not None:
                    raise NumericalError("CLAIM_TERMS", eid)
                claims.append({**e, "when": when})
            else:
                if e["claimDirection"] is not None:
                    raise NumericalError("MEASUREMENT_TERMS", eid)
                value = decimal(e["value"], f"{eid}.value")
                unit = gid(e["unit"], f"{eid}.unit")
                factor = Fraction(1) if unit == m["unit"] else conversions.get((unit, m["unit"]))
                if factor is None:
                    unit_errors.append({"evidenceId": eid, "unit": unit, "canonicalUnit": m["unit"]})
                    excluded.append({"evidenceId": eid, "reason": "unit_inconsistent"})
                    continue
                measurements.append({**e, "when": when, "canonical": value * factor})
        in_scope[eid] = e

    # Conflicts: same metric and date from different sources with different canonical values.
    flags = []
    for i, a in enumerate(measurements):
        for bm in measurements[i + 1:]:
            if a["metric"] == bm["metric"] and a["when"] == bm["when"] and a["sourceId"] != bm["sourceId"] and a["canonical"] != bm["canonical"]:
                flags.append({"kind": "conflicting_measurements", "metric": a["metric"], "evidenceIds": [a["id"], bm["id"]],
                              "values": [ratio(a["canonical"]), ratio(bm["canonical"])], "unit": metrics[a["metric"]]["unit"],
                              "status": "evidence_backed_inconsistency_not_conclusive"})
    for k in claims:
        series = sorted((m["when"], m["id"], m["canonical"]) for m in measurements if m["metric"] == k["metric"])
        if len({d for d, _, _ in series}) < 2:
            flags.append({"kind": "claim_without_measurement_trend", "evidenceIds": [k["id"]], "metric": k["metric"],
                          "status": "unverifiable_claim_not_conclusive"})
            continue
        first_day, last_day = series[0][0], series[-1][0]
        firsts = [x for x in series if x[0] == first_day]
        lasts = [x for x in series if x[0] == last_day]
        # Every first/last pairing must agree; conflicting endpoints never pick a side silently.
        directions = {"increase" if l[2] > f[2] else "decrease" if l[2] < f[2] else "unchanged" for f in firsts for l in lasts}
        cited = [k["id"]] + [x[1] for x in firsts + lasts]
        if len(directions) > 1:
            flags.append({"kind": "claim_trend_ambiguous_conflicting_measurements", "metric": k["metric"],
                          "evidenceIds": cited, "claimed": k["claimDirection"], "measured": sorted(directions),
                          "status": "evidence_backed_inconsistency_not_conclusive"})
        elif directions != {k["claimDirection"]}:
            flags.append({"kind": "claim_measurement_inconsistency", "metric": k["metric"],
                          "evidenceIds": cited, "claimed": k["claimDirection"], "measured": directions.pop(),
                          "status": "evidence_backed_inconsistency_not_conclusive"})

    # Reviewer assessments must cite in-scope evidence for the same topic and axis.
    scores, reviewers = {}, set()
    for a in c["assessments"]:
        fields(a, "topic axis reviewer score evidenceIds", "assessment")
        if a["topic"] not in applicable or a["axis"] not in AXES:
            raise NumericalError("ASSESSMENT_SCOPE", "assessment")
        rid = gid(a["reviewer"], "reviewer")
        score = integer(a["score"], 0, scale, "score")
        if not isinstance(a["evidenceIds"], list) or not a["evidenceIds"]:
            raise NumericalError("ASSESSMENT_EVIDENCE_REQUIRED", rid)
        for eid in a["evidenceIds"]:
            ev = in_scope.get(eid)
            if ev is None or ev["topic"] != a["topic"] or ev["axis"] != a["axis"]:
                raise NumericalError("ASSESSMENT_EVIDENCE_MISMATCH", eid)
        key = (a["topic"], a["axis"])
        if rid in scores.setdefault(key, {}):
            raise NumericalError("DUPLICATE_ASSESSMENT", rid)
        scores[key][rid] = score
        reviewers.add(rid)

    rows, material_map = [], {}
    for t in sorted(applicable):
        axes = {}
        for ax in AXES:
            evidence = sorted(i for i, e in in_scope.items() if e["topic"] == t and e["axis"] == ax)
            given = scores.get((t, ax), {})
            if not evidence:
                axes[ax] = {"status": "insufficient_evidence", "score": None, "material": None, "evidenceIds": []}
            elif not given:
                axes[ax] = {"status": "awaiting_review", "score": None, "material": None, "evidenceIds": evidence}
            else:
                med = _median(list(given.values()))
                axes[ax] = {"status": "assessed", "score": ratio(med), "material": med >= threshold,
                            "reviewerScores": dict(sorted(given.items())), "evidenceIds": evidence}
        overall = _combine(fw["combination"], axes["financial"]["material"], axes["impact"]["material"])
        material_map[t] = axes
        rows.append({"topic": t, **axes, "material": overall,
                     "determination": "material" if overall else "not_material" if overall is False else "undetermined"})

    agreement = []
    for r1 in sorted(reviewers):
        for r2 in sorted(reviewers):
            if r1 >= r2:
                continue
            pairs = [(v[r1], v[r2]) for v in scores.values() if r1 in v and r2 in v]
            if not pairs:
                continue
            po, kappa = _kappa(pairs, range(scale + 1))
            agreement.append({"reviewers": [r1, r2], "items": len(pairs), "exactAgreement": ratio(po),
                              "cohenKappa": None if kappa is None else ratio(kappa)})

    coverage = {ax: ratio(Fraction(sum(1 for t in applicable if material_map[t][ax]["evidenceIds"]), len(applicable)))
                if applicable else None for ax in AXES}

    composite = None
    if weights is not None:
        scored = {t: {ax: Fraction(int(material_map[t][ax]["score"]["numerator"]), int(material_map[t][ax]["score"]["denominator"]))
                      for ax in AXES} for t in applicable if all(material_map[t][ax]["status"] == "assessed" for ax in AXES)}

        def ranking(wf):
            values = {t: wf * s["financial"] + (1 - wf) * s["impact"] for t, s in scored.items()}
            return values, {t: i + 1 for i, t in enumerate(sorted(values, key=lambda t: (-values[t], t)))}

        base_values, base_rank = ranking(weights["financial"])
        variants = []
        for wf in (weights["financial"] - delta, weights["financial"] + delta):
            if not 0 <= wf <= 1:
                continue
            _, rank = ranking(wf)
            moved = {t: rank[t] - base_rank[t] for t in rank if rank[t] != base_rank[t]}
            variants.append({"financialWeight": ratio(wf), "rankChanges": dict(sorted(moved.items())),
                             "maxAbsoluteRankShift": max((abs(v) for v in moved.values()), default=0)})
        composite = {"weights": {a: ratio(w) for a, w in weights.items()},
                     "scores": {t: ratio(v) for t, v in sorted(base_values.items())},
                     "ranks": dict(sorted(base_rank.items())),
                     "excludedTopics": sorted(set(applicable) - set(scored)),
                     "sensitivity": variants,
                     "interpretation": "framework_dependent_not_objective"}

    return {
        **meta,
        "computationStatus": "computed",
        "taxonomy": {"id": tax["id"], "version": tax["version"]},
        "framework": {"id": fw["id"], "version": fw["version"], "combination": fw["combination"],
                      "scaleMax": scale, "materialityThreshold": threshold},
        "boundary": b,
        "applicableTopics": sorted(applicable),
        "topics": rows,
        "sourceCoverage": coverage,
        "interReviewerAgreement": agreement,
        "flags": flags,
        "unitErrors": unit_errors,
        "excludedEvidence": excluded,
        "compositeScore": composite,
        "certification": "not_established",
    }
