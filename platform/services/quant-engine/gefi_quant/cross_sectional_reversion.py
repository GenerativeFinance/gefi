"""GF-M52 group-neutral cross-sectional reversal research; exact weights, lagged trades.

Inputs are dated panels of supplied total-return-adjusted simple returns in one
declared currency. Signals use returns through the formation close only.
"""

from __future__ import annotations

from fractions import Fraction
import math

from .cash import NumericalError, day
from .directional_common import break_even_cost, cost_grid, dec, dates, walk_forward_summary
from .reference_common import blocked, decimal, fields, identity, integer, metadata

MODEL, VERSION = "GF-M52", "cross-sectional-reversion-1.0.0"
STATUSES = ("active", "unavailable", "delisted")


def _panel(c):
    if c["returnPolicy"] != "total_return_adjusted_simple_single_currency":
        raise NumericalError("RETURN_ADJUSTMENT_POLICY", "returnPolicy")
    if not isinstance(c["panel"], list) or not 3 <= len(c["panel"]) <= 520:
        raise NumericalError("PANEL_LIMIT", "panel")
    when = dates(c["panel"], "panel")
    rows, delisted = [], set()
    for t, snap in enumerate(c["panel"]):
        fields(snap, "date assets", "panel.date")
        if not isinstance(snap["assets"], list) or len(snap["assets"]) > 500:
            raise NumericalError("UNIVERSE_LIMIT", "assets")
        out = {}
        for a in snap["assets"]:
            fields(a, "id group status returnSincePrior borrowable factorLoadings", "asset")
            aid = identity(a["id"], "asset.id")
            if aid in out:
                raise NumericalError("DUPLICATE_ASSET", aid)
            if aid in delisted:
                raise NumericalError("ASSET_AFTER_DELISTING", aid)
            if a["status"] not in STATUSES or type(a["borrowable"]) is not bool:
                raise NumericalError("ASSET_STATUS", aid)
            r = None if a["returnSincePrior"] is None else decimal(a["returnSincePrior"], "returnSincePrior")
            if r is not None and r < -1:
                raise NumericalError("RETURN_BELOW_TOTAL_LOSS", aid)
            if a["status"] == "delisted":
                if r is None:
                    raise NumericalError("DELISTING_RETURN_REQUIRED", aid)
                delisted.add(aid)
            if not isinstance(a["factorLoadings"], dict) or len(a["factorLoadings"]) > 8:
                raise NumericalError("FACTOR_LIMIT", aid)
            loads = {identity(k, "factor"): decimal(v, "factorLoading") for k, v in a["factorLoadings"].items()}
            out[aid] = {"group": identity(a["group"], "asset.group"), "status": a["status"], "r": r,
                        "borrowable": a["borrowable"], "loads": loads}
        rows.append(out)
    return when, rows


def _form(rows, t, lookback, min_group):
    """Group-demeaned lookback returns using panel[t-lookback+1..t] only."""
    if t - lookback + 1 < 1:
        return None
    cum = {}
    for aid, a in rows[t].items():
        if a["status"] != "active":
            continue
        window = [rows[s].get(aid) for s in range(t - lookback + 1, t + 1)]
        if any(w is None or w["status"] != "active" or w["r"] is None for w in window):
            continue  # incomplete or unavailable history: excluded, never imputed
        v = Fraction(1)
        for w in window:
            v *= 1 + w["r"]
        cum[aid] = v - 1
    groups = {}
    for aid in cum:
        groups.setdefault(rows[t][aid]["group"], []).append(aid)
    deviation = {}
    for members in groups.values():
        if len(members) < min_group:
            continue
        mean = sum(cum[a] for a in members) / len(members)
        for a in members:
            deviation[a] = cum[a] - mean
    return deviation


