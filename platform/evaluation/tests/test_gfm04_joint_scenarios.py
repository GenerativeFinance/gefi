import json
from random import Random
import unittest

from gfm04_joint_scenarios import PROTOCOL, curve, energy, sample
from gefi_quant.yield_curve import forward_implied


class YieldScenarioTests(unittest.TestCase):
    def setUp(self):
        self.plan = json.loads(PROTOCOL.read_text())
        self.origin = {"id": "case", "month": 2, "regime": "calm", "currentBp": [-100, -100, -100, -100]}

    def test_negative_rates_and_forward_without_extrapolation(self):
        example = curve(self.plan, self.origin, self.origin["currentBp"])
        self.assertTrue(all(df > 1 for df in example["dfs"]))
        forward = forward_implied(example, 1, [12, 240])
        self.assertAlmostEqual(float(forward[12] * 10_000), -100)
        self.assertIsNone(forward[240])

    def test_joint_sample_is_a_mature_row_not_a_marginal_mix(self):
        old = {"month": 1, "regime": "calm", "changeBp": [1, 2, 3, 4]}
        future = {"month": 2, "regime": "calm", "changeBp": [10, 20, 30, 40]}
        result = sample([old, future], self.origin, self.plan, Random(2))
        self.assertEqual(result["conditionalJoint"], [[-99, -98, -97, -96]] * self.plan["draws"])

    def test_energy_exact_small_examples(self):
        self.assertEqual(energy([[0], [2]], [1]), 0.5)
        self.assertEqual(energy([[0, 0]], [3, 4]), 5)
