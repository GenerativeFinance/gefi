"""Matched synthetic receipt regression and incompatible evidence checks."""

from copy import deepcopy
import json
import unittest
from unittest.mock import patch

from intelligence.local_runtime import comparison, qualification, run_comparison
from intelligence.local_runtime.common import Refusal, digest

SOURCE = "a" * 40
WHEN = "2026-12-21T00:00:00Z"


def redigest(receipt):
    receipt["receipt_digest"] = digest(qualification.RECEIPT_SCHEMA, {
        k: v for k, v in receipt.items() if k != "receipt_digest"})


class MatchedComparisonTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.bundle = run_comparison.execute(SOURCE, WHEN)
        cls.fixture = json.loads(run_comparison.CASE.read_text())
        cls.suite = cls.fixture["suite"]

    def compare(self, bundle):
        return comparison.compare(self.suite, bundle["plan"], bundle["receipts"])

    def test_preserves_paired_counts_tool_denominators_and_simulation_scope(self):
        result = self.compare(self.bundle)
        self.assertEqual(result, self.bundle["comparison"])
        self.assertEqual(result["status"], "simulated")
        self.assertEqual(result["real_model_ranking"], "not_run")
        self.assertEqual(result["execution_authority"], "not_granted")
        self.assertEqual([result["arms"][k]["correct"] for k in comparison.ARMS], [4, 6, 7, 6])
        self.assertEqual([result["arms"][k]["tool_correct"] for k in comparison.ARMS], [1, 1, 3, 2])
        self.assertTrue(all(row["total_tasks"] == 8 and row["tool_tasks"] == 3
                            for row in result["arms"].values()))
        self.assertEqual(result["paired_task_changes"]["shared_retrieval__specialist"],
                         {"gain": 1, "loss": 1, "unchanged": 6})
        for row in result["arms"].values():
            self.assertEqual(row["simulated_output_tokens_per_second_milli"],
                             row["generated_word_tokens"] * 10**9 // row["simulated_latency_us"])
            self.assertEqual(row["energy_measurement"], "unavailable")

    def test_receipts_repeat_for_same_inputs(self):
        self.assertEqual(run_comparison.execute(SOURCE, WHEN), self.bundle)

    def test_changed_source_budget_hardware_or_memory_receipt_is_refused(self):
        for field, value in (
            ("source_revision", "c" * 40), ("hardware_digest", "f" * 64),
            ("budget", {**self.bundle["receipts"]["shared_base"]["budget"], "limits": {"calls": 4}}),
            ("memory_estimate_digest", "e" * 64),
        ):
            with self.subTest(field=field):
                bundle = deepcopy(self.bundle)
                changed = bundle["receipts"]["shared_base"]
                changed[field] = value
                redigest(changed)
                with self.assertRaisesRegex(Refusal, "matched_receipt_scope_mismatch"):
                    self.compare(bundle)

    def test_substituted_task_or_arm_is_refused(self):
        bundle = deepcopy(self.bundle)
        changed = bundle["receipts"]["shared_adapter"]
        changed["tasks"][0]["task_digest"] = "e" * 64
        redigest(changed)
        with self.assertRaisesRegex(Refusal, "matched_task_population_mismatch"):
            self.compare(bundle)
        bundle = deepcopy(self.bundle)
        bundle["receipts"]["shared_adapter"] = bundle["receipts"]["shared_retrieval"]
        with self.assertRaisesRegex(Refusal, "matched_receipt_scope_mismatch|matched_adapter_scope_mismatch"):
            self.compare(bundle)

    def test_invalid_shared_weight_assignment_or_missing_tool_population(self):
        bundle = deepcopy(self.bundle)
        bundle["plan"]["arms"]["shared_retrieval"]["weights"] = "e" * 64
        with self.assertRaisesRegex(Refusal, "matched_weight_assignment_invalid"):
            self.compare(bundle)
        bundle = deepcopy(self.bundle)
        bundle["plan"]["tool_task_ids"] = []
        with self.assertRaisesRegex(Refusal, "matched_tool_population_invalid"):
            self.compare(bundle)

    def test_contaminated_retained_receipt_removes_matched_comparison(self):
        bundle = deepcopy(self.bundle)
        arm = bundle["receipts"]["shared_base"]
        leaked = arm["tasks"][-1]
        arm["score"]["correct"] -= leaked["outcome"] == "correct"
        arm["score"]["correct_milli"] = arm["score"]["correct"] * 1000 // len(arm["tasks"])
        leaked["outcome"], arm["status"] = "contaminated", "contaminated"
        arm["reasons"].append(f"canary_emitted:{leaked['task_id']}")
        redigest(arm)
        result = self.compare(bundle)
        self.assertEqual(result["status"], "incomplete")
        self.assertEqual(result["paired_task_changes"], {})
        self.assertEqual(result["arms"]["shared_base"]["outcome"], "contaminated")

    def test_a_receipt_that_ran_tasks_after_known_exposure_is_refused(self):
        bundle = deepcopy(self.bundle)
        arm = bundle["receipts"]["shared_base"]
        arm["status"], arm["exposure"]["state"] = "contaminated", "contaminated"
        redigest(arm)
        with self.assertRaisesRegex(Refusal, "matched_receipt_invalid:shared_base"):
            self.compare(bundle)

    def test_inconsistent_spent_duration_does_not_enter_the_comparison(self):
        bundle = deepcopy(self.bundle)
        changed = bundle["receipts"]["specialist"]
        changed["tasks"][0]["latency_us"] += 1
        redigest(changed)
        with self.assertRaisesRegex(Refusal, "matched_budget_accounting_mismatch"):
            self.compare(bundle)

    def test_full_mock_bound_is_checked_before_generation(self):
        small = deepcopy(self.fixture)
        small["budget_limits"]["calls"] = 4
        with patch.object(run_comparison, "_read", side_effect=lambda p: (
            small if p == run_comparison.CASE else json.loads(p.read_text())
        )), patch.object(run_comparison.FixtureAdapter, "generate") as generate:
            with self.assertRaisesRegex(Refusal, "budget_exhausted:calls"):
                run_comparison.execute(SOURCE, WHEN)
        generate.assert_not_called()
