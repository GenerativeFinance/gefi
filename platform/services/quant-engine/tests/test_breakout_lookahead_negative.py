"""GF-M53 detection timing and look-ahead: hand-traced negative fixtures, each proven to catch a leak (Refs #165).

`breakout-lookahead-negative-fixtures.json` is one 14-bar hand series replayed at seven as-of bars. Each case
states which timing rule it guards: the trigger bar is excluded from its own level, an event appears on its own
close and not before, confirmation needs both closes, outcomes appear exactly at event + horizon, a failure is
invisible before its observing close, and same-direction duplicates are suppressed through the inclusive
resolution bar.

A fixture that no leaky implementation could fail proves nothing. So this file also builds seven deliberately
leaky variants of the producer in memory: the source of `gefi_quant/breakout.py` with one substitution, executed
as a separate module. Nothing on disk changes. Every variant must fail at least one fixture, and every fixture
must catch at least one variant.

Test code only; `gefi_quant.breakout` is unchanged.
"""
import copy
import json
from pathlib import Path
import types
import unittest

import gefi_quant.breakout as producer
from record_model_evidence import assert_subset

FIXTURES = json.loads(Path(__file__).with_name("breakout-lookahead-negative-fixtures.json").read_text())["cases"]
SOURCE = Path(producer.__file__).read_text()

# (name, exact source text, leaky replacement). Each mimics a plausible look-ahead or timing slip.
LEAKS = (
    ("level_includes_trigger_bar", "prior = bars[t - lookback:t]", "prior = bars[t - lookback + 1:t + 1]"),
    ("detects_on_next_close", 'close = bars[t]["close"]', 'close = bars[t + 1]["close"] if t + 1 < n else bars[t]["close"]'),
    ("confirms_one_bar_early", "if k == confirm:", "if k == confirm - 1 or k == confirm:"),
    ("outcome_dated_one_bar_early", '"availableAt": when[t + horizon]', '"availableAt": when[t + horizon - 1]'),
    ("duplicate_window_exclusive", "active[direction] >= t", "active[direction] > t"),
    ("as_of_filters_events_not_bars",
     "when, bars = when[:as_of + 1], bars[:as_of + 1]\n    events, suppressed = detect(c, when, bars)",
     "events, suppressed = detect(c, when, bars)\n    events = [e for e in events if e[\"t\"] <= as_of]\n"
     "    suppressed = suppressed\n    when = when[:as_of + 1]"),
    ("pending_event_stops_suppressing", "active[direction] = n if resolved_at is None else resolved_at",
     "active[direction] = t if resolved_at is None else resolved_at"),
)


def leaky(old, new):
    assert SOURCE.count(old) == 1, old
    module = types.ModuleType("gefi_quant._breakout_leak")
    module.__package__ = "gefi_quant"
    exec(compile(SOURCE.replace(old, new), "<leaky breakout>", "exec"), module.__dict__)
    return module.breakout_signals


def passes(function, case):
    try:
        assert_subset(case["expected"], function(copy.deepcopy(case["input"])), 0)
    except (AssertionError, KeyError, IndexError):
        return False
    return True


class BreakoutNegativeFixtures(unittest.TestCase):
    def test_every_fixture_holds_for_the_producer(self):
        for case in FIXTURES:
            with self.subTest(case=case["id"]):
                assert_subset(case["expected"], producer.breakout_signals(copy.deepcopy(case["input"])), 0)

    def test_every_leak_is_caught_and_every_fixture_catches_one(self):
        caught_by = {case["id"]: [] for case in FIXTURES}
        for name, old, new in LEAKS:
            function = leaky(old, new)
            failing = [case["id"] for case in FIXTURES if not passes(function, case)]
            with self.subTest(leak=name):
                self.assertTrue(failing, f"{name} passes every negative fixture")
            for cid in failing:
                caught_by[cid].append(name)
        for cid, names in caught_by.items():
            with self.subTest(case=cid):
                self.assertTrue(names, f"{cid} catches no leak, so it proves nothing")

    def test_fixture_outputs_are_prefix_consistent(self):
        # Each as-of case equals the full run truncated at that bar, with states and outcomes reset to what was
        # observable then. This ties the fixtures to each other, not only to the hand values.
        full = next(c for c in FIXTURES if c["input"]["asOfIndex"] is None)["expected"]["events"]
        dates = [b["date"] for b in FIXTURES[0]["input"]["bars"]]
        for case in FIXTURES:
            k = case["input"]["asOfIndex"]
            if k is None:
                continue
            expected = []
            for e in full:
                if dates.index(e["eventDate"]) > k:
                    continue
                seen = dict(e)
                if seen["stateObservedAt"] is not None and dates.index(seen["stateObservedAt"]) > k:
                    seen.update(signalState="pending", stateObservedAt=None)
                if seen["outcome"] is not None and dates.index(seen["outcome"]["availableAt"]) > k:
                    seen["outcome"] = None
                expected.append(seen)
            with self.subTest(case=case["id"]):
                self.assertEqual(case["expected"]["events"], expected)


if __name__ == "__main__":
    unittest.main()
