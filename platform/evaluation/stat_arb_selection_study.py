"""Registered synthetic pair screening into the unchanged GF-M57 causal ledger.

No exchange, authorization, alternate ledger or market-performance inference.
Pair screening is not pair-hedge execution: selected names enter the accepted
cross-sectional residual-reversal policy. Truth labels are evaluation-only.
"""
from copy import deepcopy
from decimal import Decimal, localcontext
from fractions import Fraction
from functools import lru_cache
import gzip
import hashlib
import json
import math
from pathlib import Path
import platform
from random import Random
import subprocess
import sys
import time

ROOT = Path(__file__).resolve().parents[2]
QUANT = ROOT / "platform/services/quant-engine"
sys.path.insert(0, str(QUANT))
from gefi_quant.stat_arb import fit_names, returns
from gefi_quant.stat_arb_causal import simulate_causal, diagnostics
from gefi_quant.strategy_common import ols, correlation

RESULTS = Path(__file__).with_name("results") / "stat-arb-selection-synthetic-v1"
# Exact preregistration bytes; the shared-discovery metadata projection has a
# distinct digest and never replaces the source protocol of a retained attempt.
PROTOCOL = RESULTS / "registered-protocol.json"
DISCOVERY_PROTOCOL = Path(__file__).with_name("protocols") / "stat-arb-selection-synthetic-v1-study-v1.json"


def canonical(value):
    return json.dumps(value, sort_keys=True, separators=(",", ":"), allow_nan=False).encode()


def digest(value):
    return hashlib.sha256(canonical(value)).hexdigest()


def protocol():
    return json.loads(PROTOCOL.read_bytes())


def verify_retained_projection():
    """Bind the unadmitted shared-discovery records to actual retained bytes."""
    metadata = json.loads(DISCOVERY_PROTOCOL.read_bytes())
    source_sha = hashlib.sha256(PROTOCOL.read_bytes()).hexdigest()
    if metadata["sourceRegistration"]["sha256"] != source_sha or metadata["fullModelExperimentStatus"] != "not_run":
        raise AssertionError("source registration projection")
    statuses = []
    for ordinal, key in ((1, "status"), (2, "mechanicalStatus")):
        wrapper = json.loads((RESULTS / f"attempt-{ordinal}.json").read_bytes())
        raw_bytes = (ROOT / wrapper["sourceAttempt"]["path"]).read_bytes()
        raw = json.loads(raw_bytes)
        if (wrapper["experimentId"] != metadata["experimentId"] or
                wrapper["protocolSha256"] != hashlib.sha256(DISCOVERY_PROTOCOL.read_bytes()).hexdigest() or
                wrapper["sourceProtocolSha256"] != source_sha or raw["protocolSha256"] != source_sha or
                wrapper["sourceAttempt"]["sha256"] != hashlib.sha256(raw_bytes).hexdigest() or
                wrapper["sourceAttempt"]["sourceRevision"] != raw["sourceRevision"] or
                wrapper["status"] != raw[key] or wrapper["fullModelExperimentStatus"] != "not_run" or
                wrapper["admission"] != "not_admitted"):
            raise AssertionError("retained attempt projection")
        statuses.append(wrapper["status"])
    return statuses


