"""GF-M66 exact-clock replay 1.1.0: a snapshot that arrives late no longer replaces a newer book (#178).

1.0.0 checks arrival order for level and trade messages only, so a snapshot with a lower
sequence number resets the book and restores its reliability. Here it is out of order like
any other message: dropped, counted, and the book is unreliable until a current snapshot.
"""
from fractions import Fraction

from .hft_exact_clock import MAX_WORK, _prepare, _wire, hft_exact_clock as _historical
from .hft_signal import _messages, _num, features, replay as _replay
from .reference_common import NumericalError, decimal, metadata

VERSION = "l2-replay-exact-clock-1.1.0"
POLICY = "drop_duplicates_drop_out_of_order_including_snapshots_unreliable_until_current_snapshot"
LIMITATION = ("a snapshot numbered below a message that arrived before it is out of order; a venue that restarts "
              "its numbering stays unreliable until its numbers pass the highest one seen")


def _late_snapshots(messages):
    """Arrival positions of snapshots numbered below a message that arrived before them."""
    latest, late = -1, set()
    for i, m in enumerate(messages):
        if m["type"] == "snapshot" and m["seq"] < latest:
            late.add(i)
        latest = max(latest, m["seq"])
    return late


def replay(messages, until=None):
    visible = [m for m in messages if until is None or m["timestampNs"] <= until]
    late = _late_snapshots(visible)
    # The 1.0.0 replay drops an out-of-order trade, counts it and marks the book unreliable: the rule wanted here.
    return _replay([{**m, "type": "trade"} if i in late else m for i, m in enumerate(visible)])


def _signal(normal, messages, coverage, delay):
    depth, horizon = normal["depthLevels"], normal["labelHorizonNs"]
    coefficient = decimal(normal["forecastCoefficient"], "forecastCoefficient")
    rows, squared, zero, used = [], Fraction(0), Fraction(0), 0
    for t in normal["sampleTimesNs"]:
        cutoff = t - delay
        if cutoff < 0:
            rows.append({"sampleTimeNs": t, "status": "no_observation_before_delay"})
            continue
        book, reliable, crossed, _ = replay(messages, cutoff)
        now = features(book, depth)
        status = ("unreliable_book_awaiting_snapshot" if not reliable else "crossed_book_suppressed" if crossed
                  else "one_sided_book" if now is None else "emitted")
        row = {"sampleTimeNs": t, "observationCutoffNs": cutoff, "status": status}
        rows.append(row)
        if status != "emitted":
            continue
        row.update({k: _num(v) for k, v in now.items()}, label=None)
        if t + horizon > coverage:
            row["labelStatus"] = "unavailable_declared_coverage_end"
            continue
        book, reliable, crossed, _ = replay(messages, t + horizon)
        later = features(book, depth)
        if not reliable or crossed or later is None:
            row["labelStatus"] = "unavailable_book_at_label_horizon"
            continue
        change, forecast = later["mid"] - now["mid"], coefficient * now["imbalance"]
        row["label"] = {"horizonNs": horizon, "midChange": _num(change), "forecast": _num(forecast)}
        row["labelStatus"] = "observed_horizon_inside_declared_coverage"
        squared += (change - forecast) ** 2
        zero += change ** 2
        used += 1
    return {"observationDelayNs": delay, "samples": rows, "labelledCount": used,
            "meanSquaredError": _num(squared / used) if used else None,
            "zeroForecastMeanSquaredError": _num(zero / used) if used else None,
            "emittedCount": sum(r["status"] == "emitted" for r in rows)}


def hft_exact_clock(c):
    if not isinstance(c, dict) or c.get("requestedAssurance") == "proof_required":
        return {**_historical(c), "modelVersion": VERSION}
    normal, coverage, work, _ = _prepare(c)
    late = _late_snapshots(normal["messages"])
    if late and 2 * work > MAX_WORK:  # the book is replayed a second time
        raise NumericalError("REPLAY_WORK_LIMIT", "messages/sampleTimesNs/observationDelaysNs")
    result = _historical(c)
    if late:
        messages = _messages(normal["messages"])
        _, reliable, crossed, diagnostics = replay(messages)
        result.update(
            replayDiagnostics=_wire({**diagnostics, "finalBookReliable": reliable, "finalBookCrossed": crossed,
                                     "messagesReceived": len(messages)}),
            signalByDelay=_wire([_signal(normal, messages, coverage, d) for d in normal["observationDelaysNs"]]),
            workBound={**result["workBound"], "estimatedUnits": 2 * work})
    return {**result, **metadata(c, "GF-M66", VERSION), "replayPolicy": POLICY,
            "limitations": [*result["limitations"], LIMITATION]}
