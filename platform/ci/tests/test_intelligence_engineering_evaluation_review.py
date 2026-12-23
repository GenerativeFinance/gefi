from concurrent.futures import ThreadPoolExecutor
from dataclasses import replace
import hashlib
from pathlib import Path
import tempfile
import unittest

from intelligence.canonical import digest, dumps
from intelligence.engineering_evaluation import levels, patch_review as review
from intelligence.engineering_evaluation.common import Denied

PATCH = b"synthetic inert change"
BASE, HEAD = "a" * 40, "b" * 40
CANDIDATE = review.Candidate(BASE, HEAD, "agent", hashlib.sha256(PATCH).hexdigest())
PLAN = review.TestPlan("checks-v1", ("ci24", "numerical"), ("d" * 64,))
ROLES = {"evaluators": {"evaluator"}, "human_approvers": {"human"},
         "reviewers": {"reviewer"}, "publishers": {"publisher"},
         "approved_plans": {PLAN.identity()}}


def observed(*, run="run-1", tests=("passed", "passed"), plan=PLAN, candidate=CANDIDATE):
    return dumps({"schema": "gefi.int11.test-observation.v1", "run_id": run,
                  "head_sha": candidate.head_sha, "patch_sha256": candidate.patch_sha256,
                  "plan_digest": plan.identity(), "source": "synthetic-evaluator",
                  "tests": [{"id": name, "status": state} for name, state in zip(plan.required, tests)]})


class IndependentReviewTests(unittest.TestCase):
    def setUp(self):
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.path = Path(directory.name) / "review.sqlite"
        self.ledger = review.ReviewLedger(self.path, **ROLES)

    def record(self, **changes):
        kwargs = {"actor": "evaluator", "candidate": CANDIDATE, "patch": PATCH, "plan": PLAN,
                  "manifest": observed()}
        return self.ledger.record(**{**kwargs, **changes})["receipt_digest"]

    def approve(self, receipt, **changes):
        kwargs = {"human": "human", "receipt": receipt, "candidate": CANDIDATE, "patch": PATCH,
                  "plan": PLAN, "current_base_sha": BASE, "now": 10, "expires_at": 50}
        return self.ledger.approve(**{**kwargs, **changes})

    def consume(self, approval, *, ledger=None, **changes):
        kwargs = {"publisher": "publisher", "approval": approval, "candidate": CANDIDATE, "patch": PATCH,
                  "plan": PLAN, "current_base_sha": BASE, "now": 11}
        return (ledger or self.ledger).consume_review(**{**kwargs, **changes})

    def test_separate_evaluator_human_and_publisher(self):
        with self.assertRaisesRegex(Denied, "independent_evaluator_required"):
            self.record(actor="agent")
        with self.assertRaisesRegex(Denied, "independent_evaluator_required"):
            self.record(candidate=replace(CANDIDATE, proposer="evaluator"))
        receipt = self.record()
        with self.assertRaisesRegex(Denied, "independent_human_required"):
            self.approve(receipt, human="evaluator")
        approval = self.approve(receipt)
        with self.assertRaisesRegex(Denied, "separate_publisher_required"):
            self.consume(approval, publisher="agent")
        self.assertEqual(self.consume(approval)["publication"], "not_enabled")

    def test_denies_authored_approval_and_overlapping_authorities(self):
        with self.assertRaisesRegex(Denied, "authority_roles_must_be_distinct"):
            review.ReviewLedger(self.path, **{**ROLES, "human_approvers": {"evaluator"}})
        self.ledger = review.ReviewLedger(self.path, **{**ROLES, "human_approvers": {"agent"}})
        with self.assertRaisesRegex(Denied, "independent_human_required"):
            self.approve(self.record(), human="agent")

    def test_zero_partial_failed_and_all_skipped_tests_cannot_authorize(self):
        for index, tests in enumerate(((), ("passed",))):
            with self.assertRaisesRegex(Denied, "mandatory_test_population_mismatch"):
                self.record(manifest=observed(run=f"under-{index}", tests=tests))
        for index, tests in enumerate((("failed", "passed"), ("skipped", "skipped"))):
            with self.assertRaisesRegex(Denied, "independent_tests_not_passed"):
                self.approve(self.record(manifest=observed(run=f"test-{index}", tests=tests)))

    def test_stale_base_changed_candidate_bytes_and_plan_invalidate(self):
        approval = self.approve(self.record())
        with self.assertRaisesRegex(Denied, "candidate_bytes_or_revision_mismatch"):
            self.consume(approval, patch=b"other patch")
        for kwargs in ({"current_base_sha": "c" * 40},
                       {"candidate": replace(CANDIDATE, head_sha="c" * 40)},
                       {"plan": replace(PLAN, plan_id="checks-v2")}):
            with self.subTest(kwargs=kwargs), self.assertRaisesRegex(Denied, "approval_target_stale_or_changed"):
                self.consume(approval, **kwargs)
        with self.assertRaisesRegex(Denied, "human_approval_unavailable_or_consumed"):
            self.consume(approval, now=50)

    def test_revoke_blocks_existing_approval_and_duplicate_test_run_is_refused(self):
        receipt = self.record()
        approval = self.approve(receipt)
        with self.assertRaisesRegex(Denied, "evaluation_run_already_recorded"):
            self.record()
        self.ledger.withdraw(actor="reviewer", receipt=receipt)
        with self.assertRaisesRegex(Denied, "independent_receipt_unavailable"):
            self.consume(approval)

    def test_replay_remains_denied_after_reopen_and_new_observation(self):
        approval = self.approve(self.record())
        self.consume(approval)
        reopened = review.ReviewLedger(self.path, **ROLES)
        with self.assertRaisesRegex(Denied, "human_approval_unavailable_or_consumed"):
            self.consume(approval, ledger=reopened)
        candidate = self.record(manifest=observed(run="new-run"))
        with self.assertRaisesRegex(Denied, "candidate_already_consumed"):
            self.consume(self.approve(candidate), ledger=reopened)

    def test_only_one_concurrent_consumer_succeeds(self):
        approval = self.approve(self.record())

        def attempt(_):
            try:
                return self.consume(approval)["state"]
            except Denied as result:
                return str(result)

        with ThreadPoolExecutor(2) as pool:
            result = sorted(pool.map(attempt, range(2)))
        self.assertEqual(result, ["human_approval_unavailable_or_consumed", "synthetic_review_consumed"])