def generate_panel(seed, spec):
    """Exact seeded generator; no call to any selection or scoring function."""
    n = spec["bars"]
    rng = Random(seed)
    market_returns = [0.] + [rng.gauss(.0002, .006) for _ in range(n - 1)]
    level = math.log(100)
    market = []
    for r in market_returns:
        level += r
        market.append(f"{math.exp(level):.10f}")
    pairs, assets = [], []
    pair_index = 0
    for kind, count in spec["pairs"].items():
        for index in range(count):
            pair_rng = Random(seed * 1000 + pair_index)
            pair_index += 1
            pair_id = f"{kind}-{index}"
            common, spread, left_walk, right_walk = math.log(100), 0., 0., 0.
            prices = [[], []]
            for t in range(n):
                common += market_returns[t] + pair_rng.gauss(0, .002)
                innovation = pair_rng.gauss(0, .012)
                spread = (spread + .003 + innovation if kind == "break" and t >= 160
                          else .5 * spread + innovation)
                left_walk += pair_rng.gauss(0, .008)
                right_walk += pair_rng.gauss(0, .008)
                offsets = (left_walk, right_walk) if kind == "unrelated" else (-spread / 2, spread / 2)
                for leg in (0, 1):
                    prices[leg].append(None if kind == "delist" and leg == 1 and t >= 180
                                       else f"{math.exp(common + offsets[leg]):.10f}")
            ids = [pair_id + "-left", pair_id + "-right"]
            pairs.append({"id": pair_id, "assets": ids, "truth": kind})
            for leg, identity in enumerate(ids):
                assets.append({"id": identity, "prices": prices[leg],
                               "delistingReturn": -.45 if kind == "delist" and leg == 1 else None,
                               "borrowAvailable": [not (pair_id == "stable-0" and leg == 0 and 165 <= t <= 170)
                                                   for t in range(n)]})
    return {"seed": seed, "scope": "synthetic", "market": market, "assets": assets, "pairs": pairs}


def statistic(xs, ys):
    fit = ols(xs, ys)
    if fit is None:
        raise ValueError("degenerate pair training prices")
    residual = [y - fit["intercept"] - fit["slope"] * x for x, y in zip(xs, ys)]
    lag, delta = residual[:-1], [b - a for a, b in zip(residual, residual[1:])]
    xx = sum(x * x for x in lag)
    if len(lag) < 10 or xx <= 1e-24:
        raise ValueError("degenerate residual regression")
    coefficient = sum(x * y for x, y in zip(lag, delta)) / xx
    rss = sum((y - coefficient * x) ** 2 for x, y in zip(lag, delta))
    se = math.sqrt(rss / (len(lag) - 1) / xx)
    if se <= 1e-24:
        raise ValueError("degenerate residual uncertainty")
    return coefficient / se, fit, residual


@lru_cache(maxsize=12)
def null_distribution(length, draws, seed):
    rng = Random(seed + length)
    values = []
    for _ in range(draws):
        x, y, xs, ys = 0., 0., [], []
        for _ in range(length):
            x += rng.gauss(0, 1)
            y += rng.gauss(0, 1)
            xs.append(x)
            ys.append(y)
        values.append(statistic(xs, ys)[0])
    return tuple(values)


def formation(panel, start, end, spec):
    """No truth labels, future prices or lifecycle metadata enter screening."""
    assets = {a["id"]: a for a in panel["assets"]}
    eligible, excluded = [], []
    reference = null_distribution(end - start, 999, spec["diagnostic"]["nullSeed"])
    for pair in panel["pairs"]:
        left, right = (assets[k]["prices"][start:end] for k in pair["assets"])
        if None in left or None in right:
            excluded.append({"id": pair["id"], "reason": "observed_terminal_missing_in_training"})
            continue
        xs, ys = [math.log(float(v)) for v in left], [math.log(float(v)) for v in right]
        value, fit, residual = statistic(xs, ys)
        count = sum(v <= value + 1e-12 for v in reference)
        rx = [float(b) / float(a) - 1 for a, b in zip(left, left[1:])]
        ry = [float(b) / float(a) - 1 for a, b in zip(right, right[1:])]
        eligible.append({"id": pair["id"], "assets": pair["assets"], "hedge": fit,
                         "statistic": value, "nullAtLeastAsExtreme": count, "pNumerator": count + 1,
                         "pDenominator": 1000, "pvalue": (count + 1) / 1000,
                         "trainingSpreadStd": math.sqrt(sum(r * r for r in residual) / (len(residual) - 2)),
                         "trainingReturnCorrelation": correlation(rx, ry)})
    return {"range": [start, end], "declaredCandidateCount": len(panel["pairs"]),
            "eligible": eligible, "excluded": excluded, "nullDistributionSha256": digest(reference)}


