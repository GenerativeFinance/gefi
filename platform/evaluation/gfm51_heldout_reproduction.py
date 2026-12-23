"""GF-M51 (#163): read-only reproduction of a retained attempt's held-out outcomes.

A retained attempt records the held-out summaries (Sharpe difference and its market-bootstrap interval, drawdown,
turnover, net returns) but not per-market rows. This module regenerates the held-out partitions from the registered
generator and seed, scores them with the retained chosen parameters through the experiment's own `score_market`,
and compares every recorded held-out figure with the retained attempt. It also recomputes each market's maximum
drawdown and turnover independently of the producer, from the experiment's exact-rational replay.

It never writes, appends to or edits an attempt, protocol or producer. A mismatch is reported, not repaired: the
retained attempt is the historical record. Training selection is not rerun (the retained grid and its selection
rule are checked by `test_gfm51_trend_experiment.py`), and the truncation look-ahead counts are not rerun because
they consume the truncation random stream; both stay as recorded.

Usage (from platform/):
  PYTHONPATH=evaluation:services/quant-engine python3 evaluation/gfm51_heldout_reproduction.py --stage final
  PYTHONPATH=evaluation:services/quant-engine python3 evaluation/gfm51_heldout_reproduction.py --stage development

The final stage regenerates the final seed, so it belongs to the scheduled/release tier, not pull-request CI.
"""
from __future__ import annotations

import argparse
from collections import Counter
from fractions import Fraction as F
import json
import statistics
import sys

import gfm51_trend_experiment as x
import synthetic_futures_trend_dgp as dgp

WORLDS = {"holdout": "trend", "nullHoldout": "null"}
SUMMARY_FIELDS = ("markets", "meanSharpeDifference", "meanStrategySharpe", "meanBuyAndHoldSharpe", "marketsStrategyBetter",
                  "medianNetReturn", "medianBuyAndHoldNetReturn", "medianMaxDrawdown", "meanTurnover")
FLOAT_TOL = 1e-12
EXACT_TOL = F(1, 10**12)  # producer drawdown is a 12-place decimal string


def attempt(stage, number=1):
    return json.loads((x.RESULTS / f"{stage}-attempt-{number}.json").read_text())


def independent_drawdown(nets):
    curve, peak, worst = F(1), F(1), F(0)
    for r in nets:
        curve *= 1 + r
        peak = max(peak, curve)
        worst = max(worst, 1 - curve / peak)
    return worst


