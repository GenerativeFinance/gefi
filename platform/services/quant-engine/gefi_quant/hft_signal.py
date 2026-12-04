"""Deterministic L2 book replay, causal imbalance features and Hawkes intensity (GF-M66).

Research at event resolution over supplied messages. Replay is deterministic
under a declared gap/duplicate/out-of-order policy; features at a sample time
use only messages with timestamp <= sample time - observation delay. Labels
(future mid changes) are computed separately and never enter features. The
Hawkes component evaluates a supplied univariate exponential-kernel model;
it does not fit parameters. Nothing here measures routing latency or
exchange queue priority.
"""
from copy import deepcopy
from fractions import Fraction
import math

from .reference_common import NumericalError, blocked, decimal, fields, identity, integer, metadata, ratio

VERSION = "l2-replay-imbalance-hawkes-1.0.0"
LIMITATIONS = [
    "price-level (L2) book only; no order-level queue position or fill model",
    "timestamps are caller-declared venue/capture times; clock synchronisation is not verified",
    "Hawkes parameters are supplied, not estimated; log-likelihood is for model comparison only",
    "predictive loss uses a pre-declared linear coefficient; it is not a trading-strategy result",
]


def _num(value):
    value = Fraction(value)
    return {"exact": ratio(value), "value": float(value)}


def replay(messages, until=None):
    """Apply messages in arrival order; returns book, reliability and diagnostics.

    Policy: duplicates (already applied seq) are dropped; out-of-order messages
    (seq below the next expected) are dropped and mark the book unreliable;
    gaps mark it unreliable. A snapshot resets the book and restores reliability.
    """
    book = {"bid": {}, "ask": {}}
    expected, applied, reliable = None, set(), False
    d = {"applied": 0, "duplicates": 0, "outOfOrder": 0, "gaps": 0, "missingMessages": 0, "snapshots": 0}
    for m in messages:
        if until is not None and m["timestampNs"] > until:
            continue
        seq = m["seq"]
        if seq in applied:
            d["duplicates"] += 1; continue
        if m["type"] == "snapshot":
            book = {"bid": dict(m["bids"]), "ask": dict(m["asks"])}
            applied.add(seq); expected, reliable = seq + 1, True
            d["snapshots"] += 1; d["applied"] += 1
            continue
        if expected is not None and seq < expected:
            d["outOfOrder"] += 1; reliable = False; continue
        if expected is not None and seq > expected:
            d["gaps"] += 1; d["missingMessages"] += seq - expected; reliable = False
        if m["type"] == "level":
            side = book[m["side"]]
            if m["size"] == 0:
                side.pop(m["price"], None)
            else:
                side[m["price"]] = m["size"]
        applied.add(seq); expected = seq + 1; d["applied"] += 1
    crossed = bool(book["bid"] and book["ask"] and max(book["bid"]) >= min(book["ask"]))
    return book, reliable, crossed, d


def features(book, depth):
    bids = sorted(book["bid"].items(), reverse=True)[:depth]
    asks = sorted(book["ask"].items())[:depth]
    if not bids or not asks:
        return None
    bid_size, ask_size = sum(s for _, s in bids), sum(s for _, s in asks)
    best_bid, best_ask = bids[0][0], asks[0][0]
    mid = (best_bid + best_ask) / 2
    top_b, top_a = bids[0][1], asks[0][1]
    micro = (best_bid * top_a + best_ask * top_b) / (top_a + top_b)
    return {"bestBid": best_bid, "bestAsk": best_ask, "mid": mid, "spread": best_ask - best_bid,
            "imbalance": Fraction(bid_size - ask_size, bid_size + ask_size), "microprice": micro}


def hawkes(times, end, mu, alpha, beta):
    """Exact log-likelihood of a univariate exponential Hawkes process on [0, end]."""
    log_sum, a, prev = 0.0, 0.0, None
    for t in times:
        if prev is not None:
            a = math.exp(-beta * (t - prev)) * (1 + a)
        log_sum += math.log(mu + alpha * a)
        prev = t
    compensator = mu * end + alpha / beta * sum(1 - math.exp(-beta * (end - t)) for t in times)
    return log_sum - compensator