def selections(formation_record, method, alpha):
    rows = formation_record["eligible"]
    if method == "all":
        return sorted(r["id"] for r in rows)
    if method == "correlation_top4":
        return sorted(r["id"] for r in sorted(rows, key=lambda r: (-r["trainingReturnCorrelation"], r["id"]))[:4])
    ordered = sorted(rows, key=lambda r: (Fraction(r["pNumerator"], r["pDenominator"]), r["id"]))
    m = len(rows)
    if not m:
        return []
    alpha = Fraction(alpha)
    if method in ("raw_alpha", "bonferroni"):
        bound = alpha if method == "raw_alpha" else alpha / m
        return sorted(r["id"] for r in ordered if Fraction(r["pNumerator"], r["pDenominator"]) <= bound)
    if method not in ("bh", "by"):
        raise ValueError("unknown method")
    harmonic = sum((Fraction(1, k) for k in range(1, m + 1)), Fraction(0)) if method == "by" else 1
    cutoff = max((k for k, r in enumerate(ordered, 1)
                  if Fraction(r["pNumerator"], r["pDenominator"]) <= alpha * k / (m * harmonic)), default=0)
    return sorted(r["id"] for r in ordered[:cutoff])


def market_data(panel):
    rets = {a["id"]: returns([None if p is None else float(p) for p in a["prices"]]) for a in panel["assets"]}
    return rets, returns([float(v) for v in panel["market"]])


def ledger(panel, fit, selected, threshold, start, end, spec, cost=None):
    rets, market = market_data(panel)
    ids = {k for pair in panel["pairs"] if pair["id"] in selected for k in pair["assets"]}
    cfg = spec["ledger"]
    return simulate_causal({k: v for k, v in fit.items() if k in ids}, rets, market,
                           {a["id"]: a["delistingReturn"] for a in panel["assets"]},
                           {a["id"]: a["borrowAvailable"] for a in panel["assets"]},
                           start, end, cfg["signalBars"], threshold, cfg["fillDelayBars"],
                           cfg["costPerTurnover"] if cost is None else cost, cfg["borrowPerBar"],
                           cfg["maxAbsWeight"], cfg["maxAbsBetaExposure"], cfg["fundingPerBar"])


def freeze(panel, split, spec):
    """All selection data is bounded by outer train end, including validation."""
    start, end = split["train"]
    inner_end = end - spec["inner"]["validationBars"] - spec["inner"]["embargoBars"]
    validation_start = end - spec["inner"]["validationBars"]
    rets, market = market_data(panel)
    inner, outer = formation(panel, start, inner_end, spec), formation(panel, start, end, spec)
    def fits(record):
        names = sorted({name for row in record["eligible"] for name in row["assets"]})
        return fit_names(names, rets, market, start, record["range"][1])
    inner_fits, outer_fits = fits(inner), fits(outer)
    decisions = {}
    for method in spec["screenMethods"]:
        inside = selections(inner, method, spec["alpha"])
        scores = [{"threshold": threshold,
                   "validationNetPnl": sum(row["netPnl"] for row in ledger(panel, inner_fits, inside, threshold,
                                                validation_start, end, spec))}
                  for threshold in spec["thresholdCandidates"]]
        chosen = max(scores, key=lambda r: (r["validationNetPnl"], -r["threshold"]))["threshold"]
        decisions[method] = {"innerSelected": inside, "selected": selections(outer, method, spec["alpha"]),
                             "thresholdScores": scores, "threshold": chosen}
    decisions["all_fixed_0.75"] = {"innerSelected": [], "selected": selections(outer, "all", spec["alpha"]),
                                    "thresholdScores": [], "threshold": .75}
    return {"inner": inner, "outer": outer, "innerValidation": [validation_start, end],
            "innerFits": inner_fits, "outerFits": outer_fits, "decisions": decisions}


