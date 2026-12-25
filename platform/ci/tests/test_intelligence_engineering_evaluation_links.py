"""#1656 to #1659 end to end: a proposal becomes a level, and a leaked solution takes that level away."""

import hashlib
from pathlib import Path
import tempfile
import unittest

from intelligence.canonical import digest, dumps
from intelligence.engineering_evaluation import broker, custody, levels, patch_review
from intelligence.engineering_evaluation.common import Denied
from intelligence.engineering_evaluation.evidence_links import EvidenceLinks, void_scores
from intelligence.engineering_evaluation.level_ledger import LevelLedger

BASE, HEAD = "a" * 40, "b" * 40
FIXTURE = hashlib.sha256(b"fixture").hexdigest()
TESTS = patch_review.TestPlan("checks-v1", ("ci24", "numerical"), (FIXTURE,))
CATEGORIES = ("research", "repository", "patch", "ci24", "numerical")


def sha(name):
    return digest({"synthetic": name})


class WorkflowBase(unittest.TestCase):
    def setUp(self):
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.root = Path(directory.name)
        self.links = self.open_links()
        self.reviews = patch_review.ReviewLedger(self.root / "review.sqlite", evaluators={"evaluator"}, human_approvers={"human"},
                                                 reviewers={"reviewer"}, publishers={"publisher"}, approved_plans={TESTS.identity()})
        self.levels = LevelLedger(self.root / "levels.sqlite", evaluators={"evaluator"}, human_approvers={"human"}, revokers={"revoker"})
        self.custody = custody.Custody({"custodian"})
        for task, answer in (("npv", b"answer is 41.7"), ("wacc", b"answer is 8.25")):
            self.custody.register(caller="custodian", task=task, version="v1", prompt=f"compute {task}".encode(),
                                  solution=answer, evaluators={"evaluator"})

    def open_links(self, **roles):
        return EvidenceLinks(self.root / "links.sqlite", **{"evaluators": {"evaluator"}, "revokers": {"revoker"}, **roles})

    def checkout(self, task):
        """The evaluator reads one held-out solution; the custody audit row identifies that access."""
        self.custody.checkout(caller="evaluator", purpose="score-held-out", task=task, version="v1")
        return self.custody.audit_records(caller="custodian")[-1]["digest"]

    def propose(self):
        """The agent stages inert bytes. The exact manifest becomes the patch under review."""
        grant = broker.Grant("run-1", "agent", frozenset({"read", "propose"}), frozenset({"src/npv.py"}),
                             frozenset({"src/npv.py"}), 4, 100, 100, 50)
        workspace = broker.Broker(grant, {"src/npv.py": b"old"}, clock=lambda: 2)
        workspace.invoke(subject="agent", operation="read", path="src/npv.py")
        workspace.invoke(subject="agent", operation="propose", path="src/npv.py", content=b"new")
        patch = dumps(workspace.proposal_manifest())
        return patch, patch_review.Candidate(BASE, HEAD, "agent", hashlib.sha256(patch).hexdigest())

    def review(self, checkouts):
        patch, candidate = self.propose()
        manifest = dumps({"schema": "gefi.int11.test-observation.v1", "run_id": "run-1", "head_sha": HEAD,
                          "patch_sha256": candidate.patch_sha256, "plan_digest": TESTS.identity(), "source": "synthetic-evaluator",
                          "tests": [{"id": name, "status": "passed"} for name in TESTS.required]})
        target = {"candidate": candidate, "patch": patch, "plan": TESTS}
        receipt = self.reviews.record(actor="evaluator", manifest=manifest, **target)["receipt_digest"]
        self.links.bind(evaluator="evaluator", evidence=receipt, rests_on=checkouts)
        return target, receipt

    def reach_l2(self, sources):
        plan = levels.Plan("plan", tuple(levels.Case(f"case-{i}", CATEGORIES[i % 5], 2, 3, 2) for i in range(24)),
                           10**6, 10**6, 10**6, 10**6)
        rows = [{"case_id": c.case_id, "success": True, "regressions": 0, "regressions_checked": 2, "unsupported_claims": 0,
                 "claims_checked": 3, "evidence_linked": 2, "evidence_checked": 2, "security_violations": 0, "wall_ms": 1,
                 "cpu_ms": 1, "peak_rss_bytes": 1, "tool_calls": 1} for c in plan.cases]
        body = {"plan_digest": plan.identity(), "scope": "synthetic-independent", "rows": rows}
        observation = {**body, "evidence_digest": digest(body)}
        self.links.bind(evaluator="evaluator", evidence=observation["evidence_digest"], rests_on=sources)
        assessment = self.levels.record(evaluator="evaluator", subject="agent", plan=plan, observation=observation)
        self.links.require_clean(observation["evidence_digest"])
        self.levels.promote(human="human", subject="agent", assessment=assessment["assessment_digest"], level=2)
        return observation["evidence_digest"]

    def void(self, affected):
        return void_scores(affected, reviews=self.reviews, reviewer="reviewer", levels=self.levels, revoker="revoker")


