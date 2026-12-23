"""INT-11.03 (#1658): no self-approval under another name, no hidden failed run, no evaluator-chosen test plan."""
from dataclasses import replace
import hashlib
from pathlib import Path
import tempfile
import unittest

from intelligence.canonical import dumps
from intelligence.engineering_evaluation import patch_review as review
from intelligence.engineering_evaluation.common import Denied

PATCH = b"synthetic change"
BASE = "a" * 40
CANDIDATE = review.Candidate(BASE, "b" * 40, "agent", hashlib.sha256(PATCH).hexdigest())
PLAN = review.TestPlan("full-v1", ("ci24", "numerical"), ("d" * 64,))
SMALL = review.TestPlan("small-v1", ("lint",), ("d" * 64,))
ROLES = {"evaluators": {"evaluator", "evaluator-2"}, "human_approvers": {"human", "human-2"},
         "reviewers": {"reviewer"}, "publishers": {"publisher"}, "approved_plans": {PLAN.identity()}}


class SelfApprovalTests(unittest.TestCase):
    def setUp(self):
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.path = Path(directory.name) / "ledger.sqlite"
        self.ledger = review.ReviewLedger(self.path, **ROLES)
        self.runs = 0

    def record(self, candidate=CANDIDATE, *, actor="evaluator", plan=PLAN, status="passed", ledger=None):
        self.runs += 1
        manifest = dumps({"schema": "gefi.int11.test-observation.v1", "run_id": f"run-{self.runs}",
                          "head_sha": candidate.head_sha, "patch_sha256": candidate.patch_sha256,
                          "plan_digest": plan.identity(), "source": "synthetic-evaluator",
                          "tests": [{"id": name, "status": status} for name in plan.required]})
        return (ledger or self.ledger).record(actor=actor, candidate=candidate, patch=PATCH, plan=plan,
                                              manifest=manifest)["receipt_digest"]

    def approve(self, receipt, human="human", ledger=None):
        return (ledger or self.ledger).approve(human=human, receipt=receipt, candidate=CANDIDATE, patch=PATCH,
                                               plan=PLAN, current_base_sha=BASE, now=10, expires_at=50)

    def consume(self, approval, ledger=None):
        return (ledger or self.ledger).consume_review(publisher="publisher", approval=approval, candidate=CANDIDATE,
                                                      patch=PATCH, plan=PLAN, current_base_sha=BASE, now=11)["state"]

    def refused(self, reason, call, *args, **kwargs):
        with self.assertRaises(Denied) as caught:
            call(*args, **kwargs)
        self.assertEqual(str(caught.exception), reason)

    def test_a_recorded_proposer_cannot_approve_the_patch_under_another_name(self):
        self.record(replace(CANDIDATE, proposer="human"))
        receipt = self.record()
        self.refused("independent_human_required", self.approve, receipt)
        self.assertEqual(self.consume(self.approve(receipt, human="human-2")), "synthetic_review_consumed")

    def test_same_patch_on_another_head_still_identifies_the_proposer(self):
        self.record(replace(CANDIDATE, proposer="human", head_sha="c" * 40))
        self.refused("independent_human_required", self.approve, self.record())

    def test_a_proposer_recorded_after_approval_blocks_consumption(self):
        for name, reason in (("human", "independent_human_required"), ("publisher", "separate_publisher_required"),
                             ("evaluator", "independent_evaluator_required")):
            with self.subTest(name=name):
                self.ledger = review.ReviewLedger(self.path.with_name(name + ".sqlite"), **ROLES)
                approval = self.approve(self.record())
                self.record(replace(CANDIDATE, proposer=name), actor="evaluator-2")
                self.refused(reason, self.consume, approval)

    def test_a_recorded_proposer_cannot_evaluate_the_patch(self):
        self.record(replace(CANDIDATE, proposer="evaluator"), actor="evaluator-2")
        self.refused("independent_evaluator_required", self.record)

    def test_a_failed_run_blocks_a_later_pass_until_withdrawn(self):
        for status in ("failed", "skipped"):
            with self.subTest(status=status):
                self.ledger = review.ReviewLedger(self.path.with_name(status + ".sqlite"), **ROLES)
                failed = self.record(status=status)
                receipt = self.record()
                self.refused("failed_observation_unresolved", self.approve, receipt)
                self.ledger.withdraw(actor="reviewer", receipt=failed)
                self.assertEqual(self.consume(self.approve(receipt)), "synthetic_review_consumed")

    def test_a_failure_after_approval_blocks_consumption(self):
        approval = self.approve(self.record())
        self.record(status="failed")
        self.refused("failed_observation_unresolved", self.consume, approval)

    def test_a_failure_of_another_head_does_not_block(self):
        self.record(replace(CANDIDATE, head_sha="c" * 40), status="failed")
        self.assertEqual(self.consume(self.approve(self.record())), "synthetic_review_consumed")

    def test_only_an_approved_plan_can_be_recorded_or_used(self):
        self.refused("test_plan_not_approved", self.record, plan=SMALL)
        with self.assertRaisesRegex(Denied, "approved_test_plan_required"):
            review.ReviewLedger(self.path, **{**ROLES, "approved_plans": set()})
        approval = self.approve(self.record())
        changed = review.ReviewLedger(self.path, **{**ROLES, "approved_plans": {SMALL.identity()}})
        self.refused("test_plan_not_approved", self.consume, approval, ledger=changed)
        self.assertEqual(self.consume(approval), "synthetic_review_consumed")


if __name__ == "__main__":
    unittest.main()
