"""The bias-control layer over `backtest.py` (ADR-0003, #1548). Synthetic reference, standard library only.

`evaluation_study.py` scores what a producer delivers. This layer decides what the producer is shown, and takes every
setting that could be tuned after seeing a result from a plan registered beforehand. It places no orders and is not a
second engine: folds, fills, costs and intervals still come from `backtest.py`.
"""
from __future__ import annotations

from decimal import Decimal
from fractions import Fraction as F
import hashlib
import json

from backtest import _digest, execute_trades, rolling_origin
from evaluation_study import CLASS_FUNCTIONS, Refused, _number, _result, _whole, dispatch
from harness import Sample, instant

VERSION = "gefi.bias-control-plan.v1"
COMMON = ("version", "studyId", "researchProtocolSha256", "modelClass", "informationCutoff", "benchmarks")
PLANS = {"predictive_evaluation": COMMON + ("folds", "comparison"),
         "strategy_backtesting": COMMON + ("costs", "openingCash", "maxParticipation", "blockLength")}
COMPARISON = ("loss", "intervalLevel", "blockLength", "bootstrapReps", "dmLags", "tailLevel", "worstK")


def bind(plan_bytes, request):
    """The registered plan, read from the exact bytes the request pins. Nothing in it can be passed separately."""
    if hashlib.sha256(plan_bytes).hexdigest() != request["protocol"]["sha256"]:
        raise Refused("PLAN_NOT_REGISTERED")
    try:
        plan = json.loads(plan_bytes)
        fields = PLANS[plan["modelClass"]]
    except (ValueError, KeyError, TypeError) as error:
        raise Refused("PLAN_INVALID") from error
    if set(plan) != set(fields) or plan["version"] != VERSION or plan["modelClass"] != request["modelClass"]:
        raise Refused("PLAN_INVALID", "fields")
    named = plan["benchmarks"]
    if not isinstance(named, list) or not named or not all(isinstance(name, str) and name for name in named) or len(set(named)) != len(named):
        raise Refused("BENCHMARK_REQUIRED")
    if request["baseline"]["id"] != named[0]:
        raise Refused("BENCHMARK_REQUIRED", "the request must name the plan's first benchmark")
    return plan


def run(request, read_catalogue, attempts, attempt_id, study, *inputs):
    """One attempt of `study` (`forecast_study` or `strategy_study`) in the study history, refusals included."""
    return dispatch(request, read_catalogue, attempts, attempt_id, lambda: None, lambda asked, _: study(asked, *inputs))


def data_digest(*parts):
    """Digest of the data as the study receives it. The request must pin it as a snapshot."""
    return _digest("bias-control-data", [[vars(row) if isinstance(row, Sample) else row for row in part] if isinstance(part, list) else part for part in parts])


def _pinned(request, digest):
    if digest not in {row["sha256"] for row in request["snapshots"]}:
        raise Refused("DATA_NOT_PINNED")


def _combine(request, plan, results, controls):
    """One result over every registered benchmark. Beating one of them and losing to another is not a pass."""
    states = [row["status"] for row in results.values()]
    status = next((state for state in ("incomplete", "failed", "inconclusive") if state in states), "passed")
    first = results[plan["benchmarks"][0]]
    return first | {"status": status, "statusReason": f"{status} against {', '.join(name for name in results if results[name]['status'] == status)}",
                    "benchmarks": {name: {key: row[key] for key in ("status", "statusReason", "measures", "uncertainty")} for name, row in results.items()},
                    "plan": {"sha256": request["protocol"]["sha256"], "studyId": plan["studyId"], "researchProtocolSha256": plan["researchProtocolSha256"], "informationCutoff": plan["informationCutoff"]},
                    "controls": controls}


# ----------------------------------------------------------------------- forecasts

def visible(sample):
    """What a producer may see of a row it must forecast: no outcome, and no date at which the outcome became known."""
    return {"id": sample.id, "asset": sample.asset, "predictionAt": sample.prediction_at, "features": sample.features}


