"""Read-only GF-M65 ledger readback of the retained #817 paired paper-quoting report (Refs #177).

Reads only two pinned files: the registered protocol and the retained result. Every amount is rebuilt from the
exact ``{numerator, denominator}`` strings; the float ``value`` fields are never read. The readback does not import
or call the producer (``gefi_quant.market_making``), the study runner or its audit, and it never writes to the
retained report.

For each of the ten runs (five tapes, touch and through) it recomputes, from the protocol tape and the retained
fills and quote intervals alone:

* final cash and inventory from the signed fill ledger, and the conservation residuals;
* per-quote filled quantity, quote state and terminal clock;
* per-trade received, filled and unfilled quantity, the trade outcome and the quotes that expired before it,
  from the quotes that were live at that instant (causal replay of the retained intervals);
* spread capture, inventory P&L and total mark-to-mid P&L;
* fill rate, maximum absolute inventory and maximum mark-to-mid drawdown;
* that no live bid is at or above a live ask at any instant, that each self-cross refusal crossed a live
  opposite quote, and that quotes are posted only at eligible events before the horizon;
* that the touch and through variants of one tape share the same tape and configuration.

Any disagreement is refused with a named reason. The adverse-selection figure and the unavailable-markout count
are carried through as recorded; they are not recomputed into new claims. All data are synthetic and
hand-constructed: nothing here is a fill model, venue or profitability claim, and empirical status stays not_run.
"""

import argparse
from fractions import Fraction
import hashlib
import json
from pathlib import Path
import re
import sys


HERE = Path(__file__).resolve().parent
PROTOCOL = HERE / "protocols/gfm65-paper-quoting-v1.json"
RESULT = HERE / "results/gfm65-paper-quoting-v1.json"
OUTPUT = HERE / "results/gfm65-ledger-readback/readback.json"
PROTOCOL_SHA256 = "e05b1e9ca45fb4400d783eb29e5b2352e15a2106de430942a486e4a7d7872362"
RESULT_SHA256 = "e9d6294b720f39f2cca10f5d2c9b1c6be374608ce52ebe5440b18b6e3569534b"
ACCEPTED = ("filled", "cancelled", "unfilled_at_end")
REFUSED = ("suppressed_inventory_limit", "rejected_invalid_price", "rejected_self_cross")
NO_FILL_OUTCOMES = ("no_live_quote_on_side", "strict_through_at_touch", "price_not_eligible")
INTEGER = re.compile(r"-?[0-9]+\Z")


class ReadbackRefusal(ValueError):
    """A named reason why the retained report does not reconcile."""

    def __init__(self, reason, detail):
        super().__init__(f"{reason}: {detail}")
        self.reason, self.detail = reason, detail


def refuse_unless(condition, reason, detail):
    if not condition:
        raise ReadbackRefusal(reason, detail)


def exact(value, where):
    """Fraction from a retained ``{"exact": {numerator, denominator}}`` number; the float is ignored."""
    parts = value.get("exact") if isinstance(value, dict) else None
    refuse_unless(isinstance(parts, dict), "NON_EXACT_VALUE", where)
    numerator, denominator = parts.get("numerator"), parts.get("denominator")
    refuse_unless(isinstance(numerator, str) and isinstance(denominator, str) and INTEGER.match(numerator)
                  and INTEGER.match(denominator) and int(denominator) > 0, "NON_EXACT_VALUE", where)
    result = Fraction(int(numerator), int(denominator))
    refuse_unless((result.numerator, result.denominator) == (int(numerator), int(denominator)), "NON_EXACT_VALUE", where)
    return result


def ratio(value):
    value = Fraction(value)
    return {"numerator": str(value.numerator), "denominator": str(value.denominator)}


def quantity(value, where, minimum=0):
    refuse_unless(type(value) is int and value >= minimum, "QUANTITY_DOMAIN", where)
    return value