def intensity(times, t, mu, alpha, beta):
    return mu + alpha * sum(math.exp(-beta * (t - s)) for s in times if s < t)


# Each sample replays from the start: work is bounded by
# messages(<=20000) * samples(<=1000) * delays(<=16) level updates.
def _messages(rows):
    if not isinstance(rows, list) or not 1 <= len(rows) <= 20_000:
        raise NumericalError("MESSAGE_LIMIT", "messages")
    out = []
    for m in rows:
        kind = m.get("type") if isinstance(m, dict) else None
        if kind == "level":
            fields(m, "seq timestampNs type side price size", "messages")
            if m["side"] not in ("bid", "ask"):
                raise NumericalError("BOOK_SIDE", "messages.side")
            row = {**m, "price": decimal(m["price"], "messages.price"), "size": integer(m["size"], 0, 10**12, "messages.size")}
            if row["price"] <= 0:
                raise NumericalError("PRICE_DOMAIN", "messages.price")
        elif kind == "snapshot":
            fields(m, "seq timestampNs type bids asks", "messages")
            levels = {}
            for key in ("bids", "asks"):
                if not isinstance(m[key], list):
                    raise NumericalError("SNAPSHOT_LEVELS", "messages." + key)
                parsed = {}
                for level in m[key]:
                    fields(level, "price size", "messages.snapshot")
                    price, size = decimal(level["price"], "snapshot.price"), integer(level["size"], 1, 10**12, "snapshot.size")
                    if price <= 0 or price in parsed:
                        raise NumericalError("SNAPSHOT_LEVELS", "messages." + key)
                    parsed[price] = size
                levels[key] = parsed
            row = {**m, "bids": levels["bids"], "asks": levels["asks"]}
        elif kind == "trade":
            fields(m, "seq timestampNs type", "messages")
            row = dict(m)
        else:
            raise NumericalError("MESSAGE_TYPE", "messages.type")
        row["seq"] = integer(m["seq"], 0, 2**62, "messages.seq")
        row["timestampNs"] = integer(m["timestampNs"], 0, 2**62, "messages.timestampNs")
        out.append(row)
    return out


