"""GF-M02 (#115): registered out-of-sample minimum-variance experiment.

Runs `protocols/gfm02-min-variance-v1.json` on the synthetic universes of `synthetic_asset_returns_dgp.py`:

* `development`: development seed. Exercises the pipeline; nothing is tuned on it.
* `final`: final seed, from a clean committed tree whose producer and generator versions equal the
  registered ones. Attempts are appended and never overwritten.

`gefi_quant.portfolio_optimiser` is used unchanged. This runner chooses the estimation window and ridge
on the training half of every universe, rebalances every six months on the held-out half with
long-only minimum-variance weights from a trailing sample covariance, compares realised variance with
the equal-weight portfolio under a universe bootstrap, runs the exactness and refusal checks and writes
the #73 contract. Results describe the synthetic population only.

Usage (from platform/):
  PYTHONPATH=evaluation:services/quant-engine python3 evaluation/gfm02_portfolio_experiment.py --stage development
  PYTHONPATH=evaluation:services/quant-engine python3 evaluation/gfm02_portfolio_experiment.py --stage final
"""
from __future__ import annotations

import argparse
import copy
import json
import math
import platform
import random
import re
import resource
import statistics
import sys
import time
from collections import Counter
from datetime import date, timedelta
from fractions import Fraction as F
from pathlib import Path

import synthetic_asset_returns_dgp as dgp
from cashflow_generator_experiment import canonical, contract_status, criterion_outcome, git, next_attempt, sha256

from gefi_quant import portfolio_optimiser as po
from gefi_quant.cash import NumericalError

HERE = Path(__file__).resolve().parent
PROTOCOL = HERE / "protocols" / "gfm02-min-variance-v1.json"
RESULTS = HERE / "results" / "gfm02-min-variance"
SOURCE = HERE.parent / "services" / "quant-engine" / "gefi_quant" / "portfolio_optimiser.py"
VERSIONS = {"gefi_quant.portfolio_optimiser": re.search(r"'GF-M02', '([^']+)'", SOURCE.read_text()).group(1)}
IDS = ["A1", "A2", "A3", "A4"]


def dec(x):
    return f"{x:.12f}"


def month_start(start, k):
    y, m = divmod(start.month - 1 + k, 12)
    return date(start.year + y, m + 1, 1)


def covariance(window):
    n = len(window[0])
    means = [sum(col) / len(window) for col in zip(*window)]
    q = [[0.0] * n for _ in range(n)]
    for i in range(n):
        for j in range(i, n):
            q[i][j] = q[j][i] = sum((r[i] - means[i]) * (r[j] - means[j]) for r in window) / (len(window) - 1)
    return [[dec(v) for v in row] for row in q]


def optimiser_input(protocol, returns, t, window, ridge_k, upper=None, assurance="none"):
    """Weights decided at the start of month t from months [t - window, t) only."""
    cal = protocol["calendar"]
    start = date.fromisoformat(cal["firstMonth"])
    as_of, nxt = month_start(start, t), month_start(start, t + 1)
    cov = covariance(returns[t - window:t])
    ridge = dec(ridge_k * sum(float(cov[i][i]) for i in range(4)) / 4)
    period = {"start": as_of.isoformat(), "endExclusive": nxt.isoformat(), "returnType": "simple"}
    u = protocol["model"]["upper"] if upper is None else upper
    return {"market": {"currency": "USD", "minorDigits": 2, "asOfDate": as_of.isoformat(), "period": period,
                       "covarianceAsOfDate": (as_of - timedelta(days=1)).isoformat(), "covariancePeriod": dict(period),
                       "returnUnit": "decimal_return", "covarianceUnit": "decimal_return_squared",
                       "assetIds": list(IDS), "assetCurrencies": ["USD"] * 4, "expectedReturns": ["0"] * 4,
                       "covarianceAssetIds": list(IDS), "covariance": cov,
                       "expectedReturnsSourceId": "unused-minimum-variance", "covarianceSourceId": f"trailing-{window}m",
                       "ridge": ridge},
            "capitalMinor": protocol["model"]["capitalMinor"], "objective": "minimum_variance", "riskAversion": "2",
            "limits": {"lower": ["0"] * 4, "upper": [u] * 4, "groups": [], "currentWeights": None, "maxTurnover": None},
            "requestedAssurance": assurance}


