"""Independent policy references supplement, not replace, the #406/#801 evidence."""
from copy import deepcopy
import json
import math
import unittest

from factor_contribution_fixture import execute_fixture, validate


class FactorContributionFixtureTests(unittest.TestCase):
    def test_precommitted_two_policy_references(self):
        report = execute_fixture()
        self.assertEqual([c["id"] for c in report["cases"]], ["policy-renormalize", "policy-exclude"])
        self.assertEqual(report["matchedChecks"], 16)
        self.assertTrue(all(x["matches"] for c in report["cases"] for x in c["checks"]))

    def test_normalization_precedes_coverage_exclusion(self):
        old, new = [c["observed"] for c in execute_fixture()["cases"]]
        self.assertEqual(old["normalisation"], new["normalisation"])
        self.assertEqual({x["factor"]: x["count"] for x in old["normalisation"]}, {"value": 3, "quality": 2})
        self.assertEqual(old["ranking"][2]["contributions"], new["ranking"][1]["contributions"])
        self.assertNotEqual(old["configurationSha256"], new["configurationSha256"])

    def test_missing_is_not_zero_and_true_zero_is_retained(self):
        old, new = [c["observed"] for c in execute_fixture()["cases"]]
        b = old["ranking"][1]
        self.assertEqual(b["id"], "B")
        self.assertEqual(b["score"], 0)
        self.assertNotIn("quality", b["contributions"])
        self.assertEqual(b["effectiveWeights"]["value"], {"numerator": "1", "denominator": "1"})
        self.assertEqual(new["excluded"][0]["availableFactors"], ["value"])

    def test_sums_and_input_immutability(self):
        for c in execute_fixture()["cases"]:
            self.assertTrue(c["inputUnchanged"])
            for row in c["observed"]["ranking"]:
                self.assertEqual(math.fsum(row["contributions"].values()), row["score"])

    def test_roundtrip_and_scope(self):
        report = execute_fixture()
        self.assertEqual(json.loads(json.dumps(report, allow_nan=False)), report)
        self.assertEqual(report["experimentStatus"], "not_run")
        self.assertTrue(all(c["input"]["evaluation"] is None for c in report["cases"]))

    def test_wrong_score_is_not_accepted(self):
        c = execute_fixture()["cases"][0]
        bad = deepcopy(c["observed"])
        bad["ranking"][0]["score"] += .01
        checks = validate({"ranking.0.score": 1.1123724356957945}, bad, 1e-12)
        self.assertFalse(checks[0]["matches"])
