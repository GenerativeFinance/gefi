"""Benchmark the pinned GF-M66 replay and verify its deterministic evidence."""

import argparse
from fractions import Fraction
import hashlib
from itertools import cycle
import json
from pathlib import Path
import platform
import statistics
import subprocess
import sys
import time


HERE = Path(__file__).resolve().parent
QUANT = HERE.parent / "services/quant-engine"
PROTOCOL = HERE / "protocols/gfm66-exact-clock-benchmark-v1.json"
RESULT = HERE / "results/gfm66-exact-clock-benchmark-v1.json"
REGISTRATION = "8a89093266b6b9e657b9f306e7a5f3b0d6892fdd"
PROTOCOL_SHA256 = "ec83ce34f4b96d808c16a8827cb3fbf78e771ee8b7fa00c6f1b0432fc705c322"

sys.path.insert(0, str(QUANT))
from gefi_quant import hft_exact_clock as producer
from gefi_quant.cash import NumericalError


def canonical(value):
    return json.dumps(value, sort_keys=True, separators=(",", ":"), allow_nan=False).encode()


def sha256(data):
    return hashlib.sha256(data).hexdigest()


def load_protocol():
    data = PROTOCOL.read_bytes()
    if sha256(data) != PROTOCOL_SHA256:
        raise ValueError("unregistered protocol bytes")
    protocol = json.loads(data)
    for name, expected in protocol["producer"]["filesSha256"].items():
        if sha256((QUANT / "gefi_quant" / name).read_bytes()) != expected:
            raise ValueError(f"replay source changed: {name}")
    return protocol


def block_parameters(population):
    state = population["seed"]
    for _ in range(population["blocks"]):
        offsets = []
        for base in (100, 10, 10, 10, 10):
            state = (1664525 * state + 1013904223) % 2**32
            offsets.append(base + state % 40)
        yield tuple(offsets)


def build_input(population):
    origin, sequence = int(population["clockOriginNs"]), int(population["sequenceOrigin"])
    stride = population["blockStrideNs"]
    messages = []
    for i, (price, base_bid, base_ask, improve_bid, improve_ask) in enumerate(block_parameters(population)):
        clock = origin + stride * i
        seq = sequence + population["sequenceStride"] * i
        book = {"bids": [{"price": str(price - 1), "size": base_bid}],
                "asks": [{"price": str(price + 1), "size": base_ask}]}
        template = [
            (0, {"type": "snapshot", **book}),
            (1, {"type": "level", "side": "bid", "price": str(price), "size": improve_bid}),
            (1, {"type": "level", "side": "ask", "price": str(price - 2), "size": improve_ask}),
            (3, {"type": "trade"}),
            (2, {"type": "trade"}),
            (4, {"type": "snapshot", **book}),
            (5, {"type": "level", "side": "bid", "price": str(price + 2), "size": improve_ask}),
            (6, {"type": "level", "side": "bid", "price": str(price + 2), "size": 0}),
            (7, {"type": "level", "side": "ask", "price": str(price), "size": improve_ask}),
        ]
        messages.extend({**row, "seq": str(seq + offset), "timestampNs": str(clock + j)}
                        for j, (offset, row) in enumerate(template))
    samples = [str(origin + stride * block + offset) for block in population["sampleBlocks"]
               for offset in population["sampleOffsetsNs"]]
    return {"venueId": "synthetic-178", "instrumentId": "synthetic-l2", "clockSource": "synthetic-capture-ns",
            "messages": messages, "sampleTimesNs": samples, "observationDelaysNs": population["observationDelaysNs"],
            "dataCoverageEndNs": messages[-1]["timestampNs"], "labelHorizonNs": population["labelHorizonNs"],
            "depthLevels": population["depthLevels"], "forecastCoefficient": population["forecastCoefficient"],
            "hawkes": population["hawkes"], "requestedAssurance": "none"}


def exact(value):
    parts = value["exact"]
    return Fraction(int(parts["numerator"]), int(parts["denominator"]))


def number(value):
    value = Fraction(value)
    return {"exact": {"numerator": str(value.numerator), "denominator": str(value.denominator)}, "value": float(value)}


