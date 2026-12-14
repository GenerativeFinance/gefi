"""Exercise the GF-M25 appendix through the existing evaluation collector."""

import json
from pathlib import Path
import unittest
from unittest.mock import patch

from gfm25_transition_sensitivity import PLAN, _source, run, spin_off


RETAINED = Path(__file__).resolve().parents[1] / "results/gfm25-transition-stranded-sensitivity/appendix-v1.json"


class SpinOffTransitionSensitivityTests(unittest.TestCase):
    def test_declared_grid_and_frozen_outputs_pass(self):
        report = run()
        self.assertEqual(report["status"], "passed")
        self.assertEqual(len(report["cases"]), 12)
        self.assertEqual(sum(len(row["expected"]) for row in report["cases"]), 108)
        self.assertEqual(sum(row["matchesFrozenOutput"] is True for row in report["cases"]), 3)
        for row in report["cases"]:
            with self.subTest(case=row["id"]):
                self.assertEqual(row["observed"], row["expected"])
                self.assertEqual(row["cashBridge"]["combinedCashResidualMinor"], "0")
                self.assertEqual(row["failedChecks"], [])

    def test_outside_horizon_days_are_known_and_fee_is_unavailable(self):
        rows = {row["id"]: row for row in run()["cases"]}
        for case, segment, days, fee in (
            ("transition-tail-outside-horizon", "afterHorizon", 90, "20"),
            ("transition-starts-at-horizon-end", "afterHorizon", 90, "0"),
            ("transition-ends-at-horizon-start", "beforeHorizon", 31, "0"),
        ):
            with self.subTest(case=case):
                row = rows[case]
                self.assertEqual(row["timing"][segment]["days"], days)
                self.assertEqual(row["timing"]["outsideHorizonFeeStatus"], "unavailable_no_fee_input")
                self.assertIsNone(row["timing"]["outsideHorizonFeeMinor"])
                self.assertEqual(row["observed"]["transitionFeeMinor"], fee)
                self.assertEqual(row["deltaMinor"]["combinedClosingCashMinor"], "0")
        self.assertIsNone(rows["transition-starts-at-horizon-end"]["timing"]["inHorizon"])
        self.assertEqual(rows["reference-separation"]["timing"]["outsideHorizonFeeStatus"], "no_service_outside_horizon")

    def test_reclassification_and_incremental_cost_have_distinct_cash_effects(self):
        rows = {row["id"]: row for row in run()["cases"]}
        for case, label_delta, cash_delta in (
            ("stranded-reclassification", "15", "0"),
            ("stranded-cost-retained", "10", "-10"),
            ("stranded-cost-released", "-10", "10"),
        ):
            with self.subTest(case=case):
                delta = rows[case]["deltaMinor"]
                self.assertEqual(delta["parentStrandedCostMinor"], label_delta)
                self.assertEqual(delta["parentClosingCashMinor"], cash_delta)
                self.assertEqual(delta["spinClosingCashMinor"], "0")
                self.assertEqual(delta["combinedClosingCashMinor"], cash_delta)

    def test_combined_sensitivity_changes_both_separate_funding_gaps(self):
        rows = {row["id"]: row for row in run()["cases"]}
        stress = rows["liquidity-stress-short-and-retained"]
        self.assertEqual(stress["compareTo"], "liquidity-stress-baseline")
        self.assertEqual(stress["computationStatus"], "blocked_funding")
        self.assertEqual(stress["deltaMinor"], {
            "transitionFeeMinor": "-17", "parentStrandedCostMinor": "10",
            "parentClosingCashMinor": "-27", "spinClosingCashMinor": "17", "combinedClosingCashMinor": "-10",
            "parentFundingGapMinor": "12", "spinFundingGapMinor": "-17",
        })

    def test_cash_mismatch_is_detected_even_with_an_unchanged_producer_residual(self):
        def wrong_cash(config):
            result = spin_off(config)
            result["periods"][0]["parentClosingCashMinor"] = "987"
            return result

        # Verify source binding before substituting the producer for this test.
        inputs = _source(json.loads(PLAN.read_bytes()))
        with (
            patch("gfm25_transition_sensitivity._source", return_value=inputs),
            patch("gfm25_transition_sensitivity.spin_off", side_effect=wrong_cash),
        ):
            report = run()
        self.assertEqual(report["status"], "failed")
        for row in report["cases"]:
            self.assertIn("parentClosingCashMinor", row["failedChecks"])
            self.assertIn("combined_cash_bridge", row["failedChecks"])

    def test_retained_appendix_replays(self):
        archived = json.loads(RETAINED.read_bytes())
        regenerated = run()
        self.assertIn("python", archived.pop("environment"))
        regenerated.pop("environment")
        self.assertEqual(regenerated, archived)
