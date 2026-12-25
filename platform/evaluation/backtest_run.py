"""A saved project backtest (#1548): one approved input in, one result out. Standard library only.

Nothing here simulates a market. The signal is GF-M51's, the bias controls are `bias_control.strategy_study`, and fills,
costs, funded cash and intervals come from `backtest.py`. The API stores the input, checks its approval and keeps every
attempt (`approved-runs.ts`). No order leaves this file.
"""
from __future__ import annotations

from fractions import Fraction as F
import hashlib
import json
import re

from backtest import block_bootstrap
from bias_control import MIN_BLOCKS, VERSION as PLAN_VERSION, block_interval, data_digest, strategy_study
from evaluation_study import VERSION as STUDY_VERSION, Refused, _whole
from gefi_quant.cash import NumericalError
from gefi_quant.directional_common import dec
from gefi_quant.trend_following import RULES, _params, signal_at

VERSION, INPUT = "backtest-run-1.0.0", "gefi.backtest-input.v1"
FIELDS = {"": ("schemaVersion", "feed", "strategy", "plan", "bars", "universe", "maxOrders"),
          "feed": ("id", "vintage", "currency", "classification"),
          "strategy": ("rule", "fastBars", "slowBars", "quantity", "holdBars", "shortAllowed"),
          "plan": ("informationCutoff", "benchmarks", "costs", "openingCash", "maxParticipation", "blockLength")}
COSTS = ("feeBps", "halfSpreadBps", "impactBpsPerParticipation", "fundingBpsAnnual", "borrowBpsAnnual")
SEED = 1548
MAX_BARS, MAX_ORDERS = 2_000, 500


def _sha(value):
    return hashlib.sha256(json.dumps(value, sort_keys=True, separators=(",", ":"), ensure_ascii=False, allow_nan=False).encode()).hexdigest()


def _amount(value, field):
    """A plain decimal of at most 15 whole and 12 fractional digits, so no entry can cost more to read than to use."""
    if not isinstance(value, str) or not re.fullmatch(r"(0|[1-9][0-9]{0,14})(\.[0-9]{1,12})?", value):
        raise Refused("NUMBER_INVALID", field)
    return F(value)


def _checked(given):
    for name, fields in FIELDS.items():
        part = given.get(name) if name and isinstance(given, dict) else given
        if not isinstance(part, dict) or set(part) != set(fields):
            raise Refused("INPUT_FIELDS", name)
    if given["schemaVersion"] != INPUT:
        raise Refused("INPUT_FIELDS", "schemaVersion")
    if given["feed"]["classification"] != "synthetic":
        raise Refused("DATA_NOT_PERMITTED", "only synthetic feeds are admitted")
    strategy, bars = given["strategy"], given["bars"]
    _params({key: strategy[key] for key in ("rule", "fastBars", "slowBars")})
    if not _whole(strategy["holdBars"], 1) or not isinstance(strategy["shortAllowed"], bool) or _amount(strategy["quantity"], "quantity") <= 0:
        raise Refused("STRATEGY_INVALID")
    if not _whole(given["maxOrders"], 1) or given["maxOrders"] > MAX_ORDERS:
        raise Refused("BUDGET_EXCEEDED", f"at most {MAX_ORDERS} orders")
    plan = given["plan"]
    costs = plan["costs"]
    if not isinstance(costs, dict) or set(costs) != {"id", "latencyBars", *COSTS} or not _whole(costs["latencyBars"]) or not _whole(plan["blockLength"], 1):
        raise Refused("PLAN_INVALID")
    for name in COSTS:
        _amount(costs[name], name)
    for name in ("openingCash", "maxParticipation"):
        _amount(plan[name], name)
    if not isinstance(bars, dict) or not bars or not isinstance(given["universe"], dict) or set(given["universe"]) - set(bars):
        raise Refused("UNIVERSE_INVALID")
    if sum(len(path) for path in bars.values()) > MAX_BARS:
        raise Refused("INPUT_TOO_LARGE", f"at most {MAX_BARS} bars")
    for path in bars.values():
        for row in path:
            if set(row) != {"date", "mid", "volume"} or _amount(row["mid"], "mid") <= 0 or _amount(row["volume"], "volume") <= 0:
                raise Refused("BAR_INVALID", row.get("date", ""))