def _weights(rows, t, deviation):
    groups, flags = {}, []
    for aid, d in deviation.items():
        groups.setdefault(rows[t][aid]["group"], []).append(aid)
    raw = {}
    for g, members in sorted(groups.items()):
        w = {a: -deviation[a] for a in members}
        blocked_shorts = [a for a in members if w[a] < 0 and not rows[t][a]["borrowable"]]
        for a in blocked_shorts:
            w[a] = Fraction(0)
        longs = sum(v for v in w.values() if v > 0)
        shorts = -sum(v for v in w.values() if v < 0)
        if blocked_shorts:
            flags.append({"group": g, "unborrowableShortsExcluded": sorted(blocked_shorts)})
        if longs == 0 or shorts == 0:
            flags.append({"group": g, "state": "no_neutral_pair"})
            continue
        side = min(longs, shorts)
        for a, v in w.items():
            if v:
                raw[a] = v * side / (longs if v > 0 else shorts)
    gross = sum(abs(v) for v in raw.values())
    return ({} if gross == 0 else {a: v / gross for a, v in raw.items() if v}), flags


def _ranks(values: dict):
    order = sorted(values, key=lambda a: (values[a], a))
    ranks, i = {}, 0
    while i < len(order):
        j = i
        while j + 1 < len(order) and values[order[j + 1]] == values[order[i]]:
            j += 1
        for k in range(i, j + 1):
            ranks[order[k]] = Fraction(i + j + 2, 2)
        i = j + 1
    return ranks


def _spearman(x: dict, y: dict):
    keys = sorted(set(x) & set(y))
    if len(keys) < 3:
        return None
    rx, ry = _ranks({k: x[k] for k in keys}), _ranks({k: y[k] for k in keys})
    mx, my = sum(rx.values()) / len(keys), sum(ry.values()) / len(keys)
    cov = sum((rx[k] - mx) * (ry[k] - my) for k in keys)
    vx = sum((rx[k] - mx) ** 2 for k in keys)
    vy = sum((ry[k] - my) ** 2 for k in keys)
    if vx == 0 or vy == 0:
        return None
    return float(cov) / math.sqrt(float(vx) * float(vy))


def _simulate(c, when, rows, lookback, hold):
    lag = integer(c["signalToTradeLagDates"], 1, 20, "signalToTradeLagDates")
    min_group = integer(c["minimumGroupSize"], 2, 500, "minimumGroupSize")
    cost = Fraction(integer(c["costBpsPerUnitTurnover"], 0, 10_000, "costBpsPerUnitTurnover"), 10_000)
    borrow = Fraction(integer(c["borrowFeeBpsPerDate"], 0, 10_000, "borrowFeeBpsPerDate"), 10_000)
    n, held, curve, peak, max_dd, turnover = len(rows), {}, Fraction(1), Fraction(1), Fraction(0), Fraction(0)
    dated, rebalances, next_form = [], [], lookback
    for t in range(n):
        if t >= next_form and t + lag < n - 1:
            deviation = _form(rows, t, lookback, min_group)
            target, flags = _weights(rows, t, deviation or {})
            signal = {a: -d for a, d in (deviation or {}).items()}
            trade_t = t + lag
            realised = {}
            end = min(n - 1, trade_t + hold)
            for a in target.keys() | signal.keys():
                v, ok = Fraction(1), True
                for s in range(trade_t + 1, end + 1):
                    rec = rows[s].get(a)
                    if rec is None or rec["r"] is None:
                        ok = False
                        break
                    v *= 1 + rec["r"]
                    if rec["status"] == "delisted":
                        break
                if ok and end > trade_t:
                    realised[a] = v - 1
            groups = {}
            for a, w in target.items():
                groups.setdefault(rows[t][a]["group"], Fraction(0))
                groups[rows[t][a]["group"]] += w
            factors = {}
            for a, w in target.items():
                for f, v in rows[t][a]["loads"].items():
                    factors[f] = factors.get(f, Fraction(0)) + w * v
            missing = sorted({f for a in target for f in factors if f not in rows[t][a]["loads"]})
            rebalances.append({"formationDate": when[t], "tradeDate": when[trade_t], "formationIndex": t, "tradeIndex": trade_t,
                               "eligible": len(deviation or {}), "target": target, "deviation": deviation or {}, "flags": flags,
                               "rankIc": _spearman(signal, realised), "groupNet": groups, "factors": factors,
                               "factorLoadingsMissing": missing,
                               "shortCandidates": sum(1 for d in (deviation or {}).values() if d > 0),
                               "shortsHeld": sum(1 for w in target.values() if w < 0)})
            next_form = t + hold
    pending = {r["tradeIndex"]: r for r in rebalances}
    for t in range(n):
        trade_cost = trade = Fraction(0)
        if t in pending:
            target = pending[t]["target"]
            trade = sum(abs(target.get(a, 0) - held.get(a, 0)) for a in target.keys() | held.keys())
            turnover += trade
            trade_cost = trade * cost
            held = dict(target)
        if t + 1 >= n:
            break
        gross, out = Fraction(0), []
        for a, w in held.items():
            rec = rows[t + 1].get(a)
            if rec is None or rec["r"] is None:
                raise NumericalError("HELD_RETURN_MISSING", f"{a}@{when[t + 1]}")
            gross += w * rec["r"]
            if rec["status"] == "delisted":
                out.append(a)
        fee = borrow * -sum(w for w in held.values() if w < 0)
        factor = (1 - trade_cost) * (1 + gross - fee)
        curve *= factor
        if curve <= 0:
            raise NumericalError("RESEARCH_EQUITY_EXHAUSTED", when[t + 1])
        peak = max(peak, curve)
        max_dd = max(max_dd, 1 - curve / peak)
        for a in out:
            held.pop(a)  # delisting proceeds move to cash at the delisting return
        dated.append({"date": when[t + 1], "grossReturn": gross, "borrowFee": fee, "tradeCost": trade_cost, "turnover": trade,
                      "netReturn": factor - 1, "netExposure": sum(held.values()),
                      "researchEquity": curve, "delisted": out})
    ics = [r["rankIc"] for r in rebalances if r["rankIc"] is not None]
    return {"rebalances": rebalances, "dated": dated, "netReturn": curve - 1, "maxDrawdown": max_dd,
            "turnover": turnover, "meanRankIc": None if not ics else sum(ics) / len(ics), "icCount": len(ics)}