def reference(population, config):
    """Closed-form phase oracle. It never reads or reconstructs the engine's message list."""
    origin = int(population["clockOriginNs"])
    stride = population["blockStrideNs"]
    parameters = list(block_parameters(population))
    horizon, coverage = int(config["labelHorizonNs"]), int(config["dataCoverageEndNs"])

    def phase(clock):
        block, offset = divmod(clock - origin, stride)
        price, b, a, u, v = parameters[block]
        if offset in (3, 4):
            return "unreliable_book_awaiting_snapshot", {}
        if offset == 6:
            return "crossed_book_suppressed", {}
        bid, b = (price, u) if offset in (1, 2) else (price - 1, b)
        ask, a = (price, v) if offset >= 8 else (price + 1, a)
        return "emitted", {"bestBid": bid, "bestAsk": ask, "mid": Fraction(bid + ask, 2), "spread": ask - bid,
                           "imbalance": Fraction(b - a, b + a), "microprice": Fraction(bid * a + ask * b, b + a)}

    def expected_delay(delay):
        rows, squared, zero, labelled = [], Fraction(), Fraction(), 0
        for sample in config["sampleTimesNs"]:
            time_ns = int(sample)
            cutoff = time_ns - int(delay)
            status, top = phase(cutoff)
            row = {"sampleTimeNs": sample, "observationCutoffNs": str(cutoff), "status": status}
            if status == "emitted":
                row.update({key: number(value) for key, value in top.items()})
                row["label"] = None
                if time_ns + horizon > coverage:
                    row["labelStatus"] = "unavailable_declared_coverage_end"
                else:
                    future_status, future = phase(time_ns + horizon)
                    if future_status == "emitted":
                        change = future["mid"] - top["mid"]
                        forecast = Fraction(config["forecastCoefficient"]) * top["imbalance"]
                        row["labelStatus"] = "observed_horizon_inside_declared_coverage"
                        row["label"] = {"horizonNs": str(horizon), "midChange": number(change), "forecast": number(forecast)}
                        labelled += 1
                        squared += (change - forecast)**2
                        zero += change**2
                    else:
                        row["labelStatus"] = "unavailable_book_at_label_horizon"
            rows.append(row)
        return {"observationDelayNs": delay, "samples": rows, "labelledCount": labelled,
                "emittedCount": sum(row["status"] == "emitted" for row in rows),
                "meanSquaredError": number(squared / labelled) if labelled else None,
                "zeroForecastMeanSquaredError": number(zero / labelled) if labelled else None}

    blocks = len(parameters)
    return {"replayDiagnostics": {"applied": 7 * blocks, "duplicates": blocks, "outOfOrder": blocks,
                                  "gaps": blocks, "missingMessages": str(blocks), "snapshots": 2 * blocks,
                                  "finalBookReliable": True, "finalBookCrossed": False, "messagesReceived": 9 * blocks},
            "signalByDelay": [expected_delay(delay) for delay in config["observationDelaysNs"]]}


def projection(result):
    return {key: result[key] for key in ("replayDiagnostics", "signalByDelay")}


def compare(observed, expected):
    mismatches = int(observed["replayDiagnostics"] != expected["replayDiagnostics"])
    for actual, golden in zip(observed["signalByDelay"], expected["signalByDelay"], strict=True):
        mismatches += sum(actual[key] != value for key, value in golden.items() if key != "samples")
        mismatches += sum(x != y for x, y in zip(actual["samples"], golden["samples"], strict=True))
    return mismatches


