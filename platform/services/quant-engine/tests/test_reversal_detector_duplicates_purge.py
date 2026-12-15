"""GF-M54 duplicate-event handling and purged-label evidence against independent restatements (Refs #166).

Duplicate events.
* Labels: at most one label per (bar, direction); a top is voided by any higher close before its confirmation
  (bottoms symmetric), so a run of rising highs yields one top at the peak, and an equal high is not a new top.
* Signals: reversal-detector-1.0.0 treats every signal bar at or above the threshold as its own event. Recall
  counts each turning point once however many signals match it, but precision counts every matching signal as a
  hit and every signal opens its own trade. Repeated signals for one reversal therefore keep precision at 1.0 while
  doubling trades. This file pins that declared behaviour exactly and records the gap against a one-to-one matched
  precision (each turning point credits at most one signal) as a finding. The producer is pinned by the
  declaration and the retained purged replay, so a one-to-one policy needs a successor version (owner decision).

Purged-label evidence.
* An independent brute-force purge: a training bar is kept exactly when its target window [t-prior, t+horizon]
  is disjoint from the window of every test bar and it is not within `embargo` bars after a test partition; the
  purged and embargoed counts match bar by bar, over 200 seeded layouts with tests first, last, in the middle,
  repeated, and with gaps.
* Without purging, the same layouts do have overlapping windows, so a zero overlap count is not vacuous.
* The training base rate counts only labels confirmed before their own training partition ends.

Test code only; `gefi_quant.reversal_detector` is unchanged.
"""
import copy
import random
import unittest

from gefi_quant.cash import NumericalError
from gefi_quant.reversal_detector import overlapping_target_windows, purge, reversal_detector, turning_points
from test_reversal_detector import config


def one_to_one_precision(result, signals, tolerance):
    """Each test turning point credits at most one signal (the nearest, then the earliest)."""
    events = [(t, s["direction"]) for t, s in enumerate(signals)
              if s is not None and float(s["probability"]) >= float(result["evaluation"]["threshold"])
              and t in result["_scored"]]
    labels = [(l["bar"], l["direction"]) for l in result["labels"] if l["bar"] in result["_test"]]
    used, hits = set(), 0
    for bar, direction in labels:
        near = sorted((abs(t - bar), t) for t, d in events if d == direction and abs(t - bar) <= tolerance and t not in used)
        if near:
            used.add(near[0][1])
            hits += 1
    return hits / len(events) if events else None


def run(c):
    out = reversal_detector(c)
    test = {t for p in c["partitions"] if p["role"] == "test" for t in range(p["start"], p["end"])}
    out["_test"] = test
    out["_scored"] = {t for t in test if t >= c["features"]["lookbackBars"] and c["signals"][t] is not None}
    return out


def brute_purge(layout, n, prior, horizon, embargo):
    tests = [range(p["start"], p["end"]) for p in layout if p["role"] == "test"]
    test_windows = [(s - prior, s + horizon) for r in tests for s in r]
    out = {}
    for p in layout:
        kept, purged, embargoed = [], 0, 0
        for t in range(p["start"], p["end"]):
            if p["role"] == "train":
                if any(t - prior <= hi and lo <= t + horizon for lo, hi in test_windows):
                    purged += 1
                    continue
                if any(r.stop <= t < r.stop + embargo for r in tests):
                    embargoed += 1
                    continue
            kept.append(t)
        out[p["id"]] = (kept, purged, embargoed)
    return out


def layout(rng, n):
    cuts = sorted(rng.sample(range(5, n - 5), rng.randint(2, 5)))
    bounds, parts = [0] + cuts + [n], []
    roles = ["test"] + ["train"] * (len(bounds) - 2)
    rng.shuffle(roles)
    if "train" not in roles:
        roles[0] = "train"
    for i, (a, b) in enumerate(zip(bounds, bounds[1:])):
        if rng.random() < 0.2 and b - a > 3:
            a += rng.randint(1, 2)  # leave an uncovered gap
        parts.append({"id": f"p{i}", "role": roles[i], "start": a, "end": b})
    return parts


