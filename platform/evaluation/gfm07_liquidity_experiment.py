"""GF-M07 (#120): registered liquidity early-warning experiment.

Runs `protocols/gfm07-liquidity-early-warning-v1.json` on the synthetic firms of
`synthetic_liquidity_firms_dgp.py`:

* `development`: development seed. Exercises the pipeline; nothing is tuned on it.
* `final`: final seed, from a clean committed tree whose producer and generator versions equal the
  registered ones. Attempts are appended and never overwritten.

`gefi_quant.liquidity_stress` is used unchanged. For each firm the runner builds the declared ladder,
applies one of the registered stress scenarios, and flags the firm when the stressed ladder stops before
the warning horizon. A cash-plus-collateral over average-net-outflow survival ratio under the same
scenario family is the baseline. Each method chooses its scenario on training firms; on held-out firms
both are scored against the realised stress path by balanced accuracy under a firm bootstrap. The
runner also reconciles every ladder, replays it independently, checks collateral non-duplication,
scenario lineage, severity monotonicity and declared refusals, and writes the #73 contract. Results
describe the synthetic population only.

Usage (from platform/):
  PYTHONPATH=evaluation:services/quant-engine python3 evaluation/gfm07_liquidity_experiment.py --stage development
  PYTHONPATH=evaluation:services/quant-engine python3 evaluation/gfm07_liquidity_experiment.py --stage final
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

import synthetic_liquidity_firms_dgp as dgp
from cashflow_generator_experiment import canonical, contract_status, criterion_outcome, git, next_attempt, sha256

from gefi_quant import liquidity_stress as ls
from gefi_quant.cash import NumericalError

HERE = Path(__file__).resolve().parent
PROTOCOL = HERE / "protocols" / "gfm07-liquidity-early-warning-v1.json"
RESULTS = HERE / "results" / "gfm07-liquidity-early-warning"
SOURCE = HERE.parent / "services" / "quant-engine" / "gefi_quant" / "liquidity_stress.py"
VERSIONS = {"gefi_quant.liquidity_stress": re.search(r"'GF-M07', '([^']+)'", SOURCE.read_text()).group(1)}


def scenario(protocol, level):
    s = protocol["scenarios"][level]
    return {"id": s["id"], "ownerId": "gfm07-experiment", "sourceId": "gfm07-protocol-v1",
            "effectiveDate": dgp.PARAMS["asOf"], "inflowMultiplier": s["inflowMultiplier"],
            "outflowMultiplier": s["outflowMultiplier"], "inflowDelayDays": s["inflowDelayDays"],
            "collateralHaircut": s["collateralHaircut"]}


def ladder_input(protocol, f, level, assurance="none"):
    start = date.fromisoformat(dgp.PARAMS["asOf"])
    return {"currency": "USD", "minorDigits": 2, "asOfDate": start.isoformat(),
            "horizonEndExclusive": (start + timedelta(days=dgp.PARAMS["horizonDays"])).isoformat(),
            "openingCashMinor": f["openingCashMinor"], "openingRestrictedMinor": f["openingRestrictedMinor"],
            "flows": copy.deepcopy(f["flows"]), "collateral": copy.deepcopy(f["collateral"]),
            "scenario": scenario(protocol, level), "settlementOrder": protocol["ladder"]["settlementOrder"],
            "requestedAssurance": assurance}


def call(cfg, errors):
    try:
        return ls.liquidity_stress(cfg)
    except NumericalError as e:
        errors["numerical"][getattr(e, "code", str(e))] += 1
    except Exception as e:  # noqa: BLE001 - every other exception is an invariant failure
        errors["unexpected"].append(f"{type(e).__name__}: {e}")
    return None


def baseline_days(protocol, f, level):
    """Survival ratio: (free cash + stressed usable collateral) / stressed average daily net free outflow."""
    s = protocol["scenarios"][level]
    m_in, m_out, cut = F(s["inflowMultiplier"]), F(s["outflowMultiplier"]), F(s["collateralHaircut"])
    h = dgp.PARAMS["horizonDays"]
    liquid = F(int(f["openingCashMinor"]))
    for c in f["collateral"]:
        if not c["pledged"] and c["monetizationDate"] is not None:
            liquid += int(c["faceMinor"]) * (1 - cut) * m_in
    out = sum(int(e["amountMinor"]) for e in f["flows"] if e["kind"] == "outflow" and e["account"] == "free")
    inn = sum(int(e["amountMinor"]) for e in f["flows"] if e["kind"] == "inflow" and e["account"] == "free")
    net = (out * m_out - inn * m_in) / h
    return None if net <= 0 else liquid / net


def flags(protocol, f, level, out):
    horizon = protocol["warning"]["horizonDays"]
    b = baseline_days(protocol, f, level)
    return {"ladder": out["daysCovered"] < horizon, "baseline": b is not None and b < horizon}


def balanced_accuracy(pred, truth):
    tp = sum(p and t for p, t in zip(pred, truth))
    tn = sum(not p and not t for p, t in zip(pred, truth))
    pos, neg = sum(truth), len(truth) - sum(truth)
    if not pos or not neg:
        return None
    return (tp / pos + tn / neg) / 2


def confusion(pred, truth):
    return {"truePositive": sum(p and t for p, t in zip(pred, truth)), "falsePositive": sum(p and not t for p, t in zip(pred, truth)),
            "falseNegative": sum(t and not p for p, t in zip(pred, truth)), "trueNegative": sum(not p and not t for p, t in zip(pred, truth))}


# ---- independent checks -------------------------------------------------------------------------

def reconciliation(cfg, out):
    """Per-day opening + inflows - outflows = closing on both pools, chained across days."""
    bad = 0
    free, restricted = int(cfg["openingCashMinor"]), int(cfg["openingRestrictedMinor"])
    for row in out["periods"]:
        for pool, opening in (("free", free), ("restricted", restricted)):
            r = row[pool]
            o, i, p, c = (int(r[k]) for k in ("openingMinor", "availableInflowsMinor", "paidOutflowsMinor", "closingMinor"))
            bad += (o != opening) + (o + i - p != c)
        free, restricted = int(row["free"]["closingMinor"]), int(row["restricted"]["closingMinor"])
    bad += (str(free) != out["closingFreeMinor"]) + (str(restricted) != out["closingRestrictedMinor"])
    return bad


def replay(cfg):
    """The declared ladder rules re-implemented from the protocol text, independent of the producer."""
    s = cfg["scenario"]
    m_in, m_out, cut, delay = F(s["inflowMultiplier"]), F(s["outflowMultiplier"]), F(s["collateralHaircut"]), int(s["inflowDelayDays"])
    start, end = date.fromisoformat(cfg["asOfDate"]), date.fromisoformat(cfg["horizonEndExclusive"])
    ev = []
    for c in cfg["collateral"]:
        if c["pledged"] or c["monetizationDate"] is None:
            continue
        when = date.fromisoformat(c["monetizationDate"]) + timedelta(days=delay)
        if when < end:
            raw = int(c["faceMinor"]) * (1 - cut) * m_in
            ev.append((when, "inflow", "free", raw.numerator // raw.denominator, c["id"]))
    for e in cfg["flows"]:
        mult = m_in if e["kind"] == "inflow" else m_out if e["kind"] == "outflow" else F(1)
        when = date.fromisoformat(e["settlementDate"]) + timedelta(days=delay if e["kind"] == "inflow" else 0)
        ev.append((when, e["kind"], e["account"], round(int(e["amountMinor"]) * mult), e["id"]))
    order = {"inflow": 0, "release_restricted": 1, "outflow": 2} if cfg["settlementOrder"] == "inflows_before_outflows" \
        else {"outflow": 0, "release_restricted": 1, "inflow": 2}
    ev.sort(key=lambda e: (e[0], order[e[1]], e[4]))
    free, restricted = int(cfg["openingCashMinor"]), int(cfg["openingRestrictedMinor"])
    for when, kind, account, amount, eid in ev:
        if when >= end:
            break
        if kind == "inflow":
            if account == "free":
                free += amount
            else:
                restricted += amount
            continue
        bal = free if account == "free" else restricted
        if amount > bal:
            return {"daysCovered": (when - start).days, "first": (eid, when.isoformat(), str(amount - bal)),
                    "closing": (free, restricted)}
        if kind == "release_restricted":
            restricted -= amount
            free += amount
        elif account == "free":
            free -= amount
        else:
            restricted -= amount
    return {"daysCovered": (end - start).days, "first": None, "closing": (free, restricted)}


def replay_mismatches(cfg, out):
    r = replay(cfg)
    first = out["firstUnmetObligation"]
    got = None if first is None else (first["id"], first["date"], first["gapMinor"])
    return (r["daysCovered"] != out["daysCovered"]) + (r["first"] != got) + \
        (r["closing"] != (int(out["closingFreeMinor"]), int(out["closingRestrictedMinor"])))


def collateral_duplicates(cfg, out):
    """Each collateral settles at most once, pledged or uninstructed collateral never, at its declared proceeds."""
    by_id = {c["id"]: c for c in cfg["collateral"]}
    rows = {r["id"]: r for r in out["collateral"]}
    settled = Counter(i for p in out["periods"] for i in p["settledIds"] if i in by_id)
    bad = sum(n > 1 for n in settled.values())
    for cid, c in by_id.items():
        if (c["pledged"] or c["monetizationDate"] is None) and settled[cid]:
            bad += 1
        if settled[cid] and rows[cid]["state"] != "monetized_once":
            bad += 1
    return bad


def plants(protocol, f, errors):
    """Declared refusals on altered inputs; returns (failures, details)."""
    details = []

    def expect(name, alter, code):
        cfg = ladder_input(protocol, f, 0)
        alter(cfg)
        try:
            ls.liquidity_stress(cfg)
            got = "no_error"
        except NumericalError as e:
            got = getattr(e, "code", str(e))
        except Exception as e:  # noqa: BLE001
            got = f"unexpected:{type(e).__name__}"
            errors["unexpected"].append(f"plant {name}: {type(e).__name__}: {e}")
        details.append({"plant": name, "expected": code, "got": got, "ok": got == code})

    def collateral_on_flow(c):
        c["flows"][0]["collateralId"] = "C-any"

    def inflow_from_collateral_source(c):
        if not c["collateral"]:
            c["collateral"].append({"id": "PLANT-C", "currency": "USD", "faceMinor": "100", "pledged": False,
                                    "maturityDate": c["asOfDate"], "monetizationDate": None, "fundingSourceId": "PLANT-repo"})
        c["flows"].append({"id": "PLANT-E", "currency": "USD", "settlementDate": c["asOfDate"], "kind": "inflow",
                           "account": "free", "amountMinor": "1", "sourceId": c["collateral"][0]["fundingSourceId"],
                           "collateralId": None})

    def shared_funding_source(c):
        base = {"currency": "USD", "faceMinor": "100", "pledged": False, "maturityDate": c["asOfDate"],
                "monetizationDate": None, "fundingSourceId": "PLANT-shared"}
        c["collateral"] = [{**base, "id": "PLANT-C1"}, {**base, "id": "PLANT-C2"}]

    def future_policy(c):
        c["scenario"]["effectiveDate"] = (date.fromisoformat(c["asOfDate"]) + timedelta(days=1)).isoformat()

    expect("flow_names_collateral", collateral_on_flow, "DUPLICATE_COLLATERAL_CAPACITY")
    expect("inflow_reuses_collateral_source", inflow_from_collateral_source, "DUPLICATE_COLLATERAL_CAPACITY")
    expect("two_collateral_one_source", shared_funding_source, "DUPLICATE_COLLATERAL_CAPACITY")
    expect("scenario_effective_after_as_of", future_policy, "FUTURE_POLICY")
    return sum(not d["ok"] for d in details), details


def bootstrap(rows, spec):
    if len(rows) < spec["minimumClusters"]:
        return None, len(rows)
    rng = random.Random(spec["seed"])
    diffs = []
    for _ in range(spec["replications"]):
        draw = rng.choices(rows, k=len(rows))
        truth = [r["realisedFail"] for r in draw]
        a = balanced_accuracy([r["ladderFlag"] for r in draw], truth)
        b = balanced_accuracy([r["baselineFlag"] for r in draw], truth)
        diffs.append((a or 0.5) - (b or 0.5))
    diffs.sort()
    n, alpha = len(diffs), (1 - F(str(spec["level"]))) / 2
    return {"lower": diffs[max(0, math.ceil(alpha * n) - 1)], "upper": diffs[min(n - 1, math.ceil((1 - alpha) * n) - 1)]}, len(rows)


def isolation(protocol, f):
    out = ls.liquidity_stress(ladder_input(protocol, f, 0, "proof_required"))
    checks = [{"check": "proof_required:liquidity_stress",
               "behaved": out.get("computationStatus") == "blocked" and out.get("code") == "UNSUPPORTED_CAPABILITY"}]
    return sum(not c["behaved"] for c in checks), checks


def run(protocol, stage):
    started, cpu0 = time.perf_counter(), time.process_time()
    seed = protocol["dgp"]["seeds"][stage]
    parts = protocol["partitions"]
    pops = {k: dgp.population(parts[k]["prefix"], seed, parts[k]["firms"]) for k in ("training", "holdout")}
    real = {k: {f["id"]: dgp.realise(seed, f, protocol["ladder"]["settlementOrder"]) for f in pop} for k, pop in pops.items()}
    horizon = protocol["warning"]["horizonDays"]
    levels = range(len(protocol["scenarios"]))

    # training: every level, both methods
    errors = {"numerical": Counter(), "unexpected": []}
    grid = []
    for level in levels:
        lf, bf, truth = [], [], []
        for f in pops["training"]:
            out = call(ladder_input(protocol, f, level), errors)
            if out is None:
                continue
            fl = flags(protocol, f, level, out)
            lf.append(fl["ladder"])
            bf.append(fl["baseline"])
            truth.append(real["training"][f["id"]]["daysCovered"] < horizon)
        grid.append({"level": level, "scenarioId": protocol["scenarios"][level]["id"], "firms": len(truth),
                     "ladderBalancedAccuracy": balanced_accuracy(lf, truth),
                     "baselineBalancedAccuracy": balanced_accuracy(bf, truth),
                     "ladderFlagged": sum(lf), "baselineFlagged": sum(bf), "realisedFailures": sum(truth)})
    pick = lambda key: max(levels, key=lambda i: (grid[i][key] if grid[i][key] is not None else -1, -i))
    ladder_level, base_level = pick("ladderBalancedAccuracy"), pick("baselineBalancedAccuracy")
    training_errors = {"numerical": dict(errors["numerical"]), "unexpected": len(errors["unexpected"])}

    # holdout
    errors = {"numerical": Counter(), "unexpected": []}
    rows, recon, rep, dup, lineage, mono, sens = [], 0, 0, 0, 0, 0, {i: [] for i in levels}
    for f in pops["holdout"]:
        outs = {}
        for level in levels:
            cfg = ladder_input(protocol, f, level)
            out = call(cfg, errors)
            if out is None:
                continue
            outs[level] = out
            recon += reconciliation(cfg, out)
            rep += replay_mismatches(cfg, out)
            dup += collateral_duplicates(cfg, out)
            lineage += out["scenario"] != cfg["scenario"]
            sens[level].append(out["daysCovered"])
        days = [outs[i]["daysCovered"] for i in levels if i in outs]
        mono += sum(a < b for a, b in zip(days, days[1:]))
        if ladder_level not in outs:
            continue
        r = real["holdout"][f["id"]]
        b = baseline_days(protocol, f, base_level)
        rows.append({"id": f["id"], "severity": f["severity"], "realisedDays": r["daysCovered"],
                     "realisedFail": r["daysCovered"] < horizon, "projectedDays": outs[ladder_level]["daysCovered"],
                     "ladderFlag": outs[ladder_level]["daysCovered"] < horizon,
                     "baselineDays": None if b is None else float(b), "baselineFlag": b is not None and b < horizon,
                     "minCoverage": min((float(F(int(p["contractualCoverageRatio"]["numerator"]), int(p["contractualCoverageRatio"]["denominator"])))
                                         for p in outs[ladder_level]["periods"] if p["contractualCoverageRatio"]), default=None),
                     "realisedCounts": r["counts"]})
    truth = [r["realisedFail"] for r in rows]
    ba_l = balanced_accuracy([r["ladderFlag"] for r in rows], truth)
    ba_b = balanced_accuracy([r["baselineFlag"] for r in rows], truth)
    interval, clusters = bootstrap(rows, protocol["bootstrap"])
    plant_fail, plant_details = 0, []
    for f in pops["holdout"][:protocol["plants"]["firms"]]:
        n, d = plants(protocol, f, errors)
        plant_fail += n
        plant_details += d
    iso_n, iso_checks = isolation(protocol, pops["holdout"][0])
    overlap = len({f["id"] for f in pops["training"]} & {f["id"] for f in pops["holdout"]}) + \
        len({e["sourceId"] for f in pops["training"] for e in f["flows"]} & {e["sourceId"] for f in pops["holdout"] for e in f["flows"]})
    calls = sum(len(v) for v in sens.values())

    metrics = {
        "balanced-accuracy-difference": {"value": None if ba_l is None or ba_b is None else ba_l - ba_b, "unit": "balanced_accuracy",
                                         "denominator": len(rows), "interval": interval},
        "reconciliation-mismatch-count": {"value": recon, "unit": "items", "denominator": calls, "interval": None},
        "replay-mismatch-count": {"value": rep, "unit": "items", "denominator": 3 * calls, "interval": None},
        "collateral-duplication-count": {"value": dup, "unit": "items", "denominator": calls, "interval": None},
        "scenario-lineage-mismatch-count": {"value": lineage, "unit": "ladders", "denominator": calls, "interval": None},
        "severity-monotonicity-violation-count": {"value": mono, "unit": "pairs", "denominator": len(pops["holdout"]) * (len(levels) - 1), "interval": None},
        "planted-refusal-failure-count": {"value": plant_fail, "unit": "plants", "denominator": len(plant_details), "interval": None},
        "unexpected-exception-count": {"value": len(errors["unexpected"]), "unit": "calls", "denominator": None, "interval": None},
        "isolation-failure-count": {"value": iso_n, "unit": "checks", "denominator": len(iso_checks), "interval": None},
        "partition-overlap-count": {"value": overlap, "unit": "items", "denominator": None, "interval": None},
    }
    fails = [r for r in rows if r["realisedFail"]]
    projected_after_realised = sum(r["projectedDays"] > r["realisedDays"] for r in rows)
    result = {
        "experimentId": "GF-M07", "protocolId": protocol["id"], "protocolVersion": protocol["version"],
        "protocolSha256": sha256(canonical(protocol)), "stage": stage, "seed": seed,
        "producerVersions": dict(VERSIONS), "generatorVersion": dgp.VERSION,
        "generatorParamsSha256": sha256(canonical(dgp.PARAMS)),
        "producerSha256": {m: sha256(SOURCE.read_text()) for m in VERSIONS},
        "datasetSha256": {k: sha256(canonical(pop)) for k, pop in pops.items()},
        "population": {k: {"firms": len(pop), "flows": sum(len(f["flows"]) for f in pop),
                           "collateral": sum(len(f["collateral"]) for f in pop),
                           "severity": dict(sorted(Counter(f["severity"] for f in pop).items())),
                           "realisedFailWithinHorizon": sum(real[k][f["id"]]["daysCovered"] < horizon for f in pop),
                           "realisedFailWithin90Days": sum(real[k][f["id"]]["failedAccount"] is not None for f in pop)}
                       for k, pop in pops.items()},
        "selection": {"grid": grid, "ladderLevel": ladder_level, "baselineLevel": base_level,
                      "ladderScenario": protocol["scenarios"][ladder_level]["id"],
                      "baselineScenario": protocol["scenarios"][base_level]["id"],
                      "rule": protocol["selection"]["rule"], "trainingErrors": training_errors},
        "holdout": {"firms": len(rows), "realisedFailures": sum(truth),
                    "ladder": {"balancedAccuracy": ba_l, **confusion([r["ladderFlag"] for r in rows], truth)},
                    "baseline": {"balancedAccuracy": ba_b, **confusion([r["baselineFlag"] for r in rows], truth)},
                    "projectedAfterRealised": projected_after_realised,
                    "realisedFailuresProjectedToSurviveHorizon": sum(not r["ladderFlag"] for r in fails),
                    "medianProjectedMinusRealisedDaysOnFailures": statistics.median(r["projectedDays"] - r["realisedDays"] for r in fails) if fails else None,
                    "bySeverity": {s: {"firms": sum(r["severity"] == s for r in rows),
                                       "realisedFailures": sum(r["realisedFail"] for r in rows if r["severity"] == s),
                                       "ladderFlagged": sum(r["ladderFlag"] for r in rows if r["severity"] == s),
                                       "baselineFlagged": sum(r["baselineFlag"] for r in rows if r["severity"] == s)}
                                   for s in sorted({r["severity"] for r in rows})},
                    "sensitivityByScenario": {protocol["scenarios"][i]["id"]: {"ladders": len(v), "meanDaysCovered": statistics.mean(v) if v else None,
                                                                              "flaggedWithinHorizon": sum(d < horizon for d in v),
                                                                              "survivedFullHorizon": sum(d == dgp.PARAMS["horizonDays"] for d in v)}
                                              for i, v in sens.items()},
                    "minimumContractualCoverage": {"ladders": sum(r["minCoverage"] is not None for r in rows),
                                                   "below1": sum(r["minCoverage"] is not None and r["minCoverage"] < 1 for r in rows)},
                    "realisedEvents": dict(sum((Counter(r["realisedCounts"]) for r in rows), Counter())),
                    "numericalErrors": dict(errors["numerical"]), "unexpected": errors["unexpected"][:20],
                    "plantOutcomes": dict(Counter(f"{d['plant']}:{d['got']}" for d in plant_details))},
        "checks": {"isolation": iso_checks, "laddersChecked": calls, "plants": len(plant_details)},
        "bootstrap": {**protocol["bootstrap"], "clusters": clusters},
        "notComputed": {"LCR/NSFR": "regulatory ratios need an approved jurisdiction rule pack; the producer returns null",
                        "intradayLiquidity": "daily granularity only"},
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
                      "primary": result["metrics"]["balanced-accuracy-difference"], "holdout": result["holdout"],
                      "compute": result["compute"]}, indent=1))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