def _half_life(c, when, rows):
    cfg = c["halfLife"]
    if cfg is None:
        return {"status": "not_requested"}
    fields(cfg, "minimumObservations tStatisticThreshold", "halfLife")
    minimum = integer(cfg["minimumObservations"], 10, 100_000, "minimumObservations")
    threshold = float(decimal(cfg["tStatisticThreshold"], "tStatisticThreshold"))
    if threshold >= 0:
        raise NumericalError("T_THRESHOLD_SIGN", "tStatisticThreshold")
    level, xs, ys = {}, [], []
    for t in range(1, len(rows)):
        groups = {}
        for a, rec in rows[t].items():
            if rec["status"] == "active" and rec["r"] is not None:
                groups.setdefault(rec["group"], []).append(a)
        seen = set()
        for members in groups.values():
            if len(members) < 2:
                continue
            mean = sum(rows[t][a]["r"] for a in members) / len(members)
            for a in members:
                rel = math.log(float(1 + rows[t][a]["r"])) - math.log(float(1 + mean))
                if a in level:
                    xs.append(level[a])
                    ys.append(rel)
                level[a] = level.get(a, 0.0) + rel
                seen.add(a)
        for a in list(level):
            if a not in seen:
                level.pop(a)  # broken history restarts the relative level
    n = len(xs)
    base = {"method": "pooled_ar1_on_group_relative_log_level", "observations": n, "tStatisticThreshold": cfg["tStatisticThreshold"]}
    if n < minimum:
        return {**base, "status": "flagged_insufficient_observations", "halfLifeDates": None}
    mx, my = sum(xs) / n, sum(ys) / n
    sxx = sum((x - mx) ** 2 for x in xs)
    if sxx == 0:
        return {**base, "status": "flagged_degenerate_levels", "halfLifeDates": None}
    beta = sum((x - mx) * (y - my) for x, y in zip(xs, ys)) / sxx
    resid = [y - my - beta * (x - mx) for x, y in zip(xs, ys)]
    se = math.sqrt(sum(e * e for e in resid) / (n - 2) / sxx) if n > 2 else float("inf")
    tstat = beta / se if se > 0 else float("-inf")
    out = {**base, "beta": round(beta, 12), "tStatistic": round(tstat, 6) if math.isfinite(tstat) else None}
    if not (-1 < beta < 0) or not tstat < threshold:
        return {**out, "status": "flagged_unsupported_stationarity", "halfLifeDates": None}
    return {**out, "status": "estimated_conditional_on_declared_threshold",
            "halfLifeDates": round(-math.log(2) / math.log(1 + beta), 6)}