class Workflow(WorkflowBase):
    def test_a_leaked_solution_blocks_publication_and_removes_the_level(self):
        target, receipt = self.review([self.checkout("npv"), self.checkout("wacc")])
        evidence = self.reach_l2([receipt])  # the level rests on the patch receipt, which rests on the checkouts
        approval = self.reviews.approve(human="human", receipt=receipt, current_base_sha=BASE, now=10, expires_at=50, **target)
        self.assertEqual(self.levels.current("agent"), 2)

        leak = self.custody.invalidate(caller="custodian", task="npv", version="v1", reason="training-exposure")
        # Custody alone changes no score.
        self.assertEqual((len(leak["prior_checkouts"]), self.levels.current("agent")), (1, 2))
        affected = self.links.withdraw(actor="revoker", identities=leak["prior_checkouts"])
        self.assertEqual(affected, sorted([receipt, evidence]))
        changes = self.void(affected)
        self.assertEqual([(row["from_level"], row["level"], row["reason"]) for row in changes], [(2, None, "evidence_revoked")])
        self.assertIsNone(self.levels.current("agent"))
        with self.assertRaisesRegex(Denied, "independent_receipt_unavailable"):
            self.reviews.consume_review(publisher="publisher", approval=approval, current_base_sha=BASE, now=11, **target)
        # Repeating the whole withdrawal after an interruption changes nothing more.
        self.assertEqual(self.links.withdraw(actor="revoker", identities=leak["prior_checkouts"]), affected)
        self.assertEqual(self.void(affected), [])

    def test_an_unrelated_leak_leaves_scores_in_place(self):
        target, receipt = self.review([self.checkout("npv")])
        self.checkout("wacc")
        self.reach_l2([receipt])
        leak = self.custody.invalidate(caller="custodian", task="wacc", version="v1", reason="retrieval-exposure")
        self.assertEqual(self.links.withdraw(actor="revoker", identities=leak["prior_checkouts"]), [])
        self.links.require_clean(receipt)
        approval = self.reviews.approve(human="human", receipt=receipt, current_base_sha=BASE, now=10, expires_at=50, **target)
        consumed = self.reviews.consume_review(publisher="publisher", approval=approval, current_base_sha=BASE, now=11, **target)
        self.assertEqual((consumed["publication"], self.levels.current("agent")), ("not_enabled", 2))


class LinkRules(WorkflowBase):
    def test_a_score_without_sources_or_on_withdrawn_sources_is_refused(self):
        bind = lambda evidence, *sources, **who: self.links.bind(**{"evaluator": "evaluator", **who}, evidence=evidence, rests_on=sources)
        for reason, call in (("independent_evaluator_required", lambda: bind(sha("a"), sha("b"), evaluator="agent")),
                             ("evidence_sources_invalid", lambda: bind(sha("a"))),
                             ("evidence_sources_invalid", lambda: bind(sha("a"), sha("a"))),
                             ("invalid_identity", lambda: bind(sha("a"), "run-1")),
                             ("evidence_not_bound", lambda: self.links.require_clean(sha("a"))),
                             ("independent_revoker_required", lambda: self.links.withdraw(actor="evaluator", identities=[sha("b")]))):
            with self.subTest(reason), self.assertRaisesRegex(Denied, reason):
                call()
        bind(sha("a"), sha("b"))
        bind(sha("a"), sha("b"))
        with self.assertRaisesRegex(Denied, "evidence_sources_immutable"):
            bind(sha("a"), sha("b"), sha("c"))
        self.assertEqual(self.links.withdraw(actor="revoker", identities=[sha("b")]), [sha("a")])
        for call in (lambda: bind(sha("later"), sha("b")), lambda: bind(sha("later"), sha("a")), lambda: self.links.require_clean(sha("a"))):
            with self.assertRaisesRegex(Denied, "evidence_source_withdrawn"):
                call()

    def test_withdrawal_follows_long_chains_and_cycles_and_survives_reopening(self):
        for i in range(40):
            self.links.bind(evaluator="evaluator", evidence=sha(i + 1), rests_on=[sha(i)])
        self.links.bind(evaluator="evaluator", evidence=sha(0), rests_on=[sha(40)])
        self.links.bind(evaluator="evaluator", evidence=sha("apart"), rests_on=[sha("other")])
        reopened = self.open_links()
        self.assertEqual(reopened.withdraw(actor="revoker", identities=[sha(20)]), sorted(sha(i) for i in range(41)))
        reopened.require_clean(sha("apart"))
        with self.assertRaisesRegex(Denied, "evidence_authority_changed"):
            self.open_links(evaluators={"agent"})
        with self.assertRaisesRegex(Denied, "authority_roles_must_be_distinct"):
            self.open_links(revokers={"evaluator"})

    def test_an_unexpected_ledger_refusal_is_not_swallowed(self):
        with self.assertRaisesRegex(Denied, "independent_reviewer_required"):
            void_scores([sha("a")], reviews=self.reviews, reviewer="agent", levels=self.levels, revoker="revoker")
        with self.assertRaisesRegex(Denied, "independent_revoker_required"):
            void_scores([sha("a")], reviews=self.reviews, reviewer="reviewer", levels=self.levels, revoker="agent")


if __name__ == "__main__":
    unittest.main()
