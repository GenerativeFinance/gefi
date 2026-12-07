"""GF-M14 (#127): registered payment-routing experiment.

Runs `protocols/gfm14-payment-routing-v1.json` on the synthetic corridors of
`synthetic_payment_corridor_dgp.py`:

* `development`: development seed. Exercises the pipeline; nothing is tuned on it.
* `final`: final seed, from a clean committed tree whose producer and generator versions equal the
  registered ones. Attempts are appended and never overwritten.

`gefi_quant.payment_router` is used unchanged. This runner chooses `maxHops` on the training days,
asks `recommend_route` (objective `min_cost`) for every held-out payment, executes the recommended
route and the `cheapest_direct` baseline in the synthetic world, compares the realised landed amounts
under a payment-day bootstrap, runs the invariant checks and writes the #73 contract. Results describe
the synthetic population only.

Usage (from platform/):
  PYTHONPATH=evaluation:services/quant-engine python3 evaluation/gfm14_payment_routing_experiment.py --stage development
  PYTHONPATH=evaluation:services/quant-engine python3 evaluation/gfm14_payment_routing_experiment.py --stage final
"""
from __future__ import annotations

import argparse
import copy
import json
import math
import platform
import random
import resource
import sys
import time
from collections import Counter
from datetime import datetime, timedelta
from fractions import Fraction as F
from pathlib import Path

import synthetic_payment_corridor_dgp as dgp
from cashflow_generator_experiment import canonical, contract_status, criterion_outcome, git, next_attempt, sha256

from gefi_quant import payment_router as pr
from gefi_quant.cash import NumericalError

HERE = Path(__file__).resolve().parent
PROTOCOL = HERE / "protocols" / "gfm14-payment-routing-v1.json"
RESULTS = HERE / "results" / "gfm14-payment-routing"
VERSIONS = {"gefi_quant.payment_router": pr.VERSION}
FMT = "%Y-%m-%dT%H:%M:%SZ"


def ts(text):
    return datetime.strptime(text, FMT)


def router_input(protocol, payment, max_hops, assurance="none"):
    return {**payment["router"], "search": {"maxHops": max_hops, "maxPaths": protocol["router"]["maxPaths"]},
            "objective": protocol["router"]["objective"], "requestedAssurance": assurance}


def call(fn, cfg, errors):
    """Run a producer call; NumericalError codes and unexpected exceptions are counted, never raised."""
    try:
        return fn(cfg)
    except NumericalError as e:
        errors["numerical"][getattr(e, "code", str(e))] += 1
    except Exception as e:  # noqa: BLE001 - every other exception is an invariant failure
        errors["unexpected"].append(f"{fn.__name__}: {type(e).__name__}: {e}")
    return None


def baseline_of(rec):
    """cheapest_direct, as the producer declares it: best feasible single-hop route under min_cost ordering."""
    direct = [r for r in rec["feasibleRoutes"] if r["hopCount"] == 1]
    return direct[0] if direct else None


def reference_landed(payment):
    p, digits = payment["router"]["payment"], payment["router"]["currencies"]
    return int(p["amountMinor"]) * F(p["referenceRate"]) * F(10) ** (digits[p["destinationCurrency"]] - digits[p["sourceCurrency"]])


def bps(delta, ref):
    return float(F(delta) / ref * 10000)


def leg_mismatches(payment, route):
    """Recompute every leg's fee, conversion and chaining from the declared input. Returns mismatch count."""
    r = payment["router"]
    hops, digits = {h["hopId"]: h for h in r["hops"]}, r["currencies"]
    a, bad = int(r["payment"]["amountMinor"]), 0
    for leg in route["hops"]:
        h = hops[leg["hopId"]]
        fee = int(h["fixedFeeMinor"]) + math.ceil(F(h["percentageFee"]) * a)
        net = a - fee
        if h["fromCurrency"] == h["toCurrency"]:
            out = net
        else:
            q = h["fxQuote"]
            eff = F(q["rate"]) if q["baseCurrency"] == h["fromCurrency"] else 1 / F(q["rate"])
            out = math.floor(net * eff * F(10) ** (digits[h["toCurrency"]] - digits[h["fromCurrency"]]))
        bad += [leg["amountInMinor"], leg["feeMinor"], leg["netMinor"], leg["amountOutMinor"]] != [str(a), str(fee), str(net), str(out)]
        a = out
    bad += route["landedAmountMinor"] != str(a)
    return bad