FIELDS = ("returnPolicy panel lookbackDates holdingDates signalToTradeLagDates minimumGroupSize costBpsPerUnitTurnover "
          "borrowFeeBpsPerDate neutralisation halfLife walkForward requestedAssurance")


def cross_sectional_reversion(c: dict) -> dict:
    fields(c, FIELDS, "crossSectionalReversion")
    meta = metadata(c, MODEL, VERSION)
    if c["requestedAssurance"] == "proof_required":
        return blocked(meta)
    if c["neutralisation"] != "group_demeaned_dollar_neutral_per_group":
        raise NumericalError("NEUTRALISATION_POLICY", "neutralisation")
    when, rows = _panel(c)
    lookback = integer(c["lookbackDates"], 1, 260, "lookbackDates")
    hold = integer(c["holdingDates"], 1, 260, "holdingDates")
    run = _simulate(c, when, rows, lookback, hold)
    rebal = [{"formationDate": r["formationDate"], "tradeDate": r["tradeDate"], "eligibleAssets": r["eligible"],
              "weights": {a: dec(w) for a, w in sorted(r["target"].items())},
              "groupRelativeDeviations": {a: dec(d) for a, d in sorted(r["deviation"].items())},
              "ranks": {a: str(k) for a, k in sorted(_ranks(r["deviation"]).items())},
              "grossExposure": dec(sum(abs(w) for w in r["target"].values())),
              "netExposure": dec(sum(r["target"].values())),
              "groupNetExposure": {g: dec(v) for g, v in sorted(r["groupNet"].items())},
              "factorExposure": {f: dec(v) for f, v in sorted(r["factors"].items())},
              "factorLoadingsMissing": r["factorLoadingsMissing"],
              "shortAvailability": {"shortCandidates": r["shortCandidates"], "shortsHeld": r["shortsHeld"]},
              "rankIc": None if r["rankIc"] is None else round(r["rankIc"], 12), "flags": r["flags"]}
             for r in run["rebalances"]]
    return {**meta, "computationStatus": "computed", "output": "research_simulation_no_orders",
            "signalTiming": "formation_close_then_lagged_trade",
            "rankConvention": "1_is_most_negative_group_relative_deviation_average_ties", "rebalances": rebal,
            "dated": [{**{k: dec(v) for k, v in d.items() if k not in ("date", "delisted")}, "date": d["date"],
                       "delisted": d["delisted"]} for d in run["dated"]],
            "strategy": {"netReturn": dec(run["netReturn"]), "maxDrawdown": dec(run["maxDrawdown"]),
                         "turnover": dec(run["turnover"]),
                         "meanRankIc": None if run["meanRankIc"] is None else round(run["meanRankIc"], 12),
                         "rankIcObservations": run["icCount"]},
            "halfLife": _half_life(c, when, rows),
            "walkForward": _walk_forward(c, when, rows),
            "limitations": ["Research simulation on supplied returns; no orders, no future-return claim.",
                            "Factor exposure covers only caller-supplied loadings; omitted factors are unmeasured.",
                            "Half-life is a flagged diagnostic, not a stationarity proof."]}


