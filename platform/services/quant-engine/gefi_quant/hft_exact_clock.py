"""GF-M66 exact JSON clocks, declared label coverage and bounded replay adapter.

The accepted 1.0.0 replay kernel is unchanged. Coverage is a caller assertion,
not feed completeness verification. Work units bound visits and conservative
book sorting comparisons, not elapsed time, request bytes or worker isolation.
"""
from copy import deepcopy
from fractions import Fraction
import re

from .hft_signal import VERSION as UPSTREAM_VERSION, _num, hft_signal
from .reference_common import NumericalError, blocked, fields, metadata

VERSION = "l2-replay-exact-clock-1.0.0"
MAX_WORK = 2_000_000
MAX_SNAPSHOT_LEVELS = 20_000
MAX_CLOCK = 2**62
INPUT_FIELDS = ("venueId instrumentId clockSource depthLevels observationDelaysNs "
                "labelHorizonNs sampleTimesNs forecastCoefficient messages hawkes "
                "dataCoverageEndNs requestedAssurance")


def clock(value, low, high, field):
    if not isinstance(value, str) or not re.fullmatch(r"0|[1-9][0-9]{0,18}", value):
        raise NumericalError("EXACT_CLOCK_STRING", field)
    parsed = int(value)
    if not low <= parsed <= high:
        raise NumericalError("CLOCK_RANGE", field)
    return parsed


def _list(value, maximum, code, field):
    if not isinstance(value, list) or not 1 <= len(value) <= maximum:
        raise NumericalError(code, field)
    return value


def _prepare(c):
    fields(c, INPUT_FIELDS, "hft_exact_clock")
    messages = _list(c["messages"], 20_000, "MESSAGE_LIMIT", "messages")
    samples = _list(c["sampleTimesNs"], 1_000, "SAMPLE_LIMIT", "sampleTimesNs")
    delays = _list(c["observationDelaysNs"], 16, "DELAY_LIMIT", "observationDelaysNs")
    # Check array counts before copying, serialising or parsing all price levels.
    levels, trades = 0, 0
    for m in messages:
        if not isinstance(m, dict):
            raise NumericalError("MESSAGE_TYPE", "messages")
        if m.get("type") == "snapshot":
            fields(m, "seq timestampNs type bids asks", "messages")
            for side in ("bids", "asks"):
                if not isinstance(m[side], list):
                    raise NumericalError("SNAPSHOT_LEVELS", "messages." + side)
                levels += len(m[side])
                if levels > MAX_SNAPSHOT_LEVELS:
                    raise NumericalError("SNAPSHOT_LEVEL_LIMIT", "messages")
        elif m.get("type") == "level":
            fields(m, "seq timestampNs type side price size", "messages")
        elif m.get("type") == "trade":
            fields(m, "seq timestampNs type", "messages")
            trades += 1
        else:
            raise NumericalError("MESSAGE_TYPE", "messages.type")
    n, s, d = len(messages), len(samples), len(delays)
    # B bounds all book levels at any replay. Two book sorts per features call,
    # summed as B*ceil(log2(B+1)); observation and label each compute features.
    b = n + levels
    work = b * (1 + 2*s*d) + 2*s*d*b*b.bit_length()
    if c["hawkes"] is not None:
        work += trades * (2 + s)  # linear likelihood + intensity over all samples
    if work > MAX_WORK:
        raise NumericalError("REPLAY_WORK_LIMIT", "messages/sampleTimesNs/observationDelaysNs")
    coverage = clock(c["dataCoverageEndNs"], 0, MAX_CLOCK, "dataCoverageEndNs")
    normal = dict(c)
    normal.pop("dataCoverageEndNs")
    normal["sampleTimesNs"] = [clock(t, 0, coverage, "sampleTimesNs") for t in samples]
    normal["observationDelaysNs"] = [clock(t, 0, 10**12, "observationDelaysNs") for t in delays]
    normal["labelHorizonNs"] = clock(c["labelHorizonNs"], 1, 10**12, "labelHorizonNs")
    normal["messages"] = [{**m, "seq": clock(m["seq"], 0, MAX_CLOCK, "messages.seq"),
        "timestampNs": clock(m["timestampNs"], 0, coverage, "messages.timestampNs")} for m in messages]
    if c["hawkes"] is not None:
        h = c["hawkes"]
        fields(h, "mu alpha beta windowStartNs windowEndNs timeUnitNs", "hawkes")
        normal["hawkes"] = {**h,
            "windowStartNs": clock(h["windowStartNs"], 0, coverage, "hawkes.windowStartNs"),
            "windowEndNs": clock(h["windowEndNs"], 0, coverage, "hawkes.windowEndNs"),
            "timeUnitNs": clock(h["timeUnitNs"], 1, 10**12, "hawkes.timeUnitNs")}
    return normal, coverage, work, levels


def _exact(value):
    r = value["exact"]
    return Fraction(int(r["numerator"]), int(r["denominator"]))


def _wire(value, key=""):
    if isinstance(value, dict):
        return {k: _wire(v, k) for k, v in value.items()}
    if isinstance(value, list):
        return [_wire(v, key) for v in value]
    if isinstance(value, int) and not isinstance(value, bool) and (key.endswith("Ns") or key in ("seq", "missingMessages")):
        return str(value)
    return value


def hft_exact_clock(c):
    if not isinstance(c, dict):
        raise NumericalError("INPUT_FIELDS", "hft_exact_clock")
    if c.get("requestedAssurance") == "proof_required":
        return blocked(metadata(c, "GF-M66", VERSION))
    normal, coverage, work, levels = _prepare(c)
    meta = metadata(c, "GF-M66", VERSION)
    result = hft_signal(normal)
    for delay in result["signalByDelay"]:
        squared, zero, used = Fraction(0), Fraction(0), 0
        for row in delay["samples"]:
            if row["status"] != "emitted":
                continue
            if row["sampleTimeNs"] + normal["labelHorizonNs"] > coverage:
                row["label"] = None
                row["labelStatus"] = "unavailable_declared_coverage_end"
            elif row["label"] is None:
                row["labelStatus"] = "unavailable_book_at_label_horizon"
            else:
                row["labelStatus"] = "observed_horizon_inside_declared_coverage"
                change, forecast = _exact(row["label"]["midChange"]), _exact(row["label"]["forecast"])
                squared += (change - forecast)**2
                zero += change**2
                used += 1
        delay.update(labelledCount=used, meanSquaredError=_num(squared/used) if used else None,
                     zeroForecastMeanSquaredError=_num(zero/used) if used else None)
    result.update(upstreamConfigurationSha256=result["configurationSha256"],
        upstreamModelVersion=UPSTREAM_VERSION, **meta, artifactVersion=2,
        timeUnit="nanoseconds_decimal_string_caller_clock",
        clockEncoding="canonical_unsigned_decimal_string",
        dataCoverageEndNs=str(coverage), dataCoverageStatus="caller_declared_not_verified",
        workBound={"estimatedUnits": work, "maximumUnits": MAX_WORK,
                   "snapshotLevels": levels, "maximumSnapshotLevels": MAX_SNAPSHOT_LEVELS,
                   "scope": "replay_level_visits_sort_comparisons_hawkes_visits_not_wall_time"},
        input=deepcopy(c))
    result["limitations"] = [*result["limitations"],
        "coverage end is caller declared; no feed completeness or historical-data permission is verified",
        "labels beyond declared coverage are unavailable, excluded from both predictive losses",
        "work bound is a model-local operation estimate, not API byte limits, isolation or a latency SLA"]
    return _wire(result)
