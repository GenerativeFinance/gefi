"""GF-M09 (#122): registered vendor incident-replay experiment.

Runs `protocols/gfm09-vendor-incident-replay-v1.json` on the explicit synthetic process in
`synthetic_vendor_risk_dgp.py`:

* `development`: development seed. Exercises the pipeline; nothing is tuned on it.
* `final`: final seed, from a clean committed tree whose producer and generator versions equal the
  registered ones. Attempts are appended and never overwritten.

The producer modules (`vendor_risk`, `vendor_identity_eval`) are used unchanged. This runner adds the
vendor split, the training-only weight selection, the matched-workload comparison against the
producer's incident-history baseline, a vendor-cluster bootstrap, the invariant checks and the #73
contract. Results describe the synthetic population only.

Usage (from platform/):
  PYTHONPATH=evaluation:services/quant-engine python3 evaluation/gfm09_vendor_replay_experiment.py --stage development
  PYTHONPATH=evaluation:services/quant-engine python3 evaluation/gfm09_vendor_replay_experiment.py --stage final
"""
from __future__ import annotations

import argparse
import hashlib
import json
import math
import platform
import random
import resource
import sys
import time
from datetime import date, timedelta
from fractions import Fraction as F
from pathlib import Path

import synthetic_vendor_risk_dgp as dgp
from cashflow_generator_experiment import canonical, contract_status, criterion_outcome, git, next_attempt, sha256

from gefi_quant import vendor_identity_eval as vie, vendor_risk as vr

HERE = Path(__file__).resolve().parent
PROTOCOL = HERE / "protocols" / "gfm09-vendor-incident-replay-v1.json"
RESULTS = HERE / "results" / "gfm09-vendor-incident-replay"
VERSIONS = {"gefi_quant.vendor_risk": vr.VERSION, "gefi_quant.vendor_identity_eval": vie.VERSION}
COMPONENT_EVIDENCE = ("financial", "cyber")


def frac(r):
    return None if r is None else F(int(r["numerator"]), int(r["denominator"]))


def monthly(first, last):
    d, out = date.fromisoformat(first), []
    end = date.fromisoformat(last)
    while d <= end:
        out.append(d)
        d = date(d.year + (d.month == 12), d.month % 12 + 1, 1)
    return out


def is_holdout(vendor_id):
    return int(hashlib.sha256(vendor_id.encode()).hexdigest()[:8], 16) % 10 < 4


def partition(pop, holdout, cutoff=None):
    """Records of one vendor partition; with `cutoff`, records dated after it are removed."""
    ids = {v["id"] for v in pop["vendors"] if is_holdout(v["id"]) == holdout}
    keep_ev = lambda e: e["vendorId"] in ids and (cutoff is None or e["observedOn"] <= cutoff)  # noqa: E731
    keep_in = lambda x: x["vendorId"] in ids and (cutoff is None or x["reportedOn"] <= cutoff)  # noqa: E731
    # the producer takes spend as an integer string; the generator emits an int
    return {"vendors": [{**v, "annualSpendMinor": str(v["annualSpendMinor"])} for v in pop["vendors"] if v["id"] in ids],
            "evidence": [e for e in pop["evidence"] if keep_ev(e)],
            "incidents": [x for x in pop["incidents"] if keep_in(x)]}


def rule_set(protocol, entry):
    r = protocol["fixedRules"]
    return {"version": f"{r['version']}-{entry['id']}", "weights": dict(entry["weights"]),
            "evidenceMaxAgeDays": dict(r["evidenceMaxAgeDays"]), "incidentLookbackDays": r["incidentLookbackDays"],
            "incidentPoints": dict(r["incidentPoints"]), "reviewThreshold": r["reviewThreshold"],
            "materialChangeDelta": r["materialChangeDelta"]}


def base_config(protocol, part, rules):
    return {"currency": protocol["dgp"]["currency"], "minorDigits": protocol["dgp"]["minorDigits"], "ruleSet": rules,
            "vendors": part["vendors"], "evidence": part["evidence"], "incidents": part["incidents"]}


def assess(protocol, part, rules, t):
    return vr.assess_vendors({**base_config(protocol, part, rules), "asOf": t.isoformat(), "priorAssessments": [],
                              "requestedAssurance": "none"})