def call(cfg, errors):
    try:
        return po.portfolio_optimiser(cfg)
    except NumericalError as e:
        errors["numerical"][getattr(e, "code", str(e))] += 1
    except Exception as e:  # noqa: BLE001 - every other exception is an invariant failure
        errors["unexpected"].append(f"{type(e).__name__}: {e}")
    return None


def fr(r):
    return F(int(r["numerator"]), int(r["denominator"]))


def weights(out):
    return [fr(x["weight"]) for x in out["weights"]]


def matrix(cfg, effective):
    q = [[F(v) for v in row] for row in cfg["market"]["covariance"]]
    if effective:
        k = F(cfg["market"]["ridge"])
        q = [[q[i][j] + (k if i == j else 0) for j in range(4)] for i in range(4)]
    return q


def quad(w, q):
    return sum(w[i] * q[i][j] * w[j] for i in range(4) for j in range(4))


def exactness(cfg, out):
    """Budget/bound, KKT and variance-identity violations of one optimal result, in exact rationals."""
    w = weights(out)
    upper = [F(u) for u in cfg["limits"]["upper"]]
    bad = []
    if sum(w) != 1 or any(x < 0 or x > u for x, u in zip(w, upper)):
        bad.append("budget_or_bound")
    qe = matrix(cfg, True)
    g = [sum(qe[i][j] * w[j] for j in range(4)) for i in range(4)]
    # min w'Qw s.t. sum w = 1, 0 <= w <= u: optimal iff max g over w>0 <= min g over w<u.
    if max(g[i] for i in range(4) if w[i] > 0) > min(g[i] for i in range(4) if w[i] < upper[i]):
        bad.append("kkt")
    if fr(out["variance"]) != quad(w, matrix(cfg, False)) or fr(out["effectiveVariance"]) != quad(w, qe):
        bad.append("variance_identity")
    return bad


def plants(cfg, previous, cap_text, errors):
    """Refusal plants (previous is None, first holdout rebalance) or the turnover plant (second rebalance).
    Returns (refusal failures, turnover failures, details)."""
    out = []

    def expect_code(name, alter, code):
        c = copy.deepcopy(cfg)
        alter(c)
        try:
            po.portfolio_optimiser(c)
            got = "no_error"
        except NumericalError as e:
            got = getattr(e, "code", str(e))
        except Exception as e:  # noqa: BLE001
            got = f"unexpected:{type(e).__name__}"
            errors["unexpected"].append(f"plant {name}: {type(e).__name__}: {e}")
        out.append({"plant": name, "expected": code, "got": got, "ok": got == code})

    def asym(c):
        c["market"]["covariance"][0][1] = dec(float(c["market"]["covariance"][0][1]) + 1e-6)

    def not_psd(c):
        q = c["market"]["covariance"]
        q[0][1] = q[1][0] = dec(1.05 * math.sqrt(float(q[0][0]) * float(q[1][1])))

    def future(c):
        c["market"]["covarianceAsOfDate"] = (date.fromisoformat(c["market"]["asOfDate"]) + timedelta(days=1)).isoformat()

    if previous is None:
        expect_code("asymmetric_covariance", asym, "COVARIANCE_ASYMMETRIC")
        expect_code("non_psd_covariance", not_psd, "COVARIANCE_NOT_PSD")
        expect_code("covariance_after_as_of", future, "FUTURE_COVARIANCE")
        c = copy.deepcopy(cfg)
        c["limits"]["lower"] = ["0.3"] * 4
        r = call(c, errors)
        out.append({"plant": "infeasible_lower_bounds", "expected": "infeasible",
                    "got": None if r is None else r["computationStatus"], "ok": r is not None and r["computationStatus"] == "infeasible"})
    turnover_bad = 0
    if previous is not None:
        c = copy.deepcopy(cfg)
        cap = F(cap_text)
        c["limits"]["currentWeights"] = previous
        c["limits"]["maxTurnover"] = cap_text
        r = call(c, errors)
        cur = [F(x) for x in previous]
        ok = r is not None and r["computationStatus"] == "optimal" and \
            sum(abs(a - b) for a, b in zip(weights(r), cur)) / 2 <= cap and fr(r["oneWayTurnover"]) <= cap
        turnover_bad = 0 if ok else 1
        out.append({"plant": "turnover_cap", "expected": f"turnover <= {cap_text}", "got": None if r is None else r["computationStatus"], "ok": ok})
    return sum(not x["ok"] for x in out if x["plant"] != "turnover_cap"), turnover_bad, out