def feasibility_violations(payment, rec):
    """Recheck the recommended route against every declared constraint and the min_cost ranking."""
    r, route = payment["router"], rec["recommendedRoute"]
    hops = {h["hopId"]: h for h in r["hops"]}
    request = ts(r["payment"]["requestTime"])
    t, a, bad = request, int(r["payment"]["amountMinor"]), []
    node, ccy = r["payment"]["sourceNode"], r["payment"]["sourceCurrency"]
    for leg in route["hops"]:
        h = hops[leg["hopId"]]
        hh, mm = int(h["cutoffTime"][:2]), int(h["cutoffTime"][3:])
        checks = {"chain": h["fromNode"] == node and h["fromCurrency"] == ccy, "available": h["available"],
                  "compliance": h["complianceEligible"], "sanctions": h["sanctionsCleared"],
                  "cutoff": t <= t.replace(hour=hh, minute=mm, second=0), "start": leg["startTime"] == t.strftime(FMT),
                  "liquidity": h["maxAmountMinor"] is None or a <= int(h["maxAmountMinor"])}
        if h["fxQuote"] is not None:
            checks["quoteKnown"] = ts(h["fxQuote"]["quotedAt"]) <= request
            checks["quoteValid"] = t < ts(h["fxQuote"]["expiresAt"])
        bad += [f"{leg['hopId']}:{k}" for k, ok in checks.items() if not ok]
        a = int(leg["amountOutMinor"])
        t += timedelta(minutes=h["settlementMinutes"])
        node, ccy = h["toNode"], h["toCurrency"]
    if node != r["payment"]["destinationNode"] or ccy != r["payment"]["destinationCurrency"]:
        bad.append("destination")
    if route["arrivalTime"] != t.strftime(FMT):
        bad.append("arrival")
    if r["payment"]["deadline"] is not None and t > ts(r["payment"]["deadline"]):
        bad.append("deadline")
    best = max(int(x["landedAmountMinor"]) for x in rec["feasibleRoutes"])
    if int(route["landedAmountMinor"]) != best:
        bad.append("ranking")
    return bad


def planted_expiry(protocol, payment, rec, max_hops, errors):
    """Expire the quote of the recommended route's first FX hop at that hop's start. Returns (applicable, leaked):
    leaked if the new recommendation still uses that hop at or after the new expiry."""
    leg = next((x for x in rec["recommendedRoute"]["hops"] if x["quote"]), None)
    if leg is None or ts(leg["startTime"]) <= ts(leg["quote"]["quotedAt"]):
        return False, False
    variant = copy.deepcopy(payment)
    for h in variant["router"]["hops"]:
        if h["hopId"] == leg["hopId"]:
            h["fxQuote"]["expiresAt"] = leg["startTime"]
    out = call(pr.recommend_route, router_input(protocol, variant, max_hops), errors)
    if out is None:
        return True, False
    chosen = out["recommendedRoute"]
    used = [] if chosen is None else [x for x in chosen["hops"] if x["hopId"] == leg["hopId"]]
    return True, any(ts(x["startTime"]) >= ts(leg["startTime"]) for x in used)


