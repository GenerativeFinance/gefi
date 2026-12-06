"""GF-M10 (#123): registered fraud-graph ranking experiment.

Runs `protocols/gfm10-fraud-graph-v1.json` on the explicit synthetic process in
`synthetic_fraud_graph_dgp.py`:

* `development`: both populations from the development seed. Exercises the pipeline; nothing is
  tuned on it.
* `final`: both populations from the final seed, from a clean committed tree whose producer and
  generator versions equal the registered ones. Attempts are appended and never overwritten.

The producer modules (`fraud_graph`, `fraud_graph_eval`, `fraud_graph_latency`) are used unchanged.
This runner adds the training-only rule selection, the payment-amount baseline, an identity-cluster
bootstrap of the average-precision difference, the leakage and reproduction checks, and the #73
contract. Results describe the synthetic population only.

Usage (from platform/):
  PYTHONPATH=evaluation:services/quant-engine python3 evaluation/gfm10_fraud_graph_experiment.py --stage development
  PYTHONPATH=evaluation:services/quant-engine python3 evaluation/gfm10_fraud_graph_experiment.py --stage final
"""
from __future__ import annotations

import argparse
import copy
import hashlib
import json
import math
import platform
import random
import resource
import sys
import time
from fractions import Fraction as F
from pathlib import Path

import synthetic_fraud_graph_dgp as dgp
from cashflow_generator_experiment import canonical, contract_status, criterion_outcome, git, next_attempt, sha256

from gefi_quant import fraud_graph as fg, fraud_graph_eval as fge, fraud_graph_latency as fgl
from gefi_quant.reference_common import NumericalError

HERE = Path(__file__).resolve().parent
PROTOCOL = HERE / "protocols" / "gfm10-fraud-graph-v1.json"
RESULTS = HERE / "results" / "gfm10-fraud-graph"
VERSIONS = {"gefi_quant.fraud_graph": fg.VERSION, "gefi_quant.fraud_graph_eval": fge.VERSION,
            "gefi_quant.fraud_graph_latency": fgl.VERSION}


def ratio_value(r):
    return None if r is None else F(int(r["numerator"]), int(r["denominator"]))


def as_float(x):
    return None if x is None else float(x)


def populations(protocol, stage):
    seed = protocol["dgp"]["seeds"][stage]
    tl = protocol["timeline"]
    out = {}
    for part in ("training", "holdout"):
        spec = tl[part]
        pop = dgp.population(spec["prefix"], dgp.utc(spec["activeStart"]), seed)
        if pop["activeEnd"] != spec["activeEnd"]:
            raise ValueError(f"{part}: generator active end {pop['activeEnd']} differs from the protocol")
        out[part] = pop
    return seed, out


def eval_config(protocol, edges, labels, split, end, rule, *, budgets=None, settings=None):
    s = {**protocol["engine"]["primarySettings"], **(settings or {})}
    return {"tenantId": protocol["dgp"]["tenantId"], "splitAt": split, "evaluationEnd": end,
            "currency": protocol["dgp"]["currency"], "minorDigits": protocol["dgp"]["minorDigits"],
            "edges": edges, "labels": labels,
            "ruleBaseline": {"weights": dict(rule["weights"]), "thresholds": dict(rule["thresholds"])},
            "alertBudgets": list(budgets or protocol["metrics"]["alertBudgets"]),
            "minLinkConfidence": s["minLinkConfidence"], "replayPolicy": s["replayPolicy"],
            "deviceAccountCap": s["deviceAccountCap"], "evidenceHops": s["evidenceHops"],
            "evidenceTopN": s["evidenceTopN"], "requestedAssurance": "none"}


