"""Leakage injection and cutoff-mutation suite for nine directional and time-series models (S09-T19).

This suite is separate from `tests/test_leakage_conformance.py` (#1237). That file drives evaluation entry points
with shared leakage fixture families and records each entry point's decision. This module works one level down,
on each producer's own cutoff or lag rule, and answers a different question: would a test notice if that rule
were wrong?

For each model it defines:

* **injection probes** that run against the unchanged code: shift a feature or label forward, add a
  post-cutoff observation, or reorder timestamps. Each probe returns True when the model behaves as its
  declaration requires: it ignores the injected future data, refuses it, or changes its output where the
  input really did change;
* **mutants**: one-line edits of the model's cutoff or lag logic. Each is applied to the source text and
  executed as a separate in-memory module (``gefi_quant.<name>__mutant``). The working tree is never written.

`evaluate(model)` reports per model:
- `probesOnOriginal`: every probe must pass on the unchanged code;
- per mutant `caughtBy`: the probes that fail on the mutant;
- an overall status: `caught`, `not_caught` (a finding, recorded and not fixed here), or `not_testable` with
  its reason.

A probe failing on the original is a leak in that model. It is reported as a finding; this module never edits
another owner's producer.

Usage (from platform/):
  PYTHONPATH=evaluation:services/quant-engine python3 evaluation/directional_leakage_mutation.py
"""
from __future__ import annotations

import copy
from datetime import date, timedelta
from fractions import Fraction as F
import importlib
import json
from pathlib import Path
import random
import sys
import types

HERE = Path(__file__).resolve().parent
QUANT = HERE.parent / "services" / "quant-engine"
for _p in (HERE, QUANT):
    if str(_p) not in sys.path:
        sys.path.insert(0, str(_p))

from gefi_quant.cash import NumericalError  # noqa: E402

REFUSED = (NumericalError, AssertionError, IndexError, KeyError, TypeError)


def refused(fn, *args):
    try:
        fn(*args)
    except REFUSED:
        return True
    return False


# ---- in-memory mutation -------------------------------------------------------------------------------------

def source_path(module_name):
    if module_name.startswith("gefi_quant."):
        return QUANT / "gefi_quant" / (module_name.split(".", 1)[1] + ".py")
    return HERE / (module_name + ".py")


def source_of(module_name):
    return source_path(module_name).read_text()


def mutate(module_name, edits):
    """Execute `module_name` with the given (old, new) substitutions as a fresh module; nothing on disk changes."""
    text = source_of(module_name)
    for old, new in edits:
        if text.count(old) != 1:
            raise ValueError(f"mutation anchor not unique in {module_name}: {old!r} ({text.count(old)})")
        text = text.replace(old, new)
    module = types.ModuleType(f"{module_name}__mutant")
    module.__package__ = module_name.rpartition(".")[0] or None
    module.__file__ = str(source_path(module_name))  # module-level paths resolve as in the original
    exec(compile(text, f"<mutant of {module_name}>", "exec"), module.__dict__)
    return module


def rebind(host_name, helper_name, helper_mutant):
    """Fresh copy of `host_name` whose names imported from `helper_name` point at `helper_mutant`."""
    helper = importlib.import_module(helper_name)
    host = types.ModuleType(f"{host_name}__rebound")
    host.__package__ = host_name.rpartition(".")[0] or None
    exec(compile(source_of(host_name), f"<rebound {host_name}>", "exec"), host.__dict__)
    for name, value in list(host.__dict__.items()):
        if getattr(helper, name, object()) is value and hasattr(helper_mutant, name):
            host.__dict__[name] = getattr(helper_mutant, name)
    return host


# ---- shared synthetic inputs (self-contained; no repository fixtures are read) -------------------------------

def walk(n, seed, start=100.0, step=0.02):
    rng, p, out = random.Random(seed), start, []
    for _ in range(n):
        p *= 1 + rng.uniform(-step, step * 1.05)
        out.append(round(p, 4))
    return out


def days(n, start=date(2026, 1, 5)):
    return [(start + timedelta(days=i)).isoformat() for i in range(n)]


# ---- GF-M51 trend following (#163) ---------------------------------------------------------------------------

def m51_config(closes, **kw):
    c = {"priceAdjustmentPolicy": "explicit_roll_closes",
         "bars": [{"date": d, "contractId": "X", "close": f"{p:.4f}", "rollFromClose": None} for d, p in zip(days(len(closes)), closes)],
         "parameters": {"rule": "channel_breakout", "fastBars": 1, "slowBars": 8}, "executionLagBars": 1,
         "exposurePolicy": "long_short_unit", "breakoutHoldPolicy": "hold_until_opposite", "costBpsPerUnitTurnover": 5,
         "regimes": [], "sensitivityGrid": [], "walkForward": None, "requestedAssurance": "none"}
    c.update(kw)
    return c