def partitions(config, whole):
    messages = config["messages"]
    rejoined, start, arrival_count = [], 0, 0
    for width in cycle((1, 7, 17, 63)):
        rejoined.extend(json.loads(canonical(messages[start:start + width])))
        arrival_count += 1
        start += width
        if start >= len(messages):
            break
    expected_projection = sha256(canonical(projection(whole)))
    arrival_digest = sha256(canonical(producer.hft_exact_clock({**config, "messages": rejoined})))
    counts = {}
    for width in (1, 7, 19):
        chunks = [producer.hft_exact_clock({**config, "sampleTimesNs": config["sampleTimesNs"][i:i + width]})
                  for i in range(0, len(config["sampleTimesNs"]), width)]
        signals = []
        for pieces in zip(*(piece["signalByDelay"] for piece in chunks), strict=True):
            labelled = sum(piece["labelledCount"] for piece in pieces)
            combined = {"observationDelayNs": pieces[0]["observationDelayNs"],
                        "samples": [row for piece in pieces for row in piece["samples"]],
                        "labelledCount": labelled, "emittedCount": sum(piece["emittedCount"] for piece in pieces)}
            for key in ("meanSquaredError", "zeroForecastMeanSquaredError"):
                total = sum(exact(piece[key]) * piece["labelledCount"] for piece in pieces if piece["labelledCount"])
                combined[key] = number(total / labelled) if labelled else None
            signals.append(combined)
        diagnostic = chunks[0]["replayDiagnostics"]
        consistent = all(piece["replayDiagnostics"] == diagnostic for piece in chunks)
        result = {"replayDiagnostics": diagnostic, "signalByDelay": signals}
        observed_digest = sha256(canonical(result))
        counts[str(width)] = {"batches": len(chunks), "projectionSha256": observed_digest,
                              "matches": consistent and observed_digest == expected_projection}
    return {"arrivalBatches": arrival_count, "arrivalArtifactSha256": arrival_digest,
            "arrivalMatches": arrival_digest == sha256(canonical(whole)),
            "referenceProjectionSha256": expected_projection, "sampleWidths": counts}


def refusals(population, config):
    origin, stride = int(population["clockOriginNs"]), population["blockStrideNs"]
    base = [int(t) for t in config["sampleTimesNs"]]
    near = sorted(base + [origin + stride + i for i in range(1, 9)])
    accepted = producer.hft_exact_clock({**config, "sampleTimesNs": [str(t) for t in near]})
    snapshot = config["messages"][0]
    return {"accepted72WorkUnits": accepted["workBound"]["estimatedUnits"], "refused": {
        "aggregate73": {**config, "sampleTimesNs": [str(t) for t in sorted(near + [origin + 2 * stride + 1])]},
        "messageCount": {**config, "messages": [snapshot] * 20_001},
        "snapshotLevels": {**config, "messages": [{**snapshot, "bids": snapshot["bids"] * 20_000}]},
    }}


def rejected(config):
    try:
        producer.hft_exact_clock(config)
    except NumericalError as error:
        return error.code
    return "unexpectedly_accepted"


def deterministic(protocol):
    population = protocol["population"]
    config = build_input(population)
    whole = producer.hft_exact_clock(config)
    expected = reference(population, config)
    observed = projection(whole)
    sample_partitions = partitions(config, whole)
    loads = refusals(population, config)
    limits = {"accepted72WorkUnits": loads["accepted72WorkUnits"], "aggregate73EstimatedWorkUnits": 2_004_912,
              "codes": {name: rejected(case) for name, case in loads["refused"].items()}}
    wanted = {"aggregate73": "REPLAY_WORK_LIMIT", "messageCount": "MESSAGE_LIMIT", "snapshotLevels": "SNAPSHOT_LEVEL_LIMIT"}
    rows = [row for delay in observed["signalByDelay"] for row in delay["samples"]]
    measured = {"messageCount": len(config["messages"]), "sampleDelayRows": len(rows),
                "emittedRows": sum(row["status"] == "emitted" for row in rows),
                "unreliableRows": sum(row["status"] == "unreliable_book_awaiting_snapshot" for row in rows),
                "crossedRows": sum(row["status"] == "crossed_book_suppressed" for row in rows),
                "observedLabels": sum(row.get("label") is not None for row in rows),
                "coverageUnavailableLabels": sum(row.get("labelStatus") == "unavailable_declared_coverage_end" for row in rows),
                "accuracyMismatches": compare(observed, expected),
                "partitionMismatches": int(not sample_partitions["arrivalMatches"]) + sum(
                    not row["matches"] for row in sample_partitions["sampleWidths"].values()),
                "workloadMismatches": int(limits["accepted72WorkUnits"] != 1_977_456) + sum(
                    limits["codes"][key] != code for key, code in wanted.items())}
    return {"inputSha256": sha256(canonical(config)), "artifactSha256": sha256(canonical(whole)),
            "referenceProjectionSha256": sha256(canonical(expected)), "observed": observed, "measured": measured,
            "partitions": sample_partitions, "workload": limits, "baseWorkUnits": whole["workBound"]["estimatedUnits"]}