def ap_bounds(items, exact=True):
    """(value-in-order, tie-lower, tie-upper) average precision of rank-ordered (score, isFraud) items.

    `items` must already be in the method's rank order; only labelled items are passed. Ties are equal
    scores. Returns None when there is no fraud.
    """
    n_fraud = sum(1 for _, y in items if y)
    if not n_fraud:
        return None
    zero = F(0) if exact else 0.0

    def ap(seq):
        hits, total = 0, zero
        for k, y in enumerate(seq, 1):
            if y:
                hits += 1
                total += F(hits, k) if exact else hits / k
        return total / n_fraud

    in_order = ap([y for _, y in items])
    groups, i = [], 0
    while i < len(items):
        j = i
        while j < len(items) and items[j][0] == items[i][0]:
            j += 1
        groups.append((j - i, sum(1 for _, y in items[i:j] if y)))
        i = j
    lower = ap([y for size, f in groups for y in [False] * (size - f) + [True] * f])
    upper = ap([y for size, f in groups for y in [True] * f + [False] * (size - f)])
    return in_order, lower, upper


def curve(ranked, budgets):
    """Budget curve from rank-ordered rows {label, amountMinor, payerHistory, typology}."""
    fraud = [x for x in ranked if x["label"] == "fraud"]
    fraud_value = sum(int(x["amountMinor"]) for x in fraud)
    typologies = sorted({x["typology"] for x in fraud})
    out = []
    for b in budgets:
        top = ranked[:b]
        tp = sum(x["label"] == "fraud" for x in top)
        fp = sum(x["label"] == "legit" for x in top)
        row = {"budget": b, "effectiveAlerts": len(top), "truePositives": tp, "falsePositiveReviewVolume": fp,
               "alertedUnlabelled": len(top) - tp - fp,
               "precision": as_float(F(tp, tp + fp)) if tp + fp else None,
               "recall": as_float(F(tp, len(fraud))) if fraud else None,
               "fraudValueCapture": as_float(F(sum(int(x["amountMinor"]) for x in top if x["label"] == "fraud"),
                                               fraud_value)) if fraud_value else None,
               "recallByPayerHistory": {}, "recallByTypology": {}}
        for h in ("new", "established"):
            hf = sum(x["label"] == "fraud" and x["payerHistory"] == h for x in ranked)
            htp = sum(x["label"] == "fraud" and x["payerHistory"] == h for x in top)
            row["recallByPayerHistory"][h] = {"fraud": hf, "truePositives": htp, "recall": htp / hf if hf else None}
        for t in typologies:
            tf = sum(x["label"] == "fraud" and x["typology"] == t for x in ranked)
            ttp = sum(x["label"] == "fraud" and x["typology"] == t for x in top)
            row["recallByTypology"][t] = {"fraud": tf, "truePositives": ttp, "recall": ttp / tf}
        out.append(row)
    return out


def identity_clusters(edges, end):
    """Union-find over uses_device and account_link edges before `end`: entity -> cluster root."""
    parent = {}

    def find(x):
        parent.setdefault(x, x)
        while parent[x] != x:
            parent[x] = parent[parent[x]]
            x = parent[x]
        return x

    for e in edges:
        if e["kind"] in ("uses_device", "account_link") and e["at"] < end:
            a, b = find(e["from"]), find(e["to"])
            if a != b:
                parent[max(a, b)] = min(a, b)
    return find


def bootstrap(graph_rows, amount_rows, cluster_of, spec):
    """Percentile interval of AP(graph, tie-lower) - AP(amount, tie-upper) over resampled clusters."""
    by_cluster = {}
    for i, x in enumerate(graph_rows):
        by_cluster.setdefault(cluster_of(x["payer"]), []).append(x["transactionId"])
    keys = sorted(by_cluster)
    if len(keys) < spec["minimumClusters"]:
        return None, len(keys), []
    g_pos = {x["transactionId"]: i for i, x in enumerate(graph_rows)}
    a_pos = {x["transactionId"]: i for i, x in enumerate(amount_rows)}
    g_key = {x["transactionId"]: (-x["ruleScore"], x["label"] == "fraud") for x in graph_rows}
    a_key = {x["transactionId"]: (-int(x["amountMinor"]), x["label"] != "fraud") for x in amount_rows}
    fraud = {x["transactionId"] for x in graph_rows if x["label"] == "fraud"}
    rng = random.Random(spec["seed"])
    diffs = []
    for _ in range(spec["replications"]):
        sample = [t for k in rng.choices(keys, k=len(keys)) for t in by_cluster[k]]
        if not any(t in fraud for t in sample):
            continue
        g = sorted(sample, key=lambda t: (g_key[t], g_pos[t]))
        a = sorted(sample, key=lambda t: (a_key[t], a_pos[t]))
        g_ap = _ap_float([t in fraud for t in g])
        a_ap = _ap_float([t in fraud for t in a])
        diffs.append(g_ap - a_ap)
    diffs.sort()
    n = len(diffs)
    alpha = (1 - F(str(spec["level"]))) / 2
    lo = diffs[max(0, math.ceil(alpha * n) - 1)]
    hi = diffs[min(n - 1, math.ceil((1 - alpha) * n) - 1)]
    return {"lower": lo, "upper": hi}, len(keys), diffs