def current_weights(w):
    """Previous weights as 12-place decimals summing to exactly 1: floor each to 1e-12, the largest absorbs the rest."""
    scale = 10 ** 12
    units = [math.floor(x * scale) for x in w]
    units[max(range(4), key=lambda i: w[i])] += scale - sum(units)
    return [f"{u // scale}.{u % scale:012d}" for u in units]


def realised(returns, months, w):
    """Constant-mix portfolio returns over the given months."""
    return [sum(float(a) * r for a, r in zip(w, returns[m])) for m in months]


def rel_reduction(model, base):
    return 1 - statistics.variance(model) / statistics.variance(base)


def run_universe(protocol, uni, rebalances, window, ridge_k, errors, checks):
    returns = uni["returns"]
    hold = protocol["calendar"]["holdMonths"]
    series = {"model": [], "equal": [], "inverseVariance": [], "capped": []}
    months, turnover, max_w, zeros, predicted = [], [], [], 0, []
    check = {"exactness": [], "planted": 0, "turnover": 0, "plantDetails": [], "capped": []}
    prev_w = prev_dec = None
    for k, t in enumerate(rebalances):
        cfg = optimiser_input(protocol, returns, t, window, ridge_k)
        out = call(cfg, errors)
        if out is None or out["computationStatus"] != "optimal":
            return None, check
        w = weights(out)
        hm = list(range(t, t + hold))
        months += hm
        series["model"] += realised(returns, hm, w)
        series["equal"] += realised(returns, hm, [F(1, 4)] * 4)
        iv = [1 / F(cfg["market"]["covariance"][i][i]) for i in range(4)]
        series["inverseVariance"] += realised(returns, hm, [x / sum(iv) for x in iv])
        if prev_w is not None:
            turnover.append(float(sum(abs(a - b) for a, b in zip(w, prev_w)) / 2))
        max_w.append(float(max(w)))
        zeros += sum(x == 0 for x in w)
        predicted.append(float(fr(out["variance"])))
        if checks:
            capped_cfg = optimiser_input(protocol, returns, t, window, ridge_k, upper=protocol["model"]["cappedUpper"])
            capped = call(capped_cfg, errors)
            if capped is None or capped["computationStatus"] != "optimal":
                return None, check
            series["capped"] += realised(returns, hm, weights(capped))
            check["exactness"] += [f"{t}:model:{b}" for b in exactness(cfg, out)]
            check["exactness"] += [f"{t}:capped:{b}" for b in exactness(capped_cfg, capped)]
            if k == 0 or k == 1:
                p, tb, det = plants(cfg, prev_dec if k == 1 else None, protocol["plants"]["turnoverCap"], errors)
                check["planted"] += p
                check["turnover"] += tb
                check["plantDetails"] += det
        prev_w, prev_dec = w, current_weights(w)
    row = {"months": months, "turnover": turnover, "maxWeight": max_w, "zeroWeights": zeros, "predictedVariance": predicted,
           "reduction": rel_reduction(series["model"], series["equal"]),
           "reductionInverseVariance": rel_reduction(series["inverseVariance"], series["equal"]),
           "reductionModelVsInverseVariance": rel_reduction(series["model"], series["inverseVariance"]),
           "realisedVol": {k: statistics.stdev(v) * math.sqrt(12) for k, v in series.items() if v},
           "stress": None}
    if series["capped"]:
        row["reductionCapped"] = rel_reduction(series["capped"], series["equal"])
    stress = [i for i, m in enumerate(months) if uni["regimes"][m]]
    if len(stress) >= 3:
        row["stress"] = {"months": len(stress),
                         "reduction": rel_reduction([series["model"][i] for i in stress], [series["equal"][i] for i in stress])}
    row["realisedMonthlyVariance"] = statistics.variance(series["model"])
    return row, check