def _overlap(rows):
    """The most outcomes still open at one time, among rows in decision order: how far apart independent rows must be."""
    return max((sum(instant(other.prediction_at) < instant(row.label_end) for other in rows[i:]) for i, row in enumerate(rows)), default=0)


def forecast_study(request, plan_bytes, samples, vintages, model, benchmarks):
    """`model(train)` and each `benchmarks[name](train)` return a predictor; a predictor maps visible rows to forecasts.

    A predictor is asked for one decision time at a time, in order, so it never sees a later row's features. Benchmarks
    are run here on the same folds and the same rows as the model, so none can be delivered, reworked or left out.
    """
    plan = bind(plan_bytes, request)
    if set(plan["comparison"]) != set(COMPARISON):
        raise Refused("PLAN_INVALID", "comparison")
    if set(benchmarks) != set(plan["benchmarks"]):
        raise Refused("BENCHMARK_REQUIRED", "run exactly the registered benchmarks")
    _pinned(request, data_digest(samples, vintages))
    cutoff = instant(plan["informationCutoff"])
    for row in samples:
        if instant(row.label_end) > cutoff:
            raise Refused("AFTER_CUTOFF", row.id)
    try:
        folds = rolling_origin(samples, vintages, plan["folds"])["folds"]
    except ValueError as error:
        raise Refused("LEAKAGE_OR_FOLD_ERROR", str(error)) from error
    by_id = {row.id: row for row in samples}
    ready = [fold for fold in folds if fold["status"] == "ready"]
    tested = [by_id[name] for fold in ready for name in fold["test"]]
    tested.sort(key=lambda row: (instant(row.prediction_at), row.id))
    overlap = _overlap(tested)
    if plan["comparison"]["blockLength"] < overlap or plan["comparison"]["dmLags"] < overlap - 1:
        raise Refused("OVERLAP_NOT_COVERED", f"{overlap} outcomes are open at once")

    def predict(producer):
        made = {}
        for fold in ready:
            predictor = producer(tuple(by_id[name] for name in fold["train"]))
            times = sorted({instant(by_id[name].prediction_at) for name in fold["test"]})
            for at in times:
                asked = [visible(by_id[name]) for name in fold["test"] if instant(by_id[name].prediction_at) == at]
                answer = predictor(asked)
                if set(answer) - {row["id"] for row in asked}:
                    raise Refused("POPULATION_INVALID", "a forecast for a row that was not asked")
                made.update({row["id"]: answer.get(row["id"]) for row in asked})
        return made
    forecasts, results = predict(model), {}
    for name in plan["benchmarks"]:
        base = predict(benchmarks[name])
        if any(value is None for value in base.values()):
            raise Refused("BENCHMARK_REQUIRED", f"{name} gave no forecast for a row")
        delivered = {"samples": samples, "vintages": vintages, "folds": plan["folds"], "comparison": plan["comparison"],
                     "forecasts": {key: {"forecast": value, "baseline": base[key], "regime": "all", "interval": None, "quantiles": None} for key, value in forecasts.items()}}
        results[name] = CLASS_FUNCTIONS["predictive_evaluation"](request | {"baseline": request["baseline"] | {"id": name}}, delivered)
    return _combine(request, plan, results, {"embargoSeconds": plan["folds"]["embargoSeconds"], "purged": sum(len(fold["purged"]) for fold in folds), "openOutcomesAtOnce": overlap})


# ------------------------------------------------------------------------- strategy

