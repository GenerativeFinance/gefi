"""Rolling-origin backtesting protocol pieces for ENG-27 (#86), standard library only.

Extends `harness.py` (single split, embargo, training-only normaliser, MSE,
cost bookkeeping, holdout ledger) without changing it:

* `rolling_origin` — expanding/sliding folds with purging, embargo, declared
  horizon and point-in-time vintage checks; replayable manifest digest.
* `point_in_time_prices` — split/dividend back-adjustment using only actions
  announced and ex by the decision time.
* `execute_trades` — declared fee, half-spread, linear impact, latency and
  funding/borrow model with an exact cost reconciliation.
* `compare_forecasts` — same-population model-vs-baseline losses, Diebold-
  Mariano with Newey-West variance, seeded moving-block bootstrap, folds,
  regimes, tails, interval/quantile calibration and explicit failure cases.
  Panel rows (many entities, each scored at several origins) carry an optional
  `cluster`; the interval then resamples whole clusters and a cluster-robust t
  statistic replaces Diebold-Mariano (#86 follow-up, measured in
  tests/test_backtest.py).
* `seed_dispersion` — spread of one metric across distinct seeds.

Fixtures are synthetic. No catalogue model experiment, trading strategy,
execution quality or proof is claimed; a proof status never changes a status.
"""
from __future__ import annotations

from datetime import date, timedelta
from fractions import Fraction as F
import hashlib
import json
import math
import random

from harness import Sample, instant, reconcile_costs

STATUSES = ("passed", "failed", "inconclusive", "incomplete")


def _digest(kind, payload):
    return hashlib.sha256(f"gefi/evaluation/{kind}/v1\0".encode()
                          + json.dumps(payload, sort_keys=True, separators=(",", ":")).encode()).hexdigest()


def _keys(spec, names, field):
    if not isinstance(spec, dict) or set(spec) != set(names.split()):
        raise ValueError(f"{field}: exact fields required")


def _int(value, lower, field):
    if type(value) is not int or value < lower:
        raise ValueError(f"{field}: integer >= {lower} required")
    return value


# --------------------------------------------------------------------------- folds

def rolling_origin(samples: list[Sample], vintages: dict[str, str], spec: dict):
    """Folds: test = [origin, origin+step); train = earlier decisions whose label end + embargo <= origin."""
    _keys(spec, "id version firstOrigin endOrigins stepSeconds window windowSeconds horizonSeconds embargoSeconds minTrain", "spec")
    if not spec["id"] or not spec["version"]:
        raise ValueError("spec: id and version required")
    first, end = instant(spec["firstOrigin"]), instant(spec["endOrigins"])
    if not first < end:
        raise ValueError("spec: firstOrigin must precede endOrigins")
    step = timedelta(seconds=_int(spec["stepSeconds"], 1, "stepSeconds"))
    horizon = timedelta(seconds=_int(spec["horizonSeconds"], 1, "horizonSeconds"))
    embargo = timedelta(seconds=_int(spec["embargoSeconds"], 0, "embargoSeconds"))
    min_train = _int(spec["minTrain"], 1, "minTrain")
    if spec["window"] not in ("expanding", "sliding"):
        raise ValueError("window: expanding or sliding")
    window = None if spec["window"] == "expanding" else timedelta(seconds=_int(spec["windowSeconds"], 1, "windowSeconds"))
    if spec["window"] == "expanding" and spec["windowSeconds"] is not None:
        raise ValueError("windowSeconds: only for sliding windows")
    if len({s.id for s in samples}) != len(samples):
        raise ValueError("duplicate sample")
    rows = []
    for s in sorted(samples, key=lambda s: (instant(s.prediction_at), s.id)):
        at, label_end = instant(s.prediction_at), instant(s.label_end)
        if instant(s.feature_available_at) > at:
            raise ValueError(f"{s.id}: future feature leakage")
        if s.vintage_id not in vintages:
            raise ValueError(f"{s.id}: undeclared vintage")
        if instant(vintages[s.vintage_id]) > at:
            raise ValueError(f"{s.id}: revised-vintage leakage")
        if not at < label_end <= at + horizon:
            raise ValueError(f"{s.id}: label outside declared horizon")
        if s.delisted_at and at >= instant(s.delisted_at):
            raise ValueError(f"{s.id}: decision after delisting")
        rows.append((at, label_end, s.id))
    folds, origin, k = [], first, 0
    while origin < end:
        test = [i for at, _, i in rows if origin <= at < origin + step]
        earlier = [(at, le, i) for at, le, i in rows if at < origin and (window is None or at >= origin - window)]
        train = [i for at, le, i in earlier if le + embargo <= origin]
        purged = [i for at, le, i in earlier if le + embargo > origin]
        status = "ready" if len(train) >= min_train and test else "insufficient_training" if test else "no_test_samples"
        folds.append({"fold": k, "origin": origin.strftime("%Y-%m-%dT%H:%M:%SZ"), "train": train, "test": test,
                      "purged": purged, "status": status})
        origin, k = origin + step, k + 1
    payload = {"spec": spec, "vintages": dict(sorted(vintages.items())), "folds": folds}
    return {"manifestDigest": _digest("rolling-origin", payload), "specId": spec["id"], "specVersion": spec["version"], "folds": folds,
            "readyFolds": sum(f["status"] == "ready" for f in folds)}