def baseline_alerts(part, approved, t, lookback):
    window = t - timedelta(days=lookback)
    return sorted({x["vendorId"] for x in part["incidents"] if x["vendorId"] in approved
                   and date.fromisoformat(x["reportedOn"]) <= t and window < date.fromisoformat(x["occurredOn"]) <= t})


def material_incidents(part, approved, points, horizon):
    lo, hi = points[0], points[-1] + timedelta(days=horizon)
    return sorted((x for x in part["incidents"] if x["severity"] == "material" and x["vendorId"] in approved
                   and lo < date.fromisoformat(x["occurredOn"]) <= hi),
                  key=lambda x: (x["occurredOn"], x["id"]))


def upcoming(material, v, t, horizon):
    return any(x["vendorId"] == v and t < date.fromisoformat(x["occurredOn"]) <= t + timedelta(days=horizon) for x in material)


def matched_alerts(scores, k, material, t, horizon):
    """Top-k vendors by composite (a null composite ranks below every number); ties at the cut are taken
    pessimistically for the composite: vendors without a material incident in (t, t + horizon] first."""
    if k <= 0:
        return [], False
    rank = {v: (-1 if s is None else s) for v, s in scores.items()}  # composites lie in [0, 1]
    order = sorted(rank, key=lambda v: (-rank[v], v))
    if k >= len(order):
        return sorted(order), False
    cut = rank[order[k - 1]]
    above = [v for v in order if rank[v] > cut]
    tied = sorted((v for v in order if rank[v] == cut), key=lambda v: (upcoming(material, v, t, horizon), v))
    return sorted(above + tied[:k - len(above)]), len(tied) > k - len(above)


def detect(alerts, material, points, horizon):
    """incident id -> detected, plus alert precision counts; `alerts` maps checkpoint -> vendor list."""
    alerted = {(v, t) for t, vs in alerts.items() for v in vs}
    detected = {}
    for x in material:
        occ = date.fromisoformat(x["occurredOn"])
        detected[x["id"]] = any((x["vendorId"], t) in alerted for t in points if occ - timedelta(days=horizon) <= t < occ)
    tp = sum(upcoming(material, v, t, horizon) for v, t in alerted)
    return detected, len(alerted), tp


def replay_matched(protocol, part, rules, points, horizon):
    approved = {v["id"] for v in part["vendors"] if v["approvalStatus"] == "approved"}
    material = material_incidents(part, approved, points, horizon)
    lookback = protocol["fixedRules"]["incidentLookbackDays"]
    base, comp, assessments, ties = {}, {}, {}, 0
    for t in points:
        res = assess(protocol, part, rules, t)
        assessments[t] = res
        scores = {r["vendorId"]: frac(r["compositeScore"]) for r in res["vendors"]}
        base[t] = baseline_alerts(part, approved, t, lookback)
        comp[t], tied = matched_alerts(scores, len(base[t]), material, t, horizon)
        ties += tied
    d_base, n_base, tp_base = detect(base, material, points, horizon)
    d_comp, n_comp, tp_comp = detect(comp, material, points, horizon)
    return {"material": material, "baseline": base, "composite": comp, "assessments": assessments,
            "detected": {"baseline": d_base, "composite": d_comp},
            "alerts": {"baseline": n_base, "composite": n_comp}, "truePositiveAlerts": {"baseline": tp_base, "composite": tp_comp},
            "checkpointsWithTieAtCut": ties}


def summary(rep):
    n = len(rep["material"])
    out = {"evaluatedMaterialIncidents": n, "checkpointsWithTieAtCut": rep["checkpointsWithTieAtCut"]}
    for p in ("composite", "baseline"):
        det = sum(rep["detected"][p].values())
        out[p] = {"detected": det, "missed": n - det, "detectionRate": det / n if n else None,
                  "alerts": rep["alerts"][p], "truePositiveAlerts": rep["truePositiveAlerts"][p],
                  "alertPrecision": rep["truePositiveAlerts"][p] / rep["alerts"][p] if rep["alerts"][p] else None}
    det_diff = out["composite"]["detected"] - out["baseline"]["detected"]
    out["detectedDifference"] = det_diff
    out["detectionRateDifference"] = det_diff / n if n else None
    return out


