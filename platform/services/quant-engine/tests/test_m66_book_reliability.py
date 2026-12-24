"""GF-M66 order of messages, unusable books, answers and input limits, worked out by hand.

A late snapshot is left out on purpose: 1.0.0 accepts one, which is reported as a defect on #178.
"""
import unittest

from gefi_quant.cash import NumericalError
from gefi_quant.hft_signal import hft_signal


def snap(seq, ts, bids=(("99", 10),), asks=(("101", 10),)):
    return {"seq": seq, "timestampNs": ts, "type": "snapshot",
            "bids": [{"price": p, "size": s} for p, s in bids], "asks": [{"price": p, "size": s} for p, s in asks]}


def level(seq, ts, side, price, size):
    return {"seq": seq, "timestampNs": ts, "type": "level", "side": side, "price": price, "size": size}


def trade(seq, ts):
    return {"seq": seq, "timestampNs": ts, "type": "trade"}


def request(*messages, **change):
    return {"venueId": "v", "instrumentId": "x", "clockSource": "c", "depthLevels": 1, "observationDelaysNs": [0],
            "labelHorizonNs": 100, "sampleTimesNs": [250], "forecastCoefficient": "1", "messages": list(messages),
            "hawkes": None, "requestedAssurance": "none", **change}


def sample(*messages, **change):
    return hft_signal(request(*messages, **change))["signalByDelay"][0]["samples"][0]


def events(start=0, end=1000, mu="1", alpha="0.5", beta="2"):
    return {"mu": mu, "alpha": alpha, "beta": beta, "windowStartNs": start, "windowEndNs": end, "timeUnitNs": 100}


class BookReliabilityTests(unittest.TestCase):
    def refused(self, code, body):
        with self.assertRaises(NumericalError) as raised:
            hft_signal(body)
        self.assertEqual(raised.exception.code, code)

    def test_unreliable_books(self):
        for name, messages in (("late update", (snap(5, 100), level(6, 110, "bid", "98", 1), level(4, 120, "bid", "100", 1))),
                               ("gap", (snap(1, 100), level(3, 110, "bid", "98", 1))),
                               ("no snapshot", (level(1, 100, "bid", "99", 1), level(2, 110, "ask", "101", 1)))):
            with self.subTest(name):
                self.assertEqual(sample(*messages)["status"], "unreliable_book_awaiting_snapshot")

    def test_late_update_is_left_out(self):
        d = hft_signal(request(snap(5, 100), level(4, 120, "bid", "100", 1)))["replayDiagnostics"]
        self.assertEqual((d["applied"], d["outOfOrder"]), (1, 1))

    def test_new_size_replaces_the_old_one(self):
        # Bid 30 and ask 10: (30 - 10) / 40. The deeper ask of 90 is beyond the one level asked for.
        s = sample(snap(1, 100, asks=(("101", 10), ("102", 90))), level(2, 110, "bid", "99", 30))
        self.assertEqual((s["imbalance"]["value"], s["spread"]["value"]), (0.5, 2.0))

    def test_no_answer_from_an_unusable_later_book(self):
        for name, later in (("gap", level(3, 300, "bid", "98", 1)), ("crossed", level(2, 300, "bid", "101", 1)),
                            ("one side", level(2, 300, "ask", "101", 0))):
            with self.subTest(name):
                s = sample(snap(1, 100), later)
                self.assertEqual((s["status"], s["label"]), ("emitted", None))

    def test_errors_are_averages(self):
        # The middle price is 100, and 101 from time 260. Equal sizes forecast no change, so the errors are 0 and 1.
        r = hft_signal(request(snap(1, 100), level(2, 260, "ask", "101", 0), level(3, 260, "ask", "103", 10),
                               sampleTimesNs=[150, 200]))["signalByDelay"][0]
        self.assertEqual((r["labelledCount"], r["meanSquaredError"]["value"], r["zeroForecastMeanSquaredError"]["value"]), (2, 0.5, 0.5))

    def test_event_window_and_intensity(self):
        messages = (snap(1, 50), trade(2, 100), trade(3, 200), trade(4, 300))
        h = hft_signal(request(*messages, sampleTimesNs=[200], hawkes=events(200, 250)))["hawkes"]
        self.assertEqual((h["eventCount"], h["branchingRatio"], h["stationary"]), (1, 0.25, True))
        # The event at the sample time itself does not count yet.
        self.assertEqual(h["intensityAtSamples"], [{"sampleTimeNs": 200, "intensity": 1.0}])
        self.assertFalse(hft_signal(request(*messages, hawkes=events(alpha="2")))["hawkes"]["stationary"])
        for change in ({"mu": "0"}, {"alpha": "-1"}, {"beta": "0"}, {"end": 0}):
            self.refused("HAWKES_DOMAIN", request(*messages, hawkes=events(**change)))

    def test_input_limits(self):
        self.refused("MESSAGE_LIMIT", request(*[None] * 20_001))
        self.refused("MESSAGE_TYPE", request(*[None] * 20_000))
        self.refused("PRICE_DOMAIN", request(level(1, 1, "bid", "0", 1)))
        self.refused("SNAPSHOT_LEVELS", request(snap(1, 1, bids=(("99", 1), ("99", 2)))))
        self.refused("SNAPSHOT_LEVELS", request(snap(1, 1, bids=(("0", 1),))))
        self.assertEqual(len(hft_signal(request(snap(1, 1), observationDelaysNs=[0] * 16))["signalByDelay"]), 16)
        self.refused("DELAY_LIMIT", request(snap(1, 1), observationDelaysNs=[0] * 17))
        self.assertEqual(hft_signal(request(snap(1, 0), sampleTimesNs=list(range(1000))))["signalByDelay"][0]["emittedCount"], 1000)
        self.refused("SAMPLE_LIMIT", request(snap(1, 0), sampleTimesNs=list(range(1001))))
        self.refused("SAMPLE_ORDER", request(snap(1, 0), sampleTimesNs=[5, 5]))


if __name__ == "__main__":
    unittest.main()