def verify_manifest(samples, vintages, spec, manifest):
    """Replay: a stored manifest must equal the recomputed one."""
    if rolling_origin(samples, vintages, spec) != manifest:
        raise ValueError("forged or stale fold manifest")
    return True


# --------------------------------------------------------------- corporate actions

def point_in_time_prices(prices: list[tuple[str, str]], actions: list[dict], as_of: str):
    """Back-adjust closes for actions announced at or before `as_of` with ex-date on or before its date."""
    cutoff = instant(as_of)
    series = [(date.fromisoformat(d), F(v)) for d, v in prices]
    if not series or any(a[0] >= b[0] for a, b in zip(series, series[1:])) or any(v <= 0 for _, v in series):
        raise ValueError("prices: strictly increasing dates and positive closes required")
    factors = [F(1)] * len(series)
    applied, ignored = [], []
    for a in sorted(actions, key=lambda a: (a["exDate"], a["id"])):
        _keys(a, "id type exDate announcedAt value", "action")
        ex = date.fromisoformat(a["exDate"])
        if instant(a["announcedAt"]).date() > ex:
            raise ValueError(f"{a['id']}: announced after ex-date")
        if instant(a["announcedAt"]) > cutoff or ex > cutoff.date():
            ignored.append({"id": a["id"], "reason": "not known at decision time"})
            continue
        before = [i for i, (d, _) in enumerate(series) if d < ex]
        if not before:
            ignored.append({"id": a["id"], "reason": "no prior price"})
            continue
        if a["type"] == "split":
            ratio = F(a["value"])
            if ratio <= 0:
                raise ValueError(f"{a['id']}: split ratio must be positive")
            factor = 1 / ratio
        elif a["type"] == "cash_dividend":
            prev = series[before[-1]][1]
            dividend = F(a["value"])
            if not 0 <= dividend < prev:
                raise ValueError(f"{a['id']}: dividend must be below the prior close")
            factor = 1 - dividend / prev
        else:
            raise ValueError(f"{a['id']}: unsupported action type")
        for i in before:
            factors[i] *= factor
        applied.append({"id": a["id"], "type": a["type"], "factor": str(factor)})
    return {"asOf": as_of, "adjusted": [(d.isoformat(), v * f) for (d, v), f in zip(series, factors)],
            "applied": applied, "ignored": ignored, "policy": "back-adjusted; future announcements never applied"}


# ------------------------------------------------------------------------ execution

def _exact_decimal(x: F):
    """Exact decimal string for a terminating fraction, else None."""
    d, twos, fives = x.denominator, 0, 0
    while d % 2 == 0:
        d //= 2; twos += 1
    while d % 5 == 0:
        d //= 5; fives += 1
    if d != 1:
        return None
    places = max(twos, fives)
    scaled = x * 10 ** places
    sign, digits = ("-" if scaled < 0 else ""), str(abs(scaled.numerator)).rjust(places + 1, "0")
    return sign + (digits[:-places] + "." + digits[-places:] if places else digits)


