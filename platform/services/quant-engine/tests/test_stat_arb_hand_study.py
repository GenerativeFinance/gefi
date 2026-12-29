"""The frozen study of stat-arb-causal-1.0.0 with amounts worked out by hand, and a market that hardly moves (#169)."""
import copy
import json
import random
import unittest
from pathlib import Path

from gefi_quant.stat_arb_causal import stat_arb_causal
from reference_study import execute

SPEC = json.loads((Path(__file__).parent / "reference_studies/stat-arb-hand-2026-12-27-inputs.json").read_text())


class StatArbHandStudy(unittest.TestCase):
    def test_every_hand_check_holds(self):
        self.assertEqual(len(execute(SPEC)), 12)

    def test_a_market_that_grows_evenly_gives_huge_betas_and_no_trade(self):
        # The fit has nothing to hold on to: only the last printed digit of the market changes its return.
        rng, largest = random.Random(169), 0
        for _ in range(20):
            data = copy.deepcopy(SPEC["cases"][0]["input"])
            data["market"] = [f"{100 * 1.001 ** k:.10f}" for k in range(30)]
            for asset in data["assets"]:
                asset["prices"] = [f"{rng.uniform(90, 110):.2f}" for _ in range(30)]
            fold = stat_arb_causal(data)["folds"][0]
            largest = max(largest, *(abs(fit["beta"]) for fit in fold["fits"].values()))
            self.assertEqual({row["reason"] for row in fold["rows"]} - {"awaiting_delayed_signal", "no_two_sided_signal"}, {"beta_exposure_limit"})
            self.assertTrue(all(row["weights"] == {} for row in fold["rows"]))
        self.assertGreater(largest, 1e6)


if __name__ == "__main__":
    unittest.main()