def _walk_forward(c, when, rows):
    wf = c["walkForward"]
    if wf is None:
        return {"status": "not_requested"}
    fields(wf, "candidates folds", "walkForward")
    if not isinstance(wf["candidates"], list) or not 1 <= len(wf["candidates"]) <= 12:
        raise NumericalError("CANDIDATE_LIMIT", "candidates")
    if not isinstance(wf["folds"], list) or not 1 <= len(wf["folds"]) <= 12:
        raise NumericalError("FOLD_LIMIT", "folds")
    candidates = []
    for p in wf["candidates"]:
        fields(p, "lookbackDates holdingDates", "candidate")
        candidates.append((integer(p["lookbackDates"], 1, 260, "lookbackDates"), integer(p["holdingDates"], 1, 260, "holdingDates")))
    folds = []
    for fold in wf["folds"]:
        fields(fold, "id trainEndIndex testEndIndex", "fold")
        fid = identity(fold["id"], "fold.id")
        train_end = integer(fold["trainEndIndex"], 2, len(rows) - 2, "trainEndIndex")
        test_end = integer(fold["testEndIndex"], train_end + 1, len(rows) - 1, "testEndIndex")
        train = rows[:train_end + 1]
        scores = []
        for lb, hd in candidates:
            # Nested: the candidate is scored on a truncated panel, so no test-period date is visible.
            scores.append(_simulate(c, when[:train_end + 1], train, lb, hd)["netReturn"])
        best = max(range(len(candidates)), key=lambda i: (scores[i], -i))
        lb, hd = candidates[best]
        full = _simulate(c, when[:test_end + 1], rows[:test_end + 1], lb, hd)
        test = Fraction(1)
        for d in full["dated"]:
            if d["date"] > when[train_end]:
                test *= 1 + d["netReturn"]
        folds.append({"id": fid, "selected": {"lookbackDates": lb, "holdingDates": hd},
                      "trainNetReturn": dec(scores[best]), "testNetReturn": dec(test - 1),
                      "trainEnd": when[train_end], "testEnd": when[test_end]})
    return {"status": "computed", "selection": "train_net_return_then_candidate_order", "folds": folds}


SENSITIVITY_VERSION = "cross-sectional-reversion-sensitivity-1.0.0"


def reversion_cost_sensitivity(c: dict) -> dict:
    """Trading-cost x borrow-fee grid, break-even trading cost and walk-forward aggregation."""
    fields(c, FIELDS + " costGridBps borrowFeeGridBps", "reversionCostSensitivity")
    base = {k: v for k, v in c.items() if k not in ("costGridBps", "borrowFeeGridBps")}
    meta = metadata(c, MODEL, SENSITIVITY_VERSION)
    if c["requestedAssurance"] == "proof_required":
        return blocked(meta)
    if c["neutralisation"] != "group_demeaned_dollar_neutral_per_group":
        raise NumericalError("NEUTRALISATION_POLICY", "neutralisation")
    costs, fees = cost_grid(c["costGridBps"]), cost_grid(c["borrowFeeGridBps"], "borrowFeeGridBps")
    if len(costs) * len(fees) > 100:
        raise NumericalError("GRID_LIMIT", "costGridBps x borrowFeeGridBps")
    when, rows = _panel(c)
    lookback = integer(c["lookbackDates"], 1, 260, "lookbackDates")
    hold = integer(c["holdingDates"], 1, 260, "holdingDates")
    cells = []
    for bps in costs:
        for fee in fees:
            run = _simulate({**base, "costBpsPerUnitTurnover": bps, "borrowFeeBpsPerDate": fee}, when, rows, lookback, hold)
            cells.append({"costBpsPerUnitTurnover": bps, "borrowFeeBpsPerDate": fee, "netReturn": dec(run["netReturn"]),
                          "maxDrawdown": dec(run["maxDrawdown"]), "turnover": dec(run["turnover"])})
    declared = _simulate({**base, "costBpsPerUnitTurnover": 0}, when, rows, lookback, hold)
    intervals = [(1.0, float(d["turnover"]), float(1 + d["grossReturn"] - d["borrowFee"])) for d in declared["dated"]]
    full = cross_sectional_reversion(base)
    summary = {"status": "not_requested"}
    if full["walkForward"]["status"] == "computed":
        folds = full["walkForward"]["folds"]
        windows = [(when[when.index(f["trainEnd"]) + 1], f["testEnd"]) for f in folds]
        summary = walk_forward_summary(folds, windows, "testNetReturn")
    return {**meta, "computationStatus": "computed", "baseModelVersion": VERSION,
            "grid": cells, "breakEvenTradingCost": {**break_even_cost(intervals),
                                                    "atBorrowFeeBpsPerDate": c["borrowFeeBpsPerDate"]},
            "walkForwardSummary": summary, "interpretation": "descriptive_sensitivity_no_threshold_selected",
            "limitations": ["Costs are linear in turnover; market impact and borrow recalls are not modelled.",
                            "Distinct fold selections indicate parameter instability; no stability threshold is chosen."]}
