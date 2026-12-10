"""Fixed-grid development mechanics; no causal/empirical score claim."""
from copy import deepcopy
from fractions import Fraction as F
import json
from pathlib import Path
import tempfile
import unittest

from gfm54_threshold_diagnostic import (PROTOCOL, ROOT, alert_reference, digest, distribution,
                                      frozen_protocol, labels_from_prices, run_diagnostic)
from gefi_quant.reversal_detector import reversal_detector


class ReversalThresholdDiagnosticTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.spec = frozen_protocol()
        source = json.loads((ROOT.parent / cls.spec["population"]["inputPath"]).read_bytes())
        cls.inputs = {c["id"]: c["input"] for c in source["cases"]}
        cls.report = run_diagnostic()

    def cell(self, case, threshold, regime):
        cell = next(c for c in self.report["cells"] if c["case"] == case and c["threshold"] == threshold)
        return next(r for r in cell["diagnostic"]["rows"] if r["regime"] == regime)

    def test_all_frozen_cells_criteria_and_reference_admission_are_observed(self):
        self.assertEqual(self.report["status"], "passed")
        self.assertTrue(all(v == 0 for v in self.report["violations"].values()))
        self.assertEqual(len(self.report["cells"]), 18)
        self.assertEqual(sum(len(c["diagnostic"]["rows"]) for c in self.report["cells"]), 27)
        self.assertEqual(self.report["newGridProducerCalls"], 18)
        self.assertEqual(self.report["acceptedReferenceReplay"]["status"], "passed")
        self.assertEqual(self.report["fullModelExperimentStatus"], "not_run")
        self.assertEqual(self.report["admission"], "not_admitted")

    def test_threshold_equality_and_abstention_denominators_are_exact(self):
        case = "hand_labels_purge_and_trade"
        tied, above = self.cell(case, "0.8", "calm"), self.cell(case, "0.800000000001", "calm")
        self.assertEqual((tied["testBars"], tied["scorableBars"], tied["abstainedBars"]), (9, 1, 8))
        self.assertEqual((tied["alertCount"], tied["alertFractionScorable"], tied["alertFractionTest"]), (1, "1", "1/9"))
        self.assertEqual(above["alertCount"], 0)
        self.assertIsNone(above["confirmationLeadBars"]["q50"])
        self.assertEqual(tied["confirmationLeadBars"]["histogram"], {"3": 1})

    def test_each_zigzag_regime_load_changes_eighteen_to_three_to_zero(self):
        case = "zigzag_perfect_signals"
        for regime in ("calm", "volatile"):
            low, middle, high = (self.cell(case, t, regime) for t in ("0.1", "0.100000000001", "0.900000000001"))
            self.assertEqual((low["testBars"], low["scorableBars"], low["abstainedBars"]), (18, 18, 0))
            self.assertEqual([low["alertCount"], middle["alertCount"], high["alertCount"]], [18, 3, 0])
            self.assertEqual([low["alertFractionScorable"], middle["alertFractionScorable"], high["alertFractionScorable"]], ["1", "1/6", "0"])
            self.assertEqual(low["deltaFromOriginal"]["alertCount"], 15)

    def test_hand_reconciled_lead_distributions_and_signal_regime_assignment(self):
        case = "zigzag_perfect_signals"
        calm, volatile = (self.cell(case, "0.1", r) for r in ("calm", "volatile"))
        self.assertEqual(calm["turningLagBars"]["values"], [-1, -1, 0, 0, 0, 1])
        self.assertEqual(calm["confirmationLeadBars"]["values"], [3, 3, 3, 4, 5, 5])
        self.assertEqual(volatile["turningLagBars"]["values"], [-1, 0, 0, 0, 1, 1])
        self.assertEqual(volatile["confirmationLeadBars"]["values"], [3, 3, 3, 4, 4, 5])
        self.assertEqual(calm["crossRegimeMatches"], 1)
        pair = next(p for p in calm["alerts"] if p["signalBar"] == 53)
        self.assertEqual((pair["signalRegime"], pair["turningRegime"], pair["turningBar"], pair["confirmationBar"]),
                         ("calm", "volatile", 54, 58))

    def test_threshold_conditional_lead_distribution_is_not_a_timing_improvement_claim(self):
        case = "zigzag_perfect_signals"
        self.assertEqual(self.cell(case, "0.9", "calm")["confirmationLeadBars"]["values"], [3, 3, 4])
        self.assertEqual(self.cell(case, "0.9", "volatile")["confirmationLeadBars"]["values"], [3, 4, 4])
        for regime in ("calm", "volatile"):
            row = self.cell(case, "0.9", regime)
            self.assertEqual(row["turningLagBars"]["values"], [0, 0, 0])
            self.assertEqual(row["leadCoverage"], "1")
        # Reference scores were authored at extrema; this is not evidence that
        # a higher threshold improves causal forecasts on an independent set.
        self.assertIn("oracle", self.spec["population"]["scores"])

    def test_unmatched_alerts_and_incomplete_target_windows_remain_visible(self):
        row = self.cell("zigzag_perfect_signals", "0.1", "volatile")
        self.assertEqual((row["matchedAlerts"], row["unmatchedAlerts"], row["leadCoverage"]), (6, 12, "1/3"))
        self.assertEqual(row["beyondSeriesTargetMatches"], 3)
        self.assertEqual(self.cell("zigzag_perfect_signals", "0.9", "volatile")["beyondSeriesTargetMatches"], 1)

    def test_nearest_rank_upper_median_and_empty_distribution_are_distinct(self):
        sample = distribution([3, 3, 3, 4, 5, 5])
        self.assertEqual((sample["q50"], sample["nativeUpperMedian"], sample["meanExact"]), (3, 4, "23/6"))
        empty = distribution([])
        self.assertEqual((empty["count"], empty["values"], empty["histogram"]), (0, [], {}))
        self.assertIsNone(empty["meanExact"])
        self.assertIsNone(empty["q50"])

    def test_no_alarm_control_and_all_null_scores_do_not_impute_leads(self):
        for control in self.report["noAlarm"]:
            for row in control["rows"]:
                self.assertEqual(row["alertCount"], 0)
                self.assertIsNone(row["leadCoverage"])
                self.assertIsNone(row["confirmationLeadBars"]["q50"])
        c = deepcopy(self.inputs["hand_labels_purge_and_trade"])
        c["signals"] = [None] * len(c["signals"])
        row = alert_reference(c, "0.5")["rows"][0]
        self.assertEqual((row["testBars"], row["scorableBars"], row["abstainedBars"]), (9, 0, 9))
        self.assertIsNone(row["alertFractionScorable"])
        self.assertEqual(row["alertFractionTest"], "0")

    def test_original_scores_partitions_and_score_outputs_stay_unchanged(self):
        for cell in self.report["cells"]:
            original = self.inputs[cell["case"]]
            self.assertEqual(cell["input"]["signals"], original["signals"])
            self.assertEqual(cell["input"]["partitions"], original["partitions"])
            self.assertEqual(cell["inputSha256"], digest(cell["input"]))
            base = next(c for c in self.report["cells"] if c["case"] == cell["case"] and c["threshold"] == "0.5")
            for key in ("brierScore", "calibration", "baselines"):
                self.assertEqual(cell["producerOutput"]["evaluation"][key], base["producerOutput"]["evaluation"][key])

    def test_monotone_alert_sets_and_input_immutability(self):
        for case in self.spec["population"]["computedCaseIds"]:
            config = self.inputs[case]; before = deepcopy(config); previous = None
            for threshold in self.spec["thresholdGrid"]:
                current = {p["signalBar"] for p in alert_reference(config, threshold)["allPairs"]}
                if previous is not None: self.assertLessEqual(current, previous)
                previous = current
            self.assertEqual(config, before)
        for threshold in ("0", "-0.1", "1.000000000001"):
            with self.assertRaises(ValueError): alert_reference(config, threshold)

    def test_changed_registered_grid_or_population_is_refused(self):
        for key, value in (("thresholdGrid", ["0.5"]), ("scope", "independent_holdout")):
            changed = deepcopy(self.spec); changed[key] = value
            with tempfile.TemporaryDirectory() as d:
                path = Path(d) / "changed.json"; path.write_text(json.dumps(changed))
                with self.assertRaisesRegex(ValueError, "registered_protocol_changed"): frozen_protocol(path)

    def test_independent_audit_catches_changed_alert_count_and_lead_values(self):
        def faulty(config):
            output = reversal_detector(config)
            output["evaluation"]["byRegime"]["calm"]["signals"] += 1
            output["evaluation"]["leadLag"]["values"].append(99)
            return output
        caught = run_diagnostic(faulty)
        self.assertEqual(caught["status"], "failed")
        self.assertGreater(caught["violations"]["load-errors"], 0)
        self.assertGreater(caught["violations"]["lead-errors"], 0)


if __name__ == "__main__":
    unittest.main()
