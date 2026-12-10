from fractions import Fraction
import json
from random import Random
import unittest

from gfm02_regime_distribution import PROTOCOL, allocation, data, distributions, weighted


class PortfolioRegimeTests(unittest.TestCase):
    def setUp(self):
        self.plan = json.loads(PROTOCOL.read_text())

    def test_fixed_constraint(self):
        rows = allocation(self.plan)["weights"]
        self.assertEqual([row["weight"] for row in rows], [
            {"numerator": "3", "denominator": "5"}, {"numerator": "2", "denominator": "5"},
        ])
        self.assertEqual(weighted((Fraction(3, 5), Fraction(2, 5)), (-100, 100)), -20)
        with self.assertRaises(ValueError):
            weighted((Fraction(3, 5), Fraction(2, 5)), (-10_001, 100))

    def test_joint_draws_keep_pairs_and_future_rows_cannot_enter(self):
        rows = [
            {"month": 1, "stressed": True, "returnsBp": [-900, -450]},
            {"month": 2, "stressed": True, "returnsBp": [50, 25]},
            {"month": 3, "stressed": True, "returnsBp": [1000, 1000]},
        ]
        forecast = distributions(rows, {"month": 3, "stressed": True}, 96, Random(45))
        self.assertEqual(set(forecast["conditionalJoint"]), {(-900, -450), (50, 25)})
        self.assertGreater(len(set(forecast["conditionalIndependent"])), len(set(forecast["conditionalJoint"])))

    def test_time_population(self):
        cohorts = {name: list(data(self.plan, name)) for name in ("train", "development", "final")}
        self.assertLess(cohorts["train"][-1]["month"], cohorts["development"][0]["month"])
        self.assertLess(cohorts["development"][-1]["month"], cohorts["final"][0]["month"])