def checked(path, expected):
    data = Path(path).read_bytes()
    digest = hashlib.sha256(data).hexdigest()
    refuse_unless(digest == expected, "DIGEST_PIN_MISMATCH", f"{Path(path).name} {digest} != {expected}")
    return data


def load_sources(protocol_path=PROTOCOL, result_path=RESULT):
    """Both inputs are pinned by SHA-256 and checked before they are parsed."""
    protocol = json.loads(checked(protocol_path, PROTOCOL_SHA256))
    result = json.loads(checked(result_path, RESULT_SHA256))
    return protocol, result


def tape(case):
    """Protocol events numbered as the registered study numbers them (sequence from 1)."""
    events, last = [], None
    for seq, row in enumerate(case["events"], 1):
        time, kind, price, *size = row
        event = {"seq": seq, "time": Fraction(time), "kind": "mid" if kind == "mid" else "trade", "price": Fraction(price)}
        if event["kind"] == "trade":
            refuse_unless(kind in ("buy", "sell") and len(size) == 1, "TAPE_SHAPE", f"{case['id']} event {seq}")
            event.update(side=kind, quantity=quantity(size[0], f"{case['id']} event {seq}", 1))
        refuse_unless(last is None or event["time"] > last, "TAPE_ORDER", f"{case['id']} event {seq}")
        last = event["time"]
        events.append(event)
    refuse_unless(events and events[0]["kind"] == "mid", "TAPE_SHAPE", f"{case['id']} starts without a mid")
    return events


def configuration(protocol, case):
    config = {**protocol["baseInput"], **case["overrides"]}
    return {"initialCash": Fraction(config["initialCash"]), "initialInventory": int(config["initialInventory"]),
            "horizon": Fraction(config["horizonSeconds"]), "latency": Fraction(case["cancelLatencySeconds"]),
            "inventoryLimit": int(config["inventoryLimit"]), "quoteSize": int(config["quoteSize"])}


def quote_number(quote_id, variant):
    match = re.fullmatch(re.escape(variant) + r"-q([1-9][0-9]*)", quote_id)
    refuse_unless(match is not None, "QUOTE_IDENTITY", quote_id)
    return int(match.group(1))


def read_quotes(observed, variant):
    quotes = {}
    for index, row in enumerate(observed["quotes"], 1):
        where = f"{row.get('id')}"
        refuse_unless(quote_number(row["id"], variant) == index, "QUOTE_IDENTITY", f"{where} is not quote {index}")
        refuse_unless(row["side"] in ("bid", "ask") and row["state"] in ACCEPTED + REFUSED, "QUOTE_STATE", where)
        ended = None if row["endedAt"] is None else exact(row["endedAt"], f"{where}.endedAt")
        quotes[row["id"]] = {"id": row["id"], "number": index, "side": row["side"], "state": row["state"],
                             "price": exact(row["price"], f"{where}.price"), "size": quantity(row["size"], f"{where}.size", 1),
                             "unfilled": quantity(row["unfilled"], f"{where}.unfilled"),
                             "postedAt": exact(row["postedAt"], f"{where}.postedAt"), "endedAt": ended}
    return quotes


def live_at(quote, now):
    """Half-open retained interval [postedAt, endedAt): the state just after any requote at ``now``."""
    return quote["state"] in ACCEPTED and quote["postedAt"] <= now and (quote["endedAt"] is None or quote["endedAt"] > now)


def live_during_trade(quote, now, latency):
    """Live while the trade at ``now`` is matched: posted at an earlier event and not yet ended.

    A quote cancelled with effective clock ``now`` expired before the trade unless its request was made at this
    same event (zero latency), in which case the requote after the trade ended it.
    """
    if quote["state"] not in ACCEPTED or quote["postedAt"] >= now:
        return False
    ended = quote["endedAt"]
    if ended is None or ended > now:
        return True
    return ended == now and (quote["state"] == "filled" or latency == 0)