def execute_trades(trades: list[dict], bars: dict[str, list[dict]], model: dict):
    """Round-trip trades filled `latencyBars` after each signal at the bar mid, with declared costs."""
    _keys(model, "id feeBps halfSpreadBps impactBpsPerParticipation latencyBars fundingBpsAnnual borrowBpsAnnual", "model")
    bps = {k: F(model[k]) for k in ("feeBps", "halfSpreadBps", "impactBpsPerParticipation", "fundingBpsAnnual", "borrowBpsAnnual")}
    if any(v < 0 for v in bps.values()):
        raise ValueError("model: cost rates must be non-negative")
    latency = _int(model["latencyBars"], 0, "latencyBars")
    out, unfilled = [], []
    totals = {k: F(0) for k in ("grossAtSignal", "fees", "spread_slippage", "funding_borrow", "latency", "net")}
    for t in trades:
        _keys(t, "id asset direction quantity entrySignal exitSignal", "trade")
        if t["direction"] not in ("long", "short"):
            raise ValueError(f"{t['id']}: direction long or short")
        q, path = F(t["quantity"]), bars.get(t["asset"])
        if q <= 0 or path is None:
            raise ValueError(f"{t['id']}: positive quantity and known asset required")
        i0, i1 = _int(t["entrySignal"], 0, "entrySignal"), _int(t["exitSignal"], 0, "exitSignal")
        if i1 <= i0:
            raise ValueError(f"{t['id']}: exit must follow entry")
        f0, f1 = i0 + latency, i1 + latency
        if f1 >= len(path):
            unfilled.append({"id": t["id"], "reason": "fill bar beyond available data"})
            continue
        mid = lambda i: F(path[i]["mid"])
        volume = lambda i: F(path[i]["volume"])
        if any(volume(i) <= 0 for i in (f0, f1)):
            raise ValueError(f"{t['id']}: fill bar volume must be positive")
        sign = 1 if t["direction"] == "long" else -1
        ideal = sign * q * (mid(i1) - mid(i0))
        filled = sign * q * (mid(f1) - mid(f0))
        legs = [(q * mid(f0), q / volume(f0)), (q * mid(f1), q / volume(f1))]
        fees = sum(n * bps["feeBps"] / 10000 for n, _ in legs)
        slip = sum(n * (bps["halfSpreadBps"] + bps["impactBpsPerParticipation"] * p) / 10000 for n, p in legs)
        days = (date.fromisoformat(path[f1]["date"]) - date.fromisoformat(path[f0]["date"])).days
        if days < 0:
            raise ValueError(f"{t['id']}: bar dates must not decrease")
        rate = bps["fundingBpsAnnual"] if sign == 1 else bps["borrowBpsAnnual"]
        carry = legs[0][0] * rate / 10000 * F(days, 360)
        row = {"grossAtSignal": ideal, "fees": fees, "spread_slippage": slip, "funding_borrow": carry, "latency": ideal - filled}
        row["net"] = filled - fees - slip - carry
        if row["net"] != row["grossAtSignal"] - row["fees"] - row["spread_slippage"] - row["funding_borrow"] - row["latency"]:
            raise ValueError("cost identity")
        for k in totals:
            totals[k] += row[k]
        out.append({"id": t["id"], "fillBars": [f0, f1], "holdingDays": days, **{k: str(v) for k, v in row.items()}})
    result = {"modelId": model["id"], "dayCount": "ACT/360", "trades": out, "unfilled": unfilled,
              "totals": {k: str(v) for k, v in totals.items()},
              "limitations": ["mid-price fills plus declared costs; not an order-book or market-impact study"]}
    exact = {k: _exact_decimal(v) for k, v in totals.items()}
    # harness bookkeeping accepts only non-negative, terminating-decimal components
    if totals["latency"] >= 0 and None not in exact.values():
        result["harnessReconciliation"] = reconcile_costs(
            exact["grossAtSignal"], {k: exact[k] for k in ("fees", "spread_slippage", "funding_borrow", "latency")}, exact["net"])
    else:
        result["harnessReconciliation"] = None
    return result


# ---------------------------------------------------------------------- comparison

def _loss(kind, actual, forecast):
    return (actual - forecast) ** 2 if kind == "squared" else abs(actual - forecast)


def _normal_two_sided(z):
    return math.erfc(abs(z) / math.sqrt(2))


