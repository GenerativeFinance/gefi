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


class HoldoutDisciplineTests(unittest.TestCase):
    """#86: tuning cannot reuse the holdout without a recorded protocol change."""

    def test_second_attempt_on_one_version_requires_a_protocol_change(self):
        ledger = ProtocolLedger(); ledger.register(P)
        self.assertEqual(ledger.use_holdout(P, "attempt-1")["holdout_previously_used_by"], [])
        with self.assertRaisesRegex(ValueError, "register a new version"):
            ledger.use_holdout(P, "attempt-2-retuned")
        with self.assertRaisesRegex(ValueError, "parent and reason"):
            ledger.register(replace(P, version="v2"))
        v2 = replace(P, version="v2", seeds=(3,))
        ledger.register(v2, parent_version="v1", change_reason="retuned after attempt-1; holdout reuse recorded")
        use = ledger.use_holdout(v2, "attempt-2-retuned")
        self.assertEqual(use["holdout_previously_used_by"], [{"version": "v1", "attempt_id": "attempt-1"}])
        self.assertEqual(use["change_reason"], "retuned after attempt-1; holdout reuse recorded")

    def test_a_new_holdout_window_does_not_report_unrelated_uses(self):
        ledger = ProtocolLedger(); ledger.register(P); ledger.use_holdout(P, "attempt-1")
        later = replace(P, version="v2", validation_end="2020-04-01T00:00:00Z", test_end="2020-05-01T00:00:00Z")
        ledger.register(later, parent_version="v1", change_reason="fresh, later holdout")
        self.assertEqual(ledger.use_holdout(later, "attempt-1")["holdout_previously_used_by"], [])

    def test_overlapping_grandparent_window_is_reported_across_an_unrelated_parent(self):
        ledger = ProtocolLedger(); ledger.register(P, attempts=("a", "b"))
        ledger.use_holdout(P, "a"); ledger.use_holdout(P, "b")
        later = replace(P, version="v2", validation_end="2020-04-01T00:00:00Z", test_end="2020-05-01T00:00:00Z")
        ledger.register(later, parent_version="v1", change_reason="new holdout")
        ledger.use_holdout(later, "c")
        overlap = replace(P, version="v3", validation_end="2020-03-15T00:00:00Z", test_end="2020-04-01T00:00:00.000Z")
        ledger.register(overlap, parent_version="v2", change_reason="sensitivity on part of first holdout")
        self.assertEqual(ledger.use_holdout(overlap, "d")["holdout_previously_used_by"],
                         [{"version": "v1", "attempt_id": "a"}, {"version": "v1", "attempt_id": "b"}])

    def test_preregistered_attempts_may_share_a_version_but_others_may_not(self):
        ledger = ProtocolLedger(); ledger.register(P, attempts=("scenario-a", "scenario-b"))
        ledger.use_holdout(P, "scenario-a"); ledger.use_holdout(P, "scenario-b")
        with self.assertRaisesRegex(ValueError, "not declared"):
            ledger.use_holdout(P, "scenario-c")
        with self.assertRaises(ValueError):
            ProtocolLedger().register(P, attempts=("x", "x"))
        with self.assertRaises(ValueError):
            ProtocolLedger().register(P, attempts=("",))
        with self.assertRaises(ValueError):
            ProtocolLedger().register(P, attempts="ab")
        single = ProtocolLedger(); single.register(P)
        with self.assertRaisesRegex(ValueError, "attempt id must be non-empty"):
            single.use_holdout(P, " ")
        single.use_holdout(P, "valid")


class PopulationBindingTests(unittest.TestCase):
    """#86: the reported evaluation population is the declared holdout, not caller-chosen rows."""

    def test_population_must_equal_the_manifest_test_split(self):
        manifest = split(ROWS, P)
        rows = [*ROWS, replace(ROWS[-1], id="test-2", actual=4.)]
        bound = compare_mse(P, [4., 3.], [4., 3.], [0., 0.], ["test-2", "test"], split_manifest=split(rows, P), samples=rows)
        self.assertEqual(bound["population_binding"], "test_split")
        with self.assertRaisesRegex(ValueError, "declared holdout"):
            compare_mse(P, [1.], [1.], [2.], ["train"], split_manifest=manifest, samples=ROWS)
        with self.assertRaisesRegex(ValueError, "declared holdout"):
            compare_mse(P, [3., 2.], [3., 2.], [0., 0.], ["test", "validation"], split_manifest=manifest, samples=ROWS)

    def test_forged_split_and_substituted_labels_are_rejected(self):
        manifest = split(ROWS, P)
        forged = {**manifest, "splits": {**manifest["splits"], "test": ["train"]}}
        with self.assertRaisesRegex(ValueError, "forged or stale"):
            compare_mse(P, [1.], [1.], [2.], ["train"], split_manifest=forged, samples=ROWS)
        with self.assertRaisesRegex(ValueError, "labels differ"):
            compare_mse(P, [1.], [1.], [2.], ["test"], split_manifest=manifest, samples=ROWS)
        with self.assertRaisesRegex(ValueError, "manifest and source samples"):
            compare_mse(P, [3.], [3.], [0.], ["test"], split_manifest=manifest)

    def test_manifest_from_another_protocol_is_rejected(self):
        manifest = split(ROWS, replace(P, horizon="two days"))
        with self.assertRaisesRegex(ValueError, "another protocol"):
            compare_mse(P, [3.], [3.], [0.], ["test"], split_manifest=manifest, samples=ROWS)

    def test_unbound_population_is_labelled_not_silently_trusted(self):
        self.assertEqual(compare_mse(P, [1., 2.], [1., 2.], [0., 0.], ["a", "b"])["population_binding"], "caller_declared_unverified")