def bootstrap(rep, spec):
    by_vendor = {}
    for x in rep["material"]:
        by_vendor.setdefault(x["vendorId"], []).append(
            rep["detected"]["composite"][x["id"]] - rep["detected"]["baseline"][x["id"]])
    keys = sorted(by_vendor)
    if len(keys) < spec["minimumClusters"]:
        return None, len(keys)
    rng = random.Random(spec["seed"])
    diffs = []
    for _ in range(spec["replications"]):
        rows = [d for k in rng.choices(keys, k=len(keys)) for d in by_vendor[k]]
        diffs.append(sum(rows) / len(rows))
    diffs.sort()
    n, alpha = len(diffs), (1 - F(str(spec["level"]))) / 2
    return {"lower": diffs[max(0, math.ceil(alpha * n) - 1)], "upper": diffs[min(n - 1, math.ceil((1 - alpha) * n) - 1)]}, len(keys)


def invariant_counts(assessments):
    expired, decomposition = 0, 0
    for res in assessments.values():
        for r in res["vendors"]:
            for k in COMPONENT_EVIDENCE:
                f = r["evidenceFreshness"][k]
                if f["status"] == "current" and f["ageDays"] > f["maxAgeDays"]:
                    expired += 1
            for k, c in r["components"].items():
                if c["status"] != "current" and (c["score"] is not None or c["contribution"] is not None):
                    expired += 1
            comp = frac(r["compositeScore"])
            if comp is None:
                continue
            total = sum((frac(c["contribution"]) for c in r["components"].values() if c["contribution"] is not None), F(0))
            if total != comp or not frac(r["compositeBounds"]["lower"]) <= comp <= frac(r["compositeBounds"]["upper"]):
                decomposition += 1
    return expired, decomposition


def point_in_time_mismatches(protocol, part, rules, assessments):
    mismatches = 0
    for t, res in assessments.items():
        cut = {"vendors": part["vendors"],
               "evidence": [e for e in part["evidence"] if date.fromisoformat(e["observedOn"]) <= t],
               "incidents": [x for x in part["incidents"] if date.fromisoformat(x["reportedOn"]) <= t]}
        again = {r["vendorId"]: r["compositeScore"] for r in assess(protocol, cut, rules, t)["vendors"]}
        mismatches += sum(again[r["vendorId"]] != r["compositeScore"] for r in res["vendors"])
    return mismatches


def reproduction_mismatches(protocol, part, rules, points, horizon, rep):
    replay = vr.replay_incidents({**base_config(protocol, part, rules), "checkpoints": [t.isoformat() for t in points],
                                  "horizonDays": horizon, "requestedAssurance": "none"})
    items = []
    for row, t in zip(replay["perCheckpoint"], points):
        if sorted(row["alerts"]["incident_history_baseline"]) != rep["baseline"][t]:
            items.append(f"baselineAlerts[{t}]")
    for name in ("model", "incident_history_baseline"):
        alerts = {t: row["alerts"][name] for row, t in zip(replay["perCheckpoint"], points)}
        detected, n, tp = detect(alerts, rep["material"], points, horizon)
        pol = replay["policies"][name]
        if pol["truePositiveAlerts"] != tp or pol["alerts"] != n:
            items.append(f"{name}.alerts")
        if sorted(pol["missedIncidentIds"]) != sorted(i for i, d in detected.items() if not d):
            items.append(f"{name}.missedIncidentIds")
        if pol["materialIncidents"] != len(rep["material"]):
            items.append(f"{name}.materialIncidents")
    return items, replay


def isolation_failures(protocol, part, rules, points, horizon):
    base = base_config(protocol, part, rules)
    replay = {**base, "checkpoints": [t.isoformat() for t in points], "horizonDays": horizon}
    calls = (("assess_vendors", vr.assess_vendors, {**base, "asOf": points[0].isoformat(), "priorAssessments": []}),
             ("replay_incidents", vr.replay_incidents, replay),
             ("evaluate_identity_merges", vie.evaluate_identity_merges, {"vendors": part["vendors"], "labelledPairs": []}),
             ("replay_alias_incidents", vie.replay_alias_incidents, {**replay, "labelledPairs": []}))
    checks = []
    for name, fn, cfg in calls:
        out = fn({**cfg, "requestedAssurance": "proof_required"})
        checks.append({"check": f"proof_required:{name}",
                       "behaved": out.get("computationStatus") == "blocked" and out.get("code") == "UNSUPPORTED_CAPABILITY"})
    return sum(not c["behaved"] for c in checks), checks


