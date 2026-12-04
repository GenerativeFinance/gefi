"""GF-M53 prior-only breakout events with timed confirmation and deferred outcomes.

Levels freeze at the event bar from strictly earlier bars. Confirmation, failure
and follow-through are reported only at the bar where they became observable.
"""

from __future__ import annotations

from fractions import Fraction

from .cash import NumericalError
from .directional_common import cost_grid, dates, dec, positive_price
from .reference_common import blocked, decimal, fields, identity, integer, metadata

MODEL, VERSION = "GF-M53", "breakout-1.0.0"


def _bars(c):
    if c["priceAdjustmentPolicy"] != "single_instrument_or_caller_adjusted":
        raise NumericalError("PRICE_ADJUSTMENT_POLICY", "priceAdjustmentPolicy")
    bars = c["bars"]
    if not isinstance(bars, list) or not 3 <= len(bars) <= 5000:
        raise NumericalError("BAR_LIMIT", "bars")
    out = []
    for b in bars:
        fields(b, "date high low close volume", "bar")
        h, l, cl = (positive_price(b[k], f"bar.{k}") for k in ("high", "low", "close"))
        if not l <= cl <= h:
            raise NumericalError("BAR_RANGE", b.get("date", "bar"))
        v = decimal(b["volume"], "bar.volume")
        if v < 0:
            raise NumericalError("NEGATIVE_VOLUME", b["date"])
        out.append({"high": h, "low": l, "close": cl, "volume": v})
    return dates(bars, "bars"), out


def _variance(closes):
    r = [closes[i] / closes[i - 1] - 1 for i in range(1, len(closes))]
    if len(r) < 2:
        return None
    m = sum(r) / len(r)
    return sum((x - m) ** 2 for x in r) / (len(r) - 1)


def detect(c, when, bars):
    lookback = integer(c["lookbackBars"], 2, 500, "lookbackBars")
    confirm = integer(c["confirmationBars"], 1, 100, "confirmationBars")
    horizon = integer(c["outcomeHorizonBars"], 1, 500, "outcomeHorizonBars")
    if horizon < confirm:
        raise NumericalError("OUTCOME_BEFORE_CONFIRMATION", "outcomeHorizonBars")
    if c["duplicatePolicy"] != "suppress_same_direction_while_unresolved":
        raise NumericalError("DUPLICATE_POLICY", "duplicatePolicy")
    min_volume = None if c["minimumVolumeRatio"] is None else decimal(c["minimumVolumeRatio"], "minimumVolumeRatio")
    cost = Fraction(integer(c["costBpsRoundTrip"], 0, 10_000, "costBpsRoundTrip"), 10_000)
    thresholds = [decimal(v, "volatilityRegimeUpperBounds") for v in c["volatilityRegimeUpperBounds"]]
    if any(v <= 0 for v in thresholds) or thresholds != sorted(set(thresholds)) or len(thresholds) > 8:
        raise NumericalError("VOLATILITY_REGIME_BOUNDS", "volatilityRegimeUpperBounds")
    n, events, suppressed, active = len(bars), [], 0, {1: None, -1: None}
    for t in range(lookback, n):
        prior = bars[t - lookback:t]
        resistance, support = max(b["high"] for b in prior), min(b["low"] for b in prior)
        mean_volume = sum(b["volume"] for b in prior) / lookback
        close = bars[t]["close"]
        for direction, level in ((1, resistance), (-1, support)):
            if not (close > level if direction == 1 else close < level):
                continue
            if active[direction] is not None and active[direction] >= t:
                suppressed += 1
                continue
            volume_ratio = None if mean_volume == 0 else bars[t]["volume"] / mean_volume
            var = _variance([b["close"] for b in prior] + [close])
            regime = None
            if var is not None:
                regime = next((i for i, u in enumerate(thresholds) if var <= u * u), len(thresholds))
            state, resolved_at = "pending", None
            for k in range(1, confirm + 1):
                if t + k >= n:
                    break
                beyond = bars[t + k]["close"] > level if direction == 1 else bars[t + k]["close"] < level
                if not beyond:
                    state, resolved_at = "failed", t + k
                    break
                if k == confirm:
                    state, resolved_at = "confirmed", t + k
            active[direction] = n if resolved_at is None else resolved_at
            outcome = None
            if t + horizon < n:
                move = direction * (bars[t + horizon]["close"] / close - 1)
                outcome = {"availableAt": when[t + horizon], "directionalReturn": move, "costAdjustedReturn": move - cost}
            events.append({"t": t, "direction": direction, "level": level, "close": close,
                           "distance": (close - level) / level, "volumeRatio": volume_ratio,
                           "volumeQualified": None if min_volume is None or volume_ratio is None else volume_ratio >= min_volume,
                           "state": state, "resolvedAt": resolved_at, "regime": regime, "outcome": outcome})
    return events, suppressed