def m51_probes(ns):
    closes = walk(120, 51)
    rules = ({"rule": "moving_average_crossover", "fastBars": 3, "slowBars": 10},
             {"rule": "time_series_momentum", "fastBars": 1, "slowBars": 6},
             {"rule": "channel_breakout", "fastBars": 1, "slowBars": 8})
    out = {}
    future_ok = True
    for params in rules:
        base = ns.trend_following(m51_config(closes, parameters=params))["bars"]
        for cut in range(20, 115, 6):
            for factor in (1.7, 0.4):
                changed = closes[:cut + 1] + [p * factor for p in closes[cut + 1:]]
                other = ns.trend_following(m51_config(changed, parameters=params))["bars"]
                future_ok &= base[:cut + 1] == other[:cut + 1]
    out["future_bars_change_no_earlier_signal_or_exposure"] = future_ok
    # Control: the same series made a new high on bar 30 must move the channel signal on bar 30 itself and not on
    # bar 29, so the invariance above cannot pass by an inert rule.
    spike = [100.0] * 30 + [120.0] + [119.0] * 10
    sig = [b["signal"] for b in ns.trend_following(m51_config(spike))["bars"]]
    out["new_high_signals_on_its_own_bar_only"] = sig[29] == 0 and sig[30] == 1
    # Label shifted forward: a series whose every next return is known (alternating) must not be traded perfectly.
    alternating = [100.0, 110.0] * 20
    honest = ns.trend_following(m51_config(alternating, parameters={"rule": "time_series_momentum", "fastBars": 1, "slowBars": 1},
                                            costBpsPerUnitTurnover=0))
    out["alternating_series_cannot_be_timed"] = F(honest["strategy"]["grossReturn"]) < 0
    # Exposure on the first bar that has a signal must be zero at lag 1 only after the signal bar closes.
    lagged = ns.trend_following(m51_config(closes, executionLagBars=3))["bars"]
    first = next(t for t, b in enumerate(lagged) if b["signal"] is not None)
    out["no_exposure_before_signal_plus_lag"] = all(F(b["exposureOverNextInterval"]) == 0 for b in lagged[:first + 2])
    swapped = m51_config(closes)
    swapped["bars"][10]["date"], swapped["bars"][11]["date"] = swapped["bars"][11]["date"], swapped["bars"][10]["date"]
    out["reordered_timestamps_refused"] = refused(ns.trend_following, swapped)
    return out


M51 = {
    "issue": "#163", "limits": "Roll-close leakage (an incoming contract's close used before the roll) is validated by roll_aware_bars refusals, not mutated here.", "module": "gefi_quant.trend_following", "probes": m51_probes,
    "mutants": [
        ("exposure_uses_signal_one_bar_later", "gefi_quant.trend_following",
         "Fraction(0) if t - lag + 1 < 0 else Fraction(held[t - lag + 1])",
         "Fraction(0) if t - lag + 2 < 0 or t - lag + 2 >= n else Fraction(held[t - lag + 2])"),
        ("channel_includes_current_bar", "gefi_quant.trend_following",
         "window = index[t - slow:t]", "window = index[t - slow + 1:t + 2]"),
        ("moving_average_reads_next_bar", "gefi_quant.trend_following",
         "s = sum(index[t - slow + 1:t + 1]) / slow", "s = sum(index[t - slow + 2:t + 2]) / slow"),
    ]}


# ---- GF-M52 cross-sectional reversion (#164) -----------------------------------------------------------------

def m52_panel(n, seed, groups=2, per_group=4):
    rng, panel = random.Random(seed), []
    ids = [(f"S{g}_{i}", f"G{g}") for g in range(groups) for i in range(per_group)]
    for t, d in enumerate(days(n, date(2026, 1, 1))):
        panel.append({"date": d, "assets": [
            {"id": a, "group": g, "status": "active", "returnSincePrior": None if t == 0 else f"{rng.uniform(-0.04, 0.04):.6f}",
             "borrowable": True, "factorLoadings": {}} for a, g in ids]})
    return panel


def m52_config(panel, **kw):
    c = {"returnPolicy": "total_return_adjusted_simple_single_currency", "panel": panel, "lookbackDates": 3, "holdingDates": 4,
         "signalToTradeLagDates": 1, "minimumGroupSize": 2, "costBpsPerUnitTurnover": 5, "borrowFeeBpsPerDate": 1,
         "neutralisation": "group_demeaned_dollar_neutral_per_group", "halfLife": None, "walkForward": None, "requestedAssurance": "none"}
    c.update(kw)
    return c


def m52_probes(ns):
    panel = m52_panel(40, 52)
    run = lambda p, **kw: ns.cross_sectional_reversion(m52_config(p, **kw))  # noqa: E731
    base = run(panel)
    second = base["rebalances"][1]
    f = [p["date"] for p in panel].index(second["formationDate"])
    out = {}
    future = copy.deepcopy(panel)
    for snap in future[f + 1:]:
        for a in snap["assets"]:
            a["returnSincePrior"] = "0.300000"
    out["post_formation_returns_ignored"] = run(future)["rebalances"][1]["weights"] == second["weights"]
    inside = copy.deepcopy(panel)
    inside[f]["assets"][0]["returnSincePrior"] = "0.250000"
    out["formation_date_return_used"] = run(inside)["rebalances"][1]["weights"] != second["weights"]
    before = copy.deepcopy(panel)
    before[f - 3]["assets"][0]["returnSincePrior"] = "0.250000"
    out["return_before_lookback_ignored"] = run(before)["rebalances"][1]["weights"] == second["weights"]
    lagged = run(panel, signalToTradeLagDates=2)["rebalances"][1]
    dates = [p["date"] for p in panel]
    out["trade_is_formation_plus_lag"] = (dates.index(lagged["tradeDate"]) - dates.index(lagged["formationDate"]) == 2
                                          and dates.index(second["tradeDate"]) - f == 1)
    swapped = copy.deepcopy(panel)
    swapped[5]["date"], swapped[6]["date"] = swapped[6]["date"], swapped[5]["date"]
    out["reordered_dates_refused"] = refused(run, swapped)
    return out


