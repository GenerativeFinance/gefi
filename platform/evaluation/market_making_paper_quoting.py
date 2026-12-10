"""Registered GF-M65 paired paper replay and independent quote/ledger audit."""

import argparse
from decimal import Decimal, localcontext
from fractions import Fraction as F
import hashlib
import json
import math
from pathlib import Path
import sys


HERE = Path(__file__).resolve().parent
QUANT = HERE.parent / "services/quant-engine"
PROTOCOL = HERE / "protocols/gfm65-paper-quoting-v1.json"
RESULT = HERE / "results/gfm65-paper-quoting-v1.json"
REGISTRATION = "232fbc64ce98761bc9dbce3b092e82ac043b1d7a"
PROTOCOL_SHA256 = "e05b1e9ca45fb4400d783eb29e5b2352e15a2106de430942a486e4a7d7872362"
POSTED = ("filled", "cancelled", "unfilled_at_end")
REFUSED = ("suppressed_inventory_limit", "rejected_invalid_price", "rejected_self_cross")

sys.path.insert(0, str(QUANT))
from gefi_quant.market_making import market_making


def canonical(value):
    return json.dumps(value, sort_keys=True, separators=(",", ":"), allow_nan=False).encode()


def checked_bytes(path, expected):
    data = path.read_bytes()
    if hashlib.sha256(data).hexdigest() != expected:
        raise ValueError(f"digest mismatch: {path.name}")
    return data


def load_protocol():
    protocol = json.loads(checked_bytes(PROTOCOL, PROTOCOL_SHA256))
    pins = protocol["producer"]
    for name, sha in pins["sourceClosureSha256"].items():
        checked_bytes(QUANT / "gefi_quant" / name, sha)
    for kind, key in (("inputs", "legacyInputsSha256"), ("observed", "legacyObservedSha256")):
        checked_bytes(QUANT / f"tests/reference_studies/market-making-2026-12-04-{kind}.json", pins[key])
    return protocol


def number(value):
    value = F(value)
    return {"exact": {"numerator": str(value.numerator), "denominator": str(value.denominator)}, "value": float(value)}


def exact(value):
    parts = value["exact"]
    return F(int(parts["numerator"]), int(parts["denominator"]))


def build_input(protocol, case):
    events = []
    for seq, (time, kind, price, *size) in enumerate(case["events"], 1):
        row = {"seq": seq, "time": time, "price": price, "type": "mid" if kind == "mid" else "trade"}
        if size:
            row.update(side=kind, quantity=size[0])
        events.append(row)
    return {**protocol["baseInput"], **case["overrides"], "events": events,
            "variants": [{"id": name, "fillPolicy": name, "cancelLatencySeconds": case["cancelLatencySeconds"]}
                         for name in protocol["fillAssumptions"]]}


def proposed_prices(config, midpoint, inventory, now):
    tick = F(config["tickSize"])
    with localcontext() as precision:
        precision.prec = 60
        gamma = Decimal(config["riskAversion"])
        risk = gamma * Decimal(config["volatility"])**2 * max(Decimal(config["horizonSeconds"]) - now, 0)
        reservation = midpoint - inventory * risk
        spread = risk + (2 / gamma) * (1 + gamma / Decimal(config["liquidityK"])).ln()
        bid = math.floor(F(reservation - spread / 2) / tick) * tick
        ask = max(bid + tick, math.ceil(F(reservation + spread / 2) / tick) * tick)
    return {"bid": bid, "ask": ask}, float(reservation), float(spread)


