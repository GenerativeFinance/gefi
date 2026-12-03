import json
import unittest

from frozen_owner_study import STUDIES
from liquidity_reference import PROFILE, liquidity_split, run_liquidity_reference


class LiquidityReferenceTests(unittest.TestCase):
    def test_replays_full_ledger_and_exact_stopped_settlement(self):
        study = run_liquidity_reference()
        self.assertEqual(study["experiment_status"], "not_run")
        self.assertEqual(len(study["observations"]), 10)
        self.assertEqual(sum(metric["matched"] for metric in study["metrics"].values()), 17)
        clustered = study["observations"][1]["observed"]
        self.assertEqual(clustered["firstUnmetObligation"]["gapMinor"], "20")
        self.assertEqual(clustered["closingFreeMinor"], "20")

    def test_rejects_scenario_effective_after_information_cutoff(self):
        cases = json.loads((STUDIES / f"{PROFILE}-inputs.json").read_bytes())["cases"]
        cases[0]["input"]["scenario"]["effectiveDate"] = "2024-02-29"
        with self.assertRaisesRegex(ValueError, "future or revised feature leakage"):
            liquidity_split(cases)
