"""GF-M51 (#163): registered out-of-sample trend-following experiment.

Runs `protocols/gfm51-trend-following-v1.json` on the synthetic futures of `synthetic_futures_trend_dgp.py`:

* `development`: development seed. Exercises the pipeline; nothing is tuned on it.
* `final`: final seed, from a clean committed tree whose producer and generator versions equal the
  registered ones. Attempts are appended and never overwritten.

`gefi_quant.trend_following` is used unchanged. The runner chooses one rule and window on training
markets of the trend world, then scores it once on held-out markets of the trend world and of a null
world (same volatility, no drift persistence): annualised net Sharpe of the strategy minus that of the
producer's buy-and-hold baseline, under a market bootstrap. It replays every held-out run independently
(roll-aware returns, signals, lagged exposures, costs), checks that truncating future bars never changes
past exposures, checks declared refusals and `proof_required`, and writes the #73 contract. Results
describe the synthetic population only.

Usage (from platform/):
  PYTHONPATH=evaluation:services/quant-engine python3 evaluation/gfm51_trend_experiment.py --stage development
  PYTHONPATH=evaluation:services/quant-engine python3 evaluation/gfm51_trend_experiment.py --stage final
"""
from __future__ import annotations

import argparse
import copy
import json
import math
import platform
import random
import resource
import statistics
import sys
import time
from collections import Counter
from fractions import Fraction as F
from pathlib import Path

import synthetic_futures_trend_dgp as dgp
from cashflow_generator_experiment import canonical, contract_status, criterion_outcome, git, next_attempt, sha256

from gefi_quant import trend_following as tf
from gefi_quant.cash import NumericalError

HERE = Path(__file__).resolve().parent
PROTOCOL = HERE / "protocols" / "gfm51-trend-following-v1.json"
RESULTS = HERE / "results" / "gfm51-trend-following"
VERSIONS = {"gefi_quant.trend_following": tf.VERSION}
TOL = F(1, 10 ** 12)


def producer_input(protocol, bars, params, assurance="none"):
    s = protocol["strategy"]
    return {"priceAdjustmentPolicy": "explicit_roll_closes", "bars": bars, "parameters": dict(params),
            "executionLagBars": s["executionLagBars"], "exposurePolicy": s["exposurePolicy"],
            "breakoutHoldPolicy": s["breakoutHoldPolicy"], "costBpsPerUnitTurnover": s["costBpsPerUnitTurnover"],
            "regimes": [], "sensitivityGrid": [], "walkForward": None, "requestedAssurance": assurance}


def call(cfg, errors):
    try:
        return tf.trend_following(cfg)
    except NumericalError as e:
        errors["numerical"][getattr(e, "code", str(e))] += 1
    except Exception as e:  # noqa: BLE001 - every other exception is an invariant failure
        errors["unexpected"].append(f"{type(e).__name__}: {e}")
    return None


# ---- independent replay of the declared rules ----------------------------------------------------

def returns_index(bars):
    """Roll-aware simple returns: on a roll bar the outgoing contract's rollFromClose ends the interval."""
    rets, index = [None], [F(1)]
    for t in range(1, len(bars)):
        end = F(bars[t]["rollFromClose"]) if bars[t]["rollFromClose"] is not None else F(bars[t]["close"])
        r = end / F(bars[t - 1]["close"]) - 1
        rets.append(r)
        index.append(index[-1] * (1 + r))
    return rets, index


def signals(index, rule, fast, slow):
    out = []
    for t in range(len(index)):
        if rule == "moving_average_crossover":
            if t + 1 < slow:
                out.append(None)
                continue
            a, b = sum(index[t + 1 - fast:t + 1]) / fast, sum(index[t + 1 - slow:t + 1]) / slow
        elif rule == "time_series_momentum":
            if t < slow:
                out.append(None)
                continue
            a, b = index[t], index[t - slow]
        else:
            if t < slow:
                out.append(None)
                continue
            hi, lo = max(index[t - slow:t]), min(index[t - slow:t])
            out.append(1 if index[t] > hi else -1 if index[t] < lo else 0)
            continue
        out.append((a > b) - (a < b))
    return out


def exposures(sig, rule, lag, long_only, hold):
    held, state = [], 0
    for s in sig:
        if rule == "channel_breakout" and hold:
            if s not in (None, 0):
                state = s
            s = state
        v = 0 if s is None else s
        held.append(max(v, 0) if long_only else v)
    return [F(held[t - lag + 1]) if t - lag + 1 >= 0 else F(0) for t in range(len(sig))]


