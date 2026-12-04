import copy
from datetime import date, timedelta
import json
from pathlib import Path
import random
import unittest

from gefi_quant.breakout import breakout_signals
from gefi_quant.cash import NumericalError
from record_model_evidence import assert_subset

CASES = json.loads(Path(__file__).with_name("breakout-fixtures.json").read_text())["cases"]
FROZEN = ("eventDate", "direction", "levelPrice", "closePrice", "distance", "volumeRatio", "volatilityRegimeIndex")


def regime_series(n, seed):
    """Calm first half, volatile second half; every bar is internally consistent."""
    rng, p, bars = random.Random(seed), 100.0, []
    for i in range(n):
        vol = 0.005 if i < n // 2 else 0.03
        p *= 1 + rng.gauss(0, vol)
        spread = p * vol * rng.uniform(0.2, 1.0)
        close = round(p, 4)
        bars.append({"date": (date(2026, 1, 1) + timedelta(days=i)).isoformat(),
                     "high": f"{close + round(spread, 4):.4f}", "low": f"{max(0.01, close - round(spread, 4)):.4f}",
                     "close": f"{close:.4f}", "volume": str(rng.randint(500, 3000))})
    return bars


def config(bars, **kw):
    c = copy.deepcopy(CASES[0]["input"])
    c.update({"bars": bars, "lookbackBars": 10, "confirmationBars": 2, "outcomeHorizonBars": 5,
              "volatilityRegimeUpperBounds": ["0.01"], **kw})
    return c


class BreakoutTests(unittest.TestCase):
    def test_hand_replay(self):
        for case in CASES:
            with self.subTest(case=case["id"]):
                assert_subset(case["expected"], breakout_signals(case["input"]), 0)

    def test_pre_event_levels_freeze_and_states_appear_only_when_observable(self):
        bars = regime_series(240, 53)
        full = breakout_signals(config(bars))
        self.assertGreater(len(full["events"]), 5)
        index = {b["date"]: i for i, b in enumerate(bars)}
        for k in (60, 119, 180, 239):
            replay = breakout_signals(config(bars, asOfIndex=k))
            past = [e for e in full["events"] if index[e["eventDate"]] <= k]
            self.assertEqual([[e[f] for f in FROZEN] for e in past], [[e[f] for f in FROZEN] for e in replay["events"]])
            for early, late in zip(replay["events"], past):
                if late["stateObservedAt"] is not None and index[late["stateObservedAt"]] <= k:
                    self.assertEqual(early["signalState"], late["signalState"])
                else:
                    self.assertEqual(early["signalState"], "pending")
                if late["outcome"] is None or index[late["outcome"]["availableAt"]] > k:
                    self.assertIsNone(early["outcome"])
        for e in full["events"]:
            if e["stateObservedAt"] is not None:
                delay = index[e["stateObservedAt"]] - index[e["eventDate"]]
                self.assertTrue(1 <= delay <= 2)
                if e["signalState"] == "confirmed":
                    self.assertEqual(delay, 2)
            if e["outcome"] is not None:
                self.assertEqual(index[e["outcome"]["availableAt"]] - index[e["eventDate"]], 5)

    def test_future_bars_cannot_change_frozen_event_fields(self):
        bars = regime_series(150, 8)
        base = breakout_signals(config(bars))["events"]
        cut = 100
        changed = copy.deepcopy(bars)
        for b in changed[cut + 1:]:
            for k in ("high", "low", "close"):
                b[k] = f"{float(b[k]) * 1.5:.4f}"
            b["volume"] = "99999"
        other = breakout_signals(config(changed))["events"]
        keep = lambda events: [[e[f] for f in FROZEN] for e in events if e["eventDate"] <= bars[cut]["date"]]
        self.assertEqual(keep(base), keep(other))

    def test_duplicates_suppressed_opposite_directions_overlap(self):
        steady = [{"date": (date(2026, 3, 1) + timedelta(days=i)).isoformat(), "high": f"{10 + i}.5", "low": f"{10 + i}.0",
                   "close": f"{10 + i}.4", "volume": "100"} for i in range(12)]
        r = breakout_signals(config(steady, lookbackBars=3, confirmationBars=3, outcomeHorizonBars=3))
        ups = [e for e in r["events"] if e["direction"] == "up"]
        # Each event suppresses later crossings until resolution, so events are spaced by confirmation.
        index = {b["date"]: i for i, b in enumerate(steady)}
        starts = [index[e["eventDate"]] for e in ups]
        self.assertTrue(all(b - a >= 3 for a, b in zip(starts, starts[1:])))
        self.assertGreater(r["suppressedDuplicateCrossings"], 0)
        hand = breakout_signals(CASES[0]["input"])
        self.assertEqual({e["direction"] for e in hand["events"]}, {"up", "down"})

    def test_volatility_regimes_and_volume_filter_reported_separately(self):
        r = breakout_signals(config(regime_series(300, 3), minimumVolumeRatio="1.2"))
        regimes = {row["regimeIndex"] for row in r["metrics"]["byVolatilityRegime"]}
        self.assertEqual(regimes, {0, 1})
        self.assertLessEqual(r["metrics"]["volumeQualified"]["events"], r["metrics"]["all"]["events"])
        self.assertEqual(r["confirmationScore"]["status"], "unavailable")

    def test_invalid_inputs_and_assurance(self):
        c = copy.deepcopy(CASES[0]["input"])
        c["requestedAssurance"] = "proof_required"
        self.assertEqual(breakout_signals(c)["code"], "UNSUPPORTED_CAPABILITY")
        for mutate in (lambda x: x["bars"][2].update(close="11"),
                       lambda x: x["bars"][3].update(date="2027-02-02"),
                       lambda x: x.update(duplicatePolicy="keep_all"),
                       lambda x: x.update(outcomeHorizonBars=1),
                       lambda x: x.update(volatilityRegimeUpperBounds=["0.05", "0.01"]),
                       lambda x: x.update(asOfIndex=99)):
            bad = copy.deepcopy(CASES[0]["input"])
            mutate(bad)
            with self.assertRaises(NumericalError):
                breakout_signals(bad)


if __name__ == "__main__":
    unittest.main()
