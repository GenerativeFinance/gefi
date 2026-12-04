"""Avellaneda-Stoikov baseline quote simulator over supplied events (GF-M65).

A mathematical control baseline replayed against caller-supplied mid and trade
events. Quotes are simulated only; no exchange order is transmitted. Fills use
a declared deterministic rule, so queue position and hidden liquidity are not
represented. Prices are exact tick multiples and cash/inventory accounting is
exact rational arithmetic.
"""
from copy import deepcopy
from fractions import Fraction
import math

from .reference_common import NumericalError, blocked, decimal, fields, identity, integer, metadata, ratio

VERSION = "avellaneda-stoikov-replay-1.0.0"
FILL_POLICIES = ("touch", "through")
LIMITATIONS = [
    "Avellaneda-Stoikov assumes Brownian mid prices and exponential arrival intensities; replayed events need not satisfy either",
    "deterministic fill rule; no queue priority, hidden liquidity, partial queue fills or exchange fees",
    "simulation only: no order is transmitted and no latency guarantee is implied",
    "volatility and liquidity parameters are supplied assumptions, not estimates",
]


def _number(value):
    value = Fraction(value)
    return {"exact": ratio(value), "value": float(value)}


def as_quotes(mid, inventory, tau, gamma, sigma, k):
    """Reservation price and optimal total spread (unrounded, price units)."""
    reservation = mid - inventory * gamma * sigma * sigma * tau
    spread = gamma * sigma * sigma * tau + (2 / gamma) * math.log1p(gamma / k)
    return reservation, spread


def _round(value, tick, up):
    units = Fraction(value) / tick
    return (math.ceil(units) if up else math.floor(units)) * tick


