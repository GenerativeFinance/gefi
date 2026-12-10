"""GF-M04 (#117) joint-scenario time-vintage rule: "Training changes mature one month after their origin."

Uses the registered protocol, the training stage and hand-made rows only; no development or final origin is generated
or scored. Discount-factor monotonicity is deliberately not tested: the protocol permits negative yields and declares
only the round-trip and rate-domain criterion.
"""
import json
from random import Random
import unittest

from gfm04_joint_scenarios import PROTOCOL, curve, data, sample


def row(month, regime, change):
    return {"month": month, "regime": regime, "changeBp": [change] * 4}


class JointScenarioVintage(unittest.TestCase):
    def setUp(self):
        self.plan = json.loads(PROTOCOL.read_text())
        self.origin = {"id": "o", "month": 10, "regime": "calm", "currentBp": [0, 0, 0, 0]}

    def test_maturity_boundary_is_inclusive(self):
        horizon = self.plan["horizonMonths"]
        self.assertEqual(horizon, 1)
        boundary = row(self.origin["month"] - horizon, "calm", 7)  # matures exactly at the origin: usable
        pending = row(self.origin["month"] - horizon + 1, "calm", 99)  # matures one month after the origin: not usable
        draws = sample([boundary, pending], self.origin, self.plan, Random(0))
        for method in ("pooledJoint", "conditionalJoint", "conditionalIndependent"):
            self.assertEqual(set(map(tuple, draws[method])), {(7, 7, 7, 7)}, method)

    def test_no_matured_change_for_the_regime_is_refused(self):
        rows = [row(self.origin["month"], "calm", 1), row(self.origin["month"] - 1, "stressed", 2)]
        with self.assertRaisesRegex(ValueError, "no previously matured changes for this regime"):
            sample(rows, self.origin, self.plan, Random(0))

    def test_conditional_draws_use_only_the_origin_regime(self):
        rows = [row(1, "calm", 3), row(2, "stressed", 50), row(3, "calm", 4)]
        draws = sample(rows, self.origin, self.plan, Random(1))
        self.assertLessEqual({v for path in draws["conditionalJoint"] + draws["conditionalIndependent"] for v in path}, {3, 4})
        self.assertIn(50, {v for path in draws["pooledJoint"] for v in path})  # the pooled benchmark reads both regimes

    def test_frozen_layout_gives_every_scored_origin_fully_matured_training_history(self):
        layout, horizon = self.plan["data"], self.plan["horizonMonths"]
        train = list(data(self.plan, "train"))
        self.assertEqual([r["month"] for r in train], list(range(layout["train"]["firstMonth"], layout["train"]["firstMonth"] + layout["train"]["size"])))
        last_maturity = max(r["month"] for r in train) + horizon
        for stage in ("development", "final"):
            # Read from the registered layout only: the stage's origins are not generated here.
            self.assertGreaterEqual(layout[stage]["firstMonth"], last_maturity, stage)
        self.assertLess(layout["development"]["firstMonth"] + layout["development"]["size"], layout["final"]["firstMonth"])
        self.assertEqual({r["regime"] for r in train}, {"calm", "stressed"})


    def test_registered_negative_yields_stay_supported(self):
        # "Negative yields are permitted." Training origins include negative zero rates; each parses through the
        # declared curve (round-trip and rate-domain checks) and a negative rate gives a discount factor above 1.
        self.assertIn("Negative yields are permitted.", " ".join(self.plan["limitations"]))
        train = list(data(self.plan, "train"))
        negative = [r for r in train if min(r["currentBp"]) < 0]
        self.assertTrue(negative)
        for r in negative:
            parsed = curve(self.plan, r, r["currentBp"])
            for (tenor, rate), df in zip(parsed["points"], parsed["dfs"]):
                self.assertEqual(rate < 0, df > 1, (r["id"], tenor))
        self.assertEqual(min(min(r["currentBp"]) for r in train), -50)


if __name__ == "__main__":
    unittest.main()