def net_returns(weights, rets, cost):
    out, prev = [], F(0)
    for t in range(len(rets) - 1):
        out.append(weights[t] * rets[t + 1] - abs(weights[t] - prev) * cost)
        prev = weights[t]
    return out


def compound(xs):
    v = F(1)
    for x in xs:
        v *= 1 + x
    return v - 1


def replay(protocol, bars, params):
    s = protocol["strategy"]
    rets, index = returns_index(bars)
    rule, fast, slow = params["rule"], params["fastBars"], params["slowBars"]
    sig = signals(index, rule, fast, slow)
    w = exposures(sig, rule, s["executionLagBars"], s["exposurePolicy"] == "long_only_unit",
                  s["breakoutHoldPolicy"] == "hold_until_opposite")
    cost = F(s["costBpsPerUnitTurnover"], 10000)
    strat = net_returns(w, rets, cost)
    hold = net_returns([F(1)] * len(bars), rets, cost)
    return {"signals": sig, "weights": w, "strategy": strat, "hold": hold}


def sharpe(xs):
    xs = [float(x) for x in xs]
    sd = statistics.stdev(xs)
    return 0.0 if sd == 0 else statistics.mean(xs) / sd * math.sqrt(252)


def replay_mismatches(protocol, bars, params, out):
    r = replay(protocol, bars, params)
    bad = 0
    bad += any(b["signal"] != s for b, s in zip(out["bars"], r["signals"]))
    bad += any(F(b["exposureOverNextInterval"]) != w for b, w in zip(out["bars"], r["weights"]))
    bad += abs(F(out["strategy"]["netReturn"]) - compound(r["strategy"])) > TOL
    bad += abs(F(out["baseline"]["netReturn"]) - compound(r["hold"])) > TOL
    return bad, r


def lookahead(protocol, bars, params, out, cuts, errors):
    """Truncating future bars must leave every earlier signal and exposure unchanged."""
    bad = 0
    for cut in cuts:
        short = call(producer_input(protocol, bars[:cut], params), errors)
        if short is None:
            bad += 1
            continue
        a = [(b["signal"], b["exposureOverNextInterval"]) for b in short["bars"]]
        b = [(x["signal"], x["exposureOverNextInterval"]) for x in out["bars"][:cut]]
        bad += a != b
    return bad


def plants(protocol, bars, errors):
    details = []

    def expect(name, cfg, code):
        try:
            tf.trend_following(cfg)
            got = "no_error"
        except NumericalError as e:
            got = getattr(e, "code", str(e))
        except Exception as e:  # noqa: BLE001
            got = f"unexpected:{type(e).__name__}"
            errors["unexpected"].append(f"plant {name}: {type(e).__name__}: {e}")
        details.append({"plant": name, "expected": code, "got": got, "ok": got == code})

    params = protocol["selection"]["candidates"][0]
    roll = next(t for t, b in enumerate(bars) if b["rollFromClose"] is not None)
    missing = copy.deepcopy(bars)
    missing[roll]["rollFromClose"] = None
    expect("roll_without_roll_close", producer_input(protocol, missing, params), "ROLL_CLOSE_REQUIRED")
    extra = copy.deepcopy(bars)
    extra[roll + 1]["rollFromClose"] = extra[roll + 1]["close"]
    expect("roll_close_without_roll", producer_input(protocol, extra, params), "UNEXPECTED_ROLL_CLOSE")
    expect("fast_not_below_slow", producer_input(protocol, bars, {"rule": "moving_average_crossover", "fastBars": 100, "slowBars": 50}),
           "FAST_NOT_BELOW_SLOW")
    expect("unsupported_rule", producer_input(protocol, bars, {"rule": "mean_reversion", "fastBars": 5, "slowBars": 20}),
           "UNSUPPORTED_TREND_RULE")
    return sum(not d["ok"] for d in details), details


def bootstrap(values, spec):
    if len(values) < spec["minimumClusters"]:
        return None, len(values)
    rng = random.Random(spec["seed"])
    means = sorted(sum(rng.choices(values, k=len(values))) / len(values) for _ in range(spec["replications"]))
    n, alpha = len(means), (1 - F(str(spec["level"]))) / 2
    return {"lower": means[max(0, math.ceil(alpha * n) - 1)], "upper": means[min(n - 1, math.ceil((1 - alpha) * n) - 1)]}, len(values)


