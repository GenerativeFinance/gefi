"""GF-M66 1.1.0: late snapshots, against hand-worked books and an independent replay."""
from copy import deepcopy
from fractions import Fraction
import random
import unittest
from unittest.mock import patch

from gefi_quant.cash import NumericalError
from gefi_quant.hft_exact_clock import MAX_WORK, hft_exact_clock as historical
from gefi_quant.hft_exact_clock_110 import LIMITATION, POLICY, VERSION, hft_exact_clock
from test_m66_hft_exact_clock import fraction, high_clock, supplied
from test_m66_hft_signal import cases

CHANGED = ("modelVersion", "replayPolicy", "limitations")


def snapshot(seq, at, bid="99", ask="101", size=10):
    return {"seq": str(seq), "timestampNs": str(at), "type": "snapshot",
            "bids": [{"price": bid, "size": size}], "asks": [{"price": ask, "size": size}]}


def level(seq, at, price="100", size=30, side="bid"):
    return {"seq": str(seq), "timestampNs": str(at), "type": "level", "side": side, "price": price, "size": size}


def request(messages, samples, horizon=1, coverage=1000, delays=("0",), coefficient="0"):
    return {**high_clock(), "messages": messages, "sampleTimesNs": [str(t) for t in samples], "labelHorizonNs": str(horizon),
            "dataCoverageEndNs": str(coverage), "observationDelaysNs": list(delays), "forecastCoefficient": coefficient}


def samples(result, delay=0):
    return result["signalByDelay"][delay]["samples"]


def expected_book(messages, cutoff):
    """Written from the stated rule, without the producer's replay: book and reliability at a cutoff."""
    bids, asks, seen, top, reliable = {}, {}, set(), None, False
    for m in messages:
        seq = int(m["seq"])
        if int(m["timestampNs"]) > cutoff or seq in seen:
            continue
        if top is not None and seq < top:
            reliable = False
            continue
        if m["type"] == "snapshot":
            bids, asks = ({Fraction(l["price"]): l["size"] for l in m[side]} for side in ("bids", "asks"))
            reliable = True
        else:
            if top is not None and seq != top + 1:
                reliable = False
            if m["type"] == "level":
                side = bids if m["side"] == "bid" else asks
                side[Fraction(m["price"])] = m["size"]
                if not m["size"]:
                    del side[Fraction(m["price"])]
        seen.add(seq)
        top = seq
    return bids, asks, reliable