def hft_signal(c):
    if not isinstance(c, dict):
        raise NumericalError("INPUT_FIELDS", "hft_signal")
    meta = metadata(c, "GF-M66", VERSION)
    if c.get("requestedAssurance") == "proof_required":
        return blocked(meta)
    fields(c, "venueId instrumentId clockSource depthLevels observationDelaysNs labelHorizonNs sampleTimesNs forecastCoefficient messages hawkes requestedAssurance", "hft_signal")
    identity(c["venueId"], "venueId"); identity(c["instrumentId"], "instrumentId"); identity(c["clockSource"], "clockSource")
    depth = integer(c["depthLevels"], 1, 50, "depthLevels")
    if not isinstance(c["observationDelaysNs"], list) or not 1 <= len(c["observationDelaysNs"]) <= 16:
        raise NumericalError("DELAY_LIMIT", "observationDelaysNs")
    delays = [integer(v, 0, 10**12, "observationDelaysNs") for v in c["observationDelaysNs"]]
    horizon = integer(c["labelHorizonNs"], 1, 10**12, "labelHorizonNs")
    if not isinstance(c["sampleTimesNs"], list) or not 1 <= len(c["sampleTimesNs"]) <= 1_000:
        raise NumericalError("SAMPLE_LIMIT", "sampleTimesNs")
    samples = [integer(v, 0, 2**62, "sampleTimesNs") for v in c["sampleTimesNs"]]
    if samples != sorted(set(samples)):
        raise NumericalError("SAMPLE_ORDER", "sampleTimesNs")
    beta_forecast = decimal(c["forecastCoefficient"], "forecastCoefficient")
    messages = _messages(c["messages"])
    book, reliable, crossed, diagnostics = replay(messages)
    trades = sorted(m["timestampNs"] for m in messages if m["type"] == "trade")

    by_delay = []
    for delay in delays:
        rows, sq_model, sq_zero, used = [], Fraction(0), Fraction(0), 0
        for t in samples:
            cutoff = t - delay
            if cutoff < 0:
                rows.append({"sampleTimeNs": t, "status": "no_observation_before_delay"}); continue
            b, ok, x, _ = replay(messages, cutoff)
            f = features(b, depth)
            status = "unreliable_book_awaiting_snapshot" if not ok else "crossed_book_suppressed" if x else "one_sided_book" if f is None else "emitted"
            row = {"sampleTimeNs": t, "observationCutoffNs": cutoff, "status": status}
            if status == "emitted":
                row.update({k: _num(v) for k, v in f.items()})
                lb, lok, lx, _ = replay(messages, t + horizon)
                lf = features(lb, depth)
                if lok and not lx and lf is not None:
                    # Label is the mid change from the observation book to t + horizon.
                    change = lf["mid"] - f["mid"]
                    forecast = beta_forecast * f["imbalance"]
                    row["label"] = {"horizonNs": horizon, "midChange": _num(change), "forecast": _num(forecast)}
                    sq_model += (change - forecast) ** 2; sq_zero += change ** 2; used += 1
                else:
                    row["label"] = None
            rows.append(row)
        by_delay.append({"observationDelayNs": delay, "samples": rows, "labelledCount": used,
                         "meanSquaredError": _num(sq_model / used) if used else None,
                         "zeroForecastMeanSquaredError": _num(sq_zero / used) if used else None,
                         "emittedCount": sum(r["status"] == "emitted" for r in rows)})
    h = c["hawkes"]
    hawkes_out = None
    if h is not None:
        fields(h, "mu alpha beta windowStartNs windowEndNs timeUnitNs", "hawkes")
        mu, alpha, beta = (float(decimal(h[k], "hawkes." + k)) for k in ("mu", "alpha", "beta"))
        start, end = integer(h["windowStartNs"], 0, 2**62, "hawkes.windowStartNs"), integer(h["windowEndNs"], 0, 2**62, "hawkes.windowEndNs")
        unit = integer(h["timeUnitNs"], 1, 10**12, "hawkes.timeUnitNs")
        if not (mu > 0 and alpha >= 0 and beta > 0 and start < end):
            raise NumericalError("HAWKES_DOMAIN", "hawkes")
        window = [(t - start) / unit for t in trades if start <= t <= end]
        length = (end - start) / unit
        poisson_rate = len(window) / length
        hawkes_out = {"timeUnitNs": unit, "eventCount": len(window), "branchingRatio": alpha / beta, "stationary": alpha / beta < 1,
                      "logLikelihood": hawkes(window, length, mu, alpha, beta),
                      "poissonMleRate": poisson_rate,
                      "poissonLogLikelihood": (len(window) * math.log(poisson_rate) - poisson_rate * length) if window else -0.0,
                      "intensityAtSamples": [{"sampleTimeNs": t, "intensity": intensity(window, (t - start) / unit, mu, alpha, beta)}
                                             for t in samples if start <= t <= end],
                      "parameterSource": "supplied_not_estimated"}
    return {**meta, "artifactType": "hft_signal_research", "artifactVersion": 1, "venueId": c["venueId"], "clockSource": c["clockSource"],
            "timeUnit": "nanoseconds_caller_clock", "imbalanceUnit": "dimensionless_in_[-1,1]", "priceUnit": "currency_per_unit",
            "replayPolicy": "drop_duplicates_drop_out_of_order_gaps_unreliable_until_snapshot",
            "causality": "features_use_messages_with_timestamp_le_sample_minus_delay_labels_separate",
            "computationStatus": "computed_provisional", "replayDiagnostics": {**diagnostics, "finalBookReliable": reliable, "finalBookCrossed": crossed,
            "messagesReceived": len(messages)}, "signalByDelay": by_delay, "hawkes": hawkes_out,
            "permittedUse": "research_only_no_execution_or_latency_claim", "limitations": LIMITATIONS, "input": deepcopy(c)}