def by_category(rep, part):
    cat = {v["id"]: v["category"] for v in part["vendors"]}
    out = {}
    for x in rep["material"]:
        row = out.setdefault(cat[x["vendorId"]], {"materialIncidents": 0, "compositeDetected": 0, "baselineDetected": 0})
        row["materialIncidents"] += 1
        row["compositeDetected"] += rep["detected"]["composite"][x["id"]]
        row["baselineDetected"] += rep["detected"]["baseline"][x["id"]]
    return dict(sorted(out.items()))


def run(protocol, stage):
    started, cpu0 = time.perf_counter(), time.process_time()
    seed = protocol["dgp"]["seeds"][stage]
    pop = dgp.population(seed)
    parts = protocol["partitions"]
    horizon = parts["horizonDays"]
    train_points = monthly(parts["training"]["checkpoints"]["first"], parts["training"]["checkpoints"]["last"])
    hold_points = monthly(parts["holdout"]["checkpoints"]["first"], parts["holdout"]["checkpoints"]["last"])
    training = partition(pop, False, parts["training"]["informationCutoff"][:10])
    holdout = partition(pop, True)

    grid = []
    for entry in protocol["ruleGrid"]:
        s = summary(replay_matched(protocol, training, rule_set(protocol, entry), train_points, horizon))
        grid.append({"id": entry["id"], **s})
    best = max(range(len(grid)), key=lambda i: (grid[i]["detectedDifference"], -i))
    chosen = protocol["ruleGrid"][best]
    rules = rule_set(protocol, chosen)

    rep = replay_matched(protocol, holdout, rules, hold_points, horizon)
    s = summary(rep)
    interval, clusters = bootstrap(rep, protocol["bootstrap"])
    expired, decomposition = invariant_counts(rep["assessments"])
    pit = point_in_time_mismatches(protocol, holdout, rules, rep["assessments"])
    repro, replay = reproduction_mismatches(protocol, holdout, rules, hold_points, horizon, rep)
    iso_n, iso_checks = isolation_failures(protocol, holdout, rules, hold_points, horizon)

    def producer_policy(p):
        q = replay["policies"][p]
        return {"alerts": q["alerts"], "truePositiveAlerts": q["truePositiveAlerts"],
                "alertPrecision": None if q["alertPrecision"] is None else float(frac(q["alertPrecision"])),
                "materialIncidents": q["materialIncidents"], "missedMaterialIncidents": q["missedMaterialIncidents"],
                "meanLeadDays": None if q["meanLeadDays"] is None else float(frac(q["meanLeadDays"])),
                "meanReactiveDetectionDelayDays": None if q["meanReactiveDetectionDelayDays"] is None
                else float(frac(q["meanReactiveDetectionDelayDays"])),
                "alertsPerCheckpoint": q["reviewerWorkload"]["alertsPerCheckpoint"]}

    n_checks = len(hold_points) + 6
    metrics = {
        "detection-rate-difference": {"value": s["detectionRateDifference"], "unit": "share-of-material-incidents",
                                      "denominator": s["evaluatedMaterialIncidents"], "interval": interval},
        "expired-evidence-as-current-count": {"value": expired, "unit": "components", "denominator": None, "interval": None},
        "decomposition-mismatch-count": {"value": decomposition, "unit": "assessments", "denominator": None, "interval": None},
        "point-in-time-mismatch-count": {"value": pit, "unit": "assessments", "denominator": None, "interval": None},
        "replay-reproduction-mismatch-count": {"value": len(repro), "unit": "items", "denominator": n_checks, "interval": None},
        "isolation-failure-count": {"value": iso_n, "unit": "checks", "denominator": len(iso_checks), "interval": None},
    }
    approved = [v for v in holdout["vendors"] if v["approvalStatus"] == "approved"]
    result = {
        "experimentId": "GF-M09", "protocolId": protocol["id"], "protocolVersion": protocol["version"],
        "protocolSha256": sha256(canonical(protocol)), "stage": stage, "seed": seed,
        "producerVersions": dict(VERSIONS), "generatorVersion": dgp.VERSION,
        "generatorParamsSha256": sha256(canonical({"PARAMS": dgp.PARAMS, "CATEGORIES": dgp.CATEGORIES,
                                                   "START": dgp.START.isoformat(), "MONTHS": dgp.MONTHS})),
        "producerSha256": {m: sha256((HERE.parent / "services" / "quant-engine" / (m.replace(".", "/") + ".py")).read_text())
                           for m in VERSIONS},
        "datasetSha256": sha256(canonical({k: pop[k] for k in ("vendors", "evidence", "incidents")})),
        "population": {name: {"vendors": len(p["vendors"]),
                              "approvedVendors": sum(v["approvalStatus"] == "approved" for v in p["vendors"]),
                              "evidence": len(p["evidence"]), "incidents": len(p["incidents"]),
                              "materialIncidents": sum(x["severity"] == "material" for x in p["incidents"])}
                       for name, p in (("training", training), ("holdout", holdout))},
        "selection": {"grid": grid, "chosen": chosen["id"], "rule": protocol["selection"]["rule"]},
        "holdout": {**s, "approvedVendors": len(approved), "checkpoints": [t.isoformat() for t in hold_points],
                    "alertsPerCheckpoint": [len(rep["baseline"][t]) for t in hold_points],
                    "byCategory": by_category(rep, holdout), "vendorClusters": clusters},
        "producerThresholdReplay": {"model": producer_policy("model"), "baseline": producer_policy("incident_history_baseline"),
                                    "sourceCoverageByCategory": {g: {k: (float(frac(v)) if isinstance(v, dict) else v)
                                                                     for k, v in row.items()}
                                                                 for g, row in replay["sourceCoverageByCategory"].items()},
                                    "note": "the producer's own policy alerts at reviewThreshold; workload differs from the baseline"},
        "checks": {"reproductionMismatches": repro, "isolation": iso_checks},
        "bootstrap": {**protocol["bootstrap"], "clusters": clusters},
        "metrics": metrics,
    }
    result["compute"] = {"wallSeconds": time.perf_counter() - started, "cpuSeconds": time.process_time() - cpu0,
                         "maxRssBytes": resource.getrusage(resource.RUSAGE_SELF).ru_maxrss * 1024,
                         "bounds": protocol["computeBounds"]}
    result["contract"] = to_contract(protocol, result)
    return result


