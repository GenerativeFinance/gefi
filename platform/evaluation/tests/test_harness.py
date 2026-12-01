from dataclasses import replace
import unittest
from harness import Protocol, Sample, ProtocolLedger, split, fit_normalizer, compare_mse, reconcile_costs

P = Protocol("synthetic-protocol", "v1", "2020-01-01T00:00:00Z", "2020-02-01T00:00:00Z", "2020-03-01T00:00:00Z", "2020-04-01T00:00:00Z", 0, ("synthetic",), "split-adjusted historical universe", "all declared costs", "one day", "USD", "preregistered-synthetic-baseline", (1, 2))
ROWS = [Sample("train", "synthetic", "2020-01-10T00:00:00Z", "2020-01-09T00:00:00Z", "2020-01-11T00:00:00Z", "v1", (2.,), 1.), Sample("validation", "synthetic", "2020-02-10T00:00:00Z", "2020-02-09T00:00:00Z", "2020-02-11T00:00:00Z", "v1", (100.,), 2.), Sample("test", "synthetic", "2020-03-10T00:00:00Z", "2020-03-09T00:00:00Z", "2020-03-11T00:00:00Z", "v1", (1000.,), 3.)]


class EvaluationTests(unittest.TestCase):
    def test_replayable_splits_and_training_only_fit(self):
        manifest = split(ROWS, P)
        self.assertEqual(manifest, split(list(reversed(ROWS)), P))
        fitted = fit_normalizer(ROWS, manifest, P)
        self.assertEqual(fitted["means"], [2.])
        self.assertEqual(fitted["fit_ids"], ["train"])

    def test_forged_transform_fit_boundary_rejected(self):
        manifest = split(ROWS, P); manifest["splits"]["train"].append("test")
        with self.assertRaisesRegex(ValueError, "forged"):
            fit_normalizer(ROWS, manifest, P)

    def test_future_revised_feature_rejected(self):
        with self.assertRaisesRegex(ValueError, "leakage"):
            split([replace(ROWS[0], feature_available_at="2020-01-12T00:00:00Z")], P)

    def test_overlapping_labels_rejected(self):
        with self.assertRaisesRegex(ValueError, "overlapping"):
            split([replace(ROWS[0], label_end="2020-02-12T00:00:00Z"), ROWS[1]], P)

    def test_historical_delisting_not_silently_dropped(self):
        manifest = split([replace(ROWS[0], delisted_at="2020-01-01T00:00:00Z")], P)
        self.assertEqual(manifest["excluded"][0]["reason"], "after historical delisting")

    def test_cost_reconciliation_and_omitted_component_rejection(self):
        costs = {"fees": "1", "spread_slippage": "2", "funding_borrow": "0", "latency": "0"}
        self.assertEqual(reconcile_costs("10", costs, "7")["net"], "7")
        with self.assertRaises(ValueError): reconcile_costs("10", costs, "8")
        with self.assertRaises(ValueError): reconcile_costs("10", {"fees": "1"}, "9")

    def test_poor_and_incomplete_evaluations_not_overridden_by_proof(self):
        self.assertEqual(compare_mse(P, [1., 2.], [10., 10.], [1., 2.], ["a", "b"], proof_status="passed")["status"], "failed")
        self.assertEqual(compare_mse(P, [1.], [1.], [1.], ["a"], proof_status="passed")["status"], "inconclusive")

    def test_holdout_tuning_and_stale_protocol_are_rejected(self):
        ledger = ProtocolLedger(); ledger.register(P); ledger.use_holdout(P, "attempt-1")
        with self.assertRaises(ValueError): ledger.use_holdout(P, "attempt-1")
        with self.assertRaises(ValueError): ledger.use_holdout(P, "attempt-2", purpose="tuning")
        with self.assertRaises(ValueError): ledger.use_holdout(replace(P, horizon="two days"), "attempt-2")
        ledger.register(replace(P, version="v2"), parent_version="v1", change_reason="New reviewed preregistration required")

    def test_baseline_population_must_align_and_outcome_reports_units(self):
        with self.assertRaises(ValueError): compare_mse(P, [1., 2.], [1.], [1., 2.], ["a", "b"])
        result = compare_mse(P, [1., 2.], [1., 2.], [0., 0.], ["a", "b"])
        self.assertEqual(result["status"], "passed"); self.assertEqual(result["unit"], "USD^2"); self.assertEqual(result["denominator"], 2)