def _metrics(events):
    resolved = [e for e in events if e["state"] != "pending"]
    confirmed = [e for e in resolved if e["state"] == "confirmed"]
    outcomes = [e["outcome"]["costAdjustedReturn"] for e in events if e["outcome"]]
    leads = [e["resolvedAt"] - e["t"] for e in confirmed]
    return {"events": len(events), "resolved": len(resolved), "pending": len(events) - len(resolved),
            "precision": None if not resolved else dec(Fraction(len(confirmed), len(resolved))),
            "falseBreakoutRate": None if not resolved else dec(Fraction(len(resolved) - len(confirmed), len(resolved))),
            "meanConfirmationDelayBars": None if not leads else dec(Fraction(sum(leads), len(leads))),
            "outcomesObserved": len(outcomes),
            "meanCostAdjustedReturn": None if not outcomes else dec(sum(outcomes) / len(outcomes))}


FIELDS = ("priceAdjustmentPolicy bars lookbackBars confirmationBars outcomeHorizonBars duplicatePolicy "
          "minimumVolumeRatio costBpsRoundTrip volatilityRegimeUpperBounds asOfIndex requestedAssurance")


def breakout_signals(c: dict) -> dict:
    fields(c, FIELDS, "breakout")
    meta = metadata(c, MODEL, VERSION)
    if c["requestedAssurance"] == "proof_required":
        return blocked(meta)
    when, bars = _bars(c)
    if not isinstance(c["volatilityRegimeUpperBounds"], list):
        raise NumericalError("VOLATILITY_REGIME_BOUNDS", "volatilityRegimeUpperBounds")
    # asOf truncation: replay exactly what was knowable at that bar's close.
    as_of = len(bars) - 1 if c["asOfIndex"] is None else integer(c["asOfIndex"], 0, len(bars) - 1, "asOfIndex")
    when, bars = when[:as_of + 1], bars[:as_of + 1]
    events, suppressed = detect(c, when, bars)
    by_regime = {}
    for e in events:
        by_regime.setdefault(e["regime"], []).append(e)
    qualified = [e for e in events if e["volumeQualified"]]
    return {
        **meta, "computationStatus": "computed", "output": "research_event_replay_no_orders", "asOf": when[-1],
        "levelPolicy": "prior_bars_only_frozen_at_event", "duplicatePolicy": c["duplicatePolicy"],
        "events": [{"eventDate": when[e["t"]], "direction": "up" if e["direction"] == 1 else "down",
                    "levelPrice": dec(e["level"]), "closePrice": dec(e["close"]), "distance": dec(e["distance"]),
                    "volumeRatio": dec(e["volumeRatio"]), "volumeQualified": e["volumeQualified"],
                    "signalState": e["state"], "stateObservedAt": None if e["resolvedAt"] is None else when[e["resolvedAt"]],
                    "volatilityRegimeIndex": e["regime"],
                    "outcome": None if e["outcome"] is None else {
                        "availableAt": e["outcome"]["availableAt"],
                        "directionalReturn": dec(e["outcome"]["directionalReturn"]),
                        "costAdjustedReturn": dec(e["outcome"]["costAdjustedReturn"])}}
                   for e in events],
        "suppressedDuplicateCrossings": suppressed,
        "metrics": {"all": _metrics(events),
                    "volumeQualified": None if c["minimumVolumeRatio"] is None else _metrics(qualified),
                    "byVolatilityRegime": [{"regimeIndex": k, **_metrics(v)} for k, v in sorted(by_regime.items(), key=lambda kv: (kv[0] is None, kv[0] or 0))]},
        "confirmationScore": {"status": "unavailable", "reason": "NO_CALIBRATED_TARGET_OR_TRAINED_MODEL"},
        "limitations": ["Follow-through is an evaluation outcome reported only when its horizon has elapsed.",
                        "Precision/false-breakout rates use this fixed definition only; no future-return claim.",
                        "No orders are placed and no learned confirmation score is provided."],
    }


SENSITIVITY_VERSION = "breakout-sensitivity-1.0.0"