def _simulate(c, p, events, variant):
    latency, policy = variant["latency"], variant["fillPolicy"]
    cash, inventory = p["cash"], p["inventory"]
    mid, quotes, records, fills, marks = None, [], [], [], []
    next_id, max_abs_inv, peak, drawdown = 0, abs(inventory), None, Fraction(0)
    start_mid = None

    def expire(now):
        for q in quotes[:]:
            if q["cancelAt"] is not None and q["cancelAt"] <= now:
                quotes.remove(q); records.append({**_public(q), "state": "cancelled", "endedAt": _number(q["cancelAt"])})

    def requote(now):
        nonlocal next_id
        for q in quotes:
            if q["cancelAt"] is None:
                q["cancelAt"] = now + latency
        expire(now)
        tau = max(float(p["horizon"] - now), 0.0)
        reservation, spread = as_quotes(float(mid), inventory, tau, p["gamma"], p["sigma"], p["k"])
        bid, ask = _round(reservation - spread / 2, p["tick"], False), _round(reservation + spread / 2, p["tick"], True)
        if ask <= bid:
            ask = bid + p["tick"]
        live_bids = sum(q["remaining"] for q in quotes if q["side"] == "bid")
        live_asks = sum(q["remaining"] for q in quotes if q["side"] == "ask")
        for side, price in (("bid", bid), ("ask", ask)):
            next_id += 1
            q = {"id": f"{variant['id']}-q{next_id}", "side": side, "price": price, "size": p["size"], "remaining": p["size"],
                 "postedAt": now, "cancelAt": None, "reservation": reservation, "optimalSpread": spread}
            # Worst-case inventory if every live quote on this side fills.
            if side == "bid" and inventory + live_bids + p["size"] > p["limit"]:
                records.append({**_public(q), "state": "suppressed_inventory_limit", "endedAt": _number(now)}); continue
            if side == "ask" and inventory - live_asks - p["size"] < -p["limit"]:
                records.append({**_public(q), "state": "suppressed_inventory_limit", "endedAt": _number(now)}); continue
            if price <= 0:
                records.append({**_public(q), "state": "rejected_invalid_price", "endedAt": _number(now)}); continue
            opposite = [o["price"] for o in quotes if o["side"] != side]
            if (side == "bid" and any(price >= o for o in opposite)) or (side == "ask" and any(price <= o for o in opposite)):
                # Delayed cancellation can leave an old quote that the new quote
                # would cross; the policy rejects the new quote, never self-trades.
                records.append({**_public(q), "state": "rejected_self_cross", "endedAt": _number(now)}); continue
            quotes.append(q)

    for e in events:
        now = e["time"]
        expire(now)
        changed = False
        if e["type"] == "mid":
            mid = e["price"]
            if start_mid is None:
                start_mid = mid
            changed = True
        elif mid is None:
            raise NumericalError("TRADE_BEFORE_FIRST_MID", "events")
        else:
            remaining = e["quantity"]
            ours = "ask" if e["side"] == "buy" else "bid"
            eligible = [q for q in quotes if q["side"] == ours and (
                (q["price"] <= e["price"] if ours == "ask" else q["price"] >= e["price"]) if policy == "touch"
                else (q["price"] < e["price"] if ours == "ask" else q["price"] > e["price"]))]
            eligible.sort(key=lambda q: (q["price"] if ours == "ask" else -q["price"], q["postedAt"]))
            for q in eligible:
                if remaining == 0:
                    break
                qty = min(remaining, q["remaining"])
                signed = qty if ours == "bid" else -qty
                if abs(inventory + signed) > p["limit"]:
                    raise NumericalError("INVENTORY_LIMIT_INVARIANT", "events")
                inventory += signed; cash -= signed * q["price"]
                q["remaining"] -= qty; remaining -= qty
                fills.append({"quoteId": q["id"], "eventSeq": e["seq"], "time": now, "side": ours, "price": q["price"], "quantity": qty, "midAtFill": mid})
                if q["remaining"] == 0:
                    quotes.remove(q); records.append({**_public(q), "state": "filled", "endedAt": _number(now)})
                changed = True
        max_abs_inv = max(max_abs_inv, abs(inventory))
        if changed and now < p["horizon"]:
            requote(now)
        mark = cash + inventory * mid
        peak = mark if peak is None else max(peak, mark)
        drawdown = max(drawdown, peak - mark)
        marks.append((now, mid))
    for q in quotes:
        records.append({**_public(q), "state": "unfilled_at_end", "endedAt": None})
    final_mid = marks[-1][1]
    initial_value = p["cash"] + p["inventory"] * start_mid
    total = cash + inventory * final_mid - initial_value
    capture = sum((f["midAtFill"] - f["price"]) * f["quantity"] if f["side"] == "bid" else (f["price"] - f["midAtFill"]) * f["quantity"] for f in fills)
    adverse, unavailable = Fraction(0), 0
    for f in fills:
        horizon = f["time"] + p["markout"]
        later = [m for t, m in marks if t <= horizon]
        if horizon > marks[-1][0]:
            unavailable += 1; continue
        sign = 1 if f["side"] == "bid" else -1
        adverse += sign * (f["midAtFill"] - later[-1]) * f["quantity"]
    bought = sum(f["quantity"] for f in fills if f["side"] == "bid"); sold = sum(f["quantity"] for f in fills if f["side"] == "ask")
    flows = sum(-f["price"] * f["quantity"] if f["side"] == "bid" else f["price"] * f["quantity"] for f in fills)
    posted = sum(r["size"] for r in records if r["state"] in ("filled", "cancelled", "unfilled_at_end"))
    filled_qty = bought + sold
    return {"id": variant["id"], "cancelLatencySeconds": _number(latency), "fillPolicy": policy,
            "finalCash": _number(cash), "finalInventory": inventory, "finalMid": _number(final_mid),
            "cashConservationResidual": _number(cash - p["cash"] - flows),
            "inventoryConservationResidual": inventory - p["inventory"] - bought + sold,
            "pnl": {"total": _number(total), "spreadCapture": _number(capture), "inventory": _number(total - capture),
                    "adverseSelectionCost": _number(adverse), "markoutsUnavailable": unavailable},
            "fillRate": _number(Fraction(filled_qty, posted)) if posted else None,
            "tail": {"maxAbsInventory": max_abs_inv, "maxMarkToMidDrawdown": _number(drawdown)},
            "fills": [{**f, "time": _number(f["time"]), "price": _number(f["price"]), "midAtFill": _number(f["midAtFill"])} for f in fills],
            "quotes": sorted(records, key=lambda r: int(r["id"].rsplit("q", 1)[1])),
            "quoteStateCounts": {s: sum(r["state"] == s for r in records) for s in ("filled", "cancelled", "unfilled_at_end", "suppressed_inventory_limit", "rejected_invalid_price", "rejected_self_cross")}}


def _public(q):
    return {"id": q["id"], "side": q["side"], "price": _number(q["price"]), "size": q["size"], "unfilled": q["remaining"],
            "postedAt": _number(q["postedAt"]), "reservationPrice": q["reservation"], "optimalSpread": q["optimalSpread"]}