def spread_stability(panel, formation_record, start, end):
    assets = {a["id"]: a for a in panel["assets"]}
    out = []
    for row in formation_record["eligible"]:
        residuals = []
        for t in range(start, end):
            x, y = (assets[k]["prices"][t] for k in row["assets"])
            if x is not None and y is not None:
                residuals.append(math.log(float(y)) - row["hedge"]["intercept"] - row["hedge"]["slope"] * math.log(float(x)))
        mean = sum(residuals) / len(residuals) if residuals else None
        sd = math.sqrt(sum((v - mean) ** 2 for v in residuals) / (len(residuals) - 1)) if len(residuals) > 1 else None
        ar = ols(residuals[:-1], residuals[1:]) if len(residuals) > 2 else None
        out.append({"id": row["id"], "observedBars": len(residuals), "requestedBars": end - start,
                    "coverage": "complete" if len(residuals) == end - start else "delisting_truncated",
                    "ar1": None if ar is None else ar["slope"],
                    "stdRatio": None if sd is None else sd / row["trainingSpreadStd"],
                    "training3SigmaExceedanceFraction": None if not residuals else
                        sum(abs(v) > 3 * row["trainingSpreadStd"] for v in residuals) / len(residuals)})
    return out


def summarize(rows, spec):
    summary = diagnostics([r["netPnl"] for r in rows], spec["ledger"]["annualizationPeriods"])
    for name in ("grossPnl", "transactionCost", "borrowCost", "fundingCost", "turnover"):
        summary[name] = sum(r[name] for r in rows)
    summary.update(maxAbsBetaExposure=max((abs(r["betaExposure"]) for r in rows), default=0),
                   maxAbsNetExposure=max((abs(r["netExposure"]) for r in rows), default=0),
                   delistingSettlements=sum(len(r["delistedIds"]) for r in rows),
                   borrowRefusals=sum(r["reason"] == "short_borrow_unavailable" for r in rows),
                   investedBars=sum(bool(r["weights"]) for r in rows))
    return summary


def audit_freeze(panel, split, frozen, spec):
    """Separate Decimal closed-form fit, candidate recount and control membership.

    Does not call formation, selections, fit_names or ols. Never consults labels.
    """
    assets = {a["id"]: a for a in panel["assets"]}
    checked = 0
    for level in ("inner", "outer"):
        record = frozen[level]
        a, b = record["range"]
        eligible = {pair["id"] for pair in panel["pairs"] if
                    all(assets[k]["prices"][t] is not None for k in pair["assets"] for t in range(a, b))}
        if eligible != {r["id"] for r in record["eligible"]} or len(record["excluded"]) + len(eligible) != len(panel["pairs"]):
            raise AssertionError("independent candidate count")
        for row in record["eligible"]:
            with localcontext() as context:
                context.prec = 50
                xs, ys = ([Decimal(assets[k]["prices"][t]).ln() for t in range(a, b)] for k in row["assets"])
                n, sx, sy = Decimal(len(xs)), sum(xs), sum(ys)
                beta = (n * sum(x * y for x, y in zip(xs, ys)) - sx * sy) / (n * sum(x * x for x in xs) - sx * sx)
                intercept = (sy - beta * sx) / n
                if abs(float(beta) - row["hedge"]["slope"]) > 1e-10 or abs(float(intercept) - row["hedge"]["intercept"]) > 1e-10:
                    raise AssertionError("independent hedge fit")
                checked += 2
        m = len(eligible)
        alpha = Fraction(spec["alpha"])
        rows = record["eligible"]
        ordered = sorted(rows, key=lambda r: (Fraction(r["pNumerator"], r["pDenominator"]), r["id"]))
        for method in spec["screenMethods"]:
            if method == "all":
                expected = eligible
            elif method == "correlation_top4":
                expected = {r["id"] for r in sorted(rows, key=lambda r: (-r["trainingReturnCorrelation"], r["id"]))[:4]}
            else:
                expected = set()
                for rank, row in enumerate(ordered, 1):
                    p = Fraction(row["pNumerator"], row["pDenominator"])
                    denominator = max(1, m)
                    if method == "raw_alpha":
                        bound = alpha
                    elif method == "bonferroni":
                        bound = alpha / denominator
                    else:
                        bound = alpha * rank / denominator
                        if method == "by":
                            bound /= sum(Fraction(1, j) for j in range(1, m + 1))
                    if p <= bound:
                        if method in ("bh", "by"):
                            expected = {r["id"] for r in ordered[:rank]}
                        else:
                            expected.add(row["id"])
            actual = frozen["decisions"][method]["innerSelected" if level == "inner" else "selected"]
            if set(actual) != expected:
                raise AssertionError("independent correction membership")
            checked += 1
    # Replace all information from the outer cutoff onward, including a newly
    # declared lifecycle failure: training identities must stay byte-identical.
    changed = deepcopy(panel)
    cutoff = split["train"][1]
    for asset in changed["assets"]:
        # A settlement already realized inside training is historical input,
        # not future lifecycle metadata. Preserve it in this perturbation.
        already_delisted = None in asset["prices"][:cutoff]
        asset["prices"][cutoff:] = [None] * (len(asset["prices"]) - cutoff)
        if not already_delisted:
            asset["delistingReturn"] = -.9
        asset["borrowAvailable"][cutoff:] = [False] * (len(asset["prices"]) - cutoff)
    changed["market"][cutoff:] = ["123.4567890000"] * (len(changed["market"]) - cutoff)
    if canonical(freeze(changed, split, spec)) != canonical(frozen):
        raise AssertionError("heldout information changed training")
    return {"trainingFreezeMismatches": 0, "candidateCountMismatches": 0,
            "correctionMembershipMismatches": 0, "decimalFitAndMembershipChecks": checked}