def _baseline(bars, lookback, horizon):
    """Unconditional same-horizon long and short returns from every comparable bar."""
    moves = [bars[t + horizon]["close"] / bars[t]["close"] - 1 for t in range(lookback, len(bars) - horizon)]
    if not moves:
        return None
    mean = sum(moves) / len(moves)
    return {"observations": len(moves), "long": mean, "short": -mean}


def breakout_sensitivity(c: dict) -> dict:
    """Every (confirmation, horizon, cost) cell kept; break-even cost and no-signal baseline per horizon."""
    fields(c, FIELDS + " confirmationBarsGrid outcomeHorizonBarsGrid costBpsRoundTripGrid", "breakoutSensitivity")
    meta = metadata(c, MODEL, SENSITIVITY_VERSION)
    if c["requestedAssurance"] == "proof_required":
        return blocked(meta)
    confirms = [integer(v, 1, 100, "confirmationBarsGrid") for v in c["confirmationBarsGrid"]] \
        if isinstance(c["confirmationBarsGrid"], list) else None
    horizons = [integer(v, 1, 500, "outcomeHorizonBarsGrid") for v in c["outcomeHorizonBarsGrid"]] \
        if isinstance(c["outcomeHorizonBarsGrid"], list) else None
    costs = cost_grid(c["costBpsRoundTripGrid"], "costBpsRoundTripGrid")
    for grid in (confirms, horizons):
        if grid is None or not 1 <= len(grid) <= 20 or grid != sorted(set(grid)):
            raise NumericalError("GRID_ORDER", "sensitivity grid")
    if len(confirms) * len(horizons) * len(costs) > 400:
        raise NumericalError("GRID_LIMIT", "sensitivity grid")
    base = {k: c[k] for k in FIELDS.split()}
    when, bars = _bars(base)
    if c["asOfIndex"] is not None:
        as_of = integer(c["asOfIndex"], 0, len(bars) - 1, "asOfIndex")
        when, bars = when[:as_of + 1], bars[:as_of + 1]
    lookback = integer(c["lookbackBars"], 2, 500, "lookbackBars")
    cells, horizon_rows = [], []
    for h in horizons:
        reference = _baseline(bars, lookback, h)
        for k in confirms:
            if h < k:
                continue  # an outcome horizon before confirmation is not a defined cell
            events, _ = detect({**base, "confirmationBars": k, "outcomeHorizonBars": h, "costBpsRoundTrip": 0}, when, bars)
            observed = [e for e in events if e["outcome"]]
            gross = None if not observed else sum(e["outcome"]["directionalReturn"] for e in observed) / len(observed)
            excess = None
            if observed and reference:
                excess = gross - sum(reference["long"] if e["direction"] == 1 else reference["short"] for e in observed) / len(observed)
            for bps in costs:
                cost = Fraction(bps, 10_000)
                cells.append({"confirmationBars": k, "outcomeHorizonBars": h, "costBpsRoundTrip": bps,
                              **{key: v for key, v in _metrics([{**e, "outcome": None if not e["outcome"] else
                                 {**e["outcome"], "costAdjustedReturn": e["outcome"]["directionalReturn"] - cost}} for e in events]).items()}})
            horizon_rows.append({"confirmationBars": k, "outcomeHorizonBars": h, "outcomesObserved": len(observed),
                                 "meanDirectionalReturn": dec(gross),
                                 "breakEvenCost": {"status": "no_observed_outcomes", "bpsRoundTrip": None} if gross is None
                                 else {"status": "computed", "bpsRoundTrip": dec(gross * 10_000, 6)} if gross > 0
                                 else {"status": "no_positive_return_before_costs", "bpsRoundTrip": None},
                                 "baseline": None if reference is None else {"observations": reference["observations"],
                                                                              "meanLongReturn": dec(reference["long"]),
                                                                              "meanShortReturn": dec(reference["short"])},
                                 "meanExcessOverDirectionMatchedBaseline": dec(excess)})
    return {**meta, "computationStatus": "computed", "baseModelVersion": VERSION, "asOf": when[-1],
            "cells": cells, "breakEven": horizon_rows,
            "interpretation": "descriptive_sensitivity_every_cell_retained_no_threshold_selected",
            "limitations": ["Baseline is the unconditional same-horizon return from every comparable bar, not a trading rule.",
                            "Break-even cost is exact for the linear round-trip cost of this fixed event definition."]}