def reproduce(stage, worlds=tuple(WORLDS), number=1, retained=None):
    """Return {"mismatches": [...], "compared": n, ...}; never writes anything.

    `retained` defaults to the stored attempt file; tests pass an in-memory copy.
    """
    retained = attempt(stage, number) if retained is None else retained
    protocol = json.loads(x.PROTOCOL.read_text())
    mismatches, compared = [], 0

    def same(name, got, want, tol=None):
        nonlocal compared
        compared += 1
        if tol is None or got is None or want is None:
            ok = got == want
        else:
            ok = abs(got - want) <= tol
        if not ok:
            mismatches.append({"field": name, "reproduced": got, "retained": want})

    # Identity first: a different protocol, generator or producer cannot reproduce this record.
    same("protocolSha256", x.sha256(x.canonical(protocol)), retained["protocolSha256"])
    same("generatorVersion", dgp.VERSION, retained["generatorVersion"])
    same("generatorParamsSha256", x.sha256(x.canonical(dgp.PARAMS)), retained["generatorParamsSha256"])
    for module, digest in retained["producerSha256"].items():
        path = x.HERE.parent / "services" / "quant-engine" / (module.replace(".", "/") + ".py")
        same(f"producerSha256.{module}", x.sha256(path.read_text()), digest)
    if mismatches:
        return {"stage": stage, "attempt": number, "compared": compared, "mismatches": mismatches, "reproduced": None}

    seed = protocol["dgp"]["seeds"][stage]
    params = retained["selection"]["chosen"]
    same("holdout.parameters", retained["holdout"]["parameters"], params)
    reproduced = {}
    for part in worlds:
        spec = protocol["partitions"][part]
        pop = dgp.population(spec["world"], spec["prefix"], seed, spec["markets"])
        same(f"datasetSha256.{part}", x.sha256(x.canonical([m["bars"] for m in pop])), retained["datasetSha256"][part])
        errors = {"numerical": Counter(), "unexpected": []}
        rows, drawdown_mismatch, charged, last_bar = [], 0, [], []
        for m in pop:
            row = x.score_market(protocol, m, params, errors, checks=False)
            if row is None:
                continue
            rows.append(row)
            r = x.replay(protocol, m["bars"], params)
            drawdown_mismatch += abs(F(row["maxDrawdown"]) - independent_drawdown(r["strategy"])) > EXACT_TOL
            # Turnover the producer actually charges: changes up to the last held interval (bars 0..n-2).
            charged.append(float(sum(abs(a - b) for a, b in zip(r["weights"][:-1], [F(0)] + r["weights"][:-2]))))
            if charged[-1] != row["turnover"]:
                last_bar.append({"market": m["id"], "recordedTurnover": row["turnover"], "chargedTurnover": charged[-1]})
        same(f"{part}.independentDrawdownMismatches", drawdown_mismatch, 0)
        if not retained["holdout"]["numericalErrors"]:  # the retained record pools both worlds
            same(f"{part}.numericalErrors", dict(errors["numerical"]), {})
        same(f"{part}.unexpected", errors["unexpected"], [])
        summary = {
            "markets": len(rows),
            "meanSharpeDifference": statistics.mean(r["sharpeDifference"] for r in rows),
            "meanStrategySharpe": statistics.mean(r["sharpe"] for r in rows),
            "meanBuyAndHoldSharpe": statistics.mean(r["holdSharpe"] for r in rows),
            "marketsStrategyBetter": sum(r["sharpeDifference"] > 0 for r in rows),
            "medianNetReturn": statistics.median(r["netReturn"] for r in rows),
            "medianBuyAndHoldNetReturn": statistics.median(r["holdNetReturn"] for r in rows),
            "medianMaxDrawdown": statistics.median(r["maxDrawdown"] for r in rows),
            "meanTurnover": statistics.mean(r["turnover"] for r in rows),
        }
        want = retained["holdout"][WORLDS[part]]
        for key in SUMMARY_FIELDS:
            same(f"holdout.{WORLDS[part]}.{key}", summary[key], want[key],
                 FLOAT_TOL if isinstance(want[key], float) else None)
        interval, clusters = x.bootstrap([r["sharpeDifference"] for r in rows], protocol["bootstrap"])
        if part == "holdout":
            metric = retained["metrics"]["sharpe-difference"]
            same("metrics.sharpe-difference.value", summary["meanSharpeDifference"], metric["value"], FLOAT_TOL)
            same("metrics.sharpe-difference.denominator", len(rows), metric["denominator"])
            same("metrics.sharpe-difference.interval.lower", interval["lower"], metric["interval"]["lower"], FLOAT_TOL)
            same("metrics.sharpe-difference.interval.upper", interval["upper"], metric["interval"]["upper"], FLOAT_TOL)
            same("bootstrap.clusters", clusters, retained["bootstrap"]["clusters"])
            criterion = next(c for c in protocol["criteria"] if c["metricId"] == "sharpe-difference")
            outcome = x.criterion_outcome(criterion, {"id": "sharpe-difference", "value": summary["meanSharpeDifference"],
                                                      "unit": metric["unit"], "interval": [interval["lower"], interval["upper"]]})
            same("contract.criterionOutcomes.sharpe-difference", outcome,
                 retained["contract"]["criterionOutcomes"]["sharpe-difference"])
        else:
            same("holdout.null.interval.lower", interval["lower"], want["interval"]["lower"], FLOAT_TOL)
            same("holdout.null.interval.upper", interval["upper"], want["interval"]["upper"], FLOAT_TOL)
        # Finding, not a mismatch: the runner's descriptive turnover also counts an exposure change on the final
        # bar, which is never held and never charged. The retained figure stays as recorded.
        reproduced[part] = {**summary, "interval": interval, "meanChargedTurnover": statistics.mean(charged),
                            "marketsCountingUnchargedFinalBarChange": last_bar}
    return {"stage": stage, "attempt": number, "compared": compared, "mismatches": mismatches, "reproduced": reproduced}


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--stage", choices=("development", "final"), required=True)
    parser.add_argument("--attempt", type=int, default=1)
    args = parser.parse_args(argv)
    report = reproduce(args.stage, number=args.attempt)
    print(json.dumps(report, indent=2, sort_keys=True, default=float))
    return 1 if report["mismatches"] else 0


if __name__ == "__main__":
    sys.exit(main())
