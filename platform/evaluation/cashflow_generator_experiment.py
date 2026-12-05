"""ENG-28 (#87): preregistered conditional cash-flow generator experiment.

Runs the registered protocol (`protocols/eng28-cashflow-generator-v1.json`) on the explicit
synthetic process in `synthetic_cashflow_dgp.py`:

* `development` stage: development entities at development origins (labels end before the
  final holdout starts). Used to exercise the pipeline; nothing is tuned on it.
* `final` stage: holdout entities at holdout origins, evaluated once per attempt from a clean,
  committed tree. Attempts are appended and never overwritten.

Reuses #86's `backtest.rolling_origin` (chronology, vintage and horizon leakage checks, replayable
fold manifest), `backtest.compare_forecasts` (paired secondary point/interval comparison) and
`backtest.seed_dispersion`. Adds only what a distributional generator needs: CRPS, an entity-
cluster bootstrap (entities are independent by construction, origins within an entity are not),
interval and tail calibration, zero-cash crossing scoring, accounting and conditional checks.

Usage (from platform/):
  PYTHONPATH=evaluation:services/quant-engine python3 evaluation/cashflow_generator_experiment.py --stage development
  PYTHONPATH=evaluation:services/quant-engine python3 evaluation/cashflow_generator_experiment.py --stage final
"""
from __future__ import annotations

import argparse
import copy
import hashlib
import json
import math
import platform
import random
import re
import resource
import subprocess
import sys
import time
from datetime import date, timedelta
from pathlib import Path

from backtest import compare_forecasts, rolling_origin, seed_dispersion
from harness import Sample
import synthetic_cashflow_dgp as dgp

from gefi_quant.cash import NumericalError
from gefi_quant.cashflow_generator import VERSION as GENERATOR_VERSION, generate_cash_flow_scenarios

HERE = Path(__file__).resolve().parent
PROTOCOL = HERE / "protocols" / "eng28-cashflow-generator-v1.json"
RESULTS = HERE / "results" / "eng28"
MODEL, BASELINE = "seasonal_ar_bootstrap", "seasonal_naive_bootstrap"


def canonical(value) -> str:
    return json.dumps(value, sort_keys=True, separators=(",", ":"), allow_nan=False)


def sha256(text: str) -> str:
    return hashlib.sha256(text.encode()).hexdigest()


def unit_seed(seed, entity, origin, method):
    return int(sha256(f"{seed}:{entity}:{origin}:{method}")[:15], 16)


