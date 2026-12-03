from copy import deepcopy
import json
import unittest

from portfolio_optimiser_reference import PROFILE, STUDIES, portfolio_split, run_portfolio_reference


class PortfolioOptimiserReferenceTests(unittest.TestCase):
    def test_replays_all_exact_owner_cases_and_keeps_gf_m02_unexecuted(self):
        study = run_portfolio_reference()
        self.assertEqual(study["status"], "passed")
        self.assertEqual(study["experiment_status"], "not_run")
        self.assertEqual(len(study["observations"]), 10)
        self.assertEqual(sum(metric["matched"] for metric in study["metrics"].values()), 15)
        self.assertEqual(study["observations"][0]["observed"]["weights"][0]["weight"],
                         {"numerator": "9", "denominator": "13"})

    def test_rejects_unavailable_covariance_before_the_producer_runs(self):
        cases = json.loads((STUDIES / f"{PROFILE}-inputs.json").read_bytes())["cases"]
        changed = deepcopy(cases)
        changed[0]["input"]["market"]["covarianceAsOfDate"] = "2026-01-02"
        with self.assertRaisesRegex(ValueError, "future or revised feature leakage"):
            portfolio_split(changed)
