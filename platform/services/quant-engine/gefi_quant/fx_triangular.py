"""Executable-side FX triangular cycle arithmetic (GF-M62).

Deterministic arithmetic over supplied quotes; not a predictive model. Each
conversion uses only a directly quoted pair: selling the base currency at
the bid or buying the base currency at the ask. No inverse quote is
synthesised from a missing pair. Results are simulated and imply no routing,
execution or simultaneous fill.
"""
from copy import deepcopy
from fractions import Fraction
from itertools import permutations
import re

from .reference_common import NumericalError, blocked, decimal, fields, identity, integer, metadata, ratio

VERSION = "fx-triangular-cycle-1.0.0"
BPS = Fraction(10_000)
LIMITATIONS = [
    "simulated conversion only; no routing, order placement or execution",
    "quote sizes are displayed top-of-book quantities; queue position and market impact are not modelled",
    "staleness uses caller-declared timestamps and latency; clock synchronisation across venues is not verified",
    "a positive cycle at quoted prices is not evidence that all legs were simultaneously executable",
]


def _currency(value, field):
    if not isinstance(value, str) or not re.fullmatch("[A-Z]{3}", value):
        raise NumericalError("INVALID_CURRENCY", field)
    return value


def _number(value):
    return {"exact": ratio(value), "value": float(value)}


def _quotes(rows):
    if not isinstance(rows, list) or not 3 <= len(rows) <= 64:
        raise NumericalError("QUOTE_LIMIT", "quotes")
    pairs, ids = {}, set()
    for q in rows:
        fields(q, "id base quote bid ask bidSize askSize timestampMs feeBps sourceId", "quotes")
        identity(q["id"], "quotes.id"); identity(q["sourceId"], "quotes.sourceId")
        if q["id"] in ids:
            raise NumericalError("DUPLICATE_ID", "quotes.id")
        ids.add(q["id"])
        base, quote = _currency(q["base"], "quotes.base"), _currency(q["quote"], "quotes.quote")
        if base == quote:
            raise NumericalError("SAME_CURRENCY_PAIR", "quotes")
        bid, ask = decimal(q["bid"], "quotes.bid"), decimal(q["ask"], "quotes.ask")
        bid_size, ask_size = decimal(q["bidSize"], "quotes.bidSize"), decimal(q["askSize"], "quotes.askSize")
        fee = decimal(q["feeBps"], "quotes.feeBps")
        if not (bid > 0 and ask > 0 and bid_size >= 0 and ask_size >= 0 and 0 <= fee < BPS):
            raise NumericalError("QUOTE_DOMAIN", "quotes")
        if bid > ask:
            raise NumericalError("CROSSED_QUOTE", "quotes.bid/ask")
        key = frozenset((base, quote))
        if key in pairs:
            # One executable book per pair; competing venues need separate scans.
            raise NumericalError("AMBIGUOUS_PAIR_QUOTE", "quotes")
        pairs[key] = {"input": q, "base": base, "quote": quote, "bid": bid, "ask": ask, "bidSize": bid_size, "askSize": ask_size,
                      "fee": fee / BPS, "timestamp": integer(q["timestampMs"], 0, 2**53, "quotes.timestampMs")}
    return pairs


def leg(pairs, source, target):
    """Rate (target units per source unit, before fees) and size constraint."""
    q = pairs.get(frozenset((source, target)))
    if q is None:
        raise NumericalError("UNSUPPORTED_CONVERSION", f"{source}->{target}")
    if q["base"] == source:
        # Sell base at bid; size is denominated in the base (input) currency.
        return {"quote": q, "side": "sell_base_at_bid", "rate": q["bid"] * (1 - q["fee"]), "price": q["bid"],
                "limit": ("input", q["bidSize"])}
    # Buy base at ask; size is denominated in base (output) currency.
    return {"quote": q, "side": "buy_base_at_ask", "rate": (1 - q["fee"]) / q["ask"], "price": q["ask"], "limit": ("output", q["askSize"])}


def run_cycle(legs, start, fills=(1, 1, 1)):
    amount, rows, residual = start, [], {}
    for item, fill in zip(legs, fills):
        used = amount * fill
        out = used * item["rate"]
        if used != amount:
            residual[item["from"]] = residual.get(item["from"], 0) + amount - used
        rows.append({"from": item["from"], "to": item["to"], "quoteId": item["quote"]["input"]["id"], "side": item["side"],
                     "inputAmount": _number(used), "outputAmount": _number(out)})
        amount = out
    return amount, rows, residual


