"""The frozen hand study of breakout-1.1.0, and a rule that holds for any history (#165)."""
import copy
import json
import random
import unittest
from datetime import date, timedelta
from pathlib import Path

from gefi_quant.breakout_freshness import breakout_signals_with_freshness
from reference_study import execute

SPEC = json.loads((Path(__file__).parent / "reference_studies/breakout-freshness-2026-12-28-inputs.json").read_text())


class BreakoutHandStudy(unittest.TestCase):
    def test_every_hand_check_holds(self):
        self.assertEqual(len(execute(SPEC)), 16)

    def test_a_longer_history_never_changes_what_was_known_before(self):
        rng, seen = random.Random(165), 0
        for _ in range(40):
            price, bars = 100.0, []
            for k in range(60):
                price *= 1 + rng.gauss(0, .02)
                close = round(price, 2)
                bars.append({"date": str(date(2025, 1, 1) + timedelta(k)), "high": f"{close + 1:.2f}", "low": f"{close - 1:.2f}", "close": f"{close:.2f}", "volume": str(rng.randint(0, 9))})
            data = {**copy.deepcopy(SPEC["cases"][0]["input"]), "bars": bars, "lookbackBars": 5, "outcomeHorizonBars": 4, "decisionDate": "2025-03-01", "maxAgeDays": 60}
            whole = breakout_signals_with_freshness(data)["events"]
            upto = rng.randint(10, 58)
            known, day = breakout_signals_with_freshness({**data, "asOfIndex": upto})["events"], bars[upto]["date"]
            self.assertEqual([event["eventDate"] for event in known], [event["eventDate"] for event in whole if event["eventDate"] <= day])
            for early, late in zip(known, whole):
                settled = late["stateObservedAt"] is not None and late["stateObservedAt"] <= day
                self.assertEqual((early["signalState"], early["stateObservedAt"]), (late["signalState"], late["stateObservedAt"]) if settled else ("pending", None))
                self.assertEqual(early["outcome"], late["outcome"] if late["outcome"] and late["outcome"]["availableAt"] <= day else None)
                seen += 1
        self.assertGreater(seen, 100)


if __name__ == "__main__":
    unittest.main()
