"""GF-M79 pinned baseline/scenario comparison and exact delta semantics.

Computes the numbers a scenario narrative may cite: absolute deltas in the
metric's own unit, percentage-point deltas for percent-valued metrics, relative
percent changes (unavailable at a zero baseline or across a sign change),
direction qualifiers, threshold crossings and contributor-attribution residuals.
No causal explanation is produced; a scenario delta is conditional model output.
"""

from __future__ import annotations

from fractions import Fraction
import re

from .cash import NumericalError, integer
from .grounding import (
    GROUNDING_VERSION,
    decimal_text,
    domain_digest,
    fact,
    gid,
    payload,
    period,
)
from .reference_common import blocked, fields, metadata

VERSION = "scenario-comparison-1.0.0"
UNITS = ("currency_amount", "percent", "ratio", "count")
LIMITATIONS = [
    "Scenario changes are conditional engine outputs under supplied assumptions; no real-economy causal claim is made.",
    "Percentage-point changes apply to percent-valued metrics; relative percent changes are reported separately.",
    "Relative change is unavailable at a zero baseline or when the value changes sign.",
    "A missing contributor decomposition is unavailable, never inferred.",
]


def _number(value, field):
    if not isinstance(value, str) or not re.fullmatch(
        r"-?(?:0|[1-9][0-9]{0,17})(?:\.[0-9]{1,12})?", value
    ):
        raise NumericalError("INVALID_DECIMAL", field)
    return Fraction(value)


def _run(r, name):
    fields(r, "runId status numericalSemanticsId scenarioManifestId period horizonMonths currency results contributors thresholds", name)
    if r["status"] not in ("completed", "incomplete", "failed"):
        raise NumericalError("RUN_STATUS", name)
    gid(r["runId"], name + ".runId")
    gid(r["numericalSemanticsId"], name + ".numericalSemanticsId")
    gid(r["scenarioManifestId"], name + ".scenarioManifestId")
    p = period(r["period"], name + ".period")
    integer(r["horizonMonths"], 1, 1200, name + ".horizonMonths")
    if r["currency"] is not None and not re.fullmatch("[A-Z]{3}", r["currency"]):
        raise NumericalError("INVALID_CURRENCY", name)
    if not isinstance(r["results"], list) or not 1 <= len(r["results"]) <= 64:
        raise NumericalError("RESULT_LIMIT", name)
    results = {}
    for x in r["results"]:
        fields(x, "metric unit value", name + ".result")
        m = gid(x["metric"], "metric")
        if m in results or x["unit"] not in UNITS:
            raise NumericalError("RESULT_TERMS", m)
        if x["unit"] == "currency_amount" and r["currency"] is None:
            raise NumericalError("CURRENCY_REQUIRED", m)
        results[m] = {"unit": x["unit"], "text": x["value"], "value": _number(x["value"], m)}
    return {**r, "period": p, "results": results}