def read_run(protocol, case, variant, row):
    """Recompute one retained run's ledger from the tape plus its retained fills and quote intervals."""
    name = f"{case['id']}/{variant}"
    observed, config, events = row["observed"], configuration(protocol, case), tape(case)
    by_seq = {event["seq"]: event for event in events}
    refuse_unless(observed["id"] == variant and observed["fillPolicy"] == variant, "VARIANT_IDENTITY", name)
    refuse_unless(exact(observed["cancelLatencySeconds"], f"{name}.cancelLatencySeconds") == config["latency"],
                  "VARIANT_IDENTITY", f"{name} cancel latency differs from the protocol")
    quotes = read_quotes(observed, variant)
    checks = []

    # Fills: each references a live accepted quote on the same side at its exact price, on an eligible trade.
    fills, filled_by_quote, filled_by_seq = [], {quote_id: 0 for quote_id in quotes}, {}
    for index, fill in enumerate(observed["fills"]):
        where = f"{name} fill {index}"
        event = by_seq.get(fill["eventSeq"])
        refuse_unless(event is not None and event["kind"] == "trade", "FILL_EVENT", where)
        refuse_unless(exact(fill["time"], f"{where}.time") == event["time"], "FILL_EVENT", f"{where} clock")
        side = "ask" if event["side"] == "buy" else "bid"
        refuse_unless(fill["side"] == side, "FILL_EVENT", f"{where} side")
        quote = quotes.get(fill["quoteId"])
        refuse_unless(quote is not None and quote["side"] == side, "FILL_QUOTE", f"{where} quote {fill['quoteId']}")
        price = exact(fill["price"], f"{where}.price")
        refuse_unless(price == quote["price"], "FILL_PRICE", f"{where} {price} != quote {quote['price']}")
        refuse_unless(live_during_trade(quote, event["time"], config["latency"]), "FILL_OUTSIDE_LIVE_INTERVAL", where)
        distance = (price - event["price"]) * (1 if side == "bid" else -1)
        refuse_unless(distance > 0 or (distance == 0 and variant == "touch"), "FILL_ELIGIBILITY", where)
        mids = [e["price"] for e in events if e["kind"] == "mid" and e["seq"] < event["seq"]]
        refuse_unless(exact(fill["midAtFill"], f"{where}.midAtFill") == mids[-1], "FILL_MID", where)
        size = quantity(fill["quantity"], f"{where}.quantity", 1)
        filled_by_quote[quote["id"]] += size
        filled_by_seq[event["seq"]] = filled_by_seq.get(event["seq"], 0) + size
        fills.append({"seq": event["seq"], "time": event["time"], "quote": quote, "direction": 1 if side == "bid" else -1,
                      "price": price, "quantity": size, "mid": mids[-1]})
    refuse_unless([f["seq"] for f in fills] == sorted(f["seq"] for f in fills), "FILL_EVENT", f"{name} fill order")
    checks += ["fill_references_live_quote", "fill_price_and_eligibility", "mid_at_fill_causal"]

    # Quotes: per-quote filled quantity, state and terminal clock.
    for quote in quotes.values():
        filled, where = filled_by_quote[quote["id"]], quote["id"]
        refuse_unless(quote["size"] - quote["unfilled"] == filled, "QUOTE_FILLED_QUANTITY",
                      f"{where} size {quote['size']} - unfilled {quote['unfilled']} != fills {filled}")
        last_fill = max((f["time"] for f in fills if f["quote"] is quote), default=None)
        if quote["state"] in REFUSED:
            refuse_unless(filled == 0 and quote["endedAt"] == quote["postedAt"], "QUOTE_STATE", where)
        elif quote["state"] == "filled":
            refuse_unless(quote["unfilled"] == 0 and quote["endedAt"] == last_fill, "QUOTE_STATE", where)
        elif quote["state"] == "cancelled":
            refuse_unless(quote["unfilled"] > 0 and quote["endedAt"] is not None
                          and quote["endedAt"] - config["latency"] >= quote["postedAt"], "QUOTE_STATE", where)
        else:
            refuse_unless(quote["unfilled"] > 0 and quote["endedAt"] is None, "QUOTE_STATE", where)
    counts = {state: sum(q["state"] == state for q in quotes.values()) for state in ACCEPTED + REFUSED}
    refuse_unless(observed["quoteStateCounts"] == counts, "QUOTE_STATE_COUNTS", name)
    checks += ["quote_filled_quantity", "quote_state_and_clock", "quote_state_counts"]

    # Quote schedule: bid/ask pairs, posted only at events that changed the state, strictly before the horizon.
    changed = {event["time"] for event in events if event["kind"] == "mid"}
    changed |= {by_seq[fill["eventSeq"]]["time"] for fill in observed["fills"] if fill.get("eventSeq") in by_seq}
    expected_posts = sorted(t for t in changed if t < config["horizon"])
    refuse_unless(len(quotes) == 2 * len(expected_posts), "QUOTE_SCHEDULE", f"{name} has {len(quotes)} quotes")
    for quote in quotes.values():
        pair = (quote["number"] - 1) // 2
        refuse_unless(quote["side"] == ("bid" if quote["number"] % 2 else "ask") and quote["postedAt"] == expected_posts[pair]
                      and quote["size"] == config["quoteSize"], "QUOTE_SCHEDULE", quote["id"])
    checks.append("quote_schedule_before_horizon")

    # Causal replay: no live bid at or above a live ask at any instant; every self-cross refusal crossed a live quote.
    for now in sorted({q["postedAt"] for q in quotes.values()}):
        live = [q for q in quotes.values() if live_at(q, now)]
        bids, asks = [q["price"] for q in live if q["side"] == "bid"], [q["price"] for q in live if q["side"] == "ask"]
        refuse_unless(not bids or not asks or max(bids) < min(asks), "LIVE_QUOTES_CROSSED", f"{name} at t={now}")
    for quote in quotes.values():
        if quote["state"] == "rejected_self_cross":
            crossed = [o for o in quotes.values() if o["number"] < quote["number"] and o["side"] != quote["side"]
                       and live_at(o, quote["postedAt"])
                       and (quote["price"] >= o["price"] if quote["side"] == "bid" else quote["price"] <= o["price"])]
            refuse_unless(crossed, "SELF_CROSS_REFUSAL", quote["id"])
    checks += ["no_crossed_live_quotes", "self_cross_refusal_crossed_live_quote"]

    # Trades: outcome, quantities and expiries from the quotes live at that instant.
    trades = [event for event in events if event["kind"] == "trade"]
    outcomes = row["tradeOutcomes"]
    refuse_unless([o["eventSeq"] for o in outcomes] == [t["seq"] for t in trades], "TRADE_EVENTS", name)
    readback_trades = []
    for outcome, event in zip(outcomes, trades):
        where = f"{name} trade {event['seq']}"
        received, filled = quantity(outcome["received"], where, 1), quantity(outcome["filled"], where)
        unfilled = quantity(outcome["unfilled"], where)
        refuse_unless(received == event["quantity"], "TRADE_RECEIVED", where)
        refuse_unless(received == filled + unfilled, "TRADE_QUANTITY", where)
        refuse_unless(filled == filled_by_seq.get(event["seq"], 0), "TRADE_FILLED", where)
        side = "ask" if event["side"] == "buy" else "bid"
        direction = 1 if side == "bid" else -1
        live = [q for q in quotes.values() if q["side"] == side and live_during_trade(q, event["time"], config["latency"])]
        eligible = [q for q in live if direction * (q["price"] - event["price"]) > 0
                    or (variant == "touch" and q["price"] == event["price"])]
        before = {q["id"]: q["size"] - sum(f["quantity"] for f in fills if f["quote"] is q and f["seq"] < event["seq"])
                  for q in eligible}
        if unfilled == 0:
            expected = "filled"
        elif eligible:
            expected = "eligible_quantity_exhausted"
            refuse_unless(sum(before.values()) == filled, "TRADE_EXHAUSTION", where)
        elif not live:
            expected = "no_live_quote_on_side"
        elif variant == "through" and any(q["price"] == event["price"] for q in live):
            expected = "strict_through_at_touch"
        else:
            expected = "price_not_eligible"
        refuse_unless(outcome["outcome"] == expected, "TRADE_OUTCOME", f"{where} {outcome['outcome']} != {expected}")
        previous = max((e["time"] for e in events if e["seq"] < event["seq"]), default=None)
        expired = sorted((q for q in quotes.values() if q["state"] == "cancelled"
                          and (previous is None or q["endedAt"] > previous) and q["endedAt"] <= event["time"]
                          and not live_during_trade(q, event["time"], config["latency"])), key=lambda q: q["number"])
        refuse_unless(outcome["quotesExpiredBeforeTrade"] == [q["id"] for q in expired], "TRADE_EXPIRIES", where)
        readback_trades.append({"eventSeq": event["seq"], "received": received, "filled": filled, "unfilled": unfilled,
                                "outcome": expected, "liveQuotesOnSide": len(live), "eligibleQuotes": len(eligible)})
    checks += ["trade_received_filled_unfilled", "trade_outcome_causal", "trade_expiries"]

    # Ledger: signed cash and inventory flows, conservation residuals, P&L decomposition, fill rate and tails.
    flows = sum((-f["direction"] * f["price"] * f["quantity"] for f in fills), Fraction(0))
    final_cash = config["initialCash"] + flows
    final_inventory = config["initialInventory"] + sum(f["direction"] * f["quantity"] for f in fills)
    final_mid = [e["price"] for e in events if e["kind"] == "mid"][-1]
    first_mid = events[0]["price"]
    retained_cash = exact(observed["finalCash"], f"{name}.finalCash")
    refuse_unless(retained_cash == final_cash, "CASH_LEDGER", f"{name} {retained_cash} != {final_cash}")
    refuse_unless(observed["finalInventory"] == final_inventory, "INVENTORY_LEDGER", name)
    refuse_unless(exact(observed["finalMid"], f"{name}.finalMid") == final_mid, "FINAL_MID", name)
    cash_residual = retained_cash - config["initialCash"] - flows
    inventory_residual = observed["finalInventory"] - config["initialInventory"] - sum(f["direction"] * f["quantity"] for f in fills)
    refuse_unless(exact(observed["cashConservationResidual"], f"{name}.cashConservationResidual") == cash_residual,
                  "CASH_RESIDUAL", name)
    refuse_unless(observed["inventoryConservationResidual"] == inventory_residual, "INVENTORY_RESIDUAL", name)
    pnl = observed["pnl"]
    capture = sum((f["direction"] * (f["mid"] - f["price"]) * f["quantity"] for f in fills), Fraction(0))
    total = final_cash + final_inventory * final_mid - (config["initialCash"] + config["initialInventory"] * first_mid)
    retained_capture, retained_inventory_pnl, retained_total = (exact(pnl[key], f"{name}.pnl.{key}")
                                                               for key in ("spreadCapture", "inventory", "total"))
    refuse_unless(retained_capture == capture, "SPREAD_CAPTURE", f"{name} {retained_capture} != {capture}")
    refuse_unless(retained_total == total, "TOTAL_PNL", f"{name} {retained_total} != {total}")
    refuse_unless(retained_total == retained_capture + retained_inventory_pnl and retained_inventory_pnl == total - capture,
                  "PNL_DECOMPOSITION", name)
    posted = sum(q["size"] for q in quotes.values() if q["state"] in ACCEPTED)
    fill_rate = Fraction(sum(f["quantity"] for f in fills), posted) if posted else None
    retained_rate = observed["fillRate"]
    refuse_unless((retained_rate is None) == (fill_rate is None), "FILL_RATE", f"{name} denominator")
    if fill_rate is not None:
        refuse_unless(retained_rate["exact"] == ratio(fill_rate), "FILL_RATE", f"{name} {retained_rate['exact']}")
    cash, inventory, mid, peak, drawdown = config["initialCash"], config["initialInventory"], None, None, Fraction(0)
    max_abs = abs(inventory)
    for event in events:
        for f in (f for f in fills if f["seq"] == event["seq"]):
            cash -= f["direction"] * f["price"] * f["quantity"]
            inventory += f["direction"] * f["quantity"]
        mid = event["price"] if event["kind"] == "mid" else mid
        max_abs = max(max_abs, abs(inventory))
        mark = cash + inventory * mid
        peak = mark if peak is None else max(peak, mark)
        drawdown = max(drawdown, peak - mark)
    tail = observed["tail"]
    refuse_unless(tail["maxAbsInventory"] == max_abs, "TAIL_INVENTORY", name)
    refuse_unless(exact(tail["maxMarkToMidDrawdown"], f"{name}.tail") == drawdown, "TAIL_DRAWDOWN", name)
    checks += ["cash_ledger", "inventory_ledger", "conservation_residuals", "spread_capture", "total_pnl",
               "pnl_decomposition", "fill_rate", "tail_inventory_and_drawdown"]

    return {
        "caseId": case["id"], "variant": variant, "fillPolicy": variant, "cancelLatencySeconds": ratio(config["latency"]),
        "counts": {"events": len(events), "trades": len(trades), "quotes": len(quotes), "fills": len(fills),
                   "acceptedQuotes": sum(counts[s] for s in ACCEPTED), "refusedQuotes": sum(counts[s] for s in REFUSED)},
        "recomputed": {
            "finalCash": ratio(final_cash), "finalInventory": final_inventory, "finalMid": ratio(final_mid),
            "cashConservationResidual": ratio(cash_residual), "inventoryConservationResidual": inventory_residual,
            "spreadCapture": ratio(capture), "inventoryPnl": ratio(total - capture), "total": ratio(total),
            "fillRate": None if fill_rate is None else ratio(fill_rate),
            "fillRateTerms": {"filledQuantity": sum(f["quantity"] for f in fills), "acceptedQuoteSize": posted},
            "maxAbsInventory": max_abs, "maxMarkToMidDrawdown": ratio(drawdown),
            "filledQuantityByQuote": {k: v for k, v in filled_by_quote.items() if v},
            "trades": readback_trades},
        "retained": {
            "finalCash": observed["finalCash"]["exact"], "finalInventory": observed["finalInventory"],
            "finalMid": observed["finalMid"]["exact"], "cashConservationResidual": observed["cashConservationResidual"]["exact"],
            "inventoryConservationResidual": observed["inventoryConservationResidual"],
            "spreadCapture": pnl["spreadCapture"]["exact"], "inventoryPnl": pnl["inventory"]["exact"], "total": pnl["total"]["exact"],
            "fillRate": None if retained_rate is None else retained_rate["exact"],
            "maxAbsInventory": tail["maxAbsInventory"], "maxMarkToMidDrawdown": tail["maxMarkToMidDrawdown"]["exact"]},
        "carriedAsRecorded": {"adverseSelectionCost": pnl["adverseSelectionCost"]["exact"],
                              "markoutsUnavailable": pnl["markoutsUnavailable"],
                              "note": "archived diagnostic; not recomputed by this readback"},
        "checks": checks,
    }


