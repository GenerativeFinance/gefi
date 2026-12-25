from concurrent.futures import ThreadPoolExecutor
from dataclasses import replace
from pathlib import Path
import tempfile
import unittest

from intelligence.canonical import digest
from intelligence.continual_adaptation import curriculum, lifecycle
from intelligence.continual_adaptation.contracts import AdmittedInput, Refused, adaptation_identity, review_design
from intelligence.continual_adaptation.paired import Case, Observation, Plan, assess

BASE = dict.fromkeys(("weights", "retrieval", "knowledge", "prompt", "tool_policy",
                     "approval_policy", "holdout_policy"), "a" * 64)
BASE["adapter"] = None
ROLES = {"proposers": {"proposer"}, "reviewers": {"human-reviewer"}, "evaluators": {"evaluator"},
         "revokers": {"revoker"}}
REPRODUCED = "e" * 64


def admitted(label="document", *, split="practice"):
    return AdmittedInput(label, digest({"version": label}), digest({"content": label}), "contributor", "curator",
                         frozenset({"practice", "adaptation"}), split, digest({"admission": label}))


def reports_of(components, *, fails=False):
    reports = []
    for wave in (1, 2):
        rows = tuple(Case(f"w{wave}-case-{i}", digest({"wave": wave, "i": i}), "valuation", False)
                     for i in range(12))
        p = Plan("comparison", "improved-retrieval", components, "f" * 64, wave, 2, 1, 10, rows, 12)
        b = tuple(Observation(row.task_id, row.task_digest, "fail" if i < 9 else "pass", 1, 1)
                  for i, row in enumerate(rows))
        c = tuple(replace(row, outcome="fail" if fails and i == 0 else "pass") for i, row in enumerate(b))
        reports.append(assess(p, baseline=b, candidate=c, evaluator="evaluator", proposer="proposer",
                              reviewers={"evaluator"}, exposure="sealed-clean", previous=reports))
    return p, reports


class CurriculumTests(unittest.TestCase):
    def test_separate_practice_requires_two_independent_failure_populations(self):
        _, reports = reports_of("a" * 64, fails=True)
        lesson = curriculum.Lesson("valuation", admitted(), REPRODUCED, "approved-financial-reference")
        context = dict(lessons=[lesson], admitted_reports={r["digest"] for r in reports},
                       reproduced_receipts={REPRODUCED}, reviewers={"evaluator", "curator"},
                       revoked=set(), holdout=set())
        one = curriculum.build_curriculum(reports[:1] * 2, **context)
        self.assertEqual(one["skills"], [])
        result = curriculum.build_curriculum(reports, **context)
        self.assertEqual(result["skills"][0]["state"], "practice_ready")
        self.assertEqual(result["skills"][0]["independent_failure_populations"], 2)
        self.assertNotIn("task_id", str(result))
        self.assertFalse(result["training_authorized"])

    def test_revoked_unreproduced_and_heldout_lessons_are_excluded(self):
        _, reports = reports_of("a" * 64, fails=True)
        lesson = curriculum.Lesson("valuation", admitted(), REPRODUCED, "benign-engineering-repair")
        context = dict(reports=reports, lessons=[lesson], admitted_reports={r["digest"] for r in reports},
                       reproduced_receipts={REPRODUCED}, reviewers={"evaluator", "curator"},
                       revoked=set(), holdout=set())
        for kwargs in ({"revoked": {lesson.practice.admission_digest}}, {"reproduced_receipts": set()},
                       {"holdout": {lesson.practice.content_digest}}):
            result = curriculum.build_curriculum(**{**context, **kwargs})
            self.assertEqual(result["skills"][0]["state"], "admitted_practice_missing")
        with self.assertRaisesRegex(Refused, "gap_report_not_independently_admitted"):
            curriculum.build_curriculum(**{**context, "admitted_reports": set()})

    def test_rehashed_duplicate_report_cannot_make_two_fresh_populations(self):
        _, reports = reports_of("a" * 64, fails=True)
        cloned = {**{k: v for k, v in reports[0].items() if k != "digest"}, "wave": 2}
        cloned["digest"] = digest(cloned)
        with self.assertRaisesRegex(Refused, "curriculum_gap_population_not_fresh"):
            curriculum.build_curriculum([reports[0], cloned], [], admitted_reports={reports[0]["digest"], cloned["digest"]},
                                        reproduced_receipts=set(), reviewers={"evaluator"}, revoked=set(), holdout=set())


class LifecycleTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.path = Path(temp.name) / "synthetic-knowledge.db"
        self.store = lifecycle.Lifecycle(self.path, baseline=BASE, baseline_evidence="d" * 64, **ROLES)
        self.root = self.store.current()["generation"]

    def prepare(self, newer="b", previous=None, material=None):
        previous = previous or BASE
        profile = {**previous, "retrieval": newer * 64}
        components = adaptation_identity("improved-retrieval", previous, profile)
        source = material or admitted(newer)
        design = self.store.register_design(reviewer="human-reviewer", method="improved-retrieval",
                                            components=components, inputs=[source], admission_reviewers={"curator"},
                                            holdout_digests=set(), expected_epoch=self.store.current()["epoch"])
        target = self.store.stage(actor="proposer", parent=self.store.current()["generation"],
                                  profile=profile, method="improved-retrieval", admitted_design=design)
        plan, reports = reports_of(components)
        for report in reports:
            self.store.register_report(evaluator="evaluator", report=report,
                                       expected_epoch=self.store.current()["epoch"])
        return {"generation": target, "plan": plan, "reports": reports, "admitted_design": design}

    def confirm(self, session, epoch=0, reviewer="human-reviewer"):
        return self.store.approve(reviewer=reviewer, expected_epoch=epoch, **session)

    def test_a_generation_built_from_its_own_evaluation_task_is_refused(self):
        leaked = replace(admitted("b"), content_digest=digest({"wave": 2, "i": 0}))
        with self.assertRaisesRegex(Refused, "generation_built_from_evaluation_task"):
            self.confirm(self.prepare(material=leaked))

    def test_a_withdrawn_generation_cannot_return_on_its_old_reports(self):
        first = self.prepare()
        self.confirm(first)
        self.store.withdraw(actor="revoker", identity=first["generation"], expected_epoch=1)
        again = self.prepare(material=admitted("relabelled"))
        self.assertEqual(again["reports"], first["reports"])
        with self.assertRaisesRegex(Refused, "generation_evaluation_already_used"):
            self.confirm(again, epoch=2)

    def test_self_declared_design_hash_cannot_stand_in_for_reviewer_registration(self):
        profile = {**BASE, "retrieval": "b" * 64}
        components = adaptation_identity("improved-retrieval", BASE, profile)
        draft = review_design("improved-retrieval", components, [admitted()],
                              reviewers={"curator"}, revoked=set(), holdout_digests=set())
        with self.assertRaisesRegex(Refused, "generation_design_not_independently_registered"):
            self.store.stage(actor="proposer", parent=self.root, profile=profile, method="improved-retrieval",
                             admitted_design=draft)
        with self.assertRaisesRegex(Refused, "independent_design_review_required"):
            self.store.register_design(reviewer="proposer", method="improved-retrieval", components=components,
                                       inputs=[admitted()], admission_reviewers={"curator"},
                                       holdout_digests=set(), expected_epoch=0)

    def test_rehashed_report_still_requires_independent_registration(self):
        session = self.prepare()
        original = session["reports"][-1]
        claimed = {**{k: v for k, v in original.items() if k != "digest"}, "claimed": True}
        claimed["digest"] = digest(claimed)
        with self.assertRaisesRegex(Refused, "independent_evaluator_registration_required"):
            self.store.register_report(evaluator="proposer", report=claimed, expected_epoch=0)
        with self.assertRaisesRegex(Refused, "generation_evaluation_not_independently_registered"):
            self.confirm({**session, "reports": [session["reports"][0], claimed]})

    def test_two_waves_and_distinct_authority_required(self):
        proposal = self.prepare()
        with self.assertRaisesRegex(Refused, "independent_approval_required"):
            self.confirm(proposal, reviewer="proposer")
        with self.assertRaisesRegex(Refused, "independent_approval_required"):
            self.confirm({**proposal, "reports": proposal["reports"][:1]})
        event = self.confirm(proposal)
        self.assertEqual((event["scope"], event["production_authorized"]), ("synthetic_reference", False))
        self.assertEqual(self.store.current()["generation"], proposal["generation"])

    def test_pinned_controls_and_frozen_scope_checked(self):
        proposal = self.prepare()
        with self.assertRaisesRegex(Refused, "generation_controls_are_frozen"):
            self.store.stage(actor="proposer", parent=self.root, profile={**BASE, "holdout_policy": "f" * 64},
                             method="improved-retrieval", admitted_design=proposal["admitted_design"])
        with self.assertRaisesRegex(Refused, "generation_evaluation_profile_mismatch"):
            self.confirm({**proposal, "plan": replace(proposal["plan"], components="c" * 64)})

    def test_withdrawal_restores_prior_generation_and_continues_event_chain(self):
        first = self.prepare()
        first_event = self.confirm(first)
        second = self.prepare("c", {**BASE, "retrieval": "b" * 64})
        second_event = self.confirm(second, epoch=1)
        event = self.store.withdraw(actor="revoker", identity=second["reports"][-1]["digest"], expected_epoch=2)
        self.assertEqual(event["active"], first["generation"])
        self.assertEqual(event["previous_digest"], second_event["digest"])
        self.assertEqual(second_event["previous_digest"], first_event["digest"])
        reopened = lifecycle.Lifecycle(self.path, baseline=BASE, baseline_evidence="d" * 64, **ROLES)
        self.assertEqual(reopened.current()["generation"], first["generation"])

    def test_content_withdrawal_covers_inherited_sources_and_can_halt(self):
        old_source = admitted("old")
        first = self.prepare(material=old_source)
        self.confirm(first)
        second = self.prepare("c", {**BASE, "retrieval": "b" * 64})
        self.confirm(second, epoch=1)
        event = self.store.withdraw(actor="revoker", identity=old_source.version_digest, expected_epoch=2)
        self.assertEqual(event["active"], self.root)
        event = self.store.withdraw(actor="revoker", identity="d" * 64, expected_epoch=3)
        self.assertIsNone(event["active"])

    def test_reviewed_rollback_cannot_target_revoked_or_unapproved_candidate(self):
        approved = self.prepare()
        other = self.prepare("c")
        self.confirm(approved)
        with self.assertRaisesRegex(Refused, "rollback_target_not_eligible"):
            self.store.rollback(reviewer="human-reviewer", target=other["generation"], expected_epoch=1)
        self.store.withdraw(actor="revoker", identity="d" * 64, expected_epoch=1)
        self.assertIsNone(self.store.current()["generation"])
        with self.assertRaisesRegex(Refused, "no_current_generation"):
            self.store.rollback(reviewer="human-reviewer", target=self.root, expected_epoch=2)

    def test_reviewed_rollback_restores_exact_prior_generation_and_epoch(self):
        first = self.prepare()
        second_profile = {**BASE, "retrieval": "b" * 64}
        self.confirm(first)
        second = self.prepare("c", second_profile)
        self.confirm(second, epoch=1)
        with self.assertRaisesRegex(Refused, "stale_generation_epoch"):
            self.store.rollback(reviewer="human-reviewer", target=first["generation"], expected_epoch=1)
        rollback = self.store.rollback(reviewer="human-reviewer", target=first["generation"], expected_epoch=2)
        self.assertEqual((rollback["active"], rollback["previous"], rollback["epoch"]),
                         (first["generation"], second["generation"], 3))
        self.assertFalse(rollback["production_authorized"])

    def test_one_of_two_concurrent_approvals_can_activate(self):
        staged = [self.prepare(choice) for choice in ("b", "c")]

        def attempt(session):
            try:
                return self.confirm(session)["action"]
            except Refused as error:
                return str(error)

        with ThreadPoolExecutor(2) as pool:
            result = sorted(pool.map(attempt, staged))
        self.assertEqual(result, ["approve_simulated_switch", "stale_generation_epoch"])
