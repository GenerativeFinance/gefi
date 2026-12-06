from copy import deepcopy
import json
import unittest

from portable_reference_replay import STUDIES, compare_observations, run_profile


FUND = "fund-pme-2026-12-04"
STAT_ARB = "stat-arb-deterministic-2026-12-04"


def observations(profile):
    return json.loads((STUDIES / f"{profile}-observed.json").read_bytes())["cases"]


class PortableReferenceReplayTests(unittest.TestCase):
    def test_runs_both_producers_against_the_frozen_inputs(self):
        for profile, case_count, bound_count in ((FUND, 8, 1), (STAT_ARB, 4, 2)):
            result = run_profile(profile)
            self.assertEqual(len(result["observations"]), case_count)
            self.assertEqual(len(result["comparisons"]), bound_count)

    def test_reported_cross_runtime_values_remain_visible(self):
        archived = observations(FUND)
        fresh = deepcopy(archived)
        alpha = fresh[1]["observed"]["net"]["directAlpha"]
        alpha["directAlphaContinuous"] = -0.09531017980498292  # #440 macOS observation.
        exact, differences = compare_observations(FUND, archived, fresh)
        self.assertFalse(exact)
        self.assertEqual(differences[0]["observed"], alpha["directAlphaContinuous"])
        self.assertNotEqual(differences[0]["observedMinusArchived"], 0)

        archived = observations(STAT_ARB)
        fresh = deepcopy(archived)
        fits = fresh[0]["observed"]["folds"][0]["fits"]
        fits["a2"]["pValueMeanReversion"] = 3.7866487723192677e-11
        fits["a4"]["pValueMeanReversion"] = 0.7391778739259084
        exact, differences = compare_observations(STAT_ARB, archived, fresh)
        self.assertFalse(exact)
        self.assertEqual([item["observed"] for item in differences],
                         [3.7866487723192677e-11, 0.7391778739259084])
        self.assertTrue(all(0 < abs(item["observedMinusArchived"]) <= item["absoluteTolerance"]
                            for item in differences))

    def test_rejects_out_of_budget_values_and_changed_decisions(self):
        archived = observations(STAT_ARB)
        fresh = deepcopy(archived)
        fits = fresh[0]["observed"]["folds"][0]["fits"]
        fits["a2"]["pValueMeanReversion"] += 1e-12
        with self.assertRaisesRegex(ValueError, "tolerance exceeded"):
            compare_observations(STAT_ARB, archived, fresh)

        fresh = deepcopy(archived)
        decision = fresh[0]["observed"]["folds"][0]["multipleTesting"]["none"]
        decision["candidates"] += 1
        with self.assertRaisesRegex(ValueError, "outside the declared paths"):
            compare_observations(STAT_ARB, archived, fresh)
        with self.assertRaisesRegex(ValueError, "population"):
            compare_observations(STAT_ARB, archived, fresh[1:])