def read_pair(case, rows):
    """Paired variants must share the tape and configuration and differ only by fill policy."""
    def shared(row):
        observed = row["observed"]
        return (exact(observed["cancelLatencySeconds"], f"{case['id']} latency"), exact(observed["finalMid"], f"{case['id']} mid"),
                [(trade["eventSeq"], trade["received"]) for trade in row["tradeOutcomes"]])

    identities = [shared(row) for row in rows.values()]
    refuse_unless(all(identity == identities[0] for identity in identities), "PAIRED_TAPE_IDENTITY", case["id"])
    refuse_unless([row["observed"]["fillPolicy"] for row in rows.values()] == list(rows), "PAIRED_TAPE_IDENTITY",
                  f"{case['id']} fill policies")


def readback(protocol, result):
    refuse_unless(result.get("protocolSha256") == PROTOCOL_SHA256, "RESULT_IDENTITY", "protocol digest in result")
    refuse_unless((result.get("studyId"), result.get("attemptId")) == (protocol["studyId"], protocol["attemptId"]),
                  "RESULT_IDENTITY", "study or attempt")
    refuse_unless(result.get("empiricalStatus") == "not_run", "RESULT_IDENTITY", "empirical status")
    variants = list(protocol["fillAssumptions"])
    refuse_unless(list(result["runs"]) == [case["id"] for case in protocol["cases"]], "RESULT_IDENTITY", "case set")
    runs = []
    for case in protocol["cases"]:
        rows = result["runs"][case["id"]]
        refuse_unless(list(rows) == variants, "RESULT_IDENTITY", f"{case['id']} variants")
        read_pair(case, rows)
        runs += [read_run(protocol, case, variant, rows[variant]) for variant in variants]
    return {
        "schema": "gefi.gfm65.ledger-readback.v1",
        "issue": 177,
        "model": "GF-M65",
        "status": "passed",
        "scope": "read-only exact ledger reconciliation of the retained #817 paired paper-quoting report",
        "sources": {"protocol": {"path": "platform/evaluation/protocols/gfm65-paper-quoting-v1.json", "sha256": PROTOCOL_SHA256},
                    "result": {"path": "platform/evaluation/results/gfm65-paper-quoting-v1.json", "sha256": RESULT_SHA256},
                    "studyId": result["studyId"], "attemptId": result["attemptId"],
                    "registrationCommit": result["registrationCommit"], "retainedStatus": result["status"]},
        "arithmetic": "exact rationals from retained numerator/denominator strings; float value fields unread",
        "producerCalls": 0, "auditCalls": 0, "studyRunnerCalls": 0,
        "dataClass": "synthetic", "protocolDataClass": protocol["dataClass"],
        "empiricalStatus": "not_run",
        "unmeasured": result["unmeasured"],
        "totals": {"runs": len(runs), "cases": len(protocol["cases"]), "fills": sum(r["counts"]["fills"] for r in runs),
                   "trades": sum(r["counts"]["trades"] for r in runs), "quotes": sum(r["counts"]["quotes"] for r in runs),
                   "checksPassed": sum(len(r["checks"]) for r in runs) + len(protocol["cases"]), "mismatches": 0},
        "runs": runs,
        "limitations": [
            "synthetic hand-constructed tapes; arithmetic reconciliation only",
            "no fill-model, queue, venue-latency, market-impact or profitability claim",
            "adverse-selection cost and unavailable markouts are carried as recorded, not recomputed",
            "quote prices are read as retained; the Avellaneda-Stoikov price formula is not re-derived here",
        ],
    }


def render(report):
    return json.dumps(report, indent=2, sort_keys=True, allow_nan=False) + "\n"


def main(argv):
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--write", action="store_true", help="write the readback to its committed path")
    args = parser.parse_args(argv)
    try:
        text = render(readback(*load_sources()))
    except ReadbackRefusal as refusal:
        print(f"refused {refusal.reason}: {refusal.detail}", file=sys.stderr)
        return 2
    if args.write:
        OUTPUT.parent.mkdir(parents=True, exist_ok=True)
        OUTPUT.write_text(text)
    elif not OUTPUT.exists() or OUTPUT.read_text() != text:
        print(f"readback differs from {OUTPUT.relative_to(HERE.parent)}", file=sys.stderr)
        return 1
    totals = json.loads(text)["totals"]
    print(f"GF-M65 ledger readback passed: {totals['runs']} runs, {totals['fills']} fills, {totals['trades']} trades, "
          f"{totals['quotes']} quotes, {totals['checksPassed']} checks, {totals['mismatches']} mismatches")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