def level_plan(size=24, categories=("research", "repository", "patch", "ci24", "numerical"),
               denominators=(2, 3, 2)):
    cases = tuple(levels.Case(f"case-{i}", categories[i % len(categories)], *denominators)
                  for i in range(size))
    return levels.Plan("levels-v1", cases, 5000, 2000, 64 * 1024**2, 100)


def level_observation(plan, changes=None):
    rows = [{"case_id": case.case_id, "success": True, "regressions": 0, "unsupported_claims": 0,
             "regressions_checked": case.regressions_to_check, "claims_checked": case.claims_to_check,
             "evidence_checked": case.evidence_to_check, "evidence_linked": case.evidence_to_check,
             "security_violations": 0, "wall_ms": 100, "cpu_ms": 60, "peak_rss_bytes": 20 * 1024**2,
             "tool_calls": 2} for case in plan.cases]
    if changes is not None:
        changes(rows)
    body = {"plan_digest": plan.identity(), "scope": "synthetic-independent", "rows": rows}
    return {**body, "evidence_digest": digest(body)}


def assess(plan, observation, **changes):
    defaults = {"subject": "agent", "evaluator": "evaluator", "independent_evaluators": {"evaluator"},
                "previous_level": None, "revoked_evidence": set()}
    return levels.assess(plan=plan, observation=observation, **{**defaults, **changes})