def audit_ledger(rows, spec, panel=None, fits=None, cost=None):
    """Independently reconcile the supplied ledger, without resimulating it."""
    previous = {}
    cfg = spec["ledger"]
    assets = {a["id"]: a for a in panel["assets"]} if panel else {}
    for i, row in enumerate(rows):
        weights = row["weights"]
        rebalance = sum(abs(weights.get(k, 0) - previous.get(k, 0)) for k in set(weights) | set(previous))
        terminal = sum(abs(x) for x in row["closingExposuresBeforeUnwind"].values()) if i == len(rows) - 1 else 0
        tests = [(rebalance, row["rebalanceTurnover"]), (terminal, row["terminalTurnover"]),
                 (sum(weights.values()), 0), (sum(abs(x) for x in weights.values()), 1 if weights else 0),
                 (row["netPnl"], row["grossPnl"] - row["transactionCost"] - row["borrowCost"] - row["fundingCost"])]
        tests.extend([(sum(-w for w in weights.values() if w < 0) * cfg["borrowPerBar"], row["borrowCost"]),
                      (sum(w for w in weights.values() if w > 0) * cfg["fundingPerBar"], row["fundingCost"]),
                      ((cfg["costPerTurnover"] if cost is None else cost) * (rebalance + terminal), row["transactionCost"])])
        if panel:
            gross, settled = Fraction(0), []
            for key, weight in weights.items():
                asset = assets[key]
                t = row["fillBar"]
                if asset["prices"][t] is None or weight < 0 and not asset["borrowAvailable"][t]:
                    raise AssertionError("impossible fill")
                next_price = asset["prices"][t + 1]
                if next_price is None:
                    realized = Fraction(str(asset["delistingReturn"]))
                    settled.append(key)
                else:
                    realized = Fraction(next_price) / Fraction(asset["prices"][t]) - 1
                    tests.append((weight * (1 + float(realized)), row["closingExposuresBeforeUnwind"][key]))
                gross += Fraction(str(weight)) * realized
            tests.append((float(gross), row["grossPnl"]))
            if sorted(settled) != sorted(row["delistedIds"]) or any(k in row["closingExposuresBeforeUnwind"] for k in settled):
                raise AssertionError("delisting settlement")
            if fits is not None:
                tests.append((sum(w * fits[k]["beta"] for k, w in weights.items()), row["betaExposure"]))
            if any(abs(w) > cfg["maxAbsWeight"] + 1e-10 for w in weights.values()):
                raise AssertionError("name exposure")
        if row["decisionBar"] is not None and row["decisionBar"] > row["fillBar"] - cfg["fillDelayBars"]:
            raise AssertionError("timing")
        if any(abs(a - b) > 1e-10 for a, b in tests):
            raise AssertionError("ledger identity")
        if row["returnEndBar"] != row["fillBar"] + 1:
            raise AssertionError("return timing")
        previous = row["closingExposuresBeforeUnwind"]
    return len(rows)


