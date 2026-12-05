"""ENG-28 (#87) failure-case report 1: where the generator underperformed, where its intervals were too
narrow, and how much evidence exists for adverse cash outcomes.

Descriptive and post hoc. It reads only retained artifacts: `results/eng28/final-attempt-1.json`, the four
development attempts, and the committed handoff `results/eng28/handoff/units.json` (for history lengths).
No generator is run and no unit is re-scored; no registered criterion or attempt status changes.

Uncertainty: proportions and means carry a 95% percentile entity-cluster bootstrap (whole entities
resampled, 2000 replications, seed 8791; ratio estimator). Where a subgroup has fewer than 20 entities
(`backtest.MIN_CLUSTERS`), no interval is reported and the subgroup is marked `too_few_entities`.

Usage (from platform/):
  PYTHONPATH=evaluation:services/quant-engine python3 evaluation/eng28_failure_report.py
"""
from __future__ import annotations

import hashlib
import json
import math
import random
from pathlib import Path

from backtest import MIN_CLUSTERS

HERE = Path(__file__).resolve().parent
RESULTS = HERE / "results" / "eng28"
OUTPUT = RESULTS / "posthoc" / "eng28-failure-report-1.json"
DOC = HERE / "ENG-28-FAILURE-CASES.md"
REPORT_ID = "eng28-failure-report-1"
SEED, REPS = 8791, 2000
SOURCES = ["final-attempt-1.json"] + [f"development-attempt-{k}.json" for k in range(1, 5)] + ["handoff/units.json"]


def cluster_interval(units, value, weight=lambda u: 1.0):
    """Ratio estimate sum(value)/sum(weight) with a whole-entity percentile bootstrap."""
    by = {}
    for u in units:
        v, w = by.setdefault(u["entity"], [0.0, 0.0]), weight(u)
        v[0] += value(u) * w
        v[1] += w
    keys = sorted(by)
    total = sum(by[k][1] for k in keys)
    estimate = sum(by[k][0] for k in keys) / total if total else None
    out = {"estimate": estimate, "units": len(units), "entities": len(keys)}
    if len(keys) < MIN_CLUSTERS:
        return {**out, "interval": None, "intervalStatus": "too_few_entities"}
    rng = random.Random(SEED)
    stats = []
    for _ in range(REPS):
        draw = [by[keys[rng.randrange(len(keys))]] for _ in keys]
        stats.append(sum(d[0] for d in draw) / sum(d[1] for d in draw))
    stats.sort()
    lo, hi = stats[int(0.025 * REPS)], stats[int(math.ceil(0.975 * REPS)) - 1]
    return {**out, "interval": [lo, hi], "intervalStatus": "entity_cluster_bootstrap_95"}


def wilson(k, n, z=1.959963984540054):
    if n == 0:
        return None
    p = k / n
    centre = (p + z * z / (2 * n)) / (1 + z * z / n)
    half = z * math.sqrt(p * (1 - p) / n + z * z / (4 * n * n)) / (1 + z * z / n)
    return [max(0.0, centre - half), min(1.0, centre + half)]


def groups(units, key):
    out = {}
    for u in units:
        out.setdefault(key(u), []).append(u)
    return dict(sorted(out.items()))


def history_band(n):
    return "under 36 months" if n < 36 else "36-59 months" if n < 60 else "60 months or more"


