"""Independent cases for the fixed-score policy simulator and its report."""

from copy import deepcopy
from hashlib import sha256
import json
import unittest

from gfm06_policy_threshold_sensitivity import (
    APPROVE, DECLINE, PLAN, REVIEW, Decision, Policy, candidate, evaluate, load_decisions, load_policies,
)


class PolicyThresholdSensitivityTests(unittest.TestCase):
    def setUp(self):
        self.plan = json.loads(PLAN.read_bytes())

    def test_cutoffs_and_forced_review_use_fixed_inputs(self):
        policy = Policy("boundary", 50_000, 150_000)
        for pd, thin, expected in (
            (0, False, APPROVE), (49_999, False, APPROVE), (50_000, False, REVIEW),
            (149_999, False, REVIEW), (150_000, False, DECLINE), (1_000_000, False, DECLINE),
            (None, False, REVIEW), (0, True, REVIEW), (1_000_000, True, REVIEW), (None, True, REVIEW),
        ):
            with self.subTest(pd=pd, thin=thin):
                self.assertEqual(candidate(Decision("x", "direct", pd, thin), policy), expected)

    def test_paired_rates_and_underpowered_group_match_hand_calculation(self):
        self.plan["population"]["segmentCounts"] = {"direct": 4, "partner": 1, "other": 0}
        self.plan["measurement"]["minimumGroupCount"] = 4
        self.plan["policies"] = self.plan["policies"][:3]
        records = (
            Decision("a", "direct", 10_000, False), Decision("b", "direct", 40_000, False),
            Decision("c", "direct", 70_000, False), Decision("d", "direct", 150_000, False),
            Decision("e", "partner", None, True),
        )
        result = evaluate(self.plan, records)
        baseline, lower, higher = result["policies"]
        self.assertEqual(result["status"], "passed")
        self.assertEqual(result["population"], {"n": 5, "scoreUnavailableN": 1, "thinFileN": 1, "forcedReviewN": 1})
        self.assertEqual(baseline["overall"]["counts"], {APPROVE: 2, REVIEW: 2, DECLINE: 1})
        self.assertEqual(lower["overall"]["rates"][REVIEW], {"numerator": 3, "denominator": 5})
        self.assertEqual(higher["overall"]["deltaFromBaselinePercentagePoints"][APPROVE], {"numerator": 100, "denominator": 5})
        self.assertEqual(higher["segments"]["direct"]["metrics"]["deltaFromBaselinePercentagePoints"][REVIEW],
                         {"numerator": -100, "denominator": 4})
        self.assertEqual(lower["overall"]["transitions"], {"intoManualReview": 1, "outOfManualReview": 0})
        self.assertEqual(higher["overall"]["transitions"], {"intoManualReview": 0, "outOfManualReview": 1})
        self.assertEqual(higher["segments"]["partner"], {"n": 1, "status": "unavailable", "reason": "insufficient_records", "metrics": None})
        self.assertEqual(higher["segments"]["other"], {"n": 0, "status": "unavailable", "reason": "no_records", "metrics": None})

    def test_decline_cutoff_changes_review_even_when_approvals_are_constant(self):
        self.plan["population"]["segmentCounts"] = {"direct": 4}
        records = tuple(Decision(str(i), "direct", pd, False) for i, pd in enumerate((10_000, 120_000, 170_000, 220_000)))
        baseline, *_, lower_decline, higher_decline = evaluate(self.plan, records)["policies"]
        self.assertEqual(baseline["overall"]["counts"], {APPROVE: 1, REVIEW: 1, DECLINE: 2})
        self.assertEqual(lower_decline["overall"]["counts"], {APPROVE: 1, REVIEW: 0, DECLINE: 3})
        self.assertEqual(higher_decline["overall"]["counts"], {APPROVE: 1, REVIEW: 2, DECLINE: 1})

    def test_population_pins_and_guards_denominators(self):
        spec = self.plan["population"]
        data = (PLAN.parent / spec["file"]).read_bytes()
        records = load_decisions(data, spec)
        self.assertEqual(len(records), 136)
        self.assertEqual({record.id for record in records}, {f"synthetic-{i:03d}" for i in range(1, 137)})
        altered = data.replace(b",10000,false", b",10001,false", 1)
        with self.assertRaisesRegex(ValueError, "digest mismatch"):
            load_decisions(altered, spec)
        for before, after, message in (
            (b"synthetic-002", b"synthetic-001", "duplicate decision ID"),
            (b",10000,false", b",1000001,false", "invalid PD"),
            (b"2026-09-01", b"2026-08-01", "decision date outside"),
            (b",direct,", b",assisted,", "count mismatch"),
        ):
            with self.subTest(message=message):
                changed = data.replace(before, after, 1)
                with self.assertRaisesRegex(ValueError, message):
                    load_decisions(changed, {**spec, "sha256": sha256(changed).hexdigest()})

    def test_only_one_cutoff_may_change(self):
        plan = deepcopy(self.plan)
        plan["policies"][1]["declineAtOrAbovePpm"] = 100_000
        with self.assertRaisesRegex(ValueError, "one cutoff"):
            load_policies(plan)

    def test_registered_protocol_is_the_preregistered_plan_and_binds_the_retained_attempt(self):
        evaluation = PLAN.parent.parent
        protocol = (evaluation / "protocols/gfm06-policy-threshold-sensitivity-v1.json").read_bytes()
        self.assertEqual(protocol, PLAN.read_bytes())
        report = json.loads((evaluation / "results/gfm06-policy-threshold-sensitivity/final-attempt-1.json").read_bytes())
        self.assertEqual(report["protocolSha256"], sha256(protocol).hexdigest())