def measure_child(mode, protocol):
    config = build_input(protocol["population"])
    if mode == "throughput":
        start = time.perf_counter_ns()
        observed = producer.hft_exact_clock(config)
        measurement = {"wallNs": time.perf_counter_ns() - start}
    else:
        import resource

        observed = producer.hft_exact_clock(config)
        rss = resource.getrusage(resource.RUSAGE_SELF).ru_maxrss
        measurement = {"peakRssBytes": rss if sys.platform == "darwin" else rss * 1024}
    return {**measurement, "artifactSha256": sha256(canonical(observed))}


def performance(protocol):
    def child(mode):
        result = subprocess.run([sys.executable, str(__file__), "--child", mode], check=True, capture_output=True,
                                timeout=protocol["computeBounds"]["childWallSeconds"])
        return json.loads(result.stdout)

    return {"environment": {"python": platform.python_version(), "implementation": platform.python_implementation(),
                            "system": platform.system(), "release": platform.release(), "machine": platform.machine()},
            "throughput": [child("throughput") for _ in range(protocol["computeBounds"]["throughputChildren"])],
            "memory": child("memory")}


def assemble(protocol, evidence, performance_receipt):
    trials = performance_receipt["throughput"]
    memory = performance_receipt["memory"]
    if len(trials) != protocol["computeBounds"]["throughputChildren"] or memory["peakRssBytes"] <= 0 or any(
        row["wallNs"] <= 0 for row in trials
    ):
        raise ValueError("missing or invalid performance measurements")
    median = statistics.median(row["wallNs"] for row in trials)
    measured = {**evidence["measured"], "performanceOutputMismatches": sum(
        row["artifactSha256"] != evidence["artifactSha256"] for row in [*trials, memory])}
    criteria = {key: "passed" if measured[key] == value else "failed" for key, value in protocol["criteria"].items()}
    return {"studyId": protocol["studyId"], "attemptId": protocol["attemptId"], "registrationCommit": REGISTRATION,
            "protocolSha256": PROTOCOL_SHA256, "dataClass": protocol["dataClass"], "empiricalStatus": "not_run",
            "unmeasured": protocol["unmeasured"], "status": "failed" if "failed" in criteria.values() else "passed",
            "criterionOutcomes": criteria, "measured": measured, "deterministic": evidence,
            "performance": {**performance_receipt, "medianWallNs": median,
                            "inputEventsPerSecond": number(Fraction(measured["messageCount"] * 10**9, median))}}


def verify(protocol, retained, evidence):
    if assemble(protocol, evidence, retained["performance"]) != retained:
        raise ValueError("retained benchmark differs from exact replay or recorded performance arithmetic")
    return retained["measured"]


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    mode = parser.add_mutually_exclusive_group(required=True)
    mode.add_argument("--out", type=Path, help="Create a new benchmark result")
    mode.add_argument("--verify", type=Path, help="Verify deterministic evidence without sampling performance")
    mode.add_argument("--child", choices=("throughput", "memory"), help=argparse.SUPPRESS)
    args = parser.parse_args()
    protocol = load_protocol()
    if args.child:
        print(json.dumps(measure_child(args.child, protocol)))
        return 0
    if args.verify:
        retained = json.loads(args.verify.read_bytes())
        print(json.dumps(verify(protocol, retained, deterministic(protocol)), sort_keys=True))
        return 0 if retained["status"] == "passed" else 1
    if args.out.exists():
        parser.error("benchmark output already exists")
    observed_performance = performance(protocol)
    result = assemble(protocol, deterministic(protocol), observed_performance)
    with args.out.open("x") as target:
        target.write(json.dumps(result, indent=2) + "\n")
    print(json.dumps({key: result[key] for key in ("status", "measured", "performance")}))
    return 0 if result["status"] == "passed" else 1


if __name__ == "__main__":
    raise SystemExit(main())