def audit_reference(config, variant):
    """Ledger and venue-policy oracle for the preregistered, strictly ordered tapes."""
    events = config["events"]
    initial_cash = cash = F(config["initialCash"])
    inventory = config["initialInventory"]
    limit, size = config["inventoryLimit"], config["quoteSize"]
    latency, horizon, markout = (F(variant["cancelLatencySeconds"]), F(config["horizonSeconds"]), F(config["markoutSeconds"]))
    mid = F(events[0]["price"])
    inventory_pnl, capture, maximum_inventory = F(0), F(0), abs(inventory)
    peak, drawdown = None, F(0)
    quotes, fills, trades = [], [], []
    live = {}
    pending = {}

    def finish(quote_id, state, when):
        row = live.pop(quote_id)
        pending.pop(quote_id, None)
        row.update(state=state, endedAt=None if when is None else number(when))

    def expire(now):
        expired = [quote_id for quote_id, effective in pending.items() if effective <= now]
        for quote_id in expired:
            finish(quote_id, "cancelled", pending[quote_id])
        return expired

    def trade(event, now, expired):
        nonlocal cash, inventory, capture
        side = "ask" if event["side"] == "buy" else "bid"
        direction = 1 if side == "bid" else -1
        candidates = [q for q in live.values() if q["side"] == side]
        remaining = event["quantity"]
        eligibility = [(q, direction * (exact(q["price"]) - F(event["price"]))) for q in candidates]
        # A positive signed price distance is through. Zero is eligible only on touch.
        eligible = [q for q, distance in eligibility if distance > 0 or distance == 0 and variant["fillPolicy"] == "touch"]
        eligible.sort(key=lambda q: (-direction * exact(q["price"]), exact(q["postedAt"])))
        for q in eligible:
            if remaining == 0:
                break
            filled = min(remaining, q["unfilled"])
            price = exact(q["price"])
            remaining -= filled
            q["unfilled"] -= filled
            cash -= direction * filled * price
            inventory += direction * filled
            capture += direction * filled * (mid - price)
            fills.append({"quoteId": q["id"], "eventSeq": event["seq"], "time": number(now), "side": side,
                          "price": number(price), "quantity": filled, "midAtFill": number(mid)})
            if q["unfilled"] == 0:
                finish(q["id"], "filled", now)
        if not remaining:
            reason = "filled"
        elif eligible:
            reason = "eligible_quantity_exhausted"
        elif not candidates:
            reason = "no_live_quote_on_side"
        elif variant["fillPolicy"] == "through" and any(distance == 0 for _, distance in eligibility):
            reason = "strict_through_at_touch"
        else:
            reason = "price_not_eligible"
        trades.append({"eventSeq": event["seq"], "received": event["quantity"], "filled": event["quantity"] - remaining,
                       "unfilled": remaining, "outcome": reason, "quotesExpiredBeforeTrade": expired})
        return remaining < event["quantity"]

    def quote(event, now):
        for quote_id in live:
            pending.setdefault(quote_id, now + latency)
        expire(now)
        prices, reservation, spread = proposed_prices(config, Decimal(mid.numerator) / Decimal(mid.denominator),
                                                       inventory, Decimal(event["time"]))
        for side, sign in (("bid", 1), ("ask", -1)):
            price = prices[side]
            held = sum(q["unfilled"] for q in live.values() if q["side"] == side)
            opposite = [exact(q["price"]) for q in live.values() if q["side"] != side]
            quote_id = f"{variant['id']}-q{len(quotes) + 1}"
            row = {"id": quote_id, "side": side, "price": number(price), "size": size, "unfilled": size,
                   "postedAt": number(now), "reservationPrice": reservation, "optimalSpread": spread}
            if sign * inventory + held + size > limit:
                state = "suppressed_inventory_limit"
            elif price <= 0:
                state = "rejected_invalid_price"
            elif any(sign * (price - other) >= 0 for other in opposite):
                state = "rejected_self_cross"
            else:
                state = None
            if state:
                row.update(state=state, endedAt=number(now))
            else:
                live[quote_id] = row
            quotes.append(row)

    for event in events:
        now = F(event["time"])
        expired = expire(now)
        if event["type"] == "mid":
            new_mid = F(event["price"])
            inventory_pnl += inventory * (new_mid - mid)
            mid, changed = new_mid, True
        else:
            changed = trade(event, now, expired)
        if changed and now < horizon:
            quote(event, now)
        maximum_inventory = max(maximum_inventory, abs(inventory))
        mark = cash + inventory * mid
        peak = mark if peak is None else max(peak, mark)
        drawdown = max(drawdown, peak - mark)
    for quote_id in list(live):
        finish(quote_id, "unfilled_at_end", None)

    adverse, unavailable = F(0), 0
    for fill in fills:
        end = exact(fill["time"]) + markout
        if end > F(events[-1]["time"]):
            unavailable += 1
            continue
        future = next(F(e["price"]) for e in reversed(events) if e["type"] == "mid" and F(e["time"]) <= end)
        adverse += (1 if fill["side"] == "bid" else -1) * fill["quantity"] * (exact(fill["midAtFill"]) - future)
    filled = sum(fill["quantity"] for fill in fills)
    posted = sum(row["size"] for row in quotes if row["state"] in POSTED)
    starting_mark = initial_cash + config["initialInventory"] * F(events[0]["price"])
    if cash + inventory * mid - starting_mark != capture + inventory_pnl:
        raise ValueError("independent mark-to-mid bridge failed")
    return {"id": variant["id"], "cancelLatencySeconds": number(latency), "fillPolicy": variant["fillPolicy"],
            "finalCash": number(cash), "finalInventory": inventory, "finalMid": number(mid),
            "cashConservationResidual": number(0), "inventoryConservationResidual": 0,
            "pnl": {"total": number(capture + inventory_pnl), "spreadCapture": number(capture), "inventory": number(inventory_pnl),
                    "adverseSelectionCost": number(adverse), "markoutsUnavailable": unavailable},
            "fillRate": number(F(filled, posted)) if posted else None,
            "tail": {"maxAbsInventory": maximum_inventory, "maxMarkToMidDrawdown": number(drawdown)},
            "fills": fills, "quotes": quotes, "quoteStateCounts": {
                state: sum(row["state"] == state for row in quotes) for state in (*POSTED, *REFUSED)
            }}, trades