def score(spec, on_fold=None):
    panels, folds, ledgers = [], [], []
    hypothesis_count, threshold_count, checks = 0, 0, 0
    for seed in spec["seeds"]:
        panel = generate_panel(seed, spec)
        panels.append(panel)
        for index, split in enumerate(spec["splits"]):
            frozen = freeze(panel, split, spec)
            audit = audit_freeze(panel, split, frozen, spec)
            checks += audit["decimalFitAndMembershipChecks"]
            hypothesis_count += sum(len(frozen[level]["eligible"]) for level in ("inner", "outer"))
            threshold_count += sum(len(d["thresholdScores"]) for d in frozen["decisions"].values())
            start, end = split["test"]
            stability = spread_stability(panel, frozen["outer"], start, end)
            truth = {p["id"]: p["truth"] for p in panel["pairs"]}
            arms = {}
            for method, decision in frozen["decisions"].items():
                rows = ledger(panel, frozen["outerFits"], decision["selected"], decision["threshold"], start, end, spec)
                audit_ledger(rows, spec, panel, frozen["outerFits"])
                sensitivity = []
                for cost in spec["ledger"]["costSensitivity"]:
                    other = ledger(panel, frozen["outerFits"], decision["selected"], decision["threshold"], start, end, spec, cost)
                    if [{k: r[k] for k in ("weights", "grossPnl", "turnover")} for r in other] != [
                            {k: r[k] for k in ("weights", "grossPnl", "turnover")} for r in rows]:
                        raise AssertionError("cost sensitivity changed frozen fills")
                    audit_ledger(other, spec, panel, frozen["outerFits"], cost)
                    expected_cost_delta = (cost - spec["ledger"]["costPerTurnover"]) * sum(r["turnover"] for r in rows)
                    if abs(sum(r["netPnl"] for r in rows) - sum(r["netPnl"] for r in other) - expected_cost_delta) > 1e-10:
                        raise AssertionError("independent cost impact")
                    sensitivity.append({"costPerTurnover": cost, "summary": summarize(other, spec)})
                selected = decision["selected"]
                false = [p for p in selected if truth[p] == "unrelated"]
                arms[method] = {"selectedPairCount": len(selected), "selectedUnrelated": false,
                                "falseDiscoveryProportion": len(false) / max(1, len(selected)),
                                "anyFalseSelection": bool(false),
                                "selectedBreaks": [p for p in selected if truth[p] == "break"],
                                "selectedDelistings": [p for p in selected if truth[p] == "delist"],
                                "summary": summarize(rows, spec), "costSensitivity": sensitivity,
                                "spreadStability": [r for r in stability if r["id"] in selected]}
                ledgers.append({"seed": seed, "fold": index, "method": method, "rows": rows})
            arms["no_position"] = {"summary": diagnostics([0.] * (end - start - 1), spec["ledger"]["annualizationPeriods"])}
            folds.append({"seed": seed, "fold": index, "split": split, "freeze": frozen, "audit": audit,
                          "allCandidateHeldoutStability": stability, "arms": arms})
            if on_fold:
                on_fold(folds[-1])
    return {"scope": spec["scope"], "studyId": spec["id"], "auditVersion": "selection-audit-1.0.1",
            "fullModelExperimentStatus": "not_run",
            "mechanicalStatus": "passed", "admissionStatus": "not_admitted", "folds": folds,
            "nullDistributions": {str(end - start): list(null_distribution(end - start, 999, spec["diagnostic"]["nullSeed"]))
                                  for fold in folds for start, end in (fold["freeze"]["inner"]["range"], fold["freeze"]["outer"]["range"])},
            "counts": {"panels": len(panels), "folds": len(folds), "uniqueFormationHypotheses": hypothesis_count,
                       "innerThresholdTrials": threshold_count, "independentFitAndMembershipChecks": checks,
                       "baseLedgers": len(ledgers), "costSensitivityLedgers": len(ledgers) * 2},
            "limitations": ["Synthetic Gaussian null calibration; no market FDR, empirical profitability or complete-model acceptance.",
                            "Candidate pair screens admit names to cross-sectional reversal, not a pair-hedged strategy.",
                            "Known unrelated-label FDP is a finite-panel diagnostic; breaks and delistings reported separately.",
                            "Five independent panels; outer training windows overlap. IID Sharpe diagnostics are not significance tests.",
                            "Costs, borrow, funding, settlement and liquidity are authored assumptions. No partial fills or observed crowding."]}, panels, ledgers


