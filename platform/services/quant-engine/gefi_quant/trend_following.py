"""GF-M51 trend-following research signals; closed-bar inputs, lagged positions, no orders."""

from __future__ import annotations

from fractions import Fraction

from .cash import NumericalError, day
from .directional_common import (account, break_even_cost, compound, cost_grid, cost_rate, dec, regimes,
                                 roll_aware_bars, summary, walk_forward_summary)
from .reference_common import blocked, fields, identity, integer, metadata

MODEL, VERSION = "GF-M51", "trend-following-1.0.0"
RULES = ("moving_average_crossover", "time_series_momentum", "channel_breakout")


def _params(p):
    fields(p, "rule fastBars slowBars", "parameters")
    if p["rule"] not in RULES:
        raise NumericalError("UNSUPPORTED_TREND_RULE", "rule")
    fast = integer(p["fastBars"], 1, 250, "fastBars")
    slow = integer(p["slowBars"], 1, 250, "slowBars")
    if p["rule"] == "moving_average_crossover" and fast >= slow:
        raise NumericalError("FAST_NOT_BELOW_SLOW", "fastBars")
    return p["rule"], fast, slow


def signal_at(index: list, t: int, rule: str, fast: int, slow: int):
    """Signal from index[0..t] only; None while the window is incomplete."""
    if rule == "moving_average_crossover":
        if t + 1 < slow:
            return None
        f = sum(index[t - fast + 1:t + 1]) / fast
        s = sum(index[t - slow + 1:t + 1]) / slow
    elif rule == "time_series_momentum":
        if t < slow:
            return None
        f, s = index[t], index[t - slow]
    else:  # channel_breakout on prior-only extremes; fastBars is unused by declaration
        if t < slow:
            return None
        window = index[t - slow:t]
        high, low = max(window), min(window)
        return 1 if index[t] > high else -1 if index[t] < low else 0
    return 1 if f > s else -1 if f < s else 0


def _positions(index, rule, fast, slow, lag, long_only, hold_breakout):
    n = len(index)
    signals = [signal_at(index, t, rule, fast, slow) for t in range(n)]
    held, state = [], 0
    for t in range(n):
        s = signals[t]
        if rule == "channel_breakout" and hold_breakout:
            state = state if s in (None, 0) else s
            s = state
        held.append(0 if s is None else (max(s, 0) if long_only else s))
    # weights[t] is exposure over (t, t+1]; signal closed at t-lag+1 decides it.
    weights = [Fraction(0) if t - lag + 1 < 0 else Fraction(held[t - lag + 1]) for t in range(n)]
    return signals, weights


def _run(c, when, returns, index, params):
    rule, fast, slow = _params(params)
    lag = integer(c["executionLagBars"], 1, 20, "executionLagBars")
    if c["exposurePolicy"] not in ("long_short_unit", "long_only_unit"):
        raise NumericalError("EXPOSURE_POLICY", "exposurePolicy")
    signals, weights = _positions(index, rule, fast, slow, lag, c["exposurePolicy"] == "long_only_unit",
                                  c["breakoutHoldPolicy"] == "hold_until_opposite")
    return signals, weights, account(weights, returns, cost_rate(c["costBpsPerUnitTurnover"]), 0)


FIELDS = ("priceAdjustmentPolicy bars parameters executionLagBars exposurePolicy breakoutHoldPolicy "
          "costBpsPerUnitTurnover regimes sensitivityGrid walkForward requestedAssurance")


def trend_following(c: dict) -> dict:
    fields(c, FIELDS, "trendFollowing")
    meta = metadata(c, MODEL, VERSION)
    if c["requestedAssurance"] == "proof_required":
        return blocked(meta)
    if c["breakoutHoldPolicy"] not in ("hold_until_opposite", "signal_bar_only"):
        raise NumericalError("BREAKOUT_HOLD_POLICY", "breakoutHoldPolicy")
    when, returns, index, _ = roll_aware_bars(c)
    signals, weights, acc = _run(c, when, returns, index, c["parameters"])
    baseline = account([Fraction(1)] * len(index), returns, cost_rate(c["costBpsPerUnitTurnover"]), 0)
    regime_rows = []
    for rid, start, end in regimes(c["regimes"], when):
        strategy, count = compound(acc["rows"], when, start, end)
        hold, _ = compound(baseline["rows"], when, start, end)
        regime_rows.append({"id": rid, "intervals": count, "netReturn": dec(strategy), "buyAndHoldNetReturn": dec(hold)})
    if not isinstance(c["sensitivityGrid"], list) or len(c["sensitivityGrid"]) > 40:
        raise NumericalError("GRID_LIMIT", "sensitivityGrid")
    sensitivity = []
    for params in c["sensitivityGrid"]:
        _, _, other = _run(c, when, returns, index, params)
        sensitivity.append({"parameters": params, **summary(other)})
    return {
        **meta, "computationStatus": "computed", "output": "research_simulation_no_orders",
        "signalTiming": "closed_bar_then_lagged_exposure", "executionLagBars": c["executionLagBars"],
        "bars": [{"date": when[t], "signal": signals[t], "exposureOverNextInterval": dec(weights[t]),
                  "researchEquity": dec(acc["rows"][t - 1]["netCurve"]) if t else dec(1)} for t in range(len(when))],
        "strategy": summary(acc),
        "costTotal": dec(sum(r["cost"] for r in acc["rows"])),
        "baseline": {"id": "buy_and_hold_unit", **summary(baseline)},
        "regimes": regime_rows,
        "sensitivity": {"scope": "in_sample_full_series_descriptive_only", "rows": sensitivity},
        "walkForward": _walk_forward(c, when, returns, index),
        "limitations": ["Historical research simulation; not evidence of future returns or a trading instruction.",
                        "No orders are placed. Slippage beyond the declared turnover cost is not modelled.",
                        "Statistical acceptance requires preregistered data, cutoff, baseline and thresholds."],
    }


