from dataclasses import replace
import unittest

from intelligence.canonical import digest
from intelligence.continual_adaptation.contracts import (
    AdmittedInput, Refused, adaptation_identity, review_design,
)
from intelligence.continual_adaptation.paired import Case, Observation, Plan, assess

HEX = "a" * 64
COMPONENTS = dict.fromkeys(("weights", "retrieval", "knowledge", "prompt", "tool_policy",
                           "approval_policy", "holdout_policy"), HEX)
COMPONENTS["adapter"] = None


def plan(wave=1, start=0):
    rows = tuple(Case(f"task-{i}", digest({"fixed": i}), "valuation", i == start) for i in range(start, start + 12))
    return Plan("retrieval-series", "improved-retrieval", HEX, HEX, wave, 2, 1, 12, rows, 12)


def pairs(p):
    baseline = [Observation(c.task_id, c.task_digest, "fail" if i < 9 else "pass", 1, 12)
                for i, c in enumerate(p.cases)]
    return baseline, [replace(o, outcome="pass") for o in baseline]


def run(p, arms=None, **kwargs):
    baseline, candidate = arms or pairs(p)
    return assess(p, baseline=baseline, candidate=candidate,
                  **{"evaluator": "independent", "proposer": "learner", "reviewers": {"independent"},
                     "exposure": "sealed-clean", **kwargs})


class PairedTests(unittest.TestCase):
    def test_exact_discordant_sign_test_and_family_threshold(self):
        first = run(plan())
        self.assertEqual(first["exact_sign_p"], {"numerator": 1, "denominator": 256})
        self.assertEqual(first["alpha_per_comparison"], {"numerator": 1, "denominator": 200})
        self.assertEqual(first["recommendation"], "go_for_independent_review")
        self.assertFalse(first["promotion_authorized"])
        second = run(plan(2, 12), previous=[first])
        self.assertEqual(second["previous_report"], first["digest"])

    def test_preserves_missing_and_partial_identification_over_registered_count(self):
        p = plan()
        baseline, candidate = pairs(p)
        report = run(p, (baseline, candidate[1:]))
        self.assertEqual(report["counts"]["missing_pairs"], 1)
        self.assertEqual(report["net_gain_rate_bounds"],
                         [{"numerator": 7, "denominator": 12}, {"numerator": 3, "denominator": 4}])
        self.assertEqual(report["recommendation"], "narrow")

    def test_protected_regression_budget_and_safety_stop(self):
        p = plan()
        for field, changes in (("protected_loss", {"outcome": "fail"}),
                               ("over_budget_pairs", {"units": 13}),
                               ("safety_violation_pairs", {"safety_violation": True})):
            a, b = pairs(p)
            a[0] = replace(a[0], outcome="pass")
            b[0] = replace(b[0], **changes)
            with self.subTest(field=field):
                report = run(p, (a, b))
                self.assertEqual(report["counts"][field], 1)
                self.assertEqual(report["recommendation"], "stop")
                self.assertEqual(run(plan(2, 12), previous=[report])["recommendation"], "stop")

    def test_wave_reuse_drift_invalid_observations_and_unsealed_holdout_refuse(self):
        first = run(plan())
        with self.assertRaisesRegex(Refused, "paired_task_reused_in_new_wave"):
            run(plan(2, 0), previous=[first])
        with self.assertRaisesRegex(Refused, "paired_wave_history_invalid"):
            run(replace(plan(2, 12), conditions="b" * 64), previous=[first])
        with self.assertRaisesRegex(Refused, "paired_wave_history_missing"):
            run(plan(2, 12))
        with self.assertRaisesRegex(Refused, "independent_evaluator_required"):
            run(plan(), evaluator="learner")
        with self.assertRaisesRegex(Refused, "unqualified_exposure_status"):
            run(plan(), exposure="unknown")
        a, b = pairs(plan())
        with self.assertRaisesRegex(Refused, "observation_task_mismatch"):
            run(plan(), (a, [replace(b[0], task_digest="f" * 64)] + b[1:]))


class DesignTests(unittest.TestCase):
    def test_one_factor_only_and_policy_digests_cannot_move(self):
        target = {**COMPONENTS, "knowledge": "b" * 64}
        profile = adaptation_identity("knowledge-organization", COMPONENTS, target)
        self.assertEqual(len(profile), 64)
        for key in ("tool_policy", "approval_policy", "holdout_policy", "weights"):
            with self.subTest(key=key), self.assertRaisesRegex(Refused, "change_outside_declared_method"):
                adaptation_identity("knowledge-organization", COMPONENTS, {**target, key: "c" * 64})

    def test_independently_admitted_rights_and_no_heldout_exposure(self):
        item = AdmittedInput("approved-doc", "b" * 64, "c" * 64, "collector", "reviewer",
                             frozenset({"adaptation", "training"}), "training", "d" * 64)
        context = {"reviewers": {"reviewer"}, "revoked": set(), "holdout_digests": set()}
        approved = review_design("knowledge-organization", HEX, [item], **context)
        self.assertFalse(approved["execution_authorized"])
        for kwargs, reason in (
            ({"revoked": {item.admission_digest}}, "independent_admission_unavailable"),
            ({"holdout_digests": {item.content_digest}}, "heldout_input_prohibited"),
            ({"revoked": None}, "revocation_or_holdout_registry_unavailable"),
        ):
            with self.subTest(reason=reason), self.assertRaisesRegex(Refused, reason):
                review_design("knowledge-organization", HEX, [item], **{**context, **kwargs})
        blocked = review_design("fine-tuning", HEX, [item], **context)
        self.assertEqual(blocked["status"], "blocked")
        reviewed = review_design("fine-tuning", HEX, [item], **context, training_review="f" * 64)
        self.assertFalse(reviewed["execution_authorized"])
        with self.assertRaisesRegex(Refused, "training_split_not_approved"):
            review_design("adapter", HEX, [replace(item, split="practice")], **context)