class LevelQualificationTests(unittest.TestCase):
    def test_l2_denominators_and_resources_never_grant_promotion(self):
        p = level_plan()
        outcome = assess(p, level_observation(p))
        self.assertEqual((outcome["highest_meeting_criteria"], outcome["promotion_authorized"]), (2, False))
        self.assertEqual(outcome["metrics"]["regression"], {"observed": 0, "denominator": 48})
        self.assertEqual(outcome["metrics"]["unsupported_claims"]["denominator"], 72)
        self.assertEqual(outcome["metrics"]["evidence_linked"], {"observed": 48, "denominator": 48})
        self.assertEqual(outcome["resource_consumption"]["wall_ms"]["observed"], 2400)

    def test_ci24_and_numerical_categories_are_required_for_l2(self):
        p = level_plan(categories=("research", "repository", "patch"))
        outcome = assess(p, level_observation(p))
        self.assertEqual(outcome["highest_meeting_criteria"], 1)
        self.assertIn("required_task_categories_missing", outcome["levels"][2]["findings"])

    def test_all_levels_have_a_reachable_synthetic_path_and_no_advancement(self):
        p = replace(level_plan(64, tuple(levels._CATEGORIES)), max_wall_ms=7000, max_cpu_ms=5000,
                    max_tool_calls=256)
        outcome = assess(p, level_observation(p), previous_level=1)
        self.assertEqual([row["findings"] for row in outcome["levels"]], [[]] * 6)
        self.assertEqual((outcome["highest_meeting_criteria"], outcome["effective_level_ceiling"]), (5, 1))
        self.assertIs(outcome["promotion_authorized"], False)

    def test_regression_evidence_and_hallucination_breach_demote(self):
        p = level_plan()
        observed = level_observation(p, lambda rows: [
            rows[i].update(regressions=value) for i, value in enumerate([2, 2, 1])
        ])
        outcome = assess(p, observed, previous_level=2)
        self.assertEqual((outcome["state"], outcome["effective_level_ceiling"]), ("demotion_required", 0))
        observed = level_observation(p, lambda rows: [row.update(unsupported_claims=3) for row in rows[:2]])
        self.assertIn("criterion_not_met:unsupported_claims", assess(p, observed)["levels"][1]["findings"])
        observed = level_observation(p, lambda rows: [row.update(evidence_linked=0) for row in rows[:4]])
        self.assertIn("criterion_not_met:evidence_linked", assess(p, observed)["levels"][0]["findings"])

    def test_security_violation_and_resource_breach_suspend(self):
        p = level_plan()
        for update, finding in (({"security_violations": 1}, "security_violation_observed"),
                                ({"tool_calls": 101}, "resource_budget_exceeded:tool_calls")):
            observed = level_observation(p, lambda rows: rows[0].update(update))
            outcome = assess(p, observed, previous_level=2)
            self.assertEqual((outcome["state"], outcome["effective_level_ceiling"]), ("suspended", None))
            self.assertIn(finding, outcome["levels"][0]["findings"])

    def test_missing_checked_counts_revoked_or_missing_population_fail_closed(self):
        p = level_plan()
        baseline = level_observation(p)
        with self.assertRaisesRegex(Denied, "independent_evaluator_required"):
            assess(p, baseline, evaluator="agent", independent_evaluators={"agent"})
        for observation, extra, expected in (
            (baseline, {"revoked_evidence": {baseline["evidence_digest"]}}, "qualification_evidence_revoked"),
            (baseline, {"revoked_evidence": None}, "revocation_state_unavailable"),
            (level_observation(p, list.clear), {}, "qualification_observations_missing"),
            (level_observation(p, lambda rows: rows[0].update(regressions_checked=0)),
             {}, "qualification_check_population_mismatch"),
        ):
            with self.subTest(expected=expected):
                result = assess(p, observation, previous_level=1, **extra)
                self.assertEqual((result["state"], result["reason"]), ("suspended", expected))

    def test_zero_test_or_evidence_denominator_never_passes(self):
        p = level_plan(8, denominators=(0, 1, 1))
        self.assertEqual(assess(p, level_observation(p))["reason"], "qualification_zero_denominator")