def market_making(c):
    if not isinstance(c, dict):
        raise NumericalError("INPUT_FIELDS", "market_making")
    meta = metadata(c, "GF-M65", VERSION)
    if c.get("requestedAssurance") == "proof_required":
        return blocked(meta)
    fields(c, "instrumentId tickSize quoteSize inventoryLimit riskAversion volatility liquidityK horizonSeconds markoutSeconds "
              "initialCash initialInventory events variants requestedAssurance", "market_making")
    identity(c["instrumentId"], "instrumentId")
    p = {"tick": decimal(c["tickSize"], "tickSize"), "size": integer(c["quoteSize"], 1, 1_000_000, "quoteSize"),
         "limit": integer(c["inventoryLimit"], 0, 10_000_000, "inventoryLimit"),
         "gamma": float(decimal(c["riskAversion"], "riskAversion")), "sigma": float(decimal(c["volatility"], "volatility")),
         "k": float(decimal(c["liquidityK"], "liquidityK")), "horizon": decimal(c["horizonSeconds"], "horizonSeconds"),
         "markout": decimal(c["markoutSeconds"], "markoutSeconds"), "cash": decimal(c["initialCash"], "initialCash"),
         "inventory": integer(c["initialInventory"], -10_000_000, 10_000_000, "initialInventory")}
    if not (p["tick"] > 0 and p["gamma"] > 0 and p["sigma"] >= 0 and p["k"] > 0 and p["horizon"] > 0 and p["markout"] >= 0):
        raise NumericalError("PARAMETER_DOMAIN", "market_making")
    if abs(p["inventory"]) > p["limit"]:
        raise NumericalError("INITIAL_INVENTORY_LIMIT", "initialInventory")
    if not isinstance(c["events"], list) or not 1 <= len(c["events"]) <= 20_000:
        raise NumericalError("EVENT_LIMIT", "events")
    events, last = [], None
    for e in c["events"]:
        kind = e.get("type") if isinstance(e, dict) else None
        if kind == "mid":
            fields(e, "seq time type price", "events")
        elif kind == "trade":
            fields(e, "seq time type price side quantity", "events")
            if e["side"] not in ("buy", "sell"):
                raise NumericalError("TRADE_SIDE", "events.side")
        else:
            raise NumericalError("EVENT_TYPE", "events.type")
        row = {**e, "seq": integer(e["seq"], 0, 2**53, "events.seq"), "time": decimal(e["time"], "events.time"), "price": decimal(e["price"], "events.price")}
        if row["price"] <= 0 or row["price"] % p["tick"] != 0:
            raise NumericalError("OFF_TICK_PRICE", "events.price")
        if kind == "trade":
            row["quantity"] = integer(e["quantity"], 1, 10_000_000, "events.quantity")
        if last is not None and (row["seq"] <= last["seq"] or row["time"] < last["time"]):
            raise NumericalError("EVENT_ORDER", "events")
        events.append(row); last = row
    if not isinstance(c["variants"], list) or not 1 <= len(c["variants"]) <= 8:
        raise NumericalError("VARIANT_LIMIT", "variants")
    variants, ids = [], set()
    for v in c["variants"]:
        fields(v, "id cancelLatencySeconds fillPolicy", "variants")
        identity(v["id"], "variants.id")
        if v["id"] in ids or v["fillPolicy"] not in FILL_POLICIES:
            raise NumericalError("VARIANT_DOMAIN", "variants")
        ids.add(v["id"])
        latency = decimal(v["cancelLatencySeconds"], "cancelLatencySeconds")
        if latency < 0:
            raise NumericalError("VARIANT_DOMAIN", "cancelLatencySeconds")
        variants.append({"id": v["id"], "latency": latency, "fillPolicy": v["fillPolicy"]})
    return {**meta, "artifactType": "market_making_simulation", "artifactVersion": 1, "executionStatus": "simulated_no_orders_transmitted",
            "priceUnit": "currency_per_unit", "positionUnit": "instrument_units", "timeUnit": "seconds",
            "roundingPolicy": "bid_floor_ask_ceiling_to_tick_min_one_tick_spread", "selfCrossPolicy": "reject_new_quote_crossing_any_live_own_quote",
            "computationStatus": "computed_provisional", "variants": [_simulate(c, p, events, v) for v in variants],
            "permittedUse": "research_simulation_only", "limitations": LIMITATIONS, "input": deepcopy(c)}