def fx_triangular(c):
    if not isinstance(c, dict):
        raise NumericalError("INPUT_FIELDS", "fx_triangular")
    meta = metadata(c, "GF-M62", VERSION)
    if c.get("requestedAssurance") == "proof_required":
        return blocked(meta)
    fields(c, "startCurrency startAmount asOfTimestampMs latencyMs maxQuoteAgeMs minNetBps quotes latencyScenariosMs partialFillScenarios requestedAssurance", "fx_triangular")
    start_currency = _currency(c["startCurrency"], "startCurrency")
    start = decimal(c["startAmount"], "startAmount")
    if not start > 0:
        raise NumericalError("ZERO_DOMAIN", "startAmount")
    now = integer(c["asOfTimestampMs"], 0, 2**53, "asOfTimestampMs")
    latency = integer(c["latencyMs"], 0, 60_000, "latencyMs")
    max_age = integer(c["maxQuoteAgeMs"], 0, 3_600_000, "maxQuoteAgeMs")
    threshold = decimal(c["minNetBps"], "minNetBps")
    pairs = _quotes(c["quotes"])
    if any(q["timestamp"] > now for q in pairs.values()):
        raise NumericalError("QUOTE_AFTER_AS_OF", "quotes.timestampMs")
    if not isinstance(c["latencyScenariosMs"], list) or len(c["latencyScenariosMs"]) > 16:
        raise NumericalError("SCENARIO_LIMIT", "latencyScenariosMs")
    latencies = [integer(v, 0, 60_000, "latencyScenariosMs") for v in c["latencyScenariosMs"]]
    if not isinstance(c["partialFillScenarios"], list) or len(c["partialFillScenarios"]) > 16:
        raise NumericalError("SCENARIO_LIMIT", "partialFillScenarios")
    partials = []
    for p in c["partialFillScenarios"]:
        fields(p, "id legFillFractions", "partialFillScenarios")
        identity(p["id"], "partialFillScenarios.id")
        if not isinstance(p["legFillFractions"], list) or len(p["legFillFractions"]) != 3:
            raise NumericalError("FILL_FRACTIONS", "legFillFractions")
        values = [decimal(v, "legFillFractions") for v in p["legFillFractions"]]
        if any(not 0 <= v <= 1 for v in values):
            raise NumericalError("FILL_FRACTIONS", "legFillFractions")
        partials.append((p["id"], values))

    currencies = sorted({q[k] for q in pairs.values() for k in ("base", "quote")})
    if start_currency not in currencies:
        raise NumericalError("START_CURRENCY_NOT_QUOTED", "startCurrency")
    cycles, stale_rejections = [], 0
    for a, b in permutations([x for x in currencies if x != start_currency], 2):
        path = [start_currency, a, b, start_currency]
        if any(frozenset((path[i], path[i + 1])) not in pairs for i in range(3)):
            continue
        legs = []
        for i in range(3):
            item = leg(pairs, path[i], path[i + 1]); item.update({"from": path[i], "to": path[i + 1]})
            legs.append(item)
        ages = [now + latency - item["quote"]["timestamp"] for item in legs]
        stale = [item["quote"]["input"]["id"] for item, age in zip(legs, ages) if age > max_age]
        gross = 1
        for item in legs:
            gross *= item["rate"]
        net_bps = (gross - 1) * BPS
        # Largest start amount for which every displayed size is respected.
        limit, scale = None, Fraction(1)
        for item in legs:
            kind, size = item["limit"]
            # Ask-side size limits the base bought before the fee is deducted.
            bound = size / scale if kind == "input" else size * item["price"] / scale
            limit = bound if limit is None else min(limit, bound)
            scale *= item["rate"]
        executable = min(start, limit)
        final, rows, _ = run_cycle(legs, executable)
        status = "rejected_stale_quote" if stale else "opportunity" if net_bps > threshold and executable > 0 else "no_opportunity"
        stale_rejections += bool(stale)
        sensitivity = []
        for extra in latencies:
            late = [item["quote"]["input"]["id"] for item in legs if now + extra - item["quote"]["timestamp"] > max_age]
            sensitivity.append({"latencyMs": extra, "staleQuoteIds": late, "eligible": not late})
        partial_rows = []
        for key, fills in partials:
            value, legs_out, residual = run_cycle(legs, executable, fills)
            partial_rows.append({"id": key, "finalStartCurrencyAmount": _number(value),
                                 "residualInventory": {k: _number(v) for k, v in sorted(residual.items())},
                                 "startCurrencyPnLExcludingResidual": _number(value - executable),
                                 "residualValuation": "not_marked_requires_separate_quote"})
        cycles.append({"path": path, "status": status, "legs": rows, "quoteAgesMs": ages, "staleQuoteIds": stale,
                       "grossFactorAfterFees": _number(gross), "netBps": _number(net_bps),
                       "limitingStartNotional": _number(limit), "executedStartNotional": _number(executable),
                       "finalAmount": _number(final), "netPnLStartCurrency": _number(final - executable),
                       "maxQuoteAgeMs": max(ages), "latencySensitivity": sensitivity, "partialFills": partial_rows})
    if not cycles:
        raise NumericalError("NO_SUPPORTED_CYCLE", "quotes")
    return {**meta, "artifactType": "fx_triangular_cycle_scan", "artifactVersion": 1, "executionStatus": "simulated_only",
            "startCurrency": start_currency, "amountUnit": "units_of_currency_named_in_path_unrounded", "netBpsUnit": "basis_points_of_executed_start_notional",
            "computationStatus": "computed_provisional", "cycles": cycles,
            "opportunityCount": sum(r["status"] == "opportunity" for r in cycles), "staleRejectionCount": stale_rejections,
            "permittedUse": "research_simulation_only", "limitations": LIMITATIONS, "input": deepcopy(c)}