def diebold_mariano(diff: list[float], lags: int):
    n = len(diff)
    if n < 2:
        return None
    m = math.fsum(diff) / n
    centred = [d - m for d in diff]
    gamma = [math.fsum(centred[t] * centred[t - k] for t in range(k, n)) / n for k in range(lags + 1)]
    var = gamma[0] + 2 * math.fsum((1 - k / (lags + 1)) * gamma[k] for k in range(1, lags + 1))
    if var <= 0:
        return {"meanDifference": m, "statistic": None, "pValue": None, "reason": "zero_variance"}
    stat = m / math.sqrt(var / n)
    return {"meanDifference": m, "statistic": stat, "pValue": _normal_two_sided(stat), "lags": lags, "kernel": "bartlett"}


def block_bootstrap(diff: list[float], block: int, reps: int, seed: int, level: float):
    """Circular moving-block bootstrap percentile interval for the mean difference."""
    n = len(diff)
    rng = random.Random(seed)
    means = []
    for _ in range(reps):
        draw = []
        while len(draw) < n:
            start = rng.randrange(n)
            draw.extend(diff[(start + j) % n] for j in range(block))
        means.append(math.fsum(draw[:n]) / n)
    means.sort()
    lo_i = max(0, math.floor((1 - level) / 2 * reps))
    hi_i = min(reps - 1, math.ceil((1 + level) / 2 * reps) - 1)
    return {"lower": means[lo_i], "upper": means[hi_i], "level": level, "blockLength": block, "replications": reps, "seed": seed}


MIN_CLUSTERS = 20  # below this a clustered comparison is never decisive (see test_backtest null rates)


def _betacf(a, b, x):
    """Continued fraction for the regularized incomplete beta function (modified Lentz)."""
    tiny, c, d = 1e-300, 1.0, 1.0 - (a + b) * x / (a + 1)
    d = 1 / (d if abs(d) > tiny else tiny)
    h = d
    for m in range(1, 300):
        for num in (m * (b - m) * x / ((a + 2 * m - 1) * (a + 2 * m)),
                    -(a + m) * (a + b + m) * x / ((a + 2 * m) * (a + 2 * m + 1))):
            d = 1 + num * d
            d = 1 / (d if abs(d) > tiny else tiny)
            c = 1 + num / c
            c = c if abs(c) > tiny else tiny
            h *= d * c
        if abs(d * c - 1) < 1e-15:
            break
    return h


def _betainc(a, b, x):
    if x <= 0 or x >= 1:
        return 0.0 if x <= 0 else 1.0
    front = math.exp(math.lgamma(a + b) - math.lgamma(a) - math.lgamma(b) + a * math.log(x) + b * math.log1p(-x))
    if x < (a + 1) / (a + b + 2):
        return front * _betacf(a, b, x) / a
    return 1 - front * _betacf(b, a, 1 - x) / b


def student_t_two_sided(t, df):
    """Two-sided p-value of a Student t statistic: I_{df/(df+t^2)}(df/2, 1/2)."""
    return _betainc(df / 2, 0.5, df / (df + t * t))


def cluster_bootstrap(diff: list[float], clusters: list[str], reps: int, seed: int, level: float):
    """Percentile interval for the pooled mean difference, resampling whole clusters with replacement.

    Each replicate draws as many clusters as were observed and takes the ratio mean (sum of drawn
    differences / number of drawn rows), so it targets the same pooled mean as the point estimate.
    """
    groups = {}
    for d, c in zip(diff, clusters):
        groups.setdefault(c, []).append(d)
    keys = sorted(groups)
    if len(keys) < 2:
        return None
    sums, sizes = [math.fsum(groups[k]) for k in keys], [len(groups[k]) for k in keys]
    rng = random.Random(seed)
    means = []
    for _ in range(reps):
        pick = [rng.randrange(len(keys)) for _ in keys]
        means.append(math.fsum(sums[i] for i in pick) / sum(sizes[i] for i in pick))
    means.sort()
    lo_i = max(0, math.floor((1 - level) / 2 * reps))
    hi_i = min(reps - 1, math.ceil((1 + level) / 2 * reps) - 1)
    return {"lower": means[lo_i], "upper": means[hi_i], "level": level, "clusters": len(keys), "replications": reps, "seed": seed}