def _ap_float(ys):
    hits, total = 0, 0.0
    for k, y in enumerate(ys, 1):
        if y:
            hits += 1
            total += hits / k
    return total / hits if hits else 0.0


def leakage_mismatches(protocol, all_edges, labels, rule, ranking, at_of):
    size = protocol["leakageSample"]["size"]
    sample = sorted(ranking, key=lambda x: hashlib.sha256(x["transactionId"].encode()).hexdigest())[:size]
    plain = [{k: v for k, v in e.items() if k != "confidence"} for e in all_edges]
    mismatches, rows = 0, []
    for x in sample:
        res = fg.build_graph_features({"tenantId": protocol["dgp"]["tenantId"], "decisionCutoff": at_of[x["transactionId"]],
                                       "currency": protocol["dgp"]["currency"], "minorDigits": protocol["dgp"]["minorDigits"],
                                       "edges": plain, "labels": labels,
                                       "ruleBaseline": {"weights": dict(rule["weights"]), "thresholds": dict(rule["thresholds"])},
                                       "requestedAssurance": "none"})
        row = next((r for r in res["entities"] if r["entity"] == x["payer"]), None)
        score = 0 if row is None else row["ruleScore"]
        if score != x["ruleScore"]:
            mismatches += 1
            rows.append({"transactionId": x["transactionId"], "rankScore": x["ruleScore"], "rescored": score})
    return mismatches, len(sample), rows


def isolation_failures(protocol, base_config, all_edges, training_entities, holdout_entities, end):
    checks = []
    proof = {**base_config, "requestedAssurance": "proof_required"}
    split_cfg = {k: v for k, v in proof.items() if k not in ("alertBudgets", "minLinkConfidence", "replayPolicy",
                                                              "deviceAccountCap", "evidenceHops", "evidenceTopN")}
    split_cfg["alertBudget"] = base_config["alertBudgets"][-1]
    split_cfg["edges"] = [{k: v for k, v in e.items() if k != "confidence"} for e in all_edges]
    feat_cfg = {k: v for k, v in split_cfg.items() if k not in ("splitAt", "evaluationEnd", "alertBudget")}
    feat_cfg["decisionCutoff"] = end
    lat = protocol["latency"]
    lat_cfg = {"tenantId": protocol["dgp"]["tenantId"], "currency": protocol["dgp"]["currency"],
               "minorDigits": protocol["dgp"]["minorDigits"], "ruleBaseline": base_config["ruleBaseline"],
               "alertBudget": lat["alertBudget"], "graphSizes": lat["graphSizes"], "repetitions": lat["repetitions"],
               "warmup": lat["warmup"], "requestedAssurance": "proof_required"}
    hold_cfg = {"tenantId": protocol["dgp"]["tenantId"], "admissionCutoff": end, "edges": split_cfg["edges"],
                "trainingEntities": training_entities, "holdoutEntities": holdout_entities,
                "requestedAssurance": "proof_required"}
    for name, fn, cfg in (("build_graph_features", fg.build_graph_features, feat_cfg),
                          ("evaluate_time_split", fg.evaluate_time_split, split_cfg),
                          ("evaluate_alert_curves", fge.evaluate_alert_curves, proof),
                          ("measure_scoring_latency", fgl.measure_scoring_latency, lat_cfg),
                          ("check_disconnected_holdout", fgl.check_disconnected_holdout, hold_cfg)):
        out = fn(cfg)
        ok = out.get("computationStatus") == "blocked" and out.get("code") == "UNSUPPORTED_CAPABILITY"
        checks.append({"check": f"proof_required:{name}", "behaved": ok})
    foreign_edge = copy.deepcopy(base_config)
    e0 = dict(foreign_edge["edges"][-1])
    e0.update({"id": "foreign-e000001", "tenantId": "other-tenant"})
    foreign_edge["edges"].append(e0)
    foreign_label = copy.deepcopy(base_config)
    l0 = dict(foreign_label["labels"][-1])
    l0["tenantId"] = "other-tenant"
    foreign_label["labels"][-1] = l0
    for name, cfg in (("foreign_edge", foreign_edge), ("foreign_label", foreign_label)):
        try:
            fge.evaluate_alert_curves(cfg)
            ok = False
        except NumericalError as err:
            ok = err.code == "CROSS_TENANT_ACCESS"
        checks.append({"check": f"cross_tenant:{name}", "behaved": ok})
    return sum(not c["behaved"] for c in checks), checks


