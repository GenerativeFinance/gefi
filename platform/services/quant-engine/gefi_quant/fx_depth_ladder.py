"""Depth-ladder execution of FX triangular cycles (GF-M62, second slice).

Each pair has a supplied multi-level book. A leg walks the book: selling base
consumes bids from best to worst, and buying base consumes asks from best to
worst. The fee is deducted from the output, as in `fx_triangular`. Every leg is
a concave, increasing, piecewise-linear map from input to output, so the cycle
output F(x) and the profit F(x) - x are concave and piecewise linear in the
start notional x. The profit-maximising notional is therefore found exactly:
evaluate F at every level boundary, mapped back to start-currency units
through the exact inverse of the earlier legs, and at the depth capacity.

All arithmetic is exact rational. Results are simulated only; no order is
routed, and a displayed ladder is not a guarantee of liquidity.
"""
from copy import deepcopy
from fractions import Fraction
from itertools import permutations

from .fx_triangular import BPS, _currency, _number
from .reference_common import NumericalError, blocked, decimal, fields, identity, integer, metadata

VERSION = "fx-triangular-depth-1.0.0"
LIMITATIONS = [
    "displayed depth only; hidden liquidity, queue position, last look and book replenishment are not modelled",
    "legs are evaluated against books frozen at their timestamps; simultaneous execution is assumed, not achieved",
    "the profit-maximising notional is exact for the supplied ladders and is not a recommended order size",
]


def _levels(rows, field, descending):
    if not isinstance(rows, list) or not 1 <= len(rows) <= 50:
        raise NumericalError("LEVEL_LIMIT", field)
    out = []
    for r in rows:
        fields(r, "price size", field)
        price, size = decimal(r["price"], field + ".price"), decimal(r["size"], field + ".size")
        if price <= 0 or size <= 0:
            raise NumericalError("LEVEL_DOMAIN", field)
        out.append((price, size))
    prices = [p for p, _ in out]
    if prices != sorted(prices, reverse=descending) or len(set(prices)) != len(prices):
        raise NumericalError("LEVEL_ORDER", field)
    return out


def _books(rows):
    if not isinstance(rows, list) or not 3 <= len(rows) <= 64:
        raise NumericalError("BOOK_LIMIT", "books")
    books, ids = {}, set()
    for b in rows:
        fields(b, "id base quote bids asks feeBps timestampMs sourceId", "books")
        identity(b["id"], "books.id"); identity(b["sourceId"], "books.sourceId")
        if b["id"] in ids:
            raise NumericalError("DUPLICATE_ID", "books.id")
        ids.add(b["id"])
        base, quote = _currency(b["base"], "books.base"), _currency(b["quote"], "books.quote")
        if base == quote:
            raise NumericalError("SAME_CURRENCY_PAIR", "books")
        bids, asks = _levels(b["bids"], "books.bids", True), _levels(b["asks"], "books.asks", False)
        if bids[0][0] > asks[0][0]:
            raise NumericalError("CROSSED_QUOTE", "books")
        fee = decimal(b["feeBps"], "books.feeBps")
        if not 0 <= fee < BPS:
            raise NumericalError("QUOTE_DOMAIN", "books.feeBps")
        key = frozenset((base, quote))
        if key in books:
            raise NumericalError("AMBIGUOUS_PAIR_QUOTE", "books")
        books[key] = {"id": b["id"], "base": base, "quote": quote, "bids": bids, "asks": asks, "fee": fee / BPS,
                      "timestamp": integer(b["timestampMs"], 0, 2**53, "books.timestampMs")}
    return books


def segments(book, source):
    """(price, input capacity, output per unit input) per level, best first."""
    keep = 1 - book["fee"]
    if source == book["base"]:
        return "sell_base_into_bids", [(p, s, p * keep) for p, s in book["bids"]]
    return "buy_base_from_asks", [(p, s * p, keep / p) for p, s in book["asks"]]


def forward(segs, amount):
    """Output and per-level fills for `amount` of input; None when depth is insufficient."""
    out, left, fills = Fraction(0), amount, []
    for price, cap, rate in segs:
        if left == 0:
            break
        take = min(left, cap)
        out += take * rate; left -= take
        fills.append({"price": price, "input": take, "output": take * rate})
    return (None, fills) if left > 0 else (out, fills)


def inverse(segs, target):
    """Smallest input producing `target` output; None beyond capacity."""
    need, used = target, Fraction(0)
    for _, cap, rate in segs:
        if need <= cap * rate:
            return used + need / rate
        need -= cap * rate; used += cap
    return None


def _cycle_out(legs, x):
    value = x
    for _, segs in legs:
        value, _ = forward(segs, value)
        if value is None:
            return None
    return value


