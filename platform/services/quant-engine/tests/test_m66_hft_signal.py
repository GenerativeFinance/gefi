"""GF-M66 invariants: deterministic replay, causal windows, gap/duplicate/crossed handling, Hawkes."""
from copy import deepcopy
import math
import unittest

from gefi_quant.cash import NumericalError
from gefi_quant.hft_signal import hawkes, hft_signal
from reference_study import execute


def snap(seq, ts, bids, asks):
    return {"seq": seq, "timestampNs": ts, "type": "snapshot", "bids": [{"price": p, "size": s} for p, s in bids], "asks": [{"price": p, "size": s} for p, s in asks]}


def lvl(seq, ts, side, price, size):
    return {"seq": seq, "timestampNs": ts, "type": "level", "side": side, "price": price, "size": size}


def base():
    return {"venueId": "synthetic-venue", "instrumentId": "X", "clockSource": "capture-ptp-declared", "depthLevels": 1,
            "observationDelaysNs": [0, 100], "labelHorizonNs": 100, "sampleTimesNs": [250], "forecastCoefficient": "1",
            "messages": [snap(1, 100, [("99", 10)], [("101", 10)]), lvl(2, 200, "bid", "100", 30),
                         lvl(3, 300, "ask", "101", 0), lvl(4, 300, "ask", "102", 10),
                         {"seq": 5, "timestampNs": 310, "type": "trade"}],
            "hawkes": None, "requestedAssurance": "none"}


def frac(n, d=1):
    return {"numerator": str(n), "denominator": str(d)}


def cases():
    rows = []

    def add(key, supplied, reference, *checks):
        rows.append({"id": key, "input": supplied, "reference": reference, "checks": [{"path": p, "expected": e} for p, e in checks]})
    add("causal-features-and-labels", base(),
        "t=250, delay0: bid100x30 / ask101x10 => imbalance 20/40=1/2, mid 100.5, micro (100*10+101*30)/40=100.75; at 350 ask101 deleted, ask102 => mid 101, change 1/2; forecast 1*1/2 => MSE 0. "
        "Delay100: cutoff150 sees snapshot only => imbalance0, mid100, change 1, MSE 1.",
        ("signalByDelay.0.samples.0.imbalance.exact", frac(1, 2)), ("signalByDelay.0.samples.0.mid.exact", frac(201, 2)),
        ("signalByDelay.0.samples.0.microprice.exact", frac(403, 4)), ("signalByDelay.0.samples.0.label.midChange.exact", frac(1, 2)),
        ("signalByDelay.0.meanSquaredError.exact", frac(0)), ("signalByDelay.1.samples.0.imbalance.exact", frac(0)),
        ("signalByDelay.1.samples.0.label.midChange.exact", frac(1)), ("signalByDelay.1.meanSquaredError.exact", frac(1)),
        ("signalByDelay.1.zeroForecastMeanSquaredError.exact", frac(1)))
    c = base(); c["messages"].insert(2, deepcopy(c["messages"][1]))
    add("duplicate-dropped", c, "Repeated seq2 is ignored; features unchanged.",
        ("replayDiagnostics.duplicates", 1), ("signalByDelay.0.samples.0.imbalance.exact", frac(1, 2)))
    c = base(); c["messages"] = [c["messages"][0], lvl(3, 200, "bid", "100", 30), lvl(2, 210, "ask", "101", 5)]
    add("gap-then-out-of-order", c, "seq3 after seq1 is a gap of one; late seq2 is dropped as out of order; book unreliable until snapshot.",
        ("replayDiagnostics.gaps", 1), ("replayDiagnostics.missingMessages", 1), ("replayDiagnostics.outOfOrder", 1),
        ("signalByDelay.0.samples.0.status", "unreliable_book_awaiting_snapshot"))
    c = deepcopy(c); c["messages"].append(snap(10, 240, [("99", 5)], [("100", 15)]))
    add("snapshot-recovery", c, "Snapshot at 240 restores reliability: imbalance (5-15)/20 = -1/2.",
        ("signalByDelay.0.samples.0.status", "emitted"), ("signalByDelay.0.samples.0.imbalance.exact", frac(-1, 2)))
    c = base(); c["messages"].insert(2, lvl(3, 220, "bid", "101", 5)); c["messages"][3]["seq"] = 4; c["messages"][4]["seq"] = 5; c["messages"][5]["seq"] = 6
    add("crossed-book-suppressed", c, "Bid 101 equals best ask 101: crossed, no feature emitted.",
        ("signalByDelay.0.samples.0.status", "crossed_book_suppressed"), ("signalByDelay.0.emittedCount", 0))
    return rows


class HftSignalTests(unittest.TestCase):
    def test_reference_cases(self):
        self.assertEqual(len(execute({"module": "hft_signal", "entry": "hft_signal", "cases": cases()})), 5)

    def test_future_messages_cannot_change_features(self):
        a = hft_signal(base()); c = base()
        c["messages"][2]["size"] = 7; c["messages"].append(lvl(9, 251, "bid", "100", 1))
        b = hft_signal(c)
        for key in ("imbalance", "mid", "microprice"):
            self.assertEqual(a["signalByDelay"][0]["samples"][0][key], b["signalByDelay"][0]["samples"][0][key])

    def test_deterministic_replay(self):
        self.assertEqual(hft_signal(base()), hft_signal(base()))

    def test_hawkes_reference_values(self):
        e = math.exp
        self.assertAlmostEqual(hawkes([1.0], 2.0, 1, 0.5, 1), -2 - 0.5 * (1 - e(-1)), places=14)
        self.assertAlmostEqual(hawkes([1.0, 2.0], 3.0, 1, 0.5, 1), math.log(1 + 0.5 * e(-1)) - 3 - 0.5 * ((1 - e(-2)) + (1 - e(-1))), places=14)
        c = base(); c["hawkes"] = {"mu": "0.5", "alpha": "0", "beta": "1", "windowStartNs": 0, "windowEndNs": 2000, "timeUnitNs": 1000}
        h = hft_signal(c)["hawkes"]
        self.assertEqual(h["eventCount"], 1)
        self.assertAlmostEqual(h["logLikelihood"], h["poissonLogLikelihood"], places=14)  # alpha=0, mu=MLE 1/2

    def test_validation(self):
        for mutate, code in [(lambda c: c.update(sampleTimesNs=[300, 250]), "SAMPLE_ORDER"),
                             (lambda c: c["messages"][1].update(side="mid"), "BOOK_SIDE"),
                             (lambda c: c["messages"].append({"seq": 9, "timestampNs": 1, "type": "cancel"}), "MESSAGE_TYPE")]:
            c = base(); mutate(c)
            with self.assertRaises(NumericalError) as ctx:
                hft_signal(c)
            self.assertEqual(ctx.exception.code, code)
        c = base(); c["requestedAssurance"] = "proof_required"
        self.assertEqual(hft_signal(c)["code"], "UNSUPPORTED_CAPABILITY")


if __name__ == "__main__":
    unittest.main()