def run(protocol, stage):
    started, cpu0 = time.perf_counter(), time.process_time()
    seed, pops = populations(protocol, stage)
    tl, tr, ho = protocol["timeline"], pops["training"], pops["holdout"]
    budgets = protocol["metrics"]["alertBudgets"]
    truth = {**tr["truth"]["paymentTypology"], **ho["truth"]["paymentTypology"]}

    selection = []
    for rule in protocol["ruleGrid"]:
        r = fge.evaluate_alert_curves(eval_config(protocol, tr["edges"], tr["labels"], tl["training"]["activeStart"],
                                                  tl["training"]["labelsBefore"], rule))
        apx = r["averagePrecision"]
        selection.append({"id": rule["id"], "tieLowerBound": as_float(ratio_value(apx["tieLowerBound"])),
                          "value": as_float(ratio_value(apx["value"])), "tieUpperBound": as_float(ratio_value(apx["tieUpperBound"])),
                          "_key": ratio_value(apx["tieLowerBound"]), "labelledFraud": apx["labelledFraud"],
                          "labelledTransactions": apx["labelledTransactions"]})
    best = max(range(len(selection)), key=lambda i: (selection[i]["_key"], -i))
    chosen = protocol["ruleGrid"][best]
    for s in selection:
        s.pop("_key")

    all_edges = tr["edges"] + ho["edges"]
    all_labels = tr["labels"] + ho["labels"]
    split, end = tl["splitAt"], tl["holdout"]["evaluationEnd"]
    cfg = eval_config(protocol, all_edges, all_labels, split, end, chosen)
    t0 = time.perf_counter()
    res = fge.evaluate_alert_curves(cfg)
    primary_call_seconds = time.perf_counter() - t0

    at_of = {e["id"]: e["at"] for e in all_edges}
    payer_of = {e["id"]: e["from"] for e in all_edges}
    ranking = [{**x, "payer": payer_of[x["transactionId"]], "typology": truth[x["transactionId"]]} for x in res["ranking"]]
    amount_rank = sorted(ranking, key=lambda x: (-int(x["amountMinor"]), at_of[x["transactionId"]], x["transactionId"]))
    g_lab = [x for x in ranking if x["label"] is not None]
    a_lab = [x for x in amount_rank if x["label"] is not None]
    g_ap = ap_bounds([(x["ruleScore"], x["label"] == "fraud") for x in g_lab])
    a_ap = ap_bounds([(int(x["amountMinor"]), x["label"] == "fraud") for x in a_lab])

    # reproduction of the producer's AP and curve from its own ranking
    mism = []
    prod = res["averagePrecision"]
    for name, mine in zip(("value", "tieLowerBound", "tieUpperBound"), g_ap):
        if ratio_value(prod[name]) != mine:
            mism.append(f"averagePrecision.{name}")
    mine_curve = curve(ranking, budgets)
    for p, m in zip(res["precisionRecallCurve"], mine_curve):
        cap = ratio_value(p["fraudValueCapture"])
        for k in ("truePositives", "falsePositiveReviewVolume"):
            if p[k] != m[k]:
                mism.append(f"curve[{p['budget']}].{k}")
        if (None if cap is None else float(cap)) != m["fraudValueCapture"]:
            mism.append(f"curve[{p['budget']}].fraudValueCapture")

    end_dt = dgp.utc(end)
    cluster_of = identity_clusters([{**e, "at": dgp.utc(e["at"])} for e in ho["edges"]], end_dt)
    interval, n_clusters, diffs = bootstrap(g_lab, a_lab, cluster_of, protocol["bootstrap"])
    diff = g_ap[1] - a_ap[2]

    leak_n, leak_size, leak_rows = leakage_mismatches(protocol, all_edges, all_labels, chosen, ranking, at_of)
    holdout_check = fgl.check_disconnected_holdout({
        "tenantId": protocol["dgp"]["tenantId"], "admissionCutoff": end,
        "edges": [{k: v for k, v in e.items() if k != "confidence"} for e in all_edges],
        "trainingEntities": tr["entities"], "holdoutEntities": ho["entities"], "requestedAssurance": "none"})
    leaking = res["sliceOne"]["componentLeakage"]
    connection = len(leaking["leakingComponents"]) + holdout_check["violatingHoldoutEntities"]
    iso_n, iso_checks = isolation_failures(protocol, cfg, all_edges, tr["entities"], ho["entities"], end)

    variants = {}
    for name, settings in (("deviceAccountCap5", {"deviceAccountCap": 5}), ("minLinkConfidence0.8", {"minLinkConfidence": "0.8"})):
        v = fge.evaluate_alert_curves(eval_config(protocol, all_edges, all_labels, split, end, chosen, settings=settings))
        vr = [{**x, "typology": truth[x["transactionId"]]} for x in v["ranking"]]
        variants[name] = {"averagePrecision": {k: as_float(ratio_value(v["averagePrecision"][k]))
                                               for k in ("value", "tieLowerBound", "tieUpperBound")},
                          "admission": {k: v["admission"][k] for k in ("deviceCapExcludedEdgeIds", "linksBelowConfidence")},
                          "curve": curve(vr, budgets)}
        variants[name]["admission"]["deviceCapExcludedEdges"] = len(variants[name]["admission"].pop("deviceCapExcludedEdgeIds"))

    lat = protocol["latency"]
    latency = fgl.measure_scoring_latency({"tenantId": protocol["dgp"]["tenantId"], "currency": protocol["dgp"]["currency"],
                                           "minorDigits": protocol["dgp"]["minorDigits"],
                                           "ruleBaseline": cfg["ruleBaseline"], "alertBudget": lat["alertBudget"],
                                           "graphSizes": lat["graphSizes"], "repetitions": lat["repetitions"],
                                           "warmup": lat["warmup"], "requestedAssurance": "none"})

    ho_fraud_total = sum(1 for t in ho["truth"]["paymentTypology"].values() if t != "legit")
    unlabelled = [x for x in ranking if x["label"] is None]
    labelled_fraud = sum(x["label"] == "fraud" for x in g_lab)
    metrics = {
        "ap-difference": {"value": float(diff), "unit": "average-precision", "denominator": len(g_lab),
                          "interval": interval, "exact": str(diff)},
        "future-edge-leakage-mismatch-count": {"value": leak_n, "unit": "transactions", "denominator": leak_size, "interval": None},
        "holdout-connection-count": {"value": connection, "unit": "items", "denominator": None, "interval": None},
        "ranking-reproduction-mismatch-count": {"value": len(mism), "unit": "items",
                                                "denominator": 3 + 3 * len(budgets), "interval": None},
        "isolation-failure-count": {"value": iso_n, "unit": "checks", "denominator": len(iso_checks), "interval": None},
    }
    data_digest = {part: sha256(canonical({"edges": p["edges"], "labels": p["labels"]})) for part, p in pops.items()}
    result = {
        "experimentId": "GF-M10", "protocolId": protocol["id"], "protocolVersion": protocol["version"],
        "protocolSha256": sha256(canonical(protocol)), "stage": stage, "seed": seed,
        "producerVersions": dict(VERSIONS), "generatorVersion": dgp.VERSION,
        "generatorParamsSha256": sha256(canonical({"PARAMS": dgp.PARAMS, "ACTIVE_DAYS": dgp.ACTIVE_DAYS,
                                                   "FRAUD_LABEL_DELAY_MEAN_DAYS": dgp.FRAUD_LABEL_DELAY_MEAN_DAYS,
                                                   "LEGIT_LABEL_DAYS": dgp.LEGIT_LABEL_DAYS})),
        "producerSha256": {m: sha256((HERE.parent / "services" / "quant-engine" / (m.replace(".", "/") + ".py")).read_text())
                           for m in VERSIONS},
        "datasetSha256": data_digest,
        "population": {part: {"edges": len(p["edges"]), "payments": len(p["truth"]["paymentTypology"]),
                              "fraudPayments": sum(1 for t in p["truth"]["paymentTypology"].values() if t != "legit"),
                              "entities": len(p["entities"])} for part, p in pops.items()},
        "selection": {"grid": selection, "chosen": chosen["id"], "rule": protocol["selection"]["rule"]},
        "holdout": {"testTransactions": len(ranking), "labelled": len(g_lab), "labelledFraud": labelled_fraud,
                    "labelledLegit": len(g_lab) - labelled_fraud, "unlabelled": len(unlabelled),
                    "unlabelledFraudByTruth": sum(x["typology"] != "legit" for x in unlabelled),
                    "fraudPaymentsByTruth": ho_fraud_total,
                    "prevalence": labelled_fraud / len(g_lab) if g_lab else None,
                    "withheld": res["sliceOne"]["withheld"], "componentLeakage": leaking["status"],
                    "disconnectedHoldout": holdout_check["status"], "identityClusters": n_clusters},
        "averagePrecision": {"graph": dict(zip(("value", "tieLowerBound", "tieUpperBound"), map(float, g_ap))),
                             "amount": dict(zip(("value", "tieLowerBound", "tieUpperBound"), map(float, a_ap))),
                             "prevalenceReference": labelled_fraud / len(g_lab) if g_lab else None},
        "curves": {"graph": mine_curve, "amount": curve(amount_rank, budgets)},
        "variants": variants,
        "bootstrap": {**protocol["bootstrap"], "clusters": n_clusters, "replicationsUsed": len(diffs),
                      "replicationMean": sum(diffs) / len(diffs) if diffs else None},
        "checks": {"leakageSample": {"size": leak_size, "mismatches": leak_rows},
                   "reproductionMismatches": mism, "isolation": iso_checks,
                   "disconnectedHoldout": {"status": holdout_check["status"],
                                           "violatingHoldoutEntities": holdout_check["violatingHoldoutEntities"]}},
        "evidenceTop": [{"transactionId": e["transactionId"], "rank": e["rank"], "ruleScore": e["ruleScore"],
                         "reasonCodes": e["reasonCodes"], "typology": truth[e["transactionId"]],
                         "subgraphEdges": e["evidenceSubgraph"]["totalEdges"]} for e in res["evidence"]],
        "rankingSha256": {"graph": sha256(canonical([x["transactionId"] for x in ranking])),
                          "amount": sha256(canonical([x["transactionId"] for x in amount_rank]))},
        "latency": {"primaryCallSeconds": primary_call_seconds, "probe": latency["sizes"],
                    "environment": latency["environment"], "status": "descriptive_environment_dependent"},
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
    outcomes = {c["id"]: criterion_outcome(c, by_id.get(c["metricId"])) for c in criteria}
    bounds = protocol["computeBounds"]
    limitations = list(protocol["limitations"])
    if result["compute"]["wallSeconds"] > bounds["wallSeconds"] or result["compute"]["maxRssBytes"] > bounds["memoryBytes"]:
        limitations.append("the run exceeded a declared compute bound")
    return {"criteria": criteria, "metrics": metrics, "criterionOutcomes": outcomes,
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
                      "ap": result["averagePrecision"], "primary": result["metrics"]["ap-difference"],
                      "holdout": result["holdout"], "compute": result["compute"]}, indent=1))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