def fx_depth_ladder(c):
    if not isinstance(c, dict):
        raise NumericalError("INPUT_FIELDS", "fx_depth_ladder")
    meta = metadata(c, "GF-M62", VERSION)
    if c.get("requestedAssurance") == "proof_required":
        return blocked(meta)
    fields(c, "startCurrency notionals asOfTimestampMs latencyMs maxQuoteAgeMs books requestedAssurance", "fx_depth_ladder")
    start_ccy = _currency(c["startCurrency"], "startCurrency")
    now = integer(c["asOfTimestampMs"], 0, 2**53, "asOfTimestampMs")
    latency = integer(c["latencyMs"], 0, 60_000, "latencyMs")
    max_age = integer(c["maxQuoteAgeMs"], 0, 3_600_000, "maxQuoteAgeMs")
    if not isinstance(c["notionals"], list) or not 1 <= len(c["notionals"]) <= 32:
        raise NumericalError("NOTIONAL_LIMIT", "notionals")
    notionals = [decimal(v, "notionals") for v in c["notionals"]]
    if any(v <= 0 for v in notionals):
        raise NumericalError("ZERO_DOMAIN", "notionals")
    books = _books(c["books"])
    if any(b["timestamp"] > now for b in books.values()):
        raise NumericalError("QUOTE_AFTER_AS_OF", "books.timestampMs")
    currencies = sorted({b[k] for b in books.values() for k in ("base", "quote")})
    if start_ccy not in currencies:
        raise NumericalError("START_CURRENCY_NOT_QUOTED", "startCurrency")
    cycles = []
    for a, b in permutations([x for x in currencies if x != start_ccy], 2):
        path = [start_ccy, a, b, start_ccy]
        keys = [frozenset((path[i], path[i + 1])) for i in range(3)]
        if any(k not in books for k in keys):
            continue
        legs = [segments(books[k], path[i]) for i, k in enumerate(keys)]
        stale = [books[k]["id"] for k in keys if now + latency - books[k]["timestamp"] > max_age]
        # Depth capacity in start-currency units: invert later legs' capacities.
        caps = []
        for i, (_, segs) in enumerate(legs):
            bound = sum(cap for _, cap, _ in segs)
            for _, earlier in reversed(legs[:i]):
                bound = inverse(earlier, bound) if bound is not None else None
                if bound is None:
                    break
            if bound is not None:
                caps.append(bound)
        capacity = min(caps)
        candidates = {capacity}
        for i, (_, segs) in enumerate(legs):
            edge = Fraction(0)
            for _, cap, _ in segs:
                edge += cap
                x = edge
                for _, earlier in reversed(legs[:i]):
                    x = inverse(earlier, x) if x is not None else None
                if x is not None and 0 < x <= capacity:
                    candidates.add(x)
        evaluated = sorted((x, _cycle_out(legs, x) - x) for x in candidates)
        best_x, best_profit = max(evaluated, key=lambda t: (t[1], -t[0]))
        top_factor = 1
        for _, segs in legs:
            top_factor *= segs[0][2]
        marginal_bps = (top_factor - 1) * BPS
        optimum = {"startNotional": _number(best_x), "profitStartCurrency": _number(best_profit),
                   "netBps": _number(best_profit / best_x * BPS)} if best_profit > 0 else None
        rows = []
        for x in notionals:
            value, leg_rows = x, []
            for i, (side, segs) in enumerate(legs):
                if value is None:
                    break
                out, fills = forward(segs, value)
                if out is None:
                    leg_rows.append({"from": path[i], "to": path[i + 1], "bookId": books[keys[i]]["id"], "side": side,
                                     "status": "insufficient_depth"}); value = None; break
                base_qty = sum(f["input"] for f in fills) if side == "sell_base_into_bids" else sum(f["input"] / f["price"] for f in fills)
                vwap = (sum(f["input"] * f["price"] for f in fills) / base_qty) if side == "sell_base_into_bids" else sum(f["input"] for f in fills) / base_qty
                top = segs[0][0]
                slip = (top - vwap) / top * BPS if side == "sell_base_into_bids" else (vwap - top) / top * BPS
                leg_rows.append({"from": path[i], "to": path[i + 1], "bookId": books[keys[i]]["id"], "side": side, "status": "filled",
                                 "inputAmount": _number(value), "outputAmount": _number(out), "baseQuantity": _number(base_qty),
                                 "levelsConsumed": len(fills), "vwap": _number(vwap), "topOfBook": _number(top),
                                 "adverseSlippageBps": _number(slip)})
                value = out
            if value is None:
                rows.append({"startNotional": _number(x), "status": "insufficient_depth", "legs": leg_rows}); continue
            rows.append({"startNotional": _number(x), "status": "filled", "legs": leg_rows, "finalAmount": _number(value),
                         "netPnLStartCurrency": _number(value - x), "netBps": _number((value - x) / x * BPS)})
        cycles.append({"path": path, "bookIds": [books[k]["id"] for k in keys], "staleBookIds": stale,
                       "status": "rejected_stale_quote" if stale else "opportunity" if optimum else "no_opportunity",
                       "topOfBookMarginalNetBps": _number(marginal_bps), "depthCapacityStartNotional": _number(capacity),
                       "profitMaximisingExecution": optimum, "breakpointsEvaluated": len(evaluated), "notionals": rows})
    if not cycles:
        raise NumericalError("NO_SUPPORTED_CYCLE", "books")
    return {**meta, "artifactType": "fx_triangular_depth_scan", "artifactVersion": 1, "executionStatus": "simulated_only",
            "startCurrency": start_ccy, "amountUnit": "units_of_currency_named_in_path_unrounded",
            "netBpsUnit": "basis_points_of_start_notional", "optimisation": "exact_over_piecewise_linear_ladder_breakpoints",
            "computationStatus": "computed_provisional", "cycles": cycles,
            "opportunityCount": sum(r["status"] == "opportunity" for r in cycles),
            "permittedUse": "research_simulation_only", "limitations": LIMITATIONS, "input": deepcopy(c)}