def planted_future_quote(protocol, payment, rec, max_hops, errors):
    """Add a free direct hop whose quote is far better but quoted after the request. The recommendation must not move."""
    plant = protocol["plants"]["futureQuote"]
    variant = copy.deepcopy(payment)
    p = variant["router"]["payment"]
    request = ts(p["requestTime"])
    rate = F(p["referenceRate"]) * F(plant["rateMultiple"])
    variant["router"]["hops"].append({
        "hopId": "PLANT:future", "provider": "PLANT", "fromNode": p["sourceNode"], "toNode": p["destinationNode"],
        "fromCurrency": p["sourceCurrency"], "toCurrency": p["destinationCurrency"], "fixedFeeMinor": "0",
        "percentageFee": "0", "cutoffTime": "23:59", "settlementMinutes": 1, "complianceEligible": True,
        "sanctionsCleared": True, "available": True, "maxAmountMinor": None,
        "fxQuote": None if p["sourceCurrency"] == p["destinationCurrency"] else {
            "quoteId": "PLANT.future", "baseCurrency": p["sourceCurrency"], "quoteCurrency": p["destinationCurrency"],
            "rate": dgp._dec(float(rate)),
            "quotedAt": (request + timedelta(minutes=plant["minutesAfterRequest"])).strftime(FMT),
            "expiresAt": (request + timedelta(days=1)).strftime(FMT)}})
    out = call(pr.recommend_route, router_input(protocol, variant, max_hops), errors)
    if out is None:
        return True
    before, after = rec["recommendedRoute"], out["recommendedRoute"]
    key = (lambda x: None if x is None else (x["routeId"], x["landedAmountMinor"], x["arrivalTime"]))
    return key(before) != key(after) or "PLANT.future" not in out["withheldQuotes"]["quoteIds"]