def _walk_forward(c, when, returns, index):
    wf = c["walkForward"]
    if wf is None:
        return {"status": "not_requested"}
    fields(wf, "selectionCriterion candidates folds", "walkForward")
    if wf["selectionCriterion"] != "train_net_return_then_grid_order":
        raise NumericalError("SELECTION_CRITERION", "selectionCriterion")
    if not isinstance(wf["candidates"], list) or not 1 <= len(wf["candidates"]) <= 20:
        raise NumericalError("CANDIDATE_LIMIT", "candidates")
    if not isinstance(wf["folds"], list) or not 1 <= len(wf["folds"]) <= 20:
        raise NumericalError("FOLD_LIMIT", "folds")
    runs = [_run(c, when, returns, index, p)[2] for p in wf["candidates"]]
    folds = []
    for fold in wf["folds"]:
        fields(fold, "id trainStart trainEnd testStart testEnd", "fold")
        fid = identity(fold["id"], "fold.id")
        ts, te, vs, ve = (day(fold[k], k) for k in ("trainStart", "trainEnd", "testStart", "testEnd"))
        if not ts <= te < vs <= ve:
            raise NumericalError("FOLD_OVERLAP_OR_ORDER", fid)
        scores = [compound(r["rows"], when, fold["trainStart"], fold["trainEnd"]) for r in runs]
        if any(count == 0 for _, count in scores):
            raise NumericalError("EMPTY_TRAIN_WINDOW", fid)
        best = max(range(len(runs)), key=lambda i: (scores[i][0], -i))
        test, count = compound(runs[best]["rows"], when, fold["testStart"], fold["testEnd"])
        folds.append({"id": fid, "selected": wf["candidates"][best], "trainNetReturn": dec(scores[best][0]),
                      "testNetReturn": dec(test), "testIntervals": count,
                      "testOutcome": None if test is None else ("loss" if test < 0 else "gain_or_flat")})
    return {"status": "computed", "foldsRetainedIncludingLosses": len(folds), "folds": folds}


SENSITIVITY_VERSION = "trend-cost-sensitivity-1.0.0"


def trend_cost_sensitivity(c: dict) -> dict:
    """Cost grid and break-even cost for one declared rule; walk-forward folds aggregated."""
    fields(c, FIELDS + " costGridBps", "trendCostSensitivity")
    base = {k: v for k, v in c.items() if k != "costGridBps"}
    meta = metadata(c, MODEL, SENSITIVITY_VERSION)
    if c["requestedAssurance"] == "proof_required":
        return blocked(meta)
    grid = cost_grid(c["costGridBps"])
    full = trend_following(base)
    when, returns, index, _ = roll_aware_bars(c)
    cells = []
    for bps in grid:
        _, _, acc = _run({**base, "costBpsPerUnitTurnover": bps}, when, returns, index, c["parameters"])
        cells.append({"costBpsPerUnitTurnover": bps, **summary(acc)})
    _, _, zero = _run({**base, "costBpsPerUnitTurnover": 0}, when, returns, index, c["parameters"])
    intervals = [(float(1 + r["gross"]), float(r["trade"]), 1.0) for r in zero["rows"]]
    wf = full["walkForward"]
    folds = None
    if wf["status"] == "computed":
        windows = [(f["testStart"], f["testEnd"]) for f in c["walkForward"]["folds"]]
        folds = walk_forward_summary(wf["folds"], windows, "testNetReturn")
    return {**meta, "computationStatus": "computed", "baseModelVersion": VERSION, "parameters": c["parameters"],
            "costGrid": cells, "breakEvenCost": break_even_cost(intervals),
            "walkForwardSummary": folds or {"status": "not_requested"},
            "interpretation": "descriptive_sensitivity_no_threshold_selected",
            "limitations": ["Break-even cost uses the same lagged positions; slippage that varies with size is not modelled.",
                            "A positive break-even on synthetic or in-sample bars is not evidence of future returns."]}