def scenario_comparison(c: dict) -> dict:
    fields(c, "requestedAssurance comparisonId baseline scenario attributionMetric places", "scenarioComparison")
    meta = metadata(c, "GF-M79", VERSION)
    if c["requestedAssurance"] == "proof_required":
        return blocked(meta)
    comparison = gid(c["comparisonId"], "comparisonId")
    places = integer(c["places"], 0, 12, "places")
    base, scen = _run(c["baseline"], "baseline"), _run(c["scenario"], "scenario")
    if base["runId"] == scen["runId"]:
        raise NumericalError("SAME_RUN", "scenario.runId")
    # Cross-run mixing guard: both runs must share every comparison dimension.
    for key in ("numericalSemanticsId", "period", "horizonMonths", "currency"):
        if base[key] != scen[key]:
            raise NumericalError("CROSS_RUN_MIXING", key)
    if base["contributors"] is not None or base["thresholds"]:
        raise NumericalError("BASELINE_ATTRIBUTION_UNSUPPORTED", "baseline")
    incomplete = [r["runId"] for r in (base, scen) if r["status"] != "completed"]
    if incomplete:
        return {**meta, "computationStatus": "blocked", "code": "INCOMPLETE_RUN",
                "incompleteRunIds": incomplete, "comparisonId": comparison}
    if set(base["results"]) != set(scen["results"]):
        raise NumericalError("METRIC_SET_MISMATCH", "results")
    currency = base["currency"]
    manifest = {
        "comparisonId": comparison,
        "numericalSemanticsId": base["numericalSemanticsId"],
        "period": base["period"],
        "horizonMonths": base["horizonMonths"],
        "baseline": {"runId": base["runId"], "scenarioManifestId": base["scenarioManifestId"],
                     "results": {m: [v["unit"], v["text"]] for m, v in base["results"].items()}},
        "scenario": {"runId": scen["runId"], "scenarioManifestId": scen["scenarioManifestId"],
                     "results": {m: [v["unit"], v["text"]] for m, v in scen["results"].items()}},
        "attributionMetric": c["attributionMetric"],
        "algorithmVersion": VERSION,
    }
    digest = domain_digest("scenario-comparison", manifest)

    def text(v):
        return decimal_text(v, places)

    def cur(unit):
        return currency if unit == "currency_amount" else None

    base_facts, scen_facts, deltas = [], [], []
    for m in sorted(base["results"]):
        b, s = base["results"][m], scen["results"][m]
        if b["unit"] != s["unit"]:
            raise NumericalError("UNIT_MISMATCH", m)
        unit = b["unit"]
        bv, sv = b["value"], s["value"]
        d = sv - bv
        direction = "unchanged" if d == 0 else "increase" if d > 0 else "decrease"
        reversal = (bv > 0 > sv) or (bv < 0 < sv)
        base_facts.append(fact(f"{m}-level", m, text(bv)[0], unit, cur(unit), "scenario",
                               qualifiers=["baseline_level"]))
        scen_facts.append(fact(f"{m}-level", m, text(sv)[0], unit, cur(unit), "scenario",
                               qualifiers=["scenario_level"]))
        kind, dunit = (("delta_percentage_point", "percentage_point") if unit == "percent"
                       else ("delta_absolute", unit))
        dtext, exact = text(d)
        extra = ([] if exact else [f"rounded_half_even_{places}dp"]) + (["sign_reversal"] if reversal else [])
        scen_facts.append(fact(f"{m}-{kind.replace('_', '-')}", m, dtext, dunit, cur(unit), "scenario",
                               severity="critical" if reversal else "normal",
                               qualifiers=[kind, f"direction_{direction}"] + extra))
        if bv == 0:
            rel, why = None, "zero_baseline"
        elif reversal or bv < 0:
            rel, why = None, "sign_change_or_negative_baseline"
        else:
            rel, why = d / bv * 100, None
        if rel is None:
            scen_facts.append(fact(f"{m}-delta-percent", m, None, "percent", cur(unit), "scenario",
                                   missing=why, qualifiers=["delta_percent", "relative_change"]))
        else:
            rtext, rexact = text(rel)
            rdir = "unchanged" if rel == 0 else "increase" if rel > 0 else "decrease"
            scen_facts.append(fact(f"{m}-delta-percent", m, rtext, "percent", cur(unit), "scenario",
                                   qualifiers=["delta_percent", "relative_change", f"direction_{rdir}"]
                                   + ([] if rexact else [f"rounded_half_even_{places}dp"])))
        deltas.append({"metric": m, "unit": unit, "kind": kind, "delta": {"numerator": str(d.numerator), "denominator": str(d.denominator)},
                       "direction": direction, "signReversal": reversal,
                       "relativePercentStatus": "unavailable" if rel is None else "computed",
                       "relativePercentReason": why})

    # Threshold crossings declared on the scenario run.
    if not isinstance(scen["thresholds"], list) or len(scen["thresholds"]) > 32:
        raise NumericalError("THRESHOLD_LIMIT", "thresholds")
    crossings = []
    for t in scen["thresholds"]:
        fields(t, "id metric comparison limit", "threshold")
        tid, m = gid(t["id"], "threshold.id"), gid(t["metric"], "threshold.metric")
        if m not in scen["results"] or t["comparison"] not in ("max", "min"):
            raise NumericalError("THRESHOLD_TERMS", tid)
        limit = _number(t["limit"], tid)
        bv, sv = base["results"][m]["value"], scen["results"][m]["value"]
        ok = (lambda v: v <= limit) if t["comparison"] == "max" else (lambda v: v >= limit)
        state = {(True, True): "within_both", (True, False): "breached_in_scenario",
                 (False, True): "restored_in_scenario", (False, False): "breached_in_both"}[(ok(bv), ok(sv))]
        crossings.append({"id": tid, "metric": m, "status": state})
        unit = scen["results"][m]["unit"]
        scen_facts.append(fact(f"threshold-{tid}", m, t["limit"], unit, cur(unit), "scenario",
                               severity="normal" if state == "within_both" else "critical",
                               qualifiers=["threshold", state, f"limit_{t['comparison']}"]))

    # Contributor attribution: supplied contributions must sum to the total delta.
    attribution = {"status": "unavailable", "reason": "no_decomposition_supplied"}
    if scen["contributors"] is not None:
        m = gid(c["attributionMetric"], "attributionMetric")
        if m not in scen["results"] or not isinstance(scen["contributors"], list) or not 1 <= len(scen["contributors"]) <= 64:
            raise NumericalError("ATTRIBUTION_TERMS", "contributors")
        total, ids = Fraction(0), set()
        unit = scen["results"][m]["unit"]
        for x in scen["contributors"]:
            fields(x, "id contribution", "contributor")
            cid = gid(x["id"], "contributor.id")
            if cid in ids:
                raise NumericalError("DUPLICATE_CONTRIBUTOR", cid)
            ids.add(cid)
            v = _number(x["contribution"], cid)
            total += v
            scen_facts.append(fact(f"contributor-{cid}", m, text(v)[0],
                                   "percentage_point" if unit == "percent" else unit, cur(unit),
                                   "scenario", qualifiers=["contributor"]))
        residual = (scen["results"][m]["value"] - base["results"][m]["value"]) - total
        rtext = text(residual)[0]
        attribution = {"status": "reconciled" if residual == 0 else "contradictory_totals",
                       "metric": m, "residual": {"numerator": str(residual.numerator), "denominator": str(residual.denominator)}}
        scen_facts.append(fact("attribution-residual", "attribution_residual", rtext,
                               "percentage_point" if unit == "percent" else unit, cur(unit), "scenario",
                               severity="normal" if residual == 0 else "critical",
                               qualifiers=[f"attribution_of_{m}"[:128]] + ([] if residual == 0 else ["attribution_contradiction"])))
    elif c["attributionMetric"] is not None:
        raise NumericalError("ATTRIBUTION_TERMS", "attributionMetric")

    baseline_payload = payload(base["period"], base_facts, [], LIMITATIONS)
    scenario_payload = payload(scen["period"], scen_facts, [], LIMITATIONS)
    return {
        **meta,
        "projectionVersion": GROUNDING_VERSION,
        "computationStatus": "computed",
        "comparisonId": comparison,
        "comparisonManifest": manifest,
        "comparisonManifestDigest": digest,
        "baselineRunId": base["runId"],
        "scenarioRunId": scen["runId"],
        "deltas": deltas,
        "thresholds": crossings,
        "attribution": attribution,
        "baselinePayload": baseline_payload,
        "scenarioPayload": scenario_payload,
        "causalClaims": "unsupported",
    }