def first_day(index):
    return date(index // 12, index % 12 + 1, 1)


def iso(day):
    return day.isoformat() + "T00:00:00Z"


# ----------------------------------------------------------------------------- scoring

def crps(samples, y):
    """Sample CRPS: E|X - y| - E|X - X'| / 2, with the sorted-sample form of E|X - X'|."""
    xs = sorted(samples)
    n = len(xs)
    spread = 2 * math.fsum((2 * i - n - 1) * x for i, x in enumerate(xs, 1)) / (n * n)
    return math.fsum(abs(x - y) for x in xs) / n - spread / 2


def quantile(samples, q):
    xs = sorted(samples)
    return xs[min(len(xs) - 1, max(0, math.ceil(q * len(xs)) - 1))]


def pinball(q_value, y, tau):
    e = y - q_value
    return max(tau * e, (tau - 1) * e)


def cluster_bootstrap(by_entity, reps, seed, level):
    """Percentile interval of the unit mean, resampling whole entities with replacement."""
    keys = sorted(by_entity)
    if len(keys) < 2:
        return None
    rng = random.Random(seed)
    means = []
    for _ in range(reps):
        total, n = 0.0, 0
        for _ in keys:
            values = by_entity[keys[rng.randrange(len(keys))]]
            total += math.fsum(values)
            n += len(values)
        means.append(total / n)
    means.sort()
    lo = means[max(0, math.floor((1 - level) / 2 * reps))]
    hi = means[min(reps - 1, math.ceil((1 + level) / 2 * reps) - 1)]
    return {"lower": lo, "upper": hi, "level": level, "replications": reps, "seed": seed, "clusters": len(keys)}


def check_paths(out, opening):
    """Exact accounting and sign checks on one generator output."""
    identity = negative = cells = 0
    for path in out["paths"]:
        balance = opening
        for r, p, c in zip(path["receiptsMinor"], path["paymentsMinor"], path["closingCashMinor"]):
            r, p, c = int(r), int(p), int(c)
            balance += r - p
            cells += 1
            identity += balance != c
            negative += r < 0 or p < 0
    return identity, negative, cells


# ----------------------------------------------------------------------------- population

def build_units(data, protocol, stage):
    part = protocol["partitions"][stage]
    entities = {e["id"]: e for e in data["entities"]}
    ids = [f"e{k:03d}" for k in range(*part["entityRange"])]
    origins = [dgp.month_index(m) for m in part["origins"]]
    horizon, rules = protocol["horizonMonths"], protocol["eligibility"]
    stress = set(data["stress"])
    units, excluded = [], []
    for eid in ids:
        e = entities[eid]
        for o in origins:
            uid = f"{eid}@{dgp.month_label(o)}"
            months = list(range(e["start"], o))
            obs = [t for t in months if e["reportedReceipts"][t] is not None]
            s_obs = sum(t in stress for t in obs)
            if len(obs) < rules["minObservedMonths"] or s_obs < rules["minStressMonths"] or len(obs) - s_obs < rules["minNormalMonths"]:
                excluded.append({"id": uid, "reason": "ineligible_history", "observedMonths": len(obs), "stressMonths": s_obs})
                continue
            target = list(range(o, o + horizon))
            if any(e["reportedReceipts"][t] is None for t in target):
                excluded.append({"id": uid, "reason": "label_missing",
                                 "missingMonths": [dgp.month_label(t) for t in target if e["reportedReceipts"][t] is None]})
                continue
            history = [{"month": dgp.month_label(t),
                        "receiptsMinor": None if e["reportedReceipts"][t] is None else str(e["reportedReceipts"][t]),
                        "paymentsMinor": None if e["reportedPayments"][t] is None else str(e["reportedPayments"][t]),
                        "stress": t in stress} for t in months]
            last12 = [e["reportedReceipts"][t] for t in obs[-12:]]
            flows = [e["reportedReceipts"][t] - e["reportedPayments"][t] for t in target]
            opening = e["openingCash"][o]
            balance, crossed = opening, False
            for f in flows:
                balance += f
                crossed = crossed or balance <= 0
            units.append({"id": uid, "entity": eid, "origin": o, "history": history, "opening": opening,
                          "condition": [t in stress for t in target], "actual": sum(flows), "actualCrossing": crossed,
                          "scale": sum(last12) / len(last12), "stressEffect": e["params"]["stressEffect"]})
    return units, excluded


def fold_manifest(units, protocol, stage):
    origins = [dgp.month_index(m) for m in protocol["partitions"][stage]["origins"]]
    samples, vintages = [], {}
    for u in units:
        at = first_day(u["origin"])
        vintage = f"reported-through-{dgp.month_label(u['origin'] - 1)}"
        vintages[vintage] = iso(at)  # month m is published at the start of month m + 1
        samples.append(Sample(u["id"], u["entity"], iso(at), iso(at), iso(first_day(u["origin"] + protocol["horizonMonths"])),
                              vintage, (), 0.0))
    spec = {"id": f"eng28-{stage}", "version": protocol["version"], "firstOrigin": iso(first_day(origins[0]) - timedelta(days=1)),
            "endOrigins": iso(first_day(origins[-1]) + timedelta(days=1)), "stepSeconds": 91 * 86400, "window": "expanding",
            "windowSeconds": None, "horizonSeconds": 184 * 86400, "embargoSeconds": 0, "minTrain": 1}
    manifest = rolling_origin(samples, vintages, spec)
    by_origin = {}
    for u in units:
        by_origin.setdefault(u["origin"], set()).add(u["id"])
    folds = [set(f["test"]) for f in manifest["folds"] if f["test"]]
    if sorted(map(sorted, folds)) != sorted(map(sorted, by_origin.values())):
        raise ValueError("fold manifest does not align one fold per origin")
    return manifest


def config(u, protocol, method, seed, condition=None):
    return {"requestedAssurance": "none", "method": method, "currency": "USD", "minorDigits": 2,
            "origin": dgp.month_label(u["origin"]), "history": u["history"], "openingCashMinor": str(u["opening"]),
            "condition": u["condition"] if condition is None else condition, "paths": protocol["paths"],
            "seed": unit_seed(seed, u["entity"], u["origin"], method), "minHistoryMonths": protocol["eligibility"]["minObservedMonths"]}


def cumulative(out, opening):
    return [int(p["closingCashMinor"][-1]) - opening for p in out["paths"]]


# ----------------------------------------------------------------------------- run

def run(protocol, stage, *, overrides=None):
    protocol = copy.deepcopy(protocol)
    for key, value in (overrides or {}).items():
        target = protocol
        *parents, leaf = key.split(".")
        for part in parents:
            target = target[part]
        target[leaf] = value
    started, cpu0 = time.perf_counter(), time.process_time()
    data = dgp.generate(protocol["dgp"])
    units, excluded = build_units(data, protocol, stage)
    manifest = fold_manifest(units, protocol, stage)
    seed = protocol["seeds"]["registered"]
    tau = 0.05

    cutoff_violations = sum(any(dgp.month_index(h["month"]) >= u["origin"] for h in u["history"]) for u in units)
    if units:  # canary: one future month must be refused by the producer
        canary = config(units[0], protocol, MODEL, seed)
        canary["history"] = canary["history"] + [{"month": canary["origin"], "receiptsMinor": "1", "paymentsMinor": "1", "stress": False}]
        try:
            generate_cash_flow_scenarios(canary)
            cutoff_violations += 1
        except NumericalError as error:
            cutoff_violations += error.code != "HISTORY_CUTOFF"

    rows, outputs_digest, statuses = [], hashlib.sha256(), {}
    identity = negative = cells = missing_outputs = copies = 0
    sens_violations, effect_errors = 0, []
    static_counts = {}
    for u in units:
        outs = {m: generate_cash_flow_scenarios(config(u, protocol, m, seed)) for m in (MODEL, BASELINE)}
        for m, out in outs.items():
            text = canonical(out)
            outputs_digest.update(text.encode())
            u.setdefault("_digest", {})[m] = sha256(text)
            statuses[out["computationStatus"]] = statuses.get(out["computationStatus"], 0) + 1
        static = outs[MODEL]["staticRunway"]
        static_counts[static["status"]] = static_counts.get(static["status"], 0) + 1
        row = {"id": u["id"], "entity": u["entity"], "origin": dgp.month_label(u["origin"]),
               "regime": "stress" if any(u["condition"]) else "normal", "actualMinor": u["actual"],
               "actualCrossing": u["actualCrossing"], "scaleMinor": u["scale"], "staticRunway": static,
               "status": {m: o["computationStatus"] for m, o in outs.items()}}
        if any(o["computationStatus"] != "computed" for o in outs.values()):
            missing_outputs += 1
            row["reasons"] = {m: o.get("reason") for m, o in outs.items() if o["computationStatus"] != "computed"}
            rows.append(row)
            continue
        for out in outs.values():
            i, n, c = check_paths(out, u["opening"])
            identity, negative, cells = identity + i, negative + n, cells + c
        windows = set()
        hist = [(h["receiptsMinor"], h["paymentsMinor"]) for h in u["history"]]
        for k in range(len(hist) - protocol["horizonMonths"] + 1):
            windows.add(tuple(hist[k:k + protocol["horizonMonths"]]))
        copies += sum(tuple(zip(p["receiptsMinor"], p["paymentsMinor"])) in windows for p in outs[MODEL]["paths"])
        scale = u["scale"]
        for m, key in ((MODEL, "model"), (BASELINE, "baseline")):
            xs = cumulative(outs[m], u["opening"])
            q05, q25, q50, q75, q95 = (quantile(xs, q) for q in (0.05, 0.25, 0.5, 0.75, 0.95))
            row[key] = {"crps": crps(xs, u["actual"]) / scale, "q05": q05, "q50": q50, "q95": q95,
                        "covered50": q25 <= u["actual"] <= q75, "covered90": q05 <= u["actual"] <= q95,
                        "below05": u["actual"] < q05, "pinball05": pinball(q05, u["actual"], tau) / scale,
                        "zeroCashProbability": outs[m]["projectedZeroCash"]["pathsCrossing"] / protocol["paths"]}
        row["crpsDifference"] = row["model"]["crps"] - row["baseline"]["crps"]
        # Conditional sensitivity: same seed (common random numbers) under all-normal and all-stress conditions.
        h = protocol["horizonMonths"]
        normal = generate_cash_flow_scenarios(config(u, protocol, MODEL, seed, [False] * h))
        stressed = generate_cash_flow_scenarios(config(u, protocol, MODEL, seed, [True] * h))
        mean_r = lambda out: math.fsum(sum(map(int, p["receiptsMinor"])) for p in out["paths"]) / len(out["paths"])
        ratio = mean_r(stressed) / mean_r(normal)
        sens_violations += not ratio < 1
        truth = 1 - u["stressEffect"]
        effect_errors.append(abs((1 - ratio) - (1 - truth)) / (1 - truth) if truth < 1 else 0.0)
        row["stressReceiptsRatio"] = {"model": ratio, "truth": truth}
        rows.append(row)

    scored = [r for r in rows if "crpsDifference" in r]
    by_entity = {}
    for r in scored:
        by_entity.setdefault(r["entity"], []).append(r["crpsDifference"])
    boot = protocol["bootstrap"]
    primary = cluster_bootstrap(by_entity, boot["replications"], boot["seed"], boot["level"])
    mean = lambda xs: math.fsum(xs) / len(xs) if xs else None
    pin_diff = {}
    for r in scored:
        pin_diff.setdefault(r["entity"], []).append(r["model"]["pinball05"] - r["baseline"]["pinball05"])

    def brier(key):
        return mean([(r[key]["zeroCashProbability"] - r["actualCrossing"]) ** 2 for r in scored])

    def static_rule(r):
        s = r["staticRunway"]
        if s["status"] == "nonpositive_opening_cash":
            return 1.0
        if s["status"] == "finite":
            return 1.0 if int(s["numerator"]) <= protocol["horizonMonths"] * int(s["denominator"]) else 0.0
        return None if s["status"] == "missing" else 0.0

    static_pred = [(static_rule(r), r["actualCrossing"]) for r in scored]
    static_scored = [(p, y) for p, y in static_pred if p is not None]

    # Re-execution: every unit's model and baseline output is regenerated and compared by digest.
    rerun_mismatch = _rerun_mismatches(units, protocol, seed)

    # Secondary: #86 paired comparison of the medians, with model interval and quantiles.
    compare = None
    if scored:
        fold_of = {dgp.month_index(m): k for k, m in enumerate(protocol["partitions"][stage]["origins"])}
        compare = compare_forecasts([{
            "id": r["id"], "at": iso(first_day(dgp.month_index(r["origin"]))), "fold": fold_of[dgp.month_index(r["origin"])],
            "regime": r["regime"], "actual": r["actualMinor"] / r["scaleMinor"], "forecast": r["model"]["q50"] / r["scaleMinor"],
            "baseline": r["baseline"]["q50"] / r["scaleMinor"],
            "interval": [r["model"]["q05"] / r["scaleMinor"], r["model"]["q95"] / r["scaleMinor"]],
            "quantiles": {"0.05": r["model"]["q05"] / r["scaleMinor"], "0.5": r["model"]["q50"] / r["scaleMinor"],
                          "0.95": r["model"]["q95"] / r["scaleMinor"]}} for r in scored], {
            "protocolDigest": protocol_digest(protocol), "loss": "absolute", "unit": "months of receipts",
            "horizon": f"{protocol['horizonMonths']} months cumulative net operating cash flow", "baselineId": BASELINE,
            "intervalLevel": 0.9, "blockLength": protocol["secondary"]["blockLength"], "bootstrapReps": boot["replications"],
            "seed": protocol["secondary"]["seed"], "dmLags": protocol["secondary"]["dmLags"], "tailLevel": 0.95, "worstK": 5,
            "proofStatus": "unsupported"})
        # The library's own fixture wording ("no model experiment advanced") does not describe this run.
        compare["limitations"] = [
            "bootstrap and DM assume a stationary loss differential",
            "moving-block bootstrap and Diebold-Mariano on rows ordered by origin; entities scored at several origins "
            "are not resampled as clusters (the registered primary uses an entity-cluster bootstrap)",
            "descriptive secondary comparison of medians; not a registered criterion",
            "synthetic population only (synthetic-cashflow-dgp)"]

    # Seed dispersion of the primary metric (descriptive; the decision uses the registered seed).
    dispersion = None
    if scored and protocol["seeds"]["dispersion"]:
        values = {seed: mean([r["crpsDifference"] for r in scored])}
        for s in protocol["seeds"]["dispersion"]:
            diffs = []
            for u in units:
                if u["id"] not in {r["id"] for r in scored}:
                    continue
                xs = {m: cumulative(generate_cash_flow_scenarios(config(u, protocol, m, s)), u["opening"]) for m in (MODEL, BASELINE)}
                diffs.append((crps(xs[MODEL], u["actual"]) - crps(xs[BASELINE], u["actual"])) / u["scale"])
            values[s] = mean(diffs)
        dispersion = seed_dispersion(values, "scaled-crps-difference")

    wall, cpu = time.perf_counter() - started, time.process_time() - cpu0
    rss = resource.getrusage(resource.RUSAGE_SELF).ru_maxrss * 1024
    n = len(scored)
    metrics = {
        "scaled-crps-difference": {"value": mean([r["crpsDifference"] for r in scored]), "unit": "months of receipts",
                                   "denominator": n, "interval": primary},
        "accounting-identity-violation-count": {"value": identity, "unit": "path-months", "denominator": cells},
        "negative-flow-violation-count": {"value": negative, "unit": "path-months", "denominator": cells},
        "reexecution-mismatch-count": {"value": rerun_mismatch, "unit": "generator outputs", "denominator": 2 * len(units)},
        "information-cutoff-violation-count": {"value": cutoff_violations, "unit": "units plus canary", "denominator": len(units) + 1},
        "generator-output-missing-count": {"value": missing_outputs, "unit": "eligible labelled units", "denominator": len(units)},
        "coverage-90": {"value": mean([r["model"]["covered90"] for r in scored]), "unit": "fraction of units", "denominator": n},
        "coverage-50": {"value": mean([r["model"]["covered50"] for r in scored]), "unit": "fraction of units", "denominator": n},
        "lower-tail-exceedance-05": {"value": mean([r["model"]["below05"] for r in scored]), "unit": "fraction of units", "denominator": n},
        "stress-sensitivity-sign-violation-count": {"value": sens_violations, "unit": "units", "denominator": n},
        "wall-seconds": {"value": wall, "unit": "seconds", "denominator": None},
        "peak-rss-bytes": {"value": rss, "unit": "bytes", "denominator": None},
    }
    descriptive = {
        "crps-model-mean": {"value": mean([r["model"]["crps"] for r in scored]), "unit": "months of receipts", "denominator": n},
        "crps-baseline-mean": {"value": mean([r["baseline"]["crps"] for r in scored]), "unit": "months of receipts", "denominator": n},
        "crps-difference-by-regime": {k: {"value": mean([r["crpsDifference"] for r in scored if r["regime"] == k]),
                                          "denominator": sum(r["regime"] == k for r in scored)} for k in ("normal", "stress")},
        "baseline-coverage-90": {"value": mean([r["baseline"]["covered90"] for r in scored]), "unit": "fraction of units", "denominator": n},
        "pinball-05-difference": {"value": mean([r["model"]["pinball05"] - r["baseline"]["pinball05"] for r in scored]),
                                  "unit": "months of receipts", "denominator": n,
                                  "interval": cluster_bootstrap(pin_diff, boot["replications"], boot["seed"] + 1, boot["level"])},
        "zero-cash-brier": {"model": brier("model"), "baseline": brier("baseline"),
                            "staticRunwayRule": mean([(p - y) ** 2 for p, y in static_scored]),
                            "staticRunwayRuleDenominator": len(static_scored), "denominator": n,
                            "observedCrossings": sum(r["actualCrossing"] for r in scored), "unit": "squared probability"},
        "static-runway-status-counts": static_counts,
        "stress-effect-relative-error-median": {"value": sorted(effect_errors)[len(effect_errors) // 2] if effect_errors else None,
                                                "unit": "fraction of true effect", "denominator": len(effect_errors)},
        "exact-history-copy-count": {"value": copies, "unit": "generated paths", "denominator": n * protocol["paths"]},
        "cpu-seconds": {"value": cpu, "unit": "seconds"},
        "generator-status-counts": statuses,
        "seed-dispersion": dispersion,
    }
    worst = sorted(scored, key=lambda r: -r["crpsDifference"])[:5]
    result = {
        "experimentId": "ENG-28", "issue": 87, "protocolId": protocol["id"], "protocolVersion": protocol["version"],
        "protocolDigest": protocol_digest(protocol), "stage": stage, "overrides": overrides or {},
        "generatorVersion": GENERATOR_VERSION, "dgpVersion": dgp.VERSION, "dgpDigest": data["digest"],
        "proofStatus": "unsupported", "assurance": "unsupported_complete_workload",
        "population": {"units": len(units), "scored": n, "excluded": len(excluded),
                       "excludedByReason": {k: sum(e["reason"] == k for e in excluded) for k in sorted({e["reason"] for e in excluded})},
                       "entities": len(by_entity)},
        "foldManifest": {"digest": manifest["manifestDigest"], "folds": len([f for f in manifest["folds"] if f["test"]]),
                         "note": "rolling_origin validates chronology, vintages and horizons; the generator refits per unit on "
                                 "that entity's history before the origin, so fold training lists are not used"},
        "metrics": metrics, "descriptive": descriptive,
        "secondaryComparison": compare,
        "representativeFailureCases": [{"id": r["id"], "regime": r["regime"], "crpsDifference": r["crpsDifference"],
                                        "actualMinor": r["actualMinor"], "model": {k: r["model"][k] for k in ("q05", "q50", "q95")},
                                        "baseline": {k: r["baseline"][k] for k in ("q05", "q50", "q95")}} for r in worst],
        "nonComputedOutputs": [r for r in rows if "crpsDifference" not in r][:20],
        "excludedUnits": excluded,
        "artifacts": {"generatorOutputsSha256": outputs_digest.hexdigest(),
                      "unitScoresSha256": sha256(canonical([{k: r[k] for k in r if k != "staticRunway"} for r in rows]))},
        "units": rows,
    }
    result["decision"] = decide(protocol, result)
    return result


def _rerun_mismatches(units, protocol, seed):
    mismatches = 0
    for u in units:
        for m in (MODEL, BASELINE):
            again = sha256(canonical(generate_cash_flow_scenarios(config(u, protocol, m, seed))))
            mismatches += again != u["_digest"][m]
    return mismatches


def protocol_digest(protocol):
    return sha256(canonical(protocol))


def decide(protocol, result):
    """Apply the registered status rule; every criterion outcome is reported."""
    outcomes = {}
    for c in protocol["criteria"]:
        metric = result["metrics"].get(c["metricId"])
        value = None if metric is None else metric["value"]
        if c["operator"] == "interval_below_zero":
            interval = None if metric is None else metric.get("interval")
            if interval is None:
                outcomes[c["id"]] = "missing"
            elif interval["upper"] < 0:
                outcomes[c["id"]] = "passed"
            elif interval["lower"] > 0:
                outcomes[c["id"]] = "failed"
            else:
                outcomes[c["id"]] = "inconclusive"
            continue
        if value is None:
            outcomes[c["id"]] = "missing"
        elif c["operator"] == "eq":
            outcomes[c["id"]] = "passed" if value == c["threshold"] else "failed"
        elif c["operator"] == "le":
            outcomes[c["id"]] = "passed" if value <= c["threshold"] else "failed"
        elif c["operator"] == "within":
            outcomes[c["id"]] = "passed" if c["threshold"][0] <= value <= c["threshold"][1] else "failed"
        else:
            raise ValueError(f"unknown operator {c['operator']}")
    values = set(outcomes.values())
    if "missing" in values or result["metrics"]["generator-output-missing-count"]["value"]:
        status = "incomplete"
    elif "failed" in values:
        status = "failed"
    elif "inconclusive" in values:
        status = "inconclusive"
    else:
        status = "passed"
    return {"status": status, "criteria": outcomes, "proofOverridesStatus": False}


PRIMARY_THRESHOLD = math.nextafter(0.0, -1.0)


def to_contract(protocol, result):
    """#73 ExperimentPlan criteria and ExperimentResult metrics for this protocol and result.

    The contract has gte/lte/eq only: a `within` band becomes a gte and an lte criterion. The
    primary rule (passed if the interval's upper end < 0, failed if its lower end > 0) becomes lte
    on the bootstrap interval with threshold PRIMARY_THRESHOLD, the largest float below 0. #73
    passes lte when upper <= threshold, which is exactly upper < 0, so a pass is never over-claimed.
    One boundary differs: a lower end of exactly 0.0 is inconclusive under the registered rule but
    failed under #73; `boundaryNote` says so.

    `states.computation` is the #73 plan-level rule applied to these criteria and metrics, so it is
    always a #73 Status. #73 has no `incomplete`; when the registered status differs (for example
    incomplete, which #73 reports as failed), `registeredStatus` keeps it and a limitation explains.
    """
    criteria, metrics = [], []
    for c in protocol["criteria"]:
        base = {"metricId": c["metricId"], "unit": c["unit"], "description": c["description"]}
        if c["operator"] == "within":
            criteria += [{**base, "id": f"{c['id']}-lower", "operator": "gte", "threshold": c["threshold"][0]},
                         {**base, "id": f"{c['id']}-upper", "operator": "lte", "threshold": c["threshold"][1]}]
        elif c["operator"] == "interval_below_zero":
            criteria.append({**base, "id": c["id"], "operator": "lte", "threshold": PRIMARY_THRESHOLD})
        else:
            criteria.append({**base, "id": c["id"], "operator": {"eq": "eq", "le": "lte"}[c["operator"]],
                             "threshold": c["threshold"]})
    for metric_id in sorted({c["metricId"] for c in protocol["criteria"]}):
        m = result["metrics"][metric_id]
        interval = m.get("interval")
        metrics.append({"id": metric_id, "value": m["value"], "unit": m["unit"],
                        "denominator": m["denominator"] if m["denominator"] else None,
                        "interval": None if interval is None else [interval["lower"], interval["upper"]]})
    computation = contract_status(criteria, metrics)
    registered = result["decision"]["status"]
    limitations = ["synthetic population only; no claim about real entities"]
    if registered != computation:
        limitations.append(f"registered status {registered!r} differs from the #73 rule's {computation!r}: "
                           + status_difference(protocol, result, registered, computation))
    return {"criteria": criteria, "metrics": metrics,
            "states": {"computation": computation, "proof": "not_run", "privacy": "not_run", "review": "unreviewed"},
            "registeredStatus": registered, "limitations": limitations,
            "boundaryNote": "primary: a bootstrap lower end of exactly 0.0 is inconclusive under the registered rule "
                            "and failed under #73 lte; an upper end of exactly 0.0 is inconclusive under both",
            "note": "proof stays not_run: no relation is implemented for the complete generator"}


def status_difference(protocol, result, registered, computation):
    """Why the registered and #73 statuses differ, by cause."""
    decision = result["decision"]["criteria"]
    if registered == "incomplete":
        missing = [k for k, v in decision.items() if v == "missing"]
        if missing:
            return f"#73 has no incomplete status; criteria without a metric value ({', '.join(missing)}) are inconclusive in #73"
        return "#73 has no incomplete status; missing generator outputs fail its completeness criterion"
    primary = next(c["id"] for c in protocol["criteria"] if c["operator"] == "interval_below_zero")
    if decision.get(primary) == "inconclusive" and computation == "failed":
        return "the primary interval's lower bound is exactly 0.0 (see boundaryNote)"
    return "the protocol and #73 rules disagree on this result"


def criterion_outcome(criterion, metric):
    """The #73 per-criterion rule (packages/schemas/src/domain/evidence.ts `evaluate`)."""
    if metric is None or metric["value"] is None or metric["unit"] != criterion["unit"]:
        return "inconclusive"
    low, high = metric["interval"] if metric["interval"] else (metric["value"], metric["value"])
    t = criterion["threshold"]
    if criterion["operator"] == "gte":
        return "passed" if low >= t else "failed" if high < t else "inconclusive"
    if criterion["operator"] == "lte":
        return "passed" if high <= t else "failed" if low > t else "inconclusive"
    return "passed" if low == high == t else "failed" if t < low or t > high else "inconclusive"


def contract_status(criteria, metrics):
    """The #73 plan-level rule: any failed -> failed, else any inconclusive -> inconclusive, else passed."""
    by_id = {m["id"]: m for m in metrics}
    outcomes = {criterion_outcome(c, by_id.get(c["metricId"])) for c in criteria}
    return "failed" if "failed" in outcomes else "inconclusive" if "inconclusive" in outcomes else "passed"


def git(*args):
    """Git output, or "" when git cannot answer (for example a protocol outside the repository)."""
    done = subprocess.run(["git", *args], cwd=HERE, capture_output=True, text=True)
    return done.stdout.strip() if done.returncode == 0 else ""


def next_attempt(folder, stage):
    """One more than the highest numbered `<stage>-attempt-N.json` result; derived files do not count."""
    pattern = re.compile(rf"{stage}-attempt-(\d+)\.json")
    numbers = [int(m.group(1)) for f in folder.iterdir() if (m := pattern.fullmatch(f.name))]
    return max(numbers, default=0) + 1


def main(argv=None):
    parser = argparse.ArgumentParser()
    parser.add_argument("--stage", choices=("development", "final"), required=True)
    args = parser.parse_args(argv)
    protocol = json.loads(PROTOCOL.read_text())
    dirty = git("status", "--porcelain", "--", ".", "../services/quant-engine")
    registered = git("log", "-1", "--format=%H", "--", str(PROTOCOL))
    if args.stage == "final":
        if protocol.get("registration") != "registered":
            raise SystemExit("final holdout needs a registered protocol")
        if not registered:
            raise SystemExit("final holdout needs a committed protocol")
        if dirty:
            raise SystemExit("final holdout needs a clean tree")
        if protocol["engine"]["version"] != GENERATOR_VERSION:
            raise SystemExit(f"final holdout: protocol binds {protocol['engine']['version']}, code is {GENERATOR_VERSION}")
    RESULTS.mkdir(parents=True, exist_ok=True)
    attempt = next_attempt(RESULTS, args.stage)
    path = RESULTS / f"{args.stage}-attempt-{attempt}.json"
    result = run(protocol, args.stage)
    result.update({"attempt": attempt, "sourceRevision": git("rev-parse", "HEAD"), "treeDirty": bool(dirty),
                   "protocolCommit": registered or None,
                   "sourceTreeSha256": sha256(git("ls-tree", "-r", "HEAD", "--", ".", "../services/quant-engine/gefi_quant")),
                   "environment": {"python": sys.version, "platform": platform.platform()}})
    with path.open("x") as handle:
        handle.write(json.dumps(result, indent=1, sort_keys=True, allow_nan=False) + "\n")
    summary = {"path": str(path.relative_to(HERE.parent)), "status": result["decision"]["status"],
               "criteria": result["decision"]["criteria"], "population": result["population"],
               "primary": result["metrics"]["scaled-crps-difference"]}
    print(json.dumps(summary, indent=1))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
