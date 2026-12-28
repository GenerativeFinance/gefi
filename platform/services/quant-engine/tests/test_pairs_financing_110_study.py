"""The frozen study of pairs-financing-ledger-1.1.0, and where it differs from 1.0.0 (#170)."""
import copy
import json
import math
import random
import unittest
from pathlib import Path

from gefi_quant.pairs_financing import pairs_financing as earlier
from gefi_quant.pairs_financing_110 import pairs_financing, text
from reference_study import execute

STUDY = "pairs-financing-110-2026-12-27"
SPEC = json.loads((Path(__file__).parent / f"reference_studies/{STUDY}-inputs.json").read_text())


def walk(rng, bars=80, lookback=10):
    """An ordinary pair: a random walk and a second price that returns to a line on it. Prices in cents."""
    x, y, gap = [rng.uniform(40, 90)], [], 0.0
    while len(x) < bars:
        x.append(max(1.0, x[-1] + rng.gauss(0, 1)))
    slope = rng.choice([1, 0.6, -0.4])
    for value in x:
        gap = 0.7 * gap + rng.gauss(0, 1)
        y.append(max(1.0, 70 + slope * value + gap))
    data = copy.deepcopy(SPEC["cases"][0]["input"])
    data.update(maxEntryGrossNotional=rng.choice(["150", "1000"]))
    data["signal"].update(y=[f"{v:.2f}" for v in y], x=[f"{v:.2f}" for v in x], formation={"start": 0, "end": 25}, evaluation={"start": 30, "end": bars},
                          lookbackBars=lookback, thresholds={"entryZ": "1.5", "exitZ": "0.25", "stopZ": "4"}, fillDelayBars=rng.choice([1, 2]))
    data["terms"] = {leg: {"borrowAvailable": [rng.random() > 0.03 for _ in range(bars)], "borrowPerBar": [rng.choice(["0.0001", "0.0003"]) for _ in range(bars)],
                           "fundingPerBar": ["0.0002"] * bars} for leg in ("y", "x")}
    return data


class PairsFinancing110Study(unittest.TestCase):
    def close(self, before, after, place):
        if isinstance(before, dict):
            for key, value in before.items():
                if key not in ("modelVersion", "configurationSha256"):
                    self.close(value, after[key], f"{place}.{key}")
        elif isinstance(before, list):
            self.assertEqual(len(before), len(after), place)
            for i, (a, b) in enumerate(zip(before, after)):
                self.close(a, b, f"{place}.{i}")
        elif isinstance(before, float):
            self.assertTrue(math.isclose(before, float(after), rel_tol=1e-8, abs_tol=1e-8), (place, before, after))
        else:
            self.assertEqual(before, after, place)

    def test_every_hand_check_holds(self):
        self.assertEqual(len(execute(SPEC)), 17)

    def test_ordinary_pairs_give_the_schedule_and_the_amounts_of_the_earlier_version(self):
        rng, seen = random.Random(170), {"simulated_closed": 0, "refused_borrow": 0, "refused_exposure": 0, "borrow_recalled": 0}
        for run in range(60):
            data = walk(rng)
            before, after = earlier(data), pairs_financing(data)
            for key in ("trades", "rows", "summary"):
                self.close(before[key], after[key], f"{run}.{key}")
            for trade in after["trades"]:
                seen[trade["status"]] += 1
                seen["borrow_recalled"] += trade.get("exitReason") == "borrow_recalled"
        self.assertTrue(all(count > 5 for count in seen.values()), seen)

    def test_a_price_that_never_moves_gives_no_hedge(self):
        rng, before = random.Random(5), 0
        for _ in range(150):
            data = walk(rng)
            still = f"{rng.uniform(1, 500):.2f}"
            data["signal"]["x"][20:] = [still] * 60
            before += bool(earlier(data)["trades"])
            result = pairs_financing(data)
            self.assertEqual((result["trades"], result["summary"]["netPnl"]), ([], "0"))
            self.assertEqual({row["action"] for row in result["decisions"]}, {"no_fit_x_constant"})
        self.assertGreater(before, 5)  # 1.0.0 is kept, with this fault

    def test_amounts_are_written_out_in_full(self):
        from fractions import Fraction as F
        self.assertEqual([text(v) for v in (F(0), F(-1, 8), F(62), F(1, 10**12), F(-1234567, 100))], ["0", "-0.125", "62", "0.000000000001", "-12345.67"])


if __name__ == "__main__":
    unittest.main()