def study(given, material):
    """The study result and one row for every decision slot. A slot is one asset on one decision date, traded or not. `given` is already checked."""
    strategy, plan = given["strategy"], given["plan"]
    rule, fast, slow = _params({key: strategy[key] for key in ("rule", "fastBars", "slowBars")})
    slots, hold = {}, strategy["holdBars"]
    days = {row["date"]: i for i, row in enumerate(next(iter(given["bars"].values())))}

    def decide(history):
        orders = []
        for asset, path in sorted(history.items()):
            t = len(path) - 1
            # Decisions fall on every `holdBars`-th bar, the same dates for every rule, so two rules can be paired.
            if t % hold:
                continue
            signal = signal_at([F(row["mid"]) for row in path], t, rule, fast, slow)
            name, wanted = f"{asset}/{path[-1]['date']}", signal if signal and (signal > 0 or strategy["shortAllowed"]) else 0
            slots[name] = {"id": name, "date": path[-1]["date"], "signal": signal, "state": "flat" if signal is not None else "no_signal_yet", "net": "0"}
            if wanted:
                orders.append({"id": name, "asset": asset, "direction": "long" if wanted > 0 else "short", "quantity": strategy["quantity"], "holdBars": hold})
        return orders

    registered = {"version": PLAN_VERSION, "studyId": "backtest", "researchProtocolSha256": material, "modelClass": "strategy_backtesting", **plan}
    text = json.dumps(registered, sort_keys=True).encode()
    names = plan["benchmarks"]
    request = {"version": STUDY_VERSION, "modelClass": "strategy_backtesting", "model": {"id": f"trend-following/{rule}", "version": VERSION, "sha256": _sha(strategy)},
               "snapshots": [{"id": given["feed"]["id"], "sha256": data_digest(given["bars"], given["universe"])}], "purpose": "research",
               "protocol": {"id": "bias-control-plan", "version": PLAN_VERSION, "sha256": hashlib.sha256(text).hexdigest()},
               "baseline": {"id": names[0] if isinstance(names, list) and names else "", "sha256": material}, "environmentSha256": material, "seeds": [SEED],
               "plannedUnits": given["maxOrders"], "budgetUnits": given["maxOrders"], "unit": given["feed"]["currency"], "horizon": f"{hold} bars", "targetVintage": None, "executionMode": "simulation"}
    result = strategy_study(request, text, given["bars"], given["universe"], decide)
    for row in result["measures"]["trades"]:
        slots[row["id"]] |= {"state": "traded", "net": row["net"]}
    for row in result["exclusions"]:
        slots[row["id"]] |= {"state": row["reason"], "net": None}
    ordered = sorted(slots.values(), key=lambda row: (days[row["date"]], row["id"]))
    return result, ordered


def _echo(request):
    kept = ("projectId", "definitionId", "version", "materialSha256", "approvedOnVersion", "reviewerId")
    return {"modelVersion": request["modelVersion"], "inputSha256": request["inputSha256"], "definition": {key: request[key] for key in kept}}


def _summary(measures):
    """The exact totals to 12 places, for display. `result` and `slots` keep the exact fractions."""
    return {**{key: dec(F(measures[key])) for key in ("gross", "net", "closingCash")}, "costs": {key: dec(F(value)) for key, value in measures["costs"].items()}}


def run(request, changes):
    """The producer behind a saved run. Every setting is in the approved input, so a run may change none of them."""
    given = request["input"]
    if changes:
        raise Refused("CHANGE_NEEDS_APPROVAL")
    if request["modelVersion"] != VERSION or _sha(given) != request["inputSha256"]:
        raise Refused("INPUT_NOT_APPROVED")
    _checked(given)
    result, slots = study(given, request["materialSha256"])
    dates = [row["date"] for row in next(iter(given["bars"].values()))]
    return {"version": VERSION, **_echo(request), "result": result, "summary": _summary(result["measures"]), "slots": slots, "feed": given["feed"], "strategy": given["strategy"],
            # What two runs must share before their numbers may stand side by side.
            "setup": {"plan": given["plan"], "holdBars": given["strategy"]["holdBars"], "quantity": given["strategy"]["quantity"], "universe": given["universe"],
                      "currency": given["feed"]["currency"], "calendarSha256": _sha(dates), "from": dates[0], "to": dates[-1]},
            "dataSha256": data_digest(given["bars"], given["universe"]),
            "limitations": ["Synthetic prices. A past or simulated result is no evidence of future profit.",
                            "Fills at the bar mid with declared costs. Not an order book, and no order is placed.",
                            "Free cash is checked against the opening value of a trade, not its fees."]}