class LateSnapshotTests(unittest.TestCase):
    def test_late_snapshot_after_a_gap_does_not_restore_the_book(self):
        late = [snapshot(1, 0), level(3, 10), snapshot(2, 20)]
        old = samples(historical(request(late, [30])))[0]
        self.assertEqual((old["status"], fraction(old["bestBid"]), fraction(old["imbalance"])), ("emitted", 99, 0))
        out = hft_exact_clock(request(late, [30]))
        self.assertEqual(samples(out)[0], {"sampleTimeNs": "30", "observationCutoffNs": "30",
                                           "status": "unreliable_book_awaiting_snapshot"})
        self.assertEqual(out["replayDiagnostics"], {
            "applied": 2, "duplicates": 0, "outOfOrder": 1, "gaps": 1, "missingMessages": "1", "snapshots": 1,
            "finalBookReliable": False, "finalBookCrossed": False, "messagesReceived": 3})
        self.assertEqual((out["signalByDelay"][0]["emittedCount"], out["signalByDelay"][0]["labelledCount"]), (0, 0))

        ordered = hft_exact_clock(request([snapshot(1, 0), snapshot(2, 5), level(3, 10)], [30]))
        self.assertEqual((fraction(samples(ordered)[0]["bestBid"]), fraction(samples(ordered)[0]["imbalance"])), (100, Fraction(1, 2)))

    def test_late_snapshot_without_a_gap_suppresses_until_a_current_one(self):
        messages = [snapshot(5, 0), level(6, 10), snapshot(4, 20), level(7, 30), snapshot(8, 40, "98", "102")]
        out = hft_exact_clock(request(messages, [10, 20, 30, 40]))
        self.assertEqual([r["status"] for r in samples(out)],
                         ["emitted", "unreliable_book_awaiting_snapshot", "unreliable_book_awaiting_snapshot", "emitted"])
        self.assertEqual([fraction(samples(out)[i]["bestBid"]) for i in (0, 3)], [100, 98])
        self.assertEqual((out["replayDiagnostics"]["outOfOrder"], out["replayDiagnostics"]["finalBookReliable"]), (1, True))

    def test_lateness_uses_only_messages_visible_at_the_cutoff(self):
        # Update 3 arrives first but happened at 20. At 10 the snapshot numbered 2 is the newest thing known.
        messages = [snapshot(1, 0), level(3, 20), snapshot(2, 10, "98", "102")]
        rows = samples(hft_exact_clock(request(messages, [10, 20])))
        self.assertEqual((rows[0]["status"], fraction(rows[0]["bestBid"])), ("emitted", 98))
        self.assertEqual(rows[1]["status"], "unreliable_book_awaiting_snapshot")
        # Its label is measured at 11, before the late arrival counts, and is unavailable once the horizon reaches 20.
        self.assertEqual(fraction(rows[0]["label"]["midChange"]), 0)
        longer = samples(hft_exact_clock(request(messages, [10], horizon=10)))[0]
        self.assertEqual((longer["label"], longer["labelStatus"]), (None, "unavailable_book_at_label_horizon"))

    def test_equal_and_repeated_sequence_numbers(self):
        # The repeat of an applied snapshot is a duplicate, not a late message.
        out = hft_exact_clock(request([snapshot(1, 0), level(2, 10), snapshot(1, 20)], [30]))
        self.assertEqual((samples(out)[0]["status"], fraction(samples(out)[0]["bestBid"])), ("emitted", 100))
        self.assertEqual((out["replayDiagnostics"]["duplicates"], out["replayDiagnostics"]["outOfOrder"]), (1, 0))
        # A late snapshot was never applied, so its repeat is out of order again.
        out = hft_exact_clock(request([snapshot(1, 0), level(3, 10), snapshot(2, 20), snapshot(2, 21)], [30]))
        self.assertEqual((out["replayDiagnostics"]["duplicates"], out["replayDiagnostics"]["outOfOrder"]), (0, 2))

    def test_restarted_numbering_is_unreliable_not_silently_accepted(self):
        out = hft_exact_clock(request([snapshot(100, 0), snapshot(1, 10), level(2, 20), snapshot(101, 30)], [0, 10, 20, 30]))
        self.assertEqual([r["status"] == "emitted" for r in samples(out)], [True, False, False, True])
        self.assertIn(LIMITATION, out["limitations"])

    def test_snapshot_after_buffered_updates_waits_for_a_current_snapshot(self):
        out = hft_exact_clock(request([level(5, 0), snapshot(3, 10), snapshot(6, 20)], [10, 20]))
        self.assertEqual([r["status"] == "emitted" for r in samples(out)], [False, True])

    def test_only_identity_changes_when_no_snapshot_is_late(self):
        for c in [high_clock(), *(supplied(case["input"]) for case in cases())]:
            old, new = historical(c), hft_exact_clock(c)
            self.assertEqual({k: v for k, v in old.items() if k not in CHANGED}, {k: v for k, v in new.items() if k not in CHANGED})
            self.assertEqual((new["modelVersion"], new["replayPolicy"], new["limitations"][:-1]), (VERSION, POLICY, old["limitations"]))

    def test_random_arrival_orders_match_an_independent_replay(self):
        rng, late = random.Random(178), 0
        for _ in range(150):
            messages = []
            for seq in range(12):
                if seq == 0 or rng.random() < .3:
                    messages.append(snapshot(seq, seq * 10, str(rng.randint(95, 99)), str(rng.randint(101, 105)), rng.randint(1, 9)))
                else:
                    side = rng.choice(("bid", "ask"))
                    messages.append(level(seq, seq * 10, str(rng.randint(95, 99) if side == "bid" else rng.randint(101, 105)),
                                          rng.randint(1, 9), side))
            for _ in range(3):
                i = rng.randrange(11)
                messages[i], messages[i + 1] = messages[i + 1], messages[i]
            if rng.random() < .5:
                messages.pop(rng.randrange(12))
            c = {**request(messages, range(5, 125, 10), horizon=20, coverage=130, delays=("0", "10"), coefficient="0.5"), "depthLevels": 5}
            out = hft_exact_clock(c)
            late += out["signalByDelay"] != historical(c)["signalByDelay"]
            for delay in out["signalByDelay"]:
                squared, zero, used = Fraction(0), Fraction(0), 0
                for row in delay["samples"]:
                    if row["status"] == "no_observation_before_delay":
                        self.assertLess(int(row["sampleTimeNs"]), int(delay["observationDelayNs"]))
                        continue
                    def mid_and_imbalance(cutoff):
                        bids, asks, reliable = expected_book(messages, cutoff)
                        if not reliable or not bids or not asks:
                            return None
                        b, a = sum(bids.values()), sum(asks.values())  # at most 5 prices a side
                        return (max(bids) + min(asks)) / 2, Fraction(b - a, b + a)
                    now = mid_and_imbalance(int(row["observationCutoffNs"]))
                    self.assertEqual(row["status"] == "emitted", now is not None)
                    if now is None:
                        continue
                    self.assertEqual((fraction(row["mid"]), fraction(row["imbalance"])), now)
                    end = int(row["sampleTimeNs"]) + 20
                    later = mid_and_imbalance(end) if end <= 130 else None
                    self.assertEqual(row["label"] is None, later is None)
                    if later is None:
                        continue
                    self.assertEqual(fraction(row["label"]["midChange"]), later[0] - now[0])
                    squared += (later[0] - now[0] - now[1] / 2) ** 2
                    zero += (later[0] - now[0]) ** 2
                    used += 1
                self.assertEqual(delay["labelledCount"], used)
                if used:
                    self.assertEqual((fraction(delay["meanSquaredError"]), fraction(delay["zeroForecastMeanSquaredError"])),
                                     (squared / used, zero / used))
        self.assertGreater(late, 50)

    def test_crossed_one_sided_and_coverage_states_after_a_late_snapshot(self):
        late = [snapshot(2, 0), snapshot(1, 1), snapshot(3, 10)]
        crossed = request([*late, level(4, 20, "101")], [10, 20], horizon=10)
        rows = samples(hft_exact_clock(crossed))
        self.assertEqual((rows[0]["status"], rows[0]["labelStatus"]), ("emitted", "unavailable_book_at_label_horizon"))
        self.assertEqual(rows[1]["status"], "crossed_book_suppressed")
        self.assertTrue(hft_exact_clock(crossed)["replayDiagnostics"]["finalBookCrossed"])
        one_sided = request([*late, level(4, 20, "99", 0)], [10, 20], horizon=10)
        rows = samples(hft_exact_clock(one_sided))
        self.assertEqual((rows[0]["status"], rows[0]["labelStatus"]), ("emitted", "unavailable_book_at_label_horizon"))
        self.assertEqual(rows[1]["status"], "one_sided_book")
        # A horizon that ends exactly at the declared coverage is still inside it.
        states = [r["labelStatus"] for r in samples(hft_exact_clock(request(late, [10, 11], horizon=10, coverage=20)))]
        self.assertEqual(states, ["observed_horizon_inside_declared_coverage", "unavailable_declared_coverage_end"])

    def test_second_replay_is_counted_and_refused_before_any_work(self):
        c = request([snapshot(1, 0), level(3, 10), snapshot(2, 20)], [30])
        self.assertEqual(hft_exact_clock(c)["workBound"]["estimatedUnits"], 2 * historical(c)["workBound"]["estimatedUnits"])
        big = request([snapshot(1, 0), level(3, 10), snapshot(2, 20), *(level(n, 30) for n in range(4, 130))], range(30, 780))
        self.assertGreater(2 * historical({**big, "sampleTimesNs": big["sampleTimesNs"][:700]})["workBound"]["estimatedUnits"], MAX_WORK)
        with patch("gefi_quant.hft_exact_clock_110._historical", side_effect=AssertionError("ran")):
            with self.assertRaises(NumericalError) as error:
                hft_exact_clock({**big, "sampleTimesNs": big["sampleTimesNs"][:700]})
        self.assertEqual(error.exception.code, "REPLAY_WORK_LIMIT")

    def test_validation_proof_refusal_and_immutability(self):
        c = request([snapshot(1, 0), level(3, 10), snapshot(2, 20)], [30])
        before = deepcopy(c)
        self.assertEqual(hft_exact_clock(c), hft_exact_clock(c))
        self.assertEqual(c, before)
        for change in ({"extra": 1}, {"depthLevels": True}, {"forecastCoefficient": None}, {"sampleTimesNs": ["2", "1"]}):
            with self.assertRaises(NumericalError):
                hft_exact_clock({**c, **change})
        with self.assertRaises(NumericalError):
            hft_exact_clock([])
        blocked = hft_exact_clock({**c, "requestedAssurance": "proof_required"})
        self.assertEqual((blocked["computationStatus"], blocked["modelVersion"]), ("blocked", VERSION))


if __name__ == "__main__":
    unittest.main()