def to_contract(protocol, result):
    """#73 criteria and metrics; the protocol's criteria are already #73 gte/eq, so no translation."""
    criteria = [{k: c[k] for k in ("id", "metricId", "unit", "operator", "threshold", "description")}
                for c in protocol["criteria"]]
    metrics = []
    for metric_id in sorted({c["metricId"] for c in criteria}):
        m = result["metrics"][metric_id]
        iv = m.get("interval")
        metrics.append({"id": metric_id, "value": m["value"], "unit": m["unit"], "denominator": m["denominator"],
                        "interval": None if iv is None else [iv["lower"], iv["upper"]]})
    by_id = {m["id"]: m for m in metrics}
    limitations = list(protocol["limitations"])
    bounds = protocol["computeBounds"]
    if result["compute"]["wallSeconds"] > bounds["wallSeconds"] or result["compute"]["maxRssBytes"] > bounds["memoryBytes"]:
        limitations.append("the run exceeded a declared compute bound")
    return {"criteria": criteria, "metrics": metrics,
            "criterionOutcomes": {c["id"]: criterion_outcome(c, by_id.get(c["metricId"])) for c in criteria},
            "states": {"computation": contract_status(criteria, metrics), "proof": "not_run", "privacy": "not_run",
                       "review": "unreviewed"},
            "limitations": limitations,
            "note": "proof stays not_run: complete-workload proof is unsupported (proof_required returns blocked / "
                    "UNSUPPORTED_CAPABILITY, criterion isolation-failure-count)"}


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
        if protocol["engine"]["modules"] != VERSIONS:
            raise SystemExit(f"final holdout: protocol binds {protocol['engine']['modules']}, code is {VERSIONS}")
        if protocol["dgp"]["version"] != dgp.VERSION:
            raise SystemExit(f"final holdout: protocol binds {protocol['dgp']['version']}, generator is {dgp.VERSION}")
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
    print(json.dumps({"path": str(path.relative_to(HERE.parent)), "status": result["contract"]["states"]["computation"],
                      "criteria": result["contract"]["criterionOutcomes"], "chosen": result["selection"]["chosen"],
                      "primary": result["metrics"]["detection-rate-difference"], "holdout": result["holdout"],
                      "producerThresholdReplay": result["producerThresholdReplay"]["model"],
                      "compute": result["compute"]}, indent=1))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