def preview(given):
    """What would be excluded and how much would be used. It never says how the strategy did.

    Free cash depends on what earlier trades earned, so the orders a run would leave unfunded are not counted here: varying
    the opening cash would otherwise give each result away. The study behind a preview has more cash than it can use.
    """
    _checked(given)
    result, slots = study(given | {"plan": given["plan"] | {"openingCash": "1" + "0" * 40}}, "0" * 64)
    states = {}
    for row in slots:
        state = "fillable" if row["state"] == "traded" else row["state"]
        states[state] = states.get(state, 0) + 1
    return {"version": VERSION, "decisions": len(slots), "states": states, "exclusions": result["exclusions"], "orders": result["counts"]["planned"],
            "maxOrders": given["maxOrders"], "blocks": states.get("fillable", 0) // given["plan"]["blockLength"], "blocksNeeded": MIN_BLOCKS, "bars": sum(len(path) for path in given["bars"].values()),
            "spend": {"amount": "0", "currency": given["feed"]["currency"], "reason": "runs on the project's own server; no paid service is called"}}


def compare(runs):
    """Two builds on one or more feeds, slot by slot. Each run is {key, output}. No figure is pooled across feeds."""
    if not 2 <= len(runs) <= 8 or len({row["key"] for row in runs}) != len(runs):
        raise Refused("COMPARISON_INVALID", "choose two builds on one to four feeds")
    first = runs[0]["output"]
    for row in runs:
        for key, value in first["setup"].items():
            if row["output"]["setup"][key] != value:
                raise Refused("SETUP_DIFFERS", key)
        if row["output"]["result"]["status"] == "incomplete":
            raise Refused("RUN_INCOMPLETE", row["key"])
    builds, feeds, grid = [], [], {}
    for row in runs:
        build, feed = row["output"]["strategy"], (row["output"]["feed"]["id"], row["output"]["feed"]["vintage"], row["output"]["dataSha256"])
        if build not in builds:
            builds.append(build)
        if feed not in feeds:
            feeds.append(feed)
        if grid.setdefault((feeds.index(feed), builds.index(build)), row) is not row:
            raise Refused("COMPARISON_INVALID", "the same build and feed twice")
    if len(builds) != 2 or len(grid) != 2 * len(feeds):
        raise Refused("COMPARISON_INVALID", "every feed needs a run of both builds")
    rows, block = [], first["setup"]["plan"]["blockLength"]
    for i, (name, vintage, digest) in enumerate(feeds):
        pair = [grid[i, j] for j in (0, 1)]
        a, b = ({slot["id"]: slot for slot in run["output"]["slots"]} for run in pair)
        if set(a) != set(b):
            raise Refused("SETUP_DIFFERS", "decision dates")
        both = [key for key in a if a[key]["net"] is not None and b[key]["net"] is not None]
        gaps = {key: F(b[key]["net"]) - F(a[key]["net"]) for key in both}
        # Assets decided on one date move together, so the date is the unit, not the slot.
        by_date = {}
        for key in both:
            by_date[a[key]["date"]] = by_date.get(a[key]["date"], F(0)) + gaps[key]
        interval = block_bootstrap([float(value) for value in by_date.values()], block, 1000, SEED, 0.95) if len(by_date) >= 2 else None
        interval, undecided = block_interval(interval, len(by_date), block) if interval else (None, "fewer than two matched dates")
        leader = None if undecided or interval["lower"] <= 0 <= interval["upper"] else pair[interval["lower"] > 0]["key"]
        widest = sorted((key for key in both if gaps[key]), key=lambda key: (-abs(gaps[key]), key))[:3]
        total = sum(gaps.values(), F(0))
        rows.append({"feed": {"id": name, "vintage": vintage, "dataSha256": digest}, "runs": [run["key"] for run in pair],
                     "net": [run["output"]["summary"]["net"] for run in pair], "difference": dec(total), "meanDifferenceInterval": interval,
                     "leader": leader, "undecided": undecided, "matchedSlots": len(both), "matchedDates": len(by_date), "leftOut": sorted(set(a) - set(both)),
                     "largest": [{"slot": key, "difference": dec(gaps[key]), "signals": [a[key]["signal"], b[key]["signal"]]} for key in widest]})
    ahead = {row["runs"].index(row["leader"]) for row in rows if row["leader"]}
    return {"version": VERSION, "builds": builds, "currency": first["setup"]["currency"], "feeds": rows, "directionChanges": len(ahead) > 1,
            "pooled": None, "pooledReason": "Feeds are never averaged: a build can lead on one and trail on another."}


def main(given):
    """{operation, ...} from the API. Refusals carry a code; nothing else is explained to the caller."""
    kind = given["operation"]
    if kind == "run":
        return run(given["request"], given["changes"])
    return preview(given["input"]) if kind == "preview" else compare(given["runs"])


REFUSALS = (Refused, NumericalError)