def compare(expected, observed, inventory_limit):
    mismatches = [key for key in expected if key != "quotes" and expected[key] != observed[key]]
    if len(expected["quotes"]) != len(observed["quotes"]):
        mismatches.append("quote_count")
    for golden, actual in zip(expected["quotes"], observed["quotes"]):
        for key, value in golden.items():
            matches = (math.isclose(value, actual[key], abs_tol=1e-10, rel_tol=0) if key in ("reservationPrice", "optimalSpread")
                       else actual[key] == value)
            if not matches:
                mismatches.append(f"{golden['id']}.{key}")
    if observed["tail"]["maxAbsInventory"] > inventory_limit:
        mismatches.append("inventory_limit")
    return mismatches


def measure(protocol, outputs):
    runs = {}
    for case, output in zip(protocol["cases"], outputs, strict=True):
        config = build_input(protocol, case)
        if output["input"] != config or output["modelVersion"] != protocol["producer"]["version"]:
            raise ValueError(f"output input or producer binding differs for {case['id']}")
        runs[case["id"]] = {}
        for variant, observed in zip(config["variants"], output["variants"], strict=True):
            expected, trades = audit_reference(config, variant)
            runs[case["id"]][variant["id"]] = {"observed": observed, "tradeOutcomes": trades,
                                                  "auditMismatches": compare(expected, observed, config["inventoryLimit"])}

    rows = [row for variants in runs.values() for row in variants.values()]
    jump = runs["delayed-price-jump"]
    metrics = {
        "pairedRuns": len(rows), "auditMismatches": sum(len(row["auditMismatches"]) for row in rows),
        "touchBoundaryContrast": int(jump["touch"]["tradeOutcomes"][0]["filled"] == 1
                                     and jump["through"]["tradeOutcomes"][0]["outcome"] == "strict_through_at_touch"),
        "delayedSelfCrossRefusal": int(all(row["observed"]["quoteStateCounts"]["rejected_self_cross"] for row in jump.values())),
        "saturationRefusal": int(all(row["observed"]["quoteStateCounts"]["suppressed_inventory_limit"]
                                     and row["observed"]["tail"]["maxAbsInventory"] == protocol["baseInput"]["inventoryLimit"]
                                     for row in runs["one-sided-saturation"].values())),
        "invalidPriceRefusal": int(all(row["observed"]["quoteStateCounts"]["rejected_invalid_price"]
                                        and row["observed"]["fillRate"] is None for row in runs["all-quotes-refused"].values())),
        "instantControlNoFill": int(all(not row["observed"]["fills"] for row in runs["instant-cancel-control"].values())),
        "postHorizonUncoveredMarkout": int(all(row["observed"]["pnl"]["markoutsUnavailable"] == 1
                                                and exact(row["observed"]["fills"][0]["time"]) == 2
                                                for row in runs["post-horizon-stale-fill"].values())),
    }
    criteria = {key: "passed" if metrics[key] == value else "failed" for key, value in protocol["criteria"].items()}
    return {"studyId": protocol["studyId"], "attemptId": protocol["attemptId"], "registrationCommit": REGISTRATION,
            "protocolSha256": PROTOCOL_SHA256, "declarationSha256": protocol["producer"]["declarationSha256"],
            "dataClass": protocol["dataClass"], "empiricalStatus": "not_run", "unmeasured": protocol["unmeasured"],
            "status": "failed" if "failed" in criteria.values() else "passed", "criterionOutcomes": criteria,
            "measured": metrics, "runs": runs,
            "outputSha256ByCase": {case["id"]: hashlib.sha256(canonical(out)).hexdigest()
                                   for case, out in zip(protocol["cases"], outputs, strict=True)}}


