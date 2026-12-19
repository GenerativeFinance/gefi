"""GF-M02 (#115) held-out comparison of the retained final attempt, read back as recorded.

Read-only: the final attempt bytes are pinned by SHA-256 so any rewrite fails, and the reported primary metric is held
to the held-out block it summarises. Per-universe rows are not retained, so the mean and bootstrap interval are not
recomputed here; doing so would mean regenerating the seeded population, which this check must not do. The outcome is
synthetic-data evidence only; empirical performance on permitted data is not run.
"""
import hashlib
import json
import unittest
from pathlib import Path

FINAL = Path(__file__).resolve().parents[1] / "results" / "gfm02-min-variance" / "final-attempt-1.json"
FINAL_SHA256 = "ad9d5bed23ae15146e6d496f834b9d98b4d05ce56dc37b8d93b0ac239202f9e0"


class Gfm02HeldoutReadbackTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.raw = FINAL.read_bytes()
        cls.record = json.loads(cls.raw)
        cls.holdout = cls.record["holdout"]

    def test_retained_bytes_are_unchanged(self):
        self.assertEqual(hashlib.sha256(self.raw).hexdigest(), FINAL_SHA256)
        self.assertEqual((self.record["stage"], self.record["attempt"], self.record["treeDirty"]), ("final", 1, False))
        self.assertEqual((self.record["experimentId"], self.record["protocolVersion"]), ("GF-M02", "v1"))

    def test_primary_metric_is_the_heldout_mean_reduction_inside_its_interval(self):
        metric = self.record["metrics"]["variance-reduction"]
        self.assertEqual(metric["value"], self.holdout["meanReduction"])
        self.assertEqual(metric["value"], 0.16015599017607246)
        self.assertEqual((metric["unit"], metric["denominator"]), ("fraction", self.holdout["universes"]))
        interval = metric["interval"]
        self.assertEqual((interval["lower"], interval["upper"]), (0.08662085318919513, 0.23763576231328595))
        self.assertLess(interval["lower"], metric["value"])
        self.assertLess(metric["value"], interval["upper"])
        bootstrap = self.record["bootstrap"]
        self.assertEqual((bootstrap["clusters"], bootstrap["unit"], bootstrap["level"]), (40, "universe", 0.95))
        self.assertGreaterEqual(bootstrap["clusters"], bootstrap["minimumClusters"])
        self.assertEqual(self.record["contract"]["criterionOutcomes"]["variance-reduction"], "passed")

    def test_universe_counts_keep_the_baseline_wins_visible(self):
        h = self.holdout
        self.assertEqual((h["universes"], h["solved"]), (40, 40))
        self.assertEqual(self.record["population"]["universes"], h["universes"])
        self.assertEqual(h["universesModelBetter"], 26)
        # The equal-weight baseline was better in 14 of the 40 held-out universes.
        self.assertEqual(h["universes"] - h["universesModelBetter"], 14)
        self.assertEqual(h["universesModelBetterThanInverseVariance"], 22)
        self.assertEqual(h["universes"] - h["universesModelBetterThanInverseVariance"], 18)
        self.assertEqual(self.record["metrics"]["failed-solve-count"]["value"], 0)
        self.assertEqual(h["numericalErrors"], {})
        self.assertEqual(h["unexpected"], [])
        self.assertEqual(h["optimalityViolations"], [])

    def test_descriptive_comparisons_are_retained_as_recorded(self):
        h = self.holdout
        self.assertEqual(h["meanReductionCappedVsEqual"], 0.10330154842408452)
        self.assertEqual(h["meanReductionInverseVarianceVsEqual"], 0.12848387878817139)
        self.assertEqual(h["meanReductionModelVsInverseVariance"], 0.054617330616150456)
        interval = h["modelVsInverseVarianceInterval"]
        self.assertEqual((interval["lower"], interval["upper"]), (0.01217248698523348, 0.09714895914879247))
        self.assertLess(interval["lower"], h["meanReductionModelVsInverseVariance"])
        self.assertLess(h["meanReductionModelVsInverseVariance"], interval["upper"])
        self.assertEqual(h["meanRealisedAnnualisedVol"], {
            "capped": 0.18993556988486007, "equal": 0.20147333534744202,
            "inverseVariance": 0.187018309612073, "model": 0.18156932870565842})
        self.assertEqual((h["windowMonths"], h["ridgeMultiple"], h["rebalancesPerUniverse"]), (60, "0", 20))
        selection = self.record["selection"]
        self.assertEqual((selection["chosenWindowMonths"], selection["chosenRidgeMultiple"]), (60, "0"))

    def test_scope_limits_stay_recorded(self):
        states = self.record["contract"]["states"]
        self.assertEqual(states, {"computation": "passed", "privacy": "not_run", "proof": "not_run", "review": "unreviewed"})
        self.assertIn("meanVariance", self.record["notComputed"])
        self.assertIn("transactionCosts", self.record["notComputed"])


if __name__ == "__main__":
    unittest.main()