def build(final, devs, handoff_units, digests):
    history = {d["id"]: d["history"]["records"] for d in handoff_units["units"] if d["stage"] == "final"}
    units = [u for u in final["units"] if "crpsDifference" in u]
    for u in units:
        u["_history"] = history[u["id"]]
    lose = lambda u: 1.0 if u["crpsDifference"] > 0 else 0.0
    miss90 = lambda u: 0.0 if u["model"]["covered90"] else 1.0
    above = lambda u: 1.0 if u["actualMinor"] > u["model"]["q95"] else 0.0
    below = lambda u: 1.0 if u["actualMinor"] < u["model"]["q05"] else 0.0
    by = {"regime": lambda u: u["regime"], "origin": lambda u: u["origin"],
          "historyLength": lambda u: history_band(u["_history"])}

    def table(metric):
        return {name: {k: cluster_interval(v, metric) for k, v in groups(units, key).items()} for name, key in by.items()}

    entity_mean = {}
    for u in units:
        entity_mean.setdefault(u["entity"], []).append(u["crpsDifference"])
    losing_entities = sorted(e for e, v in entity_mean.items() if sum(v) / len(v) > 0)
    worst = sorted(units, key=lambda u: -u["crpsDifference"])[:10]
    crossings = [u for u in units if u["actualCrossing"]]
    crossing_entities = sorted({u["entity"] for u in crossings})
    no_cross = [u for u in units if not u["actualCrossing"]]
    model_p = lambda u: u["model"]["zeroCashProbability"]
    base_p = lambda u: u["baseline"]["zeroCashProbability"]
    brier = final["descriptive"]["zero-cash-brier"]
    return {
        "reportId": REPORT_ID, "kind": "post_hoc_descriptive_report", "registered": False,
        "experimentId": final["experimentId"], "issue": final["issue"],
        "sources": {name: digests[name] for name in SOURCES},
        "scope": "Synthetic population only (synthetic-cashflow-dgp-1.0.0, seed 87; 976 scored holdout units, 153 "
                 "entities). Counts below are exact; intervals are entity-cluster bootstraps. Nothing here is a claim "
                 "about real companies or a registered criterion.",
        "uncertaintyMethod": {"kind": "entity_cluster_percentile_bootstrap", "level": 0.95, "replications": REPS,
                              "seed": SEED, "minimumEntities": MIN_CLUSTERS},
        "underperformance": {
            "definition": "unit-level scaled CRPS difference (model - baseline) > 0: the generator scored worse than the "
                          "seasonal-naive bootstrap baseline on that unit",
            "overall": cluster_interval(units, lose),
            "byGroup": table(lose),
            "meanDifferenceByGroup": table(lambda u: u["crpsDifference"]),
            "entitiesWithPositiveMeanDifference": {"count": len(losing_entities), "of": len(entity_mean),
                                                   "entities": losing_entities},
            "worstUnits": [{"id": u["id"], "regime": u["regime"], "historyMonths": u["_history"],
                            "crpsDifference": u["crpsDifference"], "modelCrps": u["model"]["crps"],
                            "baselineCrps": u["baseline"]["crps"]} for u in worst],
        },
        "intervalWidth": {
            "definition": "the realised 6-month cumulative net operating cash flow fell outside the model's 5-95% path "
                          "quantiles (nominal miss rate 0.10)",
            "missRate90": cluster_interval(units, miss90),
            "missAbove95": cluster_interval(units, above),
            "missBelow05": cluster_interval(units, below),
            "baselineMissRate90": cluster_interval(units, lambda u: 0.0 if u["baseline"]["covered90"] else 1.0),
            "missRate50": cluster_interval(units, lambda u: 0.0 if u["model"]["covered50"] else 1.0),
            "byGroup": table(miss90),
        },
        "adverseCash": {
            "definition": "observed crossing: closing operating cash <= 0 in some horizon month before new financing",
            "observedCrossings": {"units": len(crossings), "of": len(units), "entities": len(crossing_entities),
                                  "entityIds": crossing_entities,
                                  "unitRateWilson95AssumingIndependentUnits": wilson(len(crossings), len(units)),
                                  "regimes": {k: len(v) for k, v in groups(crossings, lambda u: u["regime"]).items()}},
            "crossingUnits": [{"id": u["id"], "regime": u["regime"], "modelProbability": model_p(u),
                               "baselineProbability": base_p(u)} for u in crossings],
            "modelProbabilityAtCrossings": {"min": min(map(model_p, crossings)), "max": max(map(model_p, crossings))},
            "modelProbabilityWithoutCrossing": {"max": max(map(model_p, no_cross)),
                                                "unitsAtOrAbove0.5": sum(model_p(u) >= 0.5 for u in no_cross),
                                                "unitsAtOrAbove0.1": sum(model_p(u) >= 0.1 for u in no_cross)},
            "baselineProbabilityAtCrossings": {"min": min(map(base_p, crossings)), "max": max(map(base_p, crossings)),
                                               "unitsBelow0.5": sum(base_p(u) < 0.5 for u in crossings)},
            "brier": {k: brier[k] for k in ("model", "baseline", "staticRunwayRule", "staticRunwayRuleDenominator",
                                            "denominator")},
            "detectionAt0.5": {"detected": sum(model_p(u) >= 0.5 for u in crossings), "of": len(crossings),
                               "wilson95AssumingIndependentUnits": wilson(sum(model_p(u) >= 0.5 for u in crossings),
                                                                          len(crossings))},
            "lowerTailExceedance05": cluster_interval(units, lambda u: 1.0 if u["model"]["below05"] else 0.0),
            "evidenceStatus": "too_few_entities" if len(crossing_entities) < MIN_CLUSTERS else "sufficient",
        },
        "developmentHistory": [{"attempt": d["attempt"], "generatorVersion": d["generatorVersion"],
                                "status": d["decision"]["status"],
                                "failedCriteria": sorted(k for k, v in d["decision"]["criteria"].items() if v != "passed"),
                                "coverage90": d["metrics"]["coverage-90"]["value"],
                                "scaledCrpsDifference": d["metrics"]["scaled-crps-difference"]["value"]} for d in devs],
        "limitations": [
            "Post hoc and descriptive: subgroups were chosen after the registered result was known, so differences "
            "between them are hypotheses, not findings; no multiplicity correction is applied.",
            "Entity-cluster intervals assume independent entities (true by construction here) and are omitted below "
            "20 entities.",
            "Zero-cash crossings: 11 units from 6 entities. Detection and calibration of adverse cash outcomes are "
            "not established by this population; the Wilson intervals treat units as independent and are optimistic.",
            "Synthetic population only; the generator was designed knowing the process family.",
        ],
    }