def strategy_study(request, plan_bytes, bars, universe, decide):
    """`decide(history)` sees each asset's bars up to and including one date, and returns orders to open at a later bar.

    An order is {id, asset, direction, quantity, holdBars}. Benchmarks are computed here: `cash`, or `hold:<asset>`, which
    puts each trade's opening value into that asset over the same bars with the same costs.
    """
    plan = bind(plan_bytes, request)
    _pinned(request, data_digest(bars, universe))
    costs, limit = plan["costs"], _number(plan["maxParticipation"], "maxParticipation")
    if not any(F(costs[key]) > 0 for key in ("feeBps", "halfSpreadBps", "impactBpsPerParticipation")):
        raise Refused("COSTS_REQUIRED")
    if not 0 < limit <= 1:
        raise Refused("PLAN_INVALID", "maxParticipation")
    calendars = {tuple(row["date"] for row in path) for path in bars.values()}
    calendar = calendars.pop() if len(calendars) == 1 else ()
    if not calendar or list(calendar) != sorted(set(calendar)):
        raise Refused("CALENDAR_MISMATCH", "every asset needs the same increasing dates")
    if calendar[-1] > plan["informationCutoff"][:10]:
        raise Refused("AFTER_CUTOFF", calendar[-1])
    trades, seen = [], set()
    for t, today in enumerate(calendar):
        history = {asset: tuple(dict(row) for row in path[:t + 1]) for asset, path in bars.items() if asset in universe and universe[asset][0] <= today <= universe[asset][1]}
        for order in decide(history):
            if set(order) != {"id", "asset", "direction", "quantity", "holdBars"} or not _whole(order["holdBars"], 1) or order["id"] in seen:
                raise Refused("ORDER_INVALID")
            if order["asset"] not in history:
                raise Refused("ORDER_INVALID", "asset outside the universe on that date")
            seen.add(order["id"])
            trades.append({key: order[key] for key in ("id", "asset", "direction", "quantity")} | {"entrySignal": t, "exitSignal": t + order["holdBars"]})
    if len(trades) > request["plannedUnits"]:
        raise Refused("BUDGET_EXCEEDED", "more orders than the request planned")

    # Capacity belongs to the bar, not to each order: splitting one order must not buy more room.
    used, kept, crowded = {}, [], []
    for trade in trades:
        fills = [(trade["asset"], trade[key] + costs["latencyBars"]) for key in ("entrySignal", "exitSignal")]
        quantity, inside = F(trade["quantity"]), fills[1][1] < len(calendar)
        if inside and any(used.get(fill, 0) + quantity > limit * F(bars[fill[0]][fill[1]]["volume"]) for fill in fills):
            crowded.append({"id": trade["id"], "reason": "over_capacity"})
            continue
        for fill in fills if inside else ():
            used[fill] = used.get(fill, 0) + quantity
        kept.append(trade)

    def held(name, trade):
        """The benchmark's net money for one trade that can be filled."""
        first = trade["entrySignal"] + costs["latencyBars"]
        if name == "cash" or trade["exitSignal"] + costs["latencyBars"] >= len(calendar):
            return "0"
        asset = name.removeprefix("hold:")
        quantity = F(trade["quantity"]) * F(bars[trade["asset"]][first]["mid"]) / F(bars[asset][first]["mid"])
        net = F(execute_trades([trade | {"asset": asset, "direction": "long", "quantity": quantity}], bars, costs)["trades"][0]["net"])
        return f"{Decimal(round(net * 10**12)).scaleb(-12):f}"  # the study reads decimals; twelve places

    spans = [(trade["entrySignal"], trade["exitSignal"]) for trade in kept]
    overlap = max((sum(a <= start < b for a, b in spans) for start, _ in spans), default=0)
    if plan["blockLength"] < overlap:
        raise Refused("OVERLAP_NOT_COVERED", f"{overlap} trades are open at once")
    results = {}
    for name in plan["benchmarks"]:
        if name != "cash" and not (name.startswith("hold:") and name[5:] in bars):
            raise Refused("BENCHMARK_REQUIRED", name)
        asked = request | {"plannedUnits": len(kept), "baseline": request["baseline"] | {"id": name}}
        inner = CLASS_FUNCTIONS["strategy_backtesting"](asked, {"trades": kept, "bars": bars, "universe": universe, "baselineNet": {trade["id"]: held(name, trade) for trade in kept},
                                                               **{key: plan[key] for key in ("costs", "openingCash", "maxParticipation", "blockLength")}})
        observed = [row["id"] for row in inner["measures"]["trades"]]
        results[name] = _result(asked | {"plannedUnits": len(trades)}, inner["status"], inner["statusReason"], observed, crowded + inner["exclusions"], inner["measures"], inner["uncertainty"])
    return _combine(request, plan, results, {"maxParticipation": plan["maxParticipation"], "overCapacity": len(crowded), "openTradesAtOnce": overlap})