def bootstrap(values, spec):
    if len(values) < spec["minimumClusters"]:
        return None, len(values)
    rng = random.Random(spec["seed"])
    means = sorted(sum(rng.choices(values, k=len(values))) / len(values) for _ in range(spec["replications"]))
    n, alpha = len(means), (1 - F(str(spec["level"]))) / 2
    return {"lower": means[max(0, math.ceil(alpha * n) - 1)], "upper": means[min(n - 1, math.ceil((1 - alpha) * n) - 1)]}, len(values)


def isolation(protocol, uni, rebalance):
    cfg = optimiser_input(protocol, uni["returns"], rebalance, 24, 0, assurance="proof_required")
    out = po.portfolio_optimiser(cfg)
    checks = [{"check": "proof_required:portfolio_optimiser",
               "behaved": out.get("computationStatus") == "blocked" and out.get("code") == "UNSUPPORTED_CAPABILITY"}]
    return sum(not c["behaved"] for c in checks), checks


def rebalances(part, protocol):
    a, b = part["holdMonths"]
    return list(range(a, b, protocol["calendar"]["holdMonths"]))


def run(protocol, stage):
    started, cpu0 = time.perf_counter(), time.process_time()
    seed = protocol["dgp"]["seeds"][stage]
    pop = dgp.population(seed, protocol["dgp"]["universes"])
    parts = protocol["partitions"]
    tr_reb, ho_reb = rebalances(parts["training"], protocol), rebalances(parts["holdout"], protocol)

    grid = []
    for window in protocol["model"]["windowGrid"]:
        for ridge_k in protocol["model"]["ridgeGrid"]:
            errors = {"numerical": Counter(), "unexpected": []}
            red = []
            for uni in pop:
                row, _ = run_universe(protocol, uni, tr_reb, window, F(ridge_k), errors, checks=False)
                if row is not None:
                    red.append(row["reduction"])
            grid.append({"windowMonths": window, "ridgeMultiple": ridge_k, "universes": len(red),
                         "meanReduction": statistics.mean(red) if red else None,
                         "errors": dict(errors["numerical"]), "unexpected": len(errors["unexpected"])})
    order = {(g["windowMonths"], g["ridgeMultiple"]): i for i, g in enumerate(grid)}
    best = max(grid, key=lambda g: (g["meanReduction"] if g["meanReduction"] is not None else float("-inf"),
                                    -g["windowMonths"], -float(F(g["ridgeMultiple"]))))
    window, ridge_k = best["windowMonths"], best["ridgeMultiple"]

    errors = {"numerical": Counter(), "unexpected": []}
    rows, checks = [], []
    for uni in pop:
        row, check = run_universe(protocol, uni, ho_reb, window, F(ridge_k), errors, checks=True)
        rows.append(row)
        checks.append(check)
    done = [r for r in rows if r is not None]
    red = [r["reduction"] for r in done]
    interval, clusters = bootstrap(red, protocol["bootstrap"])
    iv_interval, _ = bootstrap([r["reductionModelVsInverseVariance"] for r in done], protocol["bootstrap"])
    iso_n, iso_checks = isolation(protocol, pop[0], ho_reb[0])
    overlap = len(set(range(*parts["training"]["holdMonths"])) & set(range(*parts["holdout"]["holdMonths"])))
    lookahead = sum(t - window < 0 or t > protocol["dgp"]["months"] - protocol["calendar"]["holdMonths"] for t in tr_reb + ho_reb)
    plant_details = [d for c in checks for d in c["plantDetails"]]

    metrics = {
        "variance-reduction": {"value": statistics.mean(red) if red else None, "unit": "fraction", "denominator": len(red),
                               "interval": interval},
        "optimality-violation-count": {"value": sum(len(c["exactness"]) for c in checks), "unit": "items",
                                       "denominator": 2 * len(ho_reb) * len(pop), "interval": None},
        "planted-refusal-failure-count": {"value": sum(c["planted"] for c in checks), "unit": "plants",
                                          "denominator": sum(d["plant"] != "turnover_cap" for d in plant_details), "interval": None},
        "turnover-cap-violation-count": {"value": sum(c["turnover"] for c in checks), "unit": "plants",
                                         "denominator": sum(d["plant"] == "turnover_cap" for d in plant_details), "interval": None},
        "failed-solve-count": {"value": sum(r is None for r in rows), "unit": "universes", "denominator": len(rows), "interval": None},
        "unexpected-exception-count": {"value": len(errors["unexpected"]), "unit": "calls", "denominator": None, "interval": None},
        "isolation-failure-count": {"value": iso_n, "unit": "checks", "denominator": len(iso_checks), "interval": None},
        "partition-overlap-count": {"value": overlap + lookahead, "unit": "months", "denominator": None, "interval": None},
    }
    vol = lambda key: statistics.mean(r["realisedVol"][key] for r in done) if done else None
    stress = [r["stress"]["reduction"] for r in done if r["stress"]]
    pred = [statistics.mean(r["predictedVariance"]) / r["realisedMonthlyVariance"] for r in done]
    result = {
        "experimentId": "GF-M02", "protocolId": protocol["id"], "protocolVersion": protocol["version"],
        "protocolSha256": sha256(canonical(protocol)), "stage": stage, "seed": seed,
        "producerVersions": dict(VERSIONS), "generatorVersion": dgp.VERSION,
        "generatorParamsSha256": sha256(canonical(dgp.PARAMS)),
        "producerSha256": {m: sha256((HERE.parent / "services" / "quant-engine" / (m.replace(".", "/") + ".py")).read_text())
                           for m in VERSIONS},
        "datasetSha256": sha256(canonical([u["returns"] for u in pop])),
        "population": {"universes": len(pop), "months": protocol["dgp"]["months"],
                       "stressMonthShare": statistics.mean(statistics.mean(u["regimes"]) for u in pop),
                       "annualisedVolRange": [min(statistics.stdev(c) for u in pop for c in zip(*u["returns"])) * math.sqrt(12),
                                              max(statistics.stdev(c) for u in pop for c in zip(*u["returns"])) * math.sqrt(12)]},
        "selection": {"grid": grid, "chosenWindowMonths": window, "chosenRidgeMultiple": ridge_k,
                      "rule": protocol["selection"]["rule"]},
        "holdout": {"windowMonths": window, "ridgeMultiple": ridge_k, "universes": len(rows), "solved": len(done),
                    "rebalancesPerUniverse": len(ho_reb),
                    "meanReduction": metrics["variance-reduction"]["value"],
                    "universesModelBetter": sum(x > 0 for x in red),
                    "meanReductionInverseVarianceVsEqual": statistics.mean(r["reductionInverseVariance"] for r in done) if done else None,
                    "meanReductionModelVsInverseVariance": statistics.mean(r["reductionModelVsInverseVariance"] for r in done) if done else None,
                    "modelVsInverseVarianceInterval": iv_interval,
                    "universesModelBetterThanInverseVariance": sum(r["reductionModelVsInverseVariance"] > 0 for r in done),
                    "meanReductionCappedVsEqual": statistics.mean(r["reductionCapped"] for r in done) if done else None,
                    "meanRealisedAnnualisedVol": {k: vol(k) for k in ("model", "equal", "inverseVariance", "capped")},
                    "stressMonths": {"universes": len(stress), "meanReduction": statistics.mean(stress) if stress else None},
                    "meanOneWayTurnover": statistics.mean(x for r in done for x in r["turnover"]) if done else None,
                    "meanMaxWeight": statistics.mean(x for r in done for x in r["maxWeight"]) if done else None,
                    "zeroWeightShare": sum(r["zeroWeights"] for r in done) / (4 * len(ho_reb) * len(done)) if done else None,
                    "predictedOverRealisedVariance": {"median": statistics.median(pred) if pred else None,
                                                      "min": min(pred) if pred else None, "max": max(pred) if pred else None},
                    "numericalErrors": dict(errors["numerical"]), "unexpected": errors["unexpected"][:20],
                    "optimalityViolations": [v for c in checks for v in c["exactness"]][:20],
                    "plantOutcomes": dict(Counter(f"{d['plant']}:{d['got']}" for d in plant_details))},
        "checks": {"isolation": iso_checks, "plants": len(plant_details), "lookaheadRebalances": lookahead},
        "bootstrap": {**protocol["bootstrap"], "clusters": clusters},
        "notComputed": {"meanVariance": "expected returns are not estimated; only the minimum-variance objective is evaluated",
                        "transactionCosts": "turnover is reported; no cost is charged"},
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
                      "primary": result["metrics"]["variance-reduction"], "holdout": result["holdout"],
                      "compute": result["compute"]}, indent=1))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