M52 = {
    "issue": "#164", "limits": "Borrow availability is read at the formation date by design; trade-date borrow is a feasibility question, not tested as leakage.", "module": "gefi_quant.cross_sectional_reversion", "probes": m52_probes,
    "mutants": [
        ("lookback_window_one_date_late", "gefi_quant.cross_sectional_reversion",
         "window = [rows[s].get(aid) for s in range(t - lookback + 1, t + 1)]",
         "window = [rows[s].get(aid) for s in range(t - lookback + 2, min(t + 2, len(rows)))]"),
        ("trade_on_formation_date", "gefi_quant.cross_sectional_reversion", "trade_t = t + lag", "trade_t = t + lag - 1"),
        ("lookback_window_one_date_early", "gefi_quant.cross_sectional_reversion",
         "window = [rows[s].get(aid) for s in range(t - lookback + 1, t + 1)]",
         "window = [rows[s].get(aid) for s in range(max(1, t - lookback), t)]"),
    ]}


# ---- GF-M53 breakout (#165) ----------------------------------------------------------------------------------

def m53_config(rows, **kw):
    c = {"priceAdjustmentPolicy": "single_instrument_or_caller_adjusted",
         "bars": [{"date": d, "high": f"{h:.4f}", "low": f"{l:.4f}", "close": f"{c:.4f}", "volume": "100"}
                  for d, (h, l, c) in zip(days(len(rows)), rows)],
         "lookbackBars": 5, "confirmationBars": 2, "outcomeHorizonBars": 4,
         "duplicatePolicy": "suppress_same_direction_while_unresolved", "minimumVolumeRatio": None, "costBpsRoundTrip": 10,
         "volatilityRegimeUpperBounds": ["0.02"], "asOfIndex": None, "requestedAssurance": "none"}
    c.update(kw)
    return c


def m53_rows(n, seed):
    rows = []
    for p in walk(n, seed, step=0.025):
        rows.append((p * 1.004, p * 0.996, p))
    return rows


def m53_probes(ns):
    rows = m53_rows(160, 53)
    full = ns.breakout_signals(m53_config(rows))
    frozen = ("eventDate", "direction", "levelPrice", "closePrice", "distance")
    out = {}
    as_of_ok = True
    index = {d: i for i, d in enumerate(days(len(rows)))}
    for k in (40, 90, 140):
        part = ns.breakout_signals(m53_config(rows, asOfIndex=k))
        trunc = ns.breakout_signals(m53_config(rows[:k + 1]))
        as_of_ok &= part["events"] == trunc["events"]
        for e in part["events"]:
            if e["stateObservedAt"] is not None and index[e["stateObservedAt"]] > k:
                as_of_ok = False
            if e["outcome"] is not None and index[e["outcome"]["availableAt"]] > k:
                as_of_ok = False
    out["as_of_equals_source_truncation_and_nothing_observed_later"] = as_of_ok
    changed = rows[:101] + [(h * 1.5, l * 1.5, c * 1.5) for h, l, c in rows[101:]]
    other = ns.breakout_signals(m53_config(changed))
    keep = lambda r: [[e[f] for f in frozen] for e in r["events"] if index[e["eventDate"]] <= 100]  # noqa: E731
    out["future_bars_change_no_earlier_frozen_event"] = keep(full) == keep(other)
    # Trigger bar excluded from its own level: a bar whose high exceeds every prior high and whose close exceeds
    # the prior highs must break out even though its own high is above its close.
    flat = [(10.5, 9.5, 10.0)] * 6 + [(12.0, 10.0, 11.0)] + [(11.5, 10.8, 11.2)] * 4
    events = ns.breakout_signals(m53_config(flat))["events"]
    out["trigger_bar_excluded_from_level"] = [e["eventDate"] for e in events][:1] == [days(len(flat))[6]]
    swapped = m53_config(rows)
    swapped["bars"][3]["date"], swapped["bars"][4]["date"] = swapped["bars"][4]["date"], swapped["bars"][3]["date"]
    out["reordered_timestamps_refused"] = refused(ns.breakout_signals, swapped)
    return out


M53 = {
    "issue": "#165", "limits": "The volatility regime uses the event close by declaration; no later-close mutant is distinguishable through the coarse regime index alone.", "module": "gefi_quant.breakout", "probes": m53_probes,
    "mutants": [
        ("level_includes_trigger_bar", "gefi_quant.breakout", "prior = bars[t - lookback:t]", "prior = bars[t - lookback + 1:t + 1]"),
        ("as_of_filters_events_not_bars", "gefi_quant.breakout",
         "when, bars = when[:as_of + 1], bars[:as_of + 1]\n    events, suppressed = detect(c, when, bars)",
         "events, suppressed = detect(c, when, bars)\n    events = [e for e in events if e[\"t\"] <= as_of]"),
        ("detects_on_next_close", "gefi_quant.breakout", 'close = bars[t]["close"]',
         'close = bars[t + 1]["close"] if t + 1 < n else bars[t]["close"]'),
    ]}


