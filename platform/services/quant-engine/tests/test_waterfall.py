import copy
from fractions import Fraction
import json
from pathlib import Path
import random
import unittest

from gefi_quant.cash import NumericalError
from gefi_quant.waterfall import distribute_waterfall
from record_model_evidence import assert_subset

CASES = json.loads(Path(__file__).with_name("waterfall-fixtures.json").read_text())[
    "cases"
]


class WaterfallTests(unittest.TestCase):
    def test_hand_preference_conversion_cap_and_priority(self):
        for case in CASES:
            result = distribute_waterfall(case["input"])
            assert_subset(case["expected"], result, 0)
            self.assertEqual(result["conservationResidualMinor"], "0")
            self.assertEqual(result["exactConservationResidualMinor"]["numerator"], "0")

    def test_breakpoint_neighbors_and_continuity(self):
        previous = None
        for proceeds in [199, 200, 201]:
            config = copy.deepcopy(CASES[0]["input"])
            config["proceedsMinor"] = str(proceeds)
            result = distribute_waterfall(config)
            payouts = [
                Fraction(
                    int(r["payoutExactMinor"]["numerator"]),
                    int(r["payoutExactMinor"]["denominator"]),
                )
                for r in result["classes"]
            ]
            if previous is not None:
                self.assertTrue(all(0 <= a - b <= 1 for a, b in zip(payouts, previous)))
            previous = payouts
        config["proceedsMinor"] = "200"
        self.assertEqual(
            distribute_waterfall(config)["classes"][1]["election"], "preference"
        )

    def test_seeded_conservation_and_caps(self):
        rng = random.Random(35)
        for _ in range(100):
            config = copy.deepcopy(CASES[2]["input"])
            config["proceedsMinor"] = str(rng.randrange(0, 10000))
            result = distribute_waterfall(config)
            amounts = [int(r["payoutMinor"]) for r in result["classes"]]
            self.assertEqual(sum(amounts), int(config["proceedsMinor"]))
            self.assertGreaterEqual(min(amounts), 0)
            self.assertLessEqual(amounts[1], 200)

    def test_missing_and_impossible_rights(self):
        for mutate in [
            lambda c: c["classes"][1].pop("conversionRight"),
            lambda c: c.update(proceedsMinor="-1"),
            lambda c: c["classes"][1].update(participationCapMultiplePpm=2000000),
            lambda c: c["classes"][1].update(kind="unknown"),
        ]:
            config = copy.deepcopy(CASES[0]["input"])
            mutate(config)
            with self.assertRaises(NumericalError):
                distribute_waterfall(config)


if __name__ == "__main__":
    unittest.main()