def cluster_robust_t(diff: list[float], clusters: list[str]):
    """Mean difference over its cluster-robust standard error, with the G / (G - 1) small-sample factor."""
    n, groups = len(diff), {}
    if n < 2:
        return None
    m = math.fsum(diff) / n
    for d, c in zip(diff, clusters):
        groups[c] = groups.get(c, 0.0) + (d - m)
    g = len(groups)
    if g < 2:
        return {"meanDifference": m, "statistic": None, "pValue": None, "clusters": g, "reason": "fewer_than_two_clusters"}
    var = g / (g - 1) * math.fsum(s * s for s in groups.values()) / (n * n)
    if var <= 0:
        return {"meanDifference": m, "statistic": None, "pValue": None, "clusters": g, "reason": "zero_variance"}
    stat = m / math.sqrt(var)
    return {"meanDifference": m, "statistic": stat, "pValue": student_t_two_sided(stat, g - 1), "clusters": g,
            "kind": "cluster_robust_t", "smallSampleFactor": "G/(G-1)", "reference": "student_t", "degreesOfFreedom": g - 1}


ROW_FIELDS = "id at fold regime actual forecast baseline interval quantiles"


def compare_forecasts(rows: list[dict], spec: dict):
    _keys(spec, "protocolDigest loss unit horizon baselineId intervalLevel blockLength bootstrapReps seed dmLags tailLevel worstK proofStatus", "spec")
    if spec["loss"] not in ("squared", "absolute"):
        raise ValueError("loss: squared or absolute")
    level, tail = spec["intervalLevel"], spec["tailLevel"]
    if not (0 < level < 1 and 0 < tail < 1):
        raise ValueError("levels must lie in (0, 1)")
    block = _int(spec["blockLength"], 1, "blockLength")
    reps = _int(spec["bootstrapReps"], 100, "bootstrapReps")
    seed, lags, worst = _int(spec["seed"], 0, "seed"), _int(spec["dmLags"], 0, "dmLags"), _int(spec["worstK"], 1, "worstK")
    ids, data, missing = set(), [], []
    if not all(isinstance(r, dict) for r in rows):
        raise ValueError("row: exact fields required")
    clustered = {"cluster" in r for r in rows}
    if len(clustered) > 1:
        raise ValueError("cluster: give it on every row or on none")
    clustered = clustered == {True}
    for r in rows:
        _keys(r, ROW_FIELDS + (" cluster" if clustered else ""), "row")
        if clustered and not (isinstance(r["cluster"], str) and r["cluster"]):
            raise ValueError(f"{r['id']}: cluster must be a non-empty string")
        if r["id"] in ids:
            raise ValueError("duplicate evaluation row")
        ids.add(r["id"])
        values = [r["actual"], r["baseline"]] + ([] if r["forecast"] is None else [r["forecast"]])
        if not all(type(v) in (int, float) and math.isfinite(v) for v in values):
            raise ValueError(f"{r['id']}: finite actual/baseline/forecast required")
        if r["forecast"] is None:
            missing.append(r["id"])
            continue
        data.append((instant(r["at"]), r))
    data.sort(key=lambda x: (x[0], x[1]["id"]))
    rs = [r for _, r in data]
    model = [_loss(spec["loss"], r["actual"], r["forecast"]) for r in rs]
    base = [_loss(spec["loss"], r["actual"], r["baseline"]) for r in rs]
    diff = [a - b for a, b in zip(model, base)]

    def group(key):
        out = {}
        for k in sorted({r[key] for r in rs}, key=str):
            idx = [i for i, r in enumerate(rs) if r[key] == k]
            out[str(k)] = {"n": len(idx), "modelLoss": math.fsum(model[i] for i in idx) / len(idx),
                           "baselineLoss": math.fsum(base[i] for i in idx) / len(idx),
                           "meanDifference": math.fsum(diff[i] for i in idx) / len(idx)}
        return out

    if clustered:
        labels = [r["cluster"] for r in rs]
        dm, robust = None, cluster_robust_t(diff, labels)
        interval = cluster_bootstrap(diff, labels, reps, seed, 0.95) if len(diff) >= 2 else None
        too_few = "fewer than two clusters or paired observations"
    else:
        dm = diebold_mariano(diff, lags)
        interval = block_bootstrap(diff, block, reps, seed, 0.95) if len(diff) >= 2 else None
        too_few = "fewer than two paired observations"
    if missing:
        status, reason = "incomplete", "missing forecasts remain in the evaluation population"
    elif interval is None:
        status, reason = "inconclusive", too_few
    elif clustered and interval["clusters"] < MIN_CLUSTERS:
        status, reason = "inconclusive", f"fewer than {MIN_CLUSTERS} clusters: the cluster interval is unreliable"
    elif interval["upper"] < 0:
        status, reason = "passed", "bootstrap interval of loss difference below zero"
    elif interval["lower"] > 0:
        status, reason = "failed", "model loss exceeds baseline across the bootstrap interval"
    else:
        status, reason = "inconclusive", "bootstrap interval includes zero"
    order = sorted(range(len(rs)), key=lambda i: (-model[i], rs[i]["id"]))
    k_tail = max(1, math.ceil((1 - tail) * len(rs))) if rs else 0
    covered = [r["interval"][0] <= r["actual"] <= r["interval"][1] for r in rs if r["interval"] is not None]
    pinball = {}
    for r in rs:
        for q, v in (r["quantiles"] or {}).items():
            tau = float(q)
            if not 0 < tau < 1:
                raise ValueError(f"{r['id']}: quantile level outside (0, 1)")
            e = r["actual"] - v
            pinball.setdefault(q, []).append(max(tau * e, (tau - 1) * e))
    limitations = ["bootstrap and DM assume a stationary loss differential", "synthetic fixtures; no model experiment advanced"]
    if clustered:
        limitations = ["cluster bootstrap and cluster-robust t assume independent clusters; the percentile cluster interval "
                       f"is liberal with few clusters, and fewer than {MIN_CLUSTERS} are never decisive",
                       "synthetic fixtures; no model experiment advanced"]
    elif len({t for t, _ in data}) < len(data):
        limitations.append("several rows share a timestamp: the moving-block bootstrap and DM treat them as one serial "
                           "sequence, which understates uncertainty for panels; give every row a cluster")
    out = {"status": status, "statusReason": reason, "proofStatus": spec["proofStatus"],
            "proofOverridesStatus": False, "protocolDigest": spec["protocolDigest"], "baselineId": spec["baselineId"],
            "unit": spec["unit"] + ("^2" if spec["loss"] == "squared" else ""), "horizon": spec["horizon"],
            "population": {"evaluated": len(rs), "missingForecasts": missing, "denominator": len(rs) + len(missing)},
            "pooled": {"modelLoss": math.fsum(model) / len(rs) if rs else None, "baselineLoss": math.fsum(base) / len(rs) if rs else None},
            "dieboldMariano": dm, "bootstrap": interval, "byFold": group("fold"), "byRegime": group("regime"),
            "tails": {"worst": [{"id": rs[i]["id"], "modelLoss": model[i], "baselineLoss": base[i]} for i in order[:worst]],
                      "expectedShortfall": {"level": tail, "count": k_tail,
                                            "modelLoss": math.fsum(model[i] for i in order[:k_tail]) / k_tail if k_tail else None}},
            "calibration": {"intervalCoverage": sum(covered) / len(covered) if covered else None, "intervalRows": len(covered),
                            "pinballLoss": {q: math.fsum(v) / len(v) for q, v in sorted(pinball.items())}},
            "failureCases": [{"id": rs[i]["id"], "regime": rs[i]["regime"], "excessLoss": diff[i]} for i in order if diff[i] > 0][:worst],
            "limitations": limitations}
    if clustered:
        out.update(resampling="cluster", clusterRobustT=robust)
    return out


def seed_dispersion(results: dict[int, float], metric: str):
    if len(results) < 2 or not all(type(s) is int for s in results):
        raise ValueError("at least two distinct integer seeds required")
    values = [results[s] for s in sorted(results)]
    if not all(math.isfinite(v) for v in values):
        raise ValueError("nonfinite metric")
    m = math.fsum(values) / len(values)
    return {"metric": metric, "seeds": sorted(results), "min": min(values), "max": max(values), "mean": m,
            "sampleStdev": math.sqrt(math.fsum((v - m) ** 2 for v in values) / (len(values) - 1))}