def score_market(protocol, m, params, errors, checks, rng=None):
    out = call(producer_input(protocol, m["bars"], params), errors)
    if out is None:
        return None
    bad, r = replay_mismatches(protocol, m["bars"], params, out)
    first = next((t for t, s in enumerate(r["signals"]) if s is not None), 0)
    # Score from the first bar whose exposure the rule can set; earlier intervals are flat by declaration.
    start = min(len(r["strategy"]) - 2, first + protocol["strategy"]["executionLagBars"] - 1)
    strat, hold = r["strategy"][start:], list(r["hold"][start:])
    if start > 0:  # buy-and-hold also pays its entry cost inside the scored window
        hold[0] -= F(protocol["strategy"]["costBpsPerUnitTurnover"], 10000)
    row = {"id": m["id"], "world": m["world"], "sharpe": sharpe(strat), "holdSharpe": sharpe(hold),
           "netReturn": float(compound(strat)), "holdNetReturn": float(compound(hold)),
           "turnover": float(sum(abs(a - b) for a, b in zip(r["weights"][1:], r["weights"]))),
           "maxDrawdown": float(F(out["strategy"]["maxDrawdown"])), "scoredIntervals": len(strat),
           "replayMismatches": bad}
    row["sharpeDifference"] = row["sharpe"] - row["holdSharpe"]
    if checks:
        hi = len(m["bars"])
        row["lookaheadViolations"] = lookahead(protocol, m["bars"], params, out,
                                               sorted(rng.sample(range(hi // 3, hi - 1), protocol["checks"]["truncationsPerMarket"])), errors)
    return row


def isolation(protocol, m):
    out = tf.trend_following(producer_input(protocol, m["bars"], protocol["selection"]["candidates"][0], "proof_required"))
    checks = [{"check": "proof_required:trend_following",
               "behaved": out.get("computationStatus") == "blocked" and out.get("code") == "UNSUPPORTED_CAPABILITY"}]
    return sum(not c["behaved"] for c in checks), checks


def run(protocol, stage):
    started, cpu0 = time.perf_counter(), time.process_time()
    seed = protocol["dgp"]["seeds"][stage]
    parts = {k: v for k, v in protocol["partitions"].items() if isinstance(v, dict)}  # skip holdoutRule text
    pops = {k: dgp.population(v["world"], v["prefix"], seed, v["markets"]) for k, v in parts.items()}

    grid = []
    errors = {"numerical": Counter(), "unexpected": []}
    for params in protocol["selection"]["candidates"]:
        rows = [score_market(protocol, m, params, errors, checks=False) for m in pops["training"]]
        rows = [r for r in rows if r is not None]
        grid.append({"parameters": params, "markets": len(rows),
                     "meanSharpe": statistics.mean(r["sharpe"] for r in rows) if rows else None,
                     "meanSharpeDifference": statistics.mean(r["sharpeDifference"] for r in rows) if rows else None})
    best = max(range(len(grid)), key=lambda i: (grid[i]["meanSharpe"] if grid[i]["meanSharpe"] is not None else float("-inf"), -i))
    params = grid[best]["parameters"]
    training_errors = {"numerical": dict(errors["numerical"]), "unexpected": len(errors["unexpected"])}

    errors = {"numerical": Counter(), "unexpected": []}
    rng = random.Random(protocol["checks"]["truncationSeed"])
    held = {k: [score_market(protocol, m, params, errors, checks=True, rng=rng) for m in pops[k]] for k in ("holdout", "nullHoldout")}
    done = {k: [r for r in v if r is not None] for k, v in held.items()}
    trend, null = done["holdout"], done["nullHoldout"]
    interval, clusters = bootstrap([r["sharpeDifference"] for r in trend], protocol["bootstrap"])
    null_interval, _ = bootstrap([r["sharpeDifference"] for r in null], protocol["bootstrap"])
    plant_fail, plant_details = 0, []
    for m in pops["holdout"][:protocol["checks"]["plantMarkets"]]:
        n, d = plants(protocol, m["bars"], errors)
        plant_fail += n
        plant_details += d
    iso_n, iso_checks = isolation(protocol, pops["holdout"][0])
    ids = {k: {m["id"] for m in pop} for k, pop in pops.items()}
    overlap = len(ids["training"] & ids["holdout"]) + len(ids["training"] & ids["nullHoldout"]) + len(ids["holdout"] & ids["nullHoldout"])
    all_rows = trend + null

    def describe(rows):
        return {"markets": len(rows), "meanSharpeDifference": statistics.mean(r["sharpeDifference"] for r in rows) if rows else None,
                "meanStrategySharpe": statistics.mean(r["sharpe"] for r in rows) if rows else None,
                "meanBuyAndHoldSharpe": statistics.mean(r["holdSharpe"] for r in rows) if rows else None,
                "marketsStrategyBetter": sum(r["sharpeDifference"] > 0 for r in rows),
                "medianNetReturn": statistics.median(r["netReturn"] for r in rows) if rows else None,
                "medianBuyAndHoldNetReturn": statistics.median(r["holdNetReturn"] for r in rows) if rows else None,
                "medianMaxDrawdown": statistics.median(r["maxDrawdown"] for r in rows) if rows else None,
                "meanTurnover": statistics.mean(r["turnover"] for r in rows) if rows else None}

    metrics = {
        "sharpe-difference": {"value": statistics.mean(r["sharpeDifference"] for r in trend) if trend else None,
                              "unit": "annualised_sharpe", "denominator": len(trend), "interval": interval},
        "replay-mismatch-count": {"value": sum(r["replayMismatches"] for r in all_rows), "unit": "items",
                                  "denominator": 4 * len(all_rows), "interval": None},
        "lookahead-violation-count": {"value": sum(r["lookaheadViolations"] for r in all_rows), "unit": "truncations",
                                      "denominator": protocol["checks"]["truncationsPerMarket"] * len(all_rows), "interval": None},
        "planted-refusal-failure-count": {"value": plant_fail, "unit": "plants", "denominator": len(plant_details), "interval": None},
        "failed-run-count": {"value": sum(r is None for v in held.values() for r in v), "unit": "markets",
                             "denominator": sum(len(v) for v in held.values()), "interval": None},
        "unexpected-exception-count": {"value": len(errors["unexpected"]), "unit": "calls", "denominator": None, "interval": None},
        "isolation-failure-count": {"value": iso_n, "unit": "checks", "denominator": len(iso_checks), "interval": None},
        "partition-overlap-count": {"value": overlap, "unit": "markets", "denominator": None, "interval": None},
    }
    result = {
        "experimentId": "GF-M51", "protocolId": protocol["id"], "protocolVersion": protocol["version"],
        "protocolSha256": sha256(canonical(protocol)), "stage": stage, "seed": seed,
        "producerVersions": dict(VERSIONS), "generatorVersion": dgp.VERSION,
        "generatorParamsSha256": sha256(canonical(dgp.PARAMS)),
        "producerSha256": {m: sha256((HERE.parent / "services" / "quant-engine" / (m.replace(".", "/") + ".py")).read_text())
                           for m in VERSIONS},
        "datasetSha256": {k: sha256(canonical([m["bars"] for m in pop])) for k, pop in pops.items()},
        "population": {k: {"world": parts[k]["world"], "markets": len(pop), "bars": len(pop[0]["bars"]),
                           "rolls": sum(b["rollFromClose"] is not None for b in pop[0]["bars"])} for k, pop in pops.items()},
        "selection": {"grid": grid, "chosen": params, "rule": protocol["selection"]["rule"], "trainingErrors": training_errors},
        "holdout": {"parameters": params, "trend": describe(trend), "null": {**describe(null), "interval": null_interval},
                    "numericalErrors": dict(errors["numerical"]), "unexpected": errors["unexpected"][:20],
                    "plantOutcomes": dict(Counter(f"{d['plant']}:{d['got']}" for d in plant_details))},
        "checks": {"isolation": iso_checks, "plants": len(plant_details)},
        "bootstrap": {**protocol["bootstrap"], "clusters": clusters},
        "notComputed": {"orders": "research simulation; no orders", "slippage": "only the declared turnover cost"},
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
                      "criteria": result["contract"]["criterionOutcomes"], "selection": result["selection"],
                      "primary": result["metrics"]["sharpe-difference"], "holdout": result["holdout"],
                      "compute": result["compute"]}, indent=1))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