class DuplicateEvents(unittest.TestCase):
    def test_labels_are_unique_and_voided_by_a_higher_close_before_confirmation(self):
        rng = random.Random(166)
        for _ in range(50):
            prices = [100.0]
            for _ in range(120):
                prices.append(prices[-1] * (1 + rng.uniform(-0.03, 0.03)))
            labels = turning_points(prices, 0.02, rng.randint(1, 5), rng.randint(2, 10))
            keys = [(l["bar"], l["direction"]) for l in labels]
            self.assertEqual(len(keys), len(set(keys)))
            for l in labels:
                between = prices[l["bar"] + 1:l["confirmationBar"] + 1]
                if l["direction"] == "top":
                    self.assertTrue(all(p <= prices[l["bar"]] for p in between), l)
                else:
                    self.assertTrue(all(p >= prices[l["bar"]] for p in between), l)
        # A run of rising highs is one reversal at its peak; an equal later high is not a second top.
        self.assertEqual([(l["bar"], l["direction"]) for l in turning_points([10, 11, 12, 13, 13, 12, 11, 10], 0.1, 2, 6)],
                         [(3, "top")])

    def test_declared_policy_counts_every_repeated_signal_and_finding_against_one_to_one(self):
        base = config()
        first = run(base)["evaluation"]["overall"]
        self.assertEqual((first["signals"], first["turningPoints"], first["precision"], first["recall"], first["completeTrades"]),
                         (6, 6, 1.0, 1.0, 5))
        doubled = copy.deepcopy(base)
        strong = [t for t, s in enumerate(base["signals"]) if s["probability"] == "0.9"]
        for t in strong:
            if t + 1 < len(doubled["signals"]):
                doubled["signals"][t + 1] = dict(doubled["signals"][t])
        out = run(doubled)
        ev = out["evaluation"]
        self.assertEqual((ev["overall"]["signals"], ev["overall"]["turningPoints"], ev["overall"]["recall"],
                          ev["overall"]["missedReversals"]), (12, 6, 1.0, 0))
        # Declared v1.0.0 behaviour: every repeated signal is a precision hit and opens its own trade.
        self.assertEqual(ev["overall"]["precision"], 1.0)
        self.assertEqual(ev["overall"]["completeTrades"] + ev["overall"]["incompleteTrades"], 12)
        self.assertEqual(sorted(ev["leadLag"]["values"]), [0] * 6 + [1] * 6)
        # Finding: matched one-to-one, half of these signals are duplicates.
        self.assertEqual(one_to_one_precision(out, doubled["signals"], 1), 0.5)
        self.assertEqual(one_to_one_precision(run(base), base["signals"], 1), 1.0)
        # Repeats outside the tolerance are already false positives under the declared policy.
        apart = copy.deepcopy(base)
        for t in strong:
            if t + 2 < len(apart["signals"]):
                apart["signals"][t + 2] = dict(apart["signals"][t])
        self.assertEqual(run(apart)["evaluation"]["overall"]["precision"], 0.5)

    def test_duplicate_partition_ids_are_refused(self):
        with self.assertRaises(NumericalError) as caught:
            purge([{"id": "a", "role": "train", "start": 0, "end": 30}, {"id": "a", "role": "test", "start": 30, "end": 60}],
                  60, 3, 6, 0)
        self.assertEqual(caught.exception.code, "DUPLICATE_ID")


class PurgedLabels(unittest.TestCase):
    def test_purge_matches_an_independent_brute_force_over_seeded_layouts(self):
        rng = random.Random(54)
        overlapping_without_purge = 0
        for _ in range(200):
            n = rng.randint(30, 90)
            parts = layout(rng, n)
            prior, horizon, embargo = rng.randint(0, 6), rng.randint(0, 8), rng.randint(0, 4)
            got = {p["id"]: p for p in purge(parts, n, prior, horizon, embargo)}
            want = brute_purge(parts, n, prior, horizon, embargo)
            for pid, (kept, purged, embargoed) in want.items():
                self.assertEqual((got[pid]["bars"], got[pid]["purgedBars"], got[pid]["embargoedBars"]),
                                 (kept, purged, embargoed), (parts, prior, horizon, embargo, pid))
            self.assertEqual(overlapping_target_windows(list(got.values()), prior, horizon), 0)
            unpurged = [{**p, "bars": list(range(p["start"], p["end"]))} for p in parts]
            overlapping_without_purge += overlapping_target_windows(unpurged, prior, horizon) > 0
        self.assertGreater(overlapping_without_purge, 100)  # the zero above is not vacuous

    def test_training_base_rate_counts_only_labels_confirmed_inside_their_partition(self):
        c = config()
        n = len(c["prices"])
        # A training partition that ends while its last label is still unconfirmed, followed by an uncovered gap.
        # The zigzag's bottom at bar 24 is confirmed at bar 27, after a training partition ending at bar 26.
        c["partitions"] = [{"id": "train", "role": "train", "start": 0, "end": 26},
                           {"id": "test", "role": "test", "start": 44, "end": n}]
        out = reversal_detector(c)
        parts = {p["id"]: p for p in purge(c["partitions"], n, 3, 6, c["embargoBars"])}
        usable = [t for t in parts["train"]["bars"] if t >= c["features"]["lookbackBars"]]
        late = [l for l in out["labels"] if l["bar"] in usable and l["confirmationBar"] >= 26]
        self.assertTrue(late, "the layout must contain a training label confirmed after its partition ends")
        counted = sum(1 for l in out["labels"] if l["bar"] in usable and l["confirmationBar"] < 26)
        self.assertEqual(out["trainingBaseRate"], counted / len(usable))
        self.assertNotEqual(out["trainingBaseRate"], (counted + len(late)) / len(usable))


if __name__ == "__main__":
    unittest.main()