# ---- GF-M54 reversal detector (#166) -------------------------------------------------------------------------

def m54_config(prices):
    n = len(prices)
    return {"prices": [f"{p:.4f}" for p in prices], "regimes": ["calm"] * n,
            "event": {"minimumMove": "0.03", "priorBars": 3, "horizonBars": 6}, "features": {"lookbackBars": 4},
            "partitions": [{"id": "train", "role": "train", "start": 0, "end": n // 2},
                           {"id": "test", "role": "test", "start": n // 2, "end": n}],
            "embargoBars": 2, "signals": [{"direction": "top", "probability": "0.5"}] * n,
            "evaluation": {"threshold": "0.6", "matchToleranceBars": 1, "signalDelayBars": 0, "costPerTrade": "0.001",
                           "calibrationBins": 5}, "requestedAssurance": "none"}


def m54_probes(ns):
    prices = walk(90, 54, step=0.03)
    out = {"feature_truncation_trap_clean": ns.leakage_trap(prices, 4) == []}
    ok = True
    for t in (20, 50, 80):
        changed = prices[:t + 1] + [p * 3 for p in prices[t + 1:]]
        ok &= ns.features_at(prices, t, 4) == ns.features_at(changed, t, 4)
    out["future_prices_change_no_feature"] = ok
    r = ns.reversal_detector(m54_config(prices))
    out["separation_passes"] = r["separation"]["labelFeatureSeparation"] == "passed"
    parts = ns.purge([{"id": "a", "role": "train", "start": 0, "end": 40}, {"id": "b", "role": "test", "start": 40, "end": 50},
                      {"id": "c", "role": "train", "start": 50, "end": 72}], 72, 3, 6, 2)
    # Brute force: no kept training window [t-3, t+6] may touch a test window [s-3, s+6], s in [40, 50).
    out["purged_training_windows_disjoint"] = all(
        t + 6 < s - 3 or t - 3 > s + 6 for p in parts if p["role"] == "train" for t in p["bars"] for s in range(40, 50))
    out["labels_confirmed_inside_their_target_window"] = all(
        l["bar"] < l["confirmationBar"] <= l["bar"] + 6 and l["targetWindow"] == [l["bar"] - 3, l["bar"] + 6]
        for l in ns.turning_points(walk(400, 5, step=0.02), 0.03, 3, 6))
    return out


M54 = {
    "issue": "#166", "limits": "Not testable here: signals are caller-supplied probabilities, so whether the caller's model read future bars cannot be observed by this producer.", "module": "gefi_quant.reversal_detector", "probes": m54_probes,
    "mutants": [
        ("feature_window_reads_next_bar", "gefi_quant.reversal_detector",
         "window = prices[t - lookback:t + 1]", "window = prices[t - lookback:t + 2]"),
        ("purge_misses_touching_windows", "gefi_quant.reversal_detector",
         "if any(hi >= ts - prior_bars and lo <= te - 1 + horizon for ts, te in tests):",
         "if any(hi > ts and lo < te - 1 for ts, te in tests):"),
        ("label_reads_past_its_target_window", "gefi_quant.reversal_detector",
         "for j in range(i + 1, min(n, i + horizon + 1)):", "for j in range(i + 1, min(n, i + horizon + 3)):"),
    ]}


# ---- GF-M55 macro surprise signal (#167) ---------------------------------------------------------------------

def m55_config():
    return {
        "series": [{"id": "cpi", "theme": "inflation", "sign": 1, "scale": "0.1"},
                   {"id": "payrolls", "theme": "growth", "sign": 1, "scale": "50"}],
        "releases": [
            {"series": "cpi", "period": "2025-12", "value": "3.2", "publishedOn": "2026-01-14"},
            {"series": "payrolls", "period": "2025-12", "value": "250", "publishedOn": "2026-01-09"},
            {"series": "payrolls", "period": "2026-01", "value": "150", "publishedOn": "2026-02-06"},
            {"series": "payrolls", "period": "2025-12", "value": "100", "publishedOn": "2026-02-06"},
            {"series": "cpi", "period": "2026-01", "value": "2.9", "publishedOn": "2026-02-12"}],
        "consensus": [
            {"series": "cpi", "period": "2025-12", "value": "3.0", "snapshotOn": "2026-01-10"},
            {"series": "payrolls", "period": "2025-12", "value": "200", "snapshotOn": "2026-01-05"},
            {"series": "payrolls", "period": "2026-01", "value": "200", "snapshotOn": "2026-02-01"},
            {"series": "cpi", "period": "2026-01", "value": "3.0", "snapshotOn": "2026-02-08"}],
        "assets": [{"id": "usd", "exposures": {"inflation": "1", "growth": "0.5"}},
                   {"id": "bonds", "exposures": {"inflation": "-1", "growth": "-0.5"}},
                   {"id": "equities", "exposures": {"growth": "1"}}],
        "events": [
            {"id": "jan", "signalOn": "2026-01-15", "tradeOn": "2026-01-16",
             "forwardReturns": {"usd": "0.01", "bonds": "-0.02", "equities": "0.03"}},
            {"id": "feb", "signalOn": "2026-02-14", "tradeOn": "2026-02-15",
             "forwardReturns": {"usd": "-0.01", "bonds": "0.01", "equities": "-0.02"}}],
        "policy": {"tradeLagDays": 1, "maxStalenessDays": 40, "positionScale": "0.1", "maxGrossPosition": "1",
                   "costPerUnitTurnover": "0.001"},
        "baselines": {"unchangedExposure": {"usd": "0.5", "bonds": "0", "equities": "0"}, "simpleSurpriseSeries": "cpi"},
        "requestedAssurance": "none"}


def m55_probes(ns):
    base = ns.macro_signal(m55_config())
    jan = base["events"][0]
    out = {}
    late = m55_config()
    late["releases"].append({"series": "cpi", "period": "2025-12", "value": "9.9", "publishedOn": "2026-01-16"})
    out["vintage_published_after_signal_ignored"] = ns.macro_signal(late)["events"][0] == jan
    same_day = m55_config()
    same_day["releases"].append({"series": "cpi", "period": "2025-12", "value": "9.9", "publishedOn": "2026-01-15"})
    out["vintage_published_on_signal_date_used"] = ns.macro_signal(same_day)["events"][0]["inputsUsed"] != jan["inputsUsed"]
    consensus = m55_config()
    consensus["consensus"][0]["snapshotOn"] = "2026-01-14"
    out["consensus_on_release_date_refused"] = refused(ns.macro_signal, consensus)
    reordered = m55_config()
    reordered["events"].reverse()
    out["reordered_events_refused"] = refused(ns.macro_signal, reordered)
    shifted = m55_config()
    shifted["events"][0]["tradeOn"] = "2026-01-15"
    out["trade_on_signal_date_refused"] = refused(ns.macro_signal, shifted)
    return out


M55 = {
    "issue": "#167", "limits": "A first release dated before its own reference month is used; that is already recorded by test_leakage_conformance (pre_reference, #167) and is not re-probed here.", "module": "gefi_quant.macro_signal", "probes": m55_probes,
    "mutants": [
        ("vintages_visible_one_day_early", "gefi_quant.macro_signal",
         "visible = [r for r in releases if r['series'] == series and r['publishedOn'] <= when]",
         "visible = [r for r in releases if r['series'] == series and r['publishedOn'] <= when.fromordinal(when.toordinal() + 1)]"),
        ("consensus_may_equal_release_date", "gefi_quant.macro_signal",
         "if firsts and k['snapshotOn'] >= min(firsts):", "if firsts and k['snapshotOn'] > min(firsts):"),
        ("signal_reads_latest_vintage", "gefi_quant.macro_signal",
         "visible = [r for r in releases if r['series'] == series and r['publishedOn'] <= when]",
         "visible = [r for r in releases if r['series'] == series]"),
    ]}


# ---- GF-M56 FX carry (#168) ----------------------------------------------------------------------------------

def m56_config():
    return {"pair": {"base": "AUD", "quote": "JPY"}, "dayCounts": {"base": "ACT/365F", "quote": "ACT/360"},
            "quote": {"asOf": "2026-01-01", "quotedOn": "2026-01-01", "maturity": "2026-04-01", "spot": "100",
                      "forwardOutright": "99.028275", "baseRate": "0.05", "quoteRate": "0.01", "maxQuoteAgeDays": 1,
                      "maxBasisBps": "1"},
            "position": {"baseNotional": "1000000", "capitalQuote": "25000000", "maxLeverage": "5", "hedged": False,
                         "hedgeCostBps": "2", "entryCostBps": "0", "exitCostBps": "0"},
            "marks": [{"date": "2026-02-01", "spot": "101", "baseRate": "0.05", "quoteRate": "0.01"},
                      {"date": "2026-03-01", "spot": "100.5", "baseRate": "0.05", "quoteRate": "0.01"},
                      {"date": "2026-04-01", "spot": "99", "baseRate": "0.05", "quoteRate": "0.01"}],
            "scenarios": [{"id": "unchanged", "spotMove": "0", "baseRateShiftBps": "0", "quoteRateShiftBps": "0",
                           "volatilityMultiplier": "1"}],
            "risk": {"annualVolatility": "0.12", "tailZ": "2.326"}, "minorDigits": 0, "requestedAssurance": "none"}


def m56_probes(ns):
    base = ns.carry_trade(m56_config())
    out = {}
    shocked = m56_config()
    shocked["marks"][1].update(baseRate="0.20", quoteRate="0.09")  # fixes for (Mar 1, Apr 1] only
    other = ns.carry_trade(shocked)
    d0, d1 = base["realised"]["daily"], other["realised"]["daily"]
    out["rate_fixed_at_mark_applies_only_afterwards"] = (d0[:2] == d1[:2] and d0[2]["accruedCarry"] != d1[2]["accruedCarry"])
    out["later_marks_do_not_change_expected_carry"] = base["expected"] == other["expected"]
    later = m56_config()
    later["quote"]["quotedOn"] = "2026-01-02"
    out["quote_dated_after_as_of_refused"] = refused(ns.carry_trade, later)
    reordered = m56_config()
    reordered["marks"][0], reordered["marks"][1] = reordered["marks"][1], reordered["marks"][0]
    out["reordered_marks_refused"] = refused(ns.carry_trade, reordered)
    beyond = m56_config()
    beyond["marks"].append({"date": "2026-04-02", "spot": "99", "baseRate": "0.05", "quoteRate": "0.01"})
    out["mark_after_maturity_refused"] = refused(ns.carry_trade, beyond)
    return out


M56 = {
    "issue": "#168", "limits": "There is no learned label: the carry decision uses the asOf quote only, so a shifted label has no expression.", "module": "gefi_quant.carry_trade", "probes": m56_probes,
    "mutants": [
        ("accrual_uses_end_of_interval_rate", "gefi_quant.carry_trade",
         "r_b = rb if not daily else daily[-1]['_rb']", "r_b = rate(m['baseRate'], 'marks.baseRate')"),
        ("quote_after_as_of_accepted", "gefi_quant.carry_trade",
         "if quoted_on > as_of or maturity <= as_of:", "if maturity <= as_of:"),
        ("marks_beyond_maturity_accepted", "gefi_quant.carry_trade",
         "if d <= prev_date or d > maturity:", "if d <= prev_date:"),
    ]}


# ---- GF-M04 yield curve rolling forecast (#117) --------------------------------------------------------------

def m04_curve(level, k, regime="calm", as_of=None):
    period = "2024-%02d" % (k + 1)
    return {"curveId": "ust-zero", "geography": "US", "asOf": as_of or period + "-28T21:00:00Z", "period": period,
            "constructionVersion": "zero-v1", "compounding": "annual", "unit": "percent", "regime": regime,
            "points": [{"tenorMonths": t, "rate": level} for t in (12, 24, 60, 120)]}


def m04_config(levels, h=1):
    reg = {"id": "m04-reg", "registeredAt": "2024-01-01T00:00:00Z", "splitId": "rolling",
           "informationCutoff": "2024-02-28T00:00:00Z", "baselineId": "unchanged_curve", "thresholds": {"maxRmseRatio": "1"}}
    return {"registration": reg, "curves": [m04_curve(v, k) for k, v in enumerate(levels)], "horizonMonths": h,
            "lambdaPerMonth": "0.0609", "minHistory": 3, "intervalLevel": "0.5"}


def m04_probes(ns):
    out = {}
    # Flat history and one jump on the last curve: no forecast made before it may anticipate the jump, so the
    # model's RMSE equals the unchanged curve's exactly.
    jump = ns.rolling_forecast(m04_config(["5.0000"] * 7 + ["6.0000"]))
    t = jump["byTenor"]["24"]
    out["final_jump_not_anticipated"] = t["modelRmseBp"] == t["unchangedRmseBp"] != "0.000000000000"
    matured = ns.rolling_forecast(m04_config(["%.4f" % (5 + 0.1 * k) for k in range(10)], h=2))
    out["errors_admitted_only_after_their_target_is_published"] = matured["maturedIntervalErrorsByOrigin"] == [0, 0, 1, 2, 3, 4]
    early = m04_config(["5.0000"] * 6)
    early["curves"][3]["asOf"] = "2024-03-28T21:00:00Z"  # April curve published in March
    out["curve_published_before_its_period_refused"] = refused(ns.rolling_forecast, early)
    late_reg = m04_config(["5.0000"] * 6)
    late_reg["registration"]["registeredAt"] = "2024-04-28T21:00:00Z"  # equal to the first scored outcome
    out["registration_not_before_outcome_refused"] = refused(ns.rolling_forecast, late_reg)
    swapped = m04_config(["5.0000"] * 6)
    swapped["curves"][2], swapped["curves"][3] = swapped["curves"][3], swapped["curves"][2]
    out["reordered_curves_refused"] = refused(ns.rolling_forecast, swapped)
    return out


M04 = {
    "issue": "#117", "limits": "Per-origin forecasts are not in the output; the next-curve mutant is detected through a flat history with a final jump.", "module": "gefi_quant.yield_curve", "probes": m04_probes,
    "mutants": [
        ("forecast_reads_next_curve", "gefi_quant.yield_curve",
         "factors, methods = _ar_forecast(betas[:t + 1], h)", "factors, methods = _ar_forecast(betas[:t + 2], h)"),
        ("errors_admitted_one_origin_early", "gefi_quant.yield_curve",
         "if len(records) >= h:\n            matured = records[-h]['tenors']",
         "if len(records) >= max(1, h - 1):\n            matured = records[-max(1, h - 1)]['tenors']"),
        ("availability_order_unchecked", "gefi_quant.yield_curve",
         "if (published.year, published.month) < (y, mo) or (i and published <= curves[i - 1]['asOf']):",
         "if False:"),
    ]}


# ---- GF-M05 commodity flows (#118) ---------------------------------------------------------------------------

def m05_obs(rid, vessel, source, quantity, unit="barrels", arr="2024-02-20T00:00:00Z", received="2024-02-21T00:00:00Z",
            err="0.1", load="ras-tanura", revision=None):
    return {"recordId": rid, "sourceId": source + "-feed", "sourceType": source, "vesselId": vessel, "loadPort": load,
            "dischargePort": "ningbo", "departedAt": "2024-02-01T00:00:00Z", "arrivedAt": arr, "cargoClass": "crude",
            "quantity": str(quantity), "unit": unit, "revisionOf": revision, "receivedAt": received, "relativeError": err}


def m05_config(as_of="2024-03-10T00:00:00Z"):
    return {"asOf": as_of, "canonicalUnits": {"crude": "barrels", "lng": "MWh"},
            "conversions": [{"cargoClass": "crude", "fromUnit": "tonnes", "toUnit": "barrels", "factor": "7.33", "sourceId": "api-33-density"}],
            "corridors": [{"id": "gulf-asia", "loadPorts": ["ras-tanura"], "dischargePorts": ["ningbo"]}],
            "observations": [m05_obs("ais-1", "V1", "ais", 2000000),
                             m05_obs("cus-1", "V1", "customs", 270000, "tonnes", received="2024-03-01T00:00:00Z", err="0.02"),
                             m05_obs("cus-1r", "V1", "customs", 272000, "tonnes", received="2024-03-15T00:00:00Z", err="0.02", revision="cus-1"),
                             m05_obs("ais-2", "V2", "ais", 1000000, arr="2024-02-21T00:00:00Z", received="2024-02-22T00:00:00Z"),
                             m05_obs("ais-3", "V4", "ais", 500000, arr="2024-02-27T00:00:00Z", received="2024-02-28T00:00:00Z")],
            "coverage": [{"corridorId": "gulf-asia", "week": "2024-W08", "fraction": "0.9"},
                         {"corridorId": "gulf-asia", "week": "2024-W09", "fraction": "0.9"}],
            "weeks": ["2024-W08", "2024-W09"], "minCoverage": "0.8", "overlapToleranceHours": 24, "requestedAssurance": "none"}


def m05_view(r):
    return [(c["week"], c["cargoClass"], c.get("estimate")) for c in r["cells"]]


def m05_probes(ns):
    base = ns.estimate_flows(m05_config())
    out = {}
    late = m05_config()
    late["observations"].append(m05_obs("ais-9", "V9", "ais", 7000000, received="2024-03-11T00:00:00Z"))
    other = ns.estimate_flows(late)
    out["record_received_after_as_of_ignored"] = (m05_view(other) == m05_view(base)
                                                  and other["counts"]["notYetReceived"] == base["counts"]["notYetReceived"] + 1)
    on_time = m05_config()
    on_time["observations"].append(m05_obs("ais-9", "V9", "ais", 7000000, received="2024-03-10T00:00:00Z"))
    out["record_received_at_as_of_used"] = m05_view(ns.estimate_flows(on_time)) != m05_view(base)
    revised = ns.estimate_flows(m05_config("2024-03-20T00:00:00Z"))
    out["revision_used_only_after_receipt"] = m05_view(revised) != m05_view(base)
    chain = m05_config()
    chain["observations"][2]["receivedAt"] = "2024-02-28T00:00:00Z"  # revision received before its parent
    out["revision_before_parent_refused"] = refused(ns.estimate_flows, chain)
    return out


M05 = {
    "issue": "#118", "limits": "The receipt cutoff is enforced twice; each single edit is an equivalent mutant, so only joint edits are mutated.", "module": "gefi_quant.commodity_flows", "probes": m05_probes,
    "mutants": [
        # The receipt cutoff is enforced twice (eligibility and the per-record skip); either one alone is masked
        # by the other, so the single-edit mutants are equivalent and the joint edit is the real mutant.
        ("receipt_cutoff_removed", "gefi_quant.commodity_flows",
         [("if o['got'] <= as_of and (not observed_only or o['got'] >= o['arr'])}",
           "if (not observed_only or o['got'] >= o['arr'])}"),
          ("        if o['got'] > as_of:\n            counts['notYetReceived'] += 1\n            continue",
           "        if o['got'] > as_of:\n            counts['notYetReceived'] += 1")]),
        ("receipt_cutoff_one_day_late", "gefi_quant.commodity_flows",
         [("if o['got'] <= as_of and (not observed_only", "if o['got'] <= as_of + timedelta(days=1) and (not observed_only"),
          ("        if o['got'] > as_of:\n", "        if o['got'] > as_of + timedelta(days=1):\n")]),
        ("revision_chain_order_unchecked", "gefi_quant.commodity_flows",
         "if parent is None or parent['got'] >= o['got'] or parent['vesselId'] != o['vesselId']:",
         "if parent is None or parent['vesselId'] != o['vesselId']:"),
    ]}


# ---- GF-M02 portfolio optimiser and its walk-forward runner (#115) -------------------------------------------

def m02_probes(ns):
    """`ns` carries `optimiser` (portfolio_optimiser module) and `runner` (gfm02_portfolio_experiment module)."""
    runner, po = ns.runner, ns.optimiser
    protocol = json.loads(runner.PROTOCOL.read_text())
    rng = random.Random(2)
    returns = [[rng.uniform(-0.05, 0.05) for _ in range(4)] for _ in range(40)]
    window, t = 24, 30
    cfg = runner.optimiser_input(protocol, returns, t, window, F(1, 10))
    out = {}
    future = [row[:] for row in returns]
    future[t] = [0.3, -0.3, 0.2, -0.2]
    for k in range(t + 1, 40):
        future[k] = [x * 3 for x in future[k]]
    out["month_being_invested_and_later_ignored"] = runner.optimiser_input(protocol, future, t, window, F(1, 10)) == cfg
    past = [row[:] for row in returns]
    past[t - 1] = [0.3, -0.3, 0.2, -0.2]
    out["last_completed_month_used"] = runner.optimiser_input(protocol, past, t, window, F(1, 10)) != cfg
    early = [row[:] for row in returns]
    early[t - window - 1] = [0.3, -0.3, 0.2, -0.2]
    out["month_before_window_ignored"] = runner.optimiser_input(protocol, early, t, window, F(1, 10)) == cfg
    dated = copy.deepcopy(cfg)
    dated["market"]["covarianceAsOfDate"] = (date.fromisoformat(cfg["market"]["asOfDate"]) + timedelta(days=1)).isoformat()
    out["covariance_dated_after_as_of_refused"] = refused(po.portfolio_optimiser, dated)
    period = copy.deepcopy(cfg)
    period["market"]["period"]["start"] = period["market"]["covariancePeriod"]["start"] = \
        (date.fromisoformat(cfg["market"]["asOfDate"]) - timedelta(days=1)).isoformat()
    out["holding_period_starting_before_as_of_refused"] = refused(po.portfolio_optimiser, period)
    return out


def m02_namespace(optimiser=None, runner=None):
    return types.SimpleNamespace(optimiser=optimiser or importlib.import_module("gefi_quant.portfolio_optimiser"),
                                 runner=runner or importlib.import_module("gfm02_portfolio_experiment"))


M02 = {
    "issue": "#115", "limits": "The optimiser is single-period; its time logic is the runner's trailing window and the covariance/period date checks.", "module": "gefi_quant.portfolio_optimiser + gfm02_portfolio_experiment", "probes": m02_probes,
    "namespace": m02_namespace,
    "mutants": [
        ("covariance_window_includes_invested_month", "gfm02_portfolio_experiment",
         "cov = covariance(returns[t - window:t])", "cov = covariance(returns[t - window + 1:t + 1])"),
        ("future_covariance_accepted", "gefi_quant.portfolio_math",
         "if day(c['covarianceAsOfDate'], 'covarianceAsOfDate') > when:", "if False:"),
        ("period_may_start_before_as_of", "gefi_quant.portfolio_math",
         "if not when <= day(c['period']['start'], 'period.start') < day(c['period']['endExclusive'], 'period.endExclusive'):",
         "if not day(c['period']['start'], 'period.start') < day(c['period']['endExclusive'], 'period.endExclusive'):"),
    ]}


MODELS = {"GF-M51": M51, "GF-M52": M52, "GF-M53": M53, "GF-M54": M54, "GF-M55": M55, "GF-M56": M56,
          "GF-M04": M04, "GF-M05": M05, "GF-M02": M02}


def pairs(edits):
    """A mutant is (name, module, old, new) or (name, module, [(old, new), ...]) for edits that must go together."""
    return edits[0] if len(edits) == 1 else [tuple(edits)]


def namespace_for(spec, mutant=None):
    """The probes' view of the model: the original module, or one with a mutated module swapped in."""
    if "namespace" not in spec:
        if mutant is None:
            return importlib.import_module(spec["module"])
        _, target, *edits = mutant
        return mutate(target, pairs(edits))
    if mutant is None:
        return spec["namespace"]()
    _, target, *edits = mutant
    mutated = mutate(target, pairs(edits))
    if target == "gefi_quant.portfolio_math":
        return spec["namespace"](optimiser=rebind("gefi_quant.portfolio_optimiser", target, mutated))
    return spec["namespace"](runner=mutated)


def run_probes(spec, ns):
    try:
        return spec["probes"](ns)
    except Exception as e:  # noqa: BLE001 - a mutant that crashes a probe is caught by it
        return {"probe_crashed": False, "error": f"{type(e).__name__}: {e}"}


def evaluate(model):
    spec = MODELS[model]
    original = run_probes(spec, namespace_for(spec))
    leaks = sorted(k for k, v in original.items() if v is not True)
    mutants = []
    for mutant in spec["mutants"]:
        result = run_probes(spec, namespace_for(spec, mutant))
        caught = sorted(k for k, v in result.items() if v is not True and k != "error")
        mutants.append({"mutant": mutant[0], "file": mutant[1], "caughtBy": caught, "caught": bool(caught),
                        **({"error": result["error"]} if "error" in result else {})})
    if leaks:
        status = "leak_found"
    elif all(m["caught"] for m in mutants):
        status = "caught"
    else:
        status = "not_caught"
    return {"model": model, "issue": spec["issue"], "module": spec["module"], "status": status, "limits": spec["limits"],
            "probesOnOriginal": original, "leaksOnOriginal": leaks, "mutants": mutants}


def evaluate_all():
    return [evaluate(m) for m in MODELS]


if __name__ == "__main__":
    report = evaluate_all()
    print(json.dumps(report, indent=1, sort_keys=True))
    sys.exit(0 if all(r["status"] == "caught" for r in report) else 1)