def fmt_ci(c, pct=True):
    f = (lambda x: f"{100 * x:.1f}%") if pct else (lambda x: f"{x:+.3f}")
    if c["interval"] is None:
        return f"{f(c['estimate'])} (n={c['units']}, {c['entities']} entities; too few entities for an interval)"
    return f"{f(c['estimate'])} [{f(c['interval'][0])}, {f(c['interval'][1])}] (n={c['units']}, {c['entities']} entities)"


def markdown(r):
    u, w, a = r["underperformance"], r["intervalWidth"], r["adverseCash"]
    lines = [
        "# ENG-28 failure cases (post-hoc descriptive report 1)", "",
        f"Report `{r['reportId']}`. {r['scope']}", "",
        "Generated by `evaluation/eng28_failure_report.py` from the retained artifacts listed in "
        "`results/eng28/posthoc/eng28-failure-report-1.json` (SHA-256 per source). Intervals: 95% whole-entity "
        f"bootstrap, {REPS} replications, seed {SEED}; none below {MIN_CLUSTERS} entities.", "",
        "## Where the generator underperformed the seasonal baseline", "",
        f"- Units where the generator scored worse: {fmt_ci(u['overall'])}.",
        f"- Entities whose mean difference favours the baseline: {u['entitiesWithPositiveMeanDifference']['count']} of "
        f"{u['entitiesWithPositiveMeanDifference']['of']}.", "",
        "| Group | Share of units lost | Mean scaled CRPS difference |", "|---|---|---|"]
    for name in ("regime", "origin", "historyLength"):
        for k, c in u["byGroup"][name].items():
            lines.append(f"| {name}: {k} | {fmt_ci(c)} | {fmt_ci(u['meanDifferenceByGroup'][name][k], pct=False)} |")
    lines += ["", "Worst units (largest positive difference, months of receipts):", "",
              "| Unit | Regime | History months | Difference | Model CRPS | Baseline CRPS |", "|---|---|---|---|---|---|"]
    lines += [f"| {x['id']} | {x['regime']} | {x['historyMonths']} | {x['crpsDifference']:+.3f} | {x['modelCrps']:.3f} | "
              f"{x['baselineCrps']:.3f} |" for x in u["worstUnits"]]
    lines += ["", "## Where intervals were too narrow", "",
              f"- 90% interval miss rate (nominal 10%): {fmt_ci(w['missRate90'])}; baseline {fmt_ci(w['baselineMissRate90'])}.",
              f"- Misses above the 95th percentile: {fmt_ci(w['missAbove95'])}; below the 5th: {fmt_ci(w['missBelow05'])}.",
              f"- 50% interval miss rate (nominal 50%): {fmt_ci(w['missRate50'])}.", "",
              "| Group | 90% interval miss rate |", "|---|---|"]
    for name in ("regime", "origin", "historyLength"):
        lines += [f"| {name}: {k} | {fmt_ci(c)} |" for k, c in w["byGroup"][name].items()]
    obs = a["observedCrossings"]
    lines += ["", "## Evidence for adverse cash outcomes", "",
              f"- Observed zero-cash crossings: {obs['units']} of {obs['of']} units, from {obs['entities']} entities "
              f"({', '.join(obs['entityIds'])}); " + ", ".join(f"{n} {k}" for k, n in obs["regimes"].items()) + ".",
              f"- Model crossing probability at the crossings: {a['modelProbabilityAtCrossings']['min']:.3f} to "
              f"{a['modelProbabilityAtCrossings']['max']:.3f}; at most {a['modelProbabilityWithoutCrossing']['max']:.3f} "
              f"on units without a crossing ({a['modelProbabilityWithoutCrossing']['unitsAtOrAbove0.1']} at or above 0.1).",
              f"- Baseline probability at the crossings: {a['baselineProbabilityAtCrossings']['min']:.3f} to "
              f"{a['baselineProbabilityAtCrossings']['max']:.3f}.",
              f"- Brier: model {a['brier']['model']:.5f}, baseline {a['brier']['baseline']:.5f}, static runway rule "
              f"{a['brier']['staticRunwayRule']:.5f} (n={a['brier']['staticRunwayRuleDenominator']}).",
              f"- Lower-tail exceedance (nominal 5%): {fmt_ci(a['lowerTailExceedance05'])}.",
              f"- Evidence status: **{a['evidenceStatus']}**. With {obs['units']} events from {obs['entities']} entities, "
              "this population does not establish how well the generator detects or calibrates adverse cash outcomes; "
              f"the Wilson interval for detection at 0.5 ({a['detectionAt0.5']['detected']}/{a['detectionAt0.5']['of']}: "
              f"{a['detectionAt0.5']['wilson95AssumingIndependentUnits'][0]:.2f} to "
              f"{a['detectionAt0.5']['wilson95AssumingIndependentUnits'][1]:.2f}) treats units as independent and is "
              "optimistic.", "",
              "## Development attempts (retained, before registration)", "",
              "| Attempt | Generator | Status | Failed criteria | 90% coverage | Scaled CRPS difference |", "|---|---|---|---|---|---|"]
    lines += [f"| development {d['attempt']} | {d['generatorVersion']} | {d['status']} | {', '.join(d['failedCriteria']) or '-'} | "
              f"{d['coverage90']:.3f} | {d['scaledCrpsDifference']:+.3f} |" for d in r["developmentHistory"]]
    lines += ["", "## Limitations", ""] + [f"- {x}" for x in r["limitations"]] + [""]
    return "\n".join(lines)


def load():
    raw = {name: (RESULTS / name).read_bytes() for name in SOURCES}
    digests = {name: hashlib.sha256(b).hexdigest() for name, b in raw.items()}
    final = json.loads(raw["final-attempt-1.json"])
    devs = [json.loads(raw[f"development-attempt-{k}.json"]) for k in range(1, 5)]
    return build(final, devs, json.loads(raw["handoff/units.json"]), digests)


def main():
    report = load()
    OUTPUT.parent.mkdir(parents=True, exist_ok=True)
    OUTPUT.write_text(json.dumps(report, indent=1, sort_keys=True, allow_nan=False) + "\n")
    DOC.write_text(markdown(report))
    print(markdown(report))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