def score_payment(protocol, world, payment, max_hops, errors, checks=True):
    rec = call(pr.recommend_route, router_input(protocol, payment, max_hops), errors)
    row = {"id": payment["id"], "day": payment["day"], "destinationCurrency": payment["router"]["payment"]["destinationCurrency"]}
    if rec is None:
        row["result"] = "error"
        return row, None
    row["result"] = rec["result"]
    row["rejectionReasons"] = dict(Counter(x["reason"] for r in rec["rejectedRoutes"] for x in r["rejectionReasons"]))
    row["withheldQuotes"] = rec["withheldQuotes"]["count"]
    row["searchExhaustive"] = rec["search"]["searchExhaustive"]
    chosen, base = rec["recommendedRoute"], baseline_of(rec)
    ref = reference_landed(payment)
    row["baselineAvailable"] = base is not None
    if chosen is not None:
        ex = world.execute(payment, [x["hopId"] for x in chosen["hops"]])
        row.update(chosenRouteId=chosen["routeId"], chosenHops=chosen["hopCount"],
                   chosenPredicted=int(chosen["landedAmountMinor"]), chosenRealised=ex["landedMinor"],
                   chosenPredictedArrival=chosen["arrivalTime"], chosenRealisedArrival=ex["arrivedAt"],
                   chosenEvents=ex["events"],
                   landedErrorBps=bps(int(chosen["landedAmountMinor"]) - ex["landedMinor"], ref),
                   lateMinutes=int((ts(ex["arrivedAt"]) - ts(chosen["arrivalTime"])).total_seconds() // 60))
        if checks:
            row["legMismatches"] = leg_mismatches(payment, chosen)
            row["feasibilityViolations"] = feasibility_violations(payment, rec)
            row["expiryPlantApplicable"], row["expiryPlantLeaked"] = planted_expiry(protocol, payment, rec, max_hops, errors)
    if base is not None:
        bx = world.execute(payment, [x["hopId"] for x in base["hops"]])
        row.update(baselineRouteId=base["routeId"], baselinePredicted=int(base["landedAmountMinor"]),
                   baselineRealised=bx["landedMinor"])
        if checks:
            row["legMismatches"] = row.get("legMismatches", 0) + leg_mismatches(payment, base)
    if chosen is not None and base is not None:
        row["sameRoute"] = chosen["routeId"] == base["routeId"]
        row["predictedSavingsBps"] = bps(row["chosenPredicted"] - row["baselinePredicted"], ref)
        row["realisedSavingsBps"] = bps(row["chosenRealised"] - row["baselineRealised"], ref)
    if checks:
        row["futureQuoteLeaked"] = planted_future_quote(protocol, payment, rec, max_hops, errors)
    return row, rec


def mean(xs):
    return sum(xs) / len(xs) if xs else None


def bootstrap(rows, spec):
    days = {}
    for r in rows:
        if "realisedSavingsBps" in r:
            days.setdefault(r["day"], []).append(r["realisedSavingsBps"])
    keys = sorted(days)
    if len(keys) < spec["minimumClusters"]:
        return None, len(keys)
    rng = random.Random(spec["seed"])
    means = []
    for _ in range(spec["replications"]):
        s = n = 0
        for d in rng.choices(keys, k=len(keys)):
            s += sum(days[d])
            n += len(days[d])
        means.append(s / n)
    means.sort()
    n, alpha = len(means), (1 - F(str(spec["level"]))) / 2
    return {"lower": means[max(0, math.ceil(alpha * n) - 1)],
            "upper": means[min(n - 1, math.ceil((1 - alpha) * n) - 1)]}, len(keys)


def replay(protocol, payments, rows, max_hops, errors):
    """evaluate_routes on the held-out payments (chunks of at most 200) must agree with the runner, item by item."""
    by_id = {r["id"]: r for r in rows}
    bad = checked = 0
    for i in range(0, len(payments), protocol["router"]["replayChunk"]):
        chunk = payments[i:i + protocol["router"]["replayChunk"]]
        cases = []
        for p in chunk:
            r = by_id[p["id"]]
            obs = None if "chosenRouteId" not in r else {"routeId": r["chosenRouteId"], "landedAmountMinor": str(r["chosenRealised"]),
                                                         "arrivedAt": r["chosenRealisedArrival"]}
            cases.append({"caseId": p["id"], "router": router_input(protocol, p, max_hops), "observed": obs})
        out = call(pr.evaluate_routes, {"cases": cases, "baseline": protocol["router"]["baseline"],
                                        "requestedAssurance": "none"}, errors)
        if out is None:
            bad += 5 * len(chunk)
            continue
        for row in out["cases"]:
            r = by_id[row["caseId"]]
            both = "chosenRouteId" in r and "baselineRouteId" in r
            expect = {"chosenRouteId": r.get("chosenRouteId"), "baselineRouteId": r.get("baselineRouteId"),
                      "savingsDestinationMinor": str(r["chosenPredicted"] - r["baselinePredicted"]) if both else None,
                      "landedErrorMinor": str(r["chosenPredicted"] - r["chosenRealised"]) if "chosenRouteId" in r else None,
                      "settlementErrorMinutes": r["lateMinutes"] if "chosenRouteId" in r else None}
            checked += 1
            bad += sum(row[k] != v for k, v in expect.items())
    return bad, checked


def isolation(protocol, payment, max_hops):
    checks = []
    for name, fn, cfg in (("recommend_route", pr.recommend_route, router_input(protocol, payment, max_hops, "proof_required")),
                          ("evaluate_routes", pr.evaluate_routes,
                           {"cases": [{"caseId": payment["id"], "router": router_input(protocol, payment, max_hops),
                                       "observed": None}], "baseline": protocol["router"]["baseline"],
                            "requestedAssurance": "proof_required"})):
        out = fn(cfg)
        checks.append({"check": f"proof_required:{name}",
                       "behaved": out.get("computationStatus") == "blocked" and out.get("code") == "UNSUPPORTED_CAPABILITY"})
    return sum(not c["behaved"] for c in checks), checks


def overlap(train, hold):
    ids = len({p["id"] for p in train} & {p["id"] for p in hold})
    days = len({p["day"] for p in train} & {p["day"] for p in hold})
    quotes = len({h["fxQuote"]["quoteId"] for p in train for h in p["router"]["hops"] if h["fxQuote"]}
                 & {h["fxQuote"]["quoteId"] for p in hold for h in p["router"]["hops"] if h["fxQuote"]})
    return ids + days + quotes


def summary(rows):
    comp = [r for r in rows if "realisedSavingsBps" in r]
    chosen = [r for r in rows if "chosenRouteId" in r]
    diff = [r for r in comp if not r["sameRoute"]]
    late = [r["lateMinutes"] for r in chosen]
    return {"payments": len(rows), "results": dict(Counter(r["result"] for r in rows)),
            "withBaseline": sum(r.get("baselineAvailable", False) for r in rows),
            "routedWithoutBaseline": sum("chosenRouteId" in r and not r.get("baselineAvailable") for r in rows),
            "comparable": len(comp), "sameRouteAsBaseline": sum(r["sameRoute"] for r in comp),
            "meanPredictedSavingsBps": mean([r["predictedSavingsBps"] for r in comp]),
            "meanRealisedSavingsBps": mean([r["realisedSavingsBps"] for r in comp]),
            "differentRoute": {"cases": len(diff), "meanPredictedSavingsBps": mean([r["predictedSavingsBps"] for r in diff]),
                               "meanRealisedSavingsBps": mean([r["realisedSavingsBps"] for r in diff]),
                               "realisedWorse": sum(r["realisedSavingsBps"] < 0 for r in diff)},
            "chosenHopCounts": dict(sorted(Counter(r["chosenHops"] for r in chosen).items())),
            "chosenLandedErrorBps": {"mean": mean([r["landedErrorBps"] for r in chosen]),
                                     "meanAbsolute": mean([abs(r["landedErrorBps"]) for r in chosen])},
            "chosenSettlement": {"onOrBeforePredicted": sum(m <= 0 for m in late), "routes": len(late),
                                 "medianLateMinutes": sorted(late)[len(late) // 2] if late else None},
            "chosenEvents": dict(sum((Counter(r["chosenEvents"]) for r in chosen), Counter()))}


def run(protocol, stage):
    started, cpu0 = time.perf_counter(), time.process_time()
    seed = protocol["dgp"]["seeds"][stage]
    parts = protocol["partitions"]
    world = dgp.World(seed, protocol["dgp"]["days"])
    pops = {name: world.payments(parts[name]["prefix"], parts[name]["days"][0], parts[name]["days"][1],
                                 protocol["dgp"]["paymentsPerDay"]) for name in ("training", "holdout")}
    tr, ho = pops["training"], pops["holdout"]

    grid = []
    for max_hops in protocol["router"]["maxHopsGrid"]:
        errors = {"numerical": Counter(), "unexpected": []}
        rows = [score_payment(protocol, world, p, max_hops, errors, checks=False)[0] for p in tr]
        comp = [r["realisedSavingsBps"] for r in rows if "realisedSavingsBps" in r]
        grid.append({"maxHops": max_hops, "comparable": len(comp), "meanRealisedSavingsBps": mean(comp),
                     "errors": dict(errors["numerical"]), "unexpected": len(errors["unexpected"])})
    best = max(range(len(grid)), key=lambda i: (grid[i]["meanRealisedSavingsBps"] or float("-inf"), -i))
    max_hops = grid[best]["maxHops"]

    errors = {"numerical": Counter(), "unexpected": []}
    rows = [score_payment(protocol, world, p, max_hops, errors)[0] for p in ho]
    comp = [r for r in rows if "realisedSavingsBps" in r]
    interval, clusters = bootstrap(rows, protocol["bootstrap"])
    chosen = [r for r in rows if "chosenRouteId" in r]
    replay_bad, replay_checked = replay(protocol, ho, rows, max_hops, errors)
    iso_n, iso_checks = isolation(protocol, ho[0], max_hops)
    expiry = [r for r in chosen if r["expiryPlantApplicable"]]
    by_ccy = {}
    for r in comp:
        by_ccy.setdefault(r["destinationCurrency"], []).append(r["realisedSavingsBps"])

    metrics = {
        "realised-savings-bps": {"value": mean([r["realisedSavingsBps"] for r in comp]), "unit": "bps",
                                 "denominator": len(comp), "interval": interval},
        "leg-arithmetic-mismatch-count": {"value": sum(r.get("legMismatches", 0) for r in rows), "unit": "items",
                                          "denominator": None, "interval": None},
        "feasibility-violation-count": {"value": sum(len(r["feasibilityViolations"]) for r in chosen), "unit": "items",
                                        "denominator": len(chosen), "interval": None},
        "expired-quote-leak-count": {"value": sum(r["expiryPlantLeaked"] for r in expiry), "unit": "cases",
                                     "denominator": len(expiry), "interval": None},
        "future-quote-leak-count": {"value": sum(r.get("futureQuoteLeaked", True) for r in rows), "unit": "cases",
                                    "denominator": len(rows), "interval": None},
        "replay-mismatch-count": {"value": replay_bad, "unit": "items", "denominator": 5 * replay_checked, "interval": None},
        "unexpected-exception-count": {"value": len(errors["unexpected"]), "unit": "calls", "denominator": None, "interval": None},
        "isolation-failure-count": {"value": iso_n, "unit": "checks", "denominator": len(iso_checks), "interval": None},
        "partition-overlap-count": {"value": overlap(tr, ho), "unit": "items", "denominator": None, "interval": None},
    }
    result = {
        "experimentId": "GF-M14", "protocolId": protocol["id"], "protocolVersion": protocol["version"],
        "protocolSha256": sha256(canonical(protocol)), "stage": stage, "seed": seed,
        "producerVersions": dict(VERSIONS), "generatorVersion": dgp.VERSION,
        "generatorParamsSha256": sha256(canonical(dgp.PARAMS)),
        "producerSha256": {m: sha256((HERE.parent / "services" / "quant-engine" / (m.replace(".", "/") + ".py")).read_text())
                           for m in VERSIONS},
        "datasetSha256": {name: sha256(canonical([p["router"] for p in pop])) for name, pop in pops.items()},
        "population": {name: {"payments": len(pop), "hops": sum(len(p["router"]["hops"]) for p in pop),
                              "withDeadline": sum(p["router"]["payment"]["deadline"] is not None for p in pop),
                              "byDestinationCurrency": dict(sorted(Counter(p["router"]["payment"]["destinationCurrency"]
                                                                           for p in pop).items()))}
                       for name, pop in pops.items()},
        "selection": {"grid": grid, "chosenMaxHops": max_hops, "rule": protocol["selection"]["rule"]},
        "holdout": {"maxHops": max_hops, **summary(rows),
                    "realisedSavingsBpsByDestinationCurrency": {k: {"comparable": len(v), "mean": mean(v)}
                                                                 for k, v in sorted(by_ccy.items())},
                    "rejectionReasons": dict(sorted(sum((Counter(r.get("rejectionReasons", {})) for r in rows), Counter()).items())),
                    "withheldQuotes": sum(r.get("withheldQuotes", 0) for r in rows),
                    "searchNotExhaustive": sum(not r.get("searchExhaustive", True) for r in rows),
                    "numericalErrors": dict(errors["numerical"]), "unexpected": errors["unexpected"][:20],
                    "feasibilityViolations": [(r["id"], r["feasibilityViolations"]) for r in chosen if r["feasibilityViolations"]][:20]},
        "checks": {"isolation": iso_checks, "expiryPlantsApplied": len(expiry), "replayCasesChecked": replay_checked},
        "bootstrap": {**protocol["bootstrap"], "clusters": clusters},
        "notComputed": {"selectionLatency": "not measured; the producer reports not_measured",
                        "realPayments": "no payment is initiated; execution is the synthetic world's"},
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
    h = result["holdout"]
    print(json.dumps({"path": str(path.relative_to(HERE.parent)), "status": result["contract"]["states"]["computation"],
                      "criteria": result["contract"]["criterionOutcomes"], "maxHops": result["selection"]["chosenMaxHops"],
                      "grid": result["selection"]["grid"], "primary": result["metrics"]["realised-savings-bps"],
                      "comparable": h["comparable"], "sameRouteAsBaseline": h["sameRouteAsBaseline"],
                      "differentRoute": h["differentRoute"], "compute": result["compute"]}, indent=1))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