def main():
    target = Path(sys.argv[1])
    if target.exists():
        raise SystemExit("refusing existing attempt directory")
    if subprocess.check_output(["git", "status", "--porcelain"], cwd=ROOT, text=True).strip():
        raise SystemExit("commit all source/protocol before scoring")
    spec = protocol()
    ledger_path = QUANT / "gefi_quant/stat_arb_causal.py"
    for name, expected in spec["ledger"]["sourcePins"].items():
        if hashlib.sha256((QUANT / "gefi_quant" / name).read_bytes()).hexdigest() != expected:
            raise SystemExit("accepted ledger dependency pin mismatch: " + name)
    started = time.monotonic()
    target.mkdir(parents=True)
    attempt = {"status": "started", "sourceRevision": subprocess.check_output(["git", "rev-parse", "HEAD"], cwd=ROOT, text=True).strip(),
               "protocolSha256": hashlib.sha256(PROTOCOL.read_bytes()).hexdigest(), "python": sys.version,
               "command": " ".join(sys.argv), "kind": "synthetic_numerical_selection_attempt"}
    (target / "attempt.json").write_text(json.dumps(attempt, indent=2) + "\n")
    try:
        with (target / "completed-folds.jsonl").open("xb") as progress:
            def retain_fold(fold):
                progress.write(canonical(fold) + b"\n")
                progress.flush()
                if time.monotonic() - started > spec["computeBounds"]["wallSeconds"]:
                    raise TimeoutError("registered wall bound exceeded")
            report, panels, ledgers = score(spec, retain_fold)
    except Exception as error:
        attempt.update(status="failed", errorType=type(error).__name__, error=str(error), wallSeconds=time.monotonic() - started)
        (target / "failure.json").write_text(json.dumps(attempt, indent=2) + "\n")
        raise
    elapsed = time.monotonic() - started
    if elapsed > spec["computeBounds"]["wallSeconds"]:
        report["mechanicalStatus"] = "failed_wall_bound"
    report.update(sourceRevision=subprocess.check_output(["git", "rev-parse", "HEAD"], cwd=ROOT, text=True).strip(),
                  protocolSha256=hashlib.sha256(PROTOCOL.read_bytes()).hexdigest(),
                  environment={"python": sys.version, "platform": platform.platform()}, wallSeconds=elapsed,
                  command=" ".join(sys.argv),
                  sources={str(p.relative_to(ROOT)): hashlib.sha256(p.read_bytes()).hexdigest() for p in [
                      Path(__file__), PROTOCOL, ledger_path, QUANT / "gefi_quant/stat_arb.py", QUANT / "gefi_quant/strategy_common.py",
                      QUANT / "gefi_quant/reference_common.py", QUANT / "gefi_quant/cash.py"]})
    for name, content in (("panels.json.gz", panels), ("ledgers.json.gz", ledgers)):
        data = gzip.compress(canonical(content), mtime=0)
        (target / name).write_bytes(data)
    report["artifacts"] = {p.name: {"sha256": hashlib.sha256(p.read_bytes()).hexdigest(), "bytes": p.stat().st_size}
                           for p in target.iterdir()}
    (target / "report.json").write_text(json.dumps(report, indent=2, allow_nan=False) + "\n")
    print(json.dumps({"status": report["mechanicalStatus"], "counts": report["counts"], "wallSeconds": elapsed}))
    if report["mechanicalStatus"] != "passed":
        raise SystemExit(1)


if __name__ == "__main__":
    main()