def verify(protocol, retained):
    outputs = [market_making(build_input(protocol, case)) for case in protocol["cases"]]
    if measure(protocol, outputs) != retained:
        raise ValueError("retained evidence does not match the pinned replay and independent audit")
    return retained["measured"]


def score(protocol, declaration_path):
    from jsonschema import Draft202012Validator

    declaration = json.loads(checked_bytes(declaration_path, protocol["producer"]["declarationSha256"]))
    if declaration["producer"]["version"] != protocol["producer"]["version"]:
        raise ValueError("wrong quoting model declaration")
    input_schema, output_schema = (Draft202012Validator(declaration[f"{key}Schema"]) for key in ("input", "output"))
    outputs = []
    for case in protocol["cases"]:
        config = build_input(protocol, case)
        input_schema.validate(config)
        output = market_making(config)
        output_schema.validate(output)
        outputs.append(output)
    return measure(protocol, outputs)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    mode = parser.add_mutually_exclusive_group(required=True)
    mode.add_argument("--out", type=Path, help="Write a new scoped study result")
    mode.add_argument("--verify", type=Path, help="Verify the retained result on the pinned kernel")
    parser.add_argument("--declaration", type=Path, help="Exact #730 declaration bytes for fresh scoring")
    args = parser.parse_args()
    protocol = load_protocol()
    if args.verify:
        retained = json.loads(args.verify.read_bytes())
        print(json.dumps(verify(protocol, retained), sort_keys=True))
        return 0 if retained["status"] == "passed" else 1
    if not args.declaration or args.out.exists():
        parser.error("scoring requires the pinned declaration and a new output path")
    result = score(protocol, args.declaration)
    with args.out.open("x") as target:
        target.write(json.dumps(result, indent=2) + "\n")
    print(json.dumps({key: result[key] for key in ("status", "measured")}))
    return 0 if result["status"] == "passed" else 1


if __name__ == "__main__":
    raise SystemExit(main())
