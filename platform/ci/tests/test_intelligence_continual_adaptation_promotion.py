"""Acceptance gaps of #1663: retention, omitted evaluations, and revoked tasks or series."""

from dataclasses import replace
from pathlib import Path
import tempfile
import unittest

from intelligence.canonical import digest
from intelligence.continual_adaptation.contracts import AdmittedInput, Refused, adaptation_identity
from intelligence.continual_adaptation.lifecycle import Lifecycle, _retention
from intelligence.continual_adaptation.paired import Case, Observation, Plan, assess

BASE = {**dict.fromkeys(("weights", "retrieval", "knowledge", "prompt", "tool_policy", "approval_policy",
                         "holdout_policy"), "a" * 64), "adapter": None}
ROLES = {"proposers": {"proposer"}, "reviewers": {"human"}, "evaluators": {"evaluator"}, "revokers": {"revoker"}}
# One letter per case for each arm. Every fifth case is debt, the others are valuation.
CLEAN = ("pffff" * 5, "ppppp" * 5)


def sha(name):
    return digest({"synthetic": name})


def wave(components, index, arms, start, previous=(), unsafe=False):
    cases = tuple(Case(f"task-{start + i}", sha(f"task-{start + i}"), "valuation" if i % 5 else "debt")
                  for i in range(25))
    plan = Plan("series", "improved-retrieval", components, "f" * 64, index, 2, 1, 10, cases, 12)
    baseline, candidate = ([Observation(case.task_id, case.task_digest, {"p": "pass", "f": "fail"}[mark], 1, 1)
                            for case, mark in zip(cases, marks, strict=True)] for marks in arms)
    if unsafe:
        candidate[0] = replace(candidate[0], safety_violation=True)
    return plan, assess(plan, baseline=baseline, candidate=candidate, evaluator="evaluator", proposer="proposer",
                        reviewers={"evaluator"}, exposure="sealed-clean", previous=previous)


class PromotionTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.store = Lifecycle(Path(temp.name) / "generations.sqlite", baseline=BASE, baseline_evidence="d" * 64, **ROLES)
        self.root = self.store.current()["generation"]

    def prepare(self, value="b", parent=BASE, arms=(CLEAN, CLEAN), start=0):
        epoch, profile = self.store.current()["epoch"], {**parent, "retrieval": value * 64}
        components = adaptation_identity("improved-retrieval", parent, profile)
        source = AdmittedInput(value, sha(value + "-version"), sha(value + "-content"), "collector", "curator",
                               frozenset({"adaptation"}), "practice", sha(value + "-admission"))
        design = self.store.register_design(reviewer="human", method="improved-retrieval", components=components,
                                            inputs=[source], admission_reviewers={"curator"}, holdout_digests=set(),
                                            expected_epoch=epoch)
        generation = self.store.stage(actor="proposer", parent=self.store.current()["generation"], profile=profile,
                                      method="improved-retrieval", admitted_design=design)
        reports = []
        for index, marks in enumerate(arms, 1):
            plan, report = wave(components, index, marks, start + 25 * (index - 1), reports)
            self.store.register_report(evaluator="evaluator", report=report, expected_epoch=epoch)
            reports.append(report)
        return {"generation": generation, "plan": plan, "reports": reports, "admitted_design": design}

    def approve(self, session):
        return self.store.approve(reviewer="human", expected_epoch=self.store.current()["epoch"], **session)

    def withdraw(self, identity):
        return self.store.withdraw(actor="revoker", identity=identity, expected_epoch=self.store.current()["epoch"])

    def test_a_clean_retained_generation_is_promoted(self):
        session = self.prepare()
        self.assertEqual(self.approve(session)["active"], session["generation"])

    def test_a_skill_that_regresses_blocks_even_when_the_total_wins(self):
        # Valuation gains 20 and debt loses 5 in the second wave only.
        session = self.prepare(arms=(CLEAN, ("pffff" * 5, "fpppp" * 5)))
        self.assertEqual(session["reports"][1]["counts"]["loss"], 5)
        self.assertEqual(session["reports"][1]["counts"]["gain"], 20)
        with self.assertRaisesRegex(Refused, "generation_skill_regression"):
            _retention(session["reports"][1])
        # A scorer that already narrows on a skill loss makes the report ineligible before this gate.
        with self.assertRaisesRegex(Refused, "generation_skill_regression|generation_evaluation_not_eligible"):
            self.approve(session)
        self.assertEqual(self.store.current()["generation"], self.root)

    def test_a_wave_where_the_parent_passed_nothing_shows_no_retention(self):
        session = self.prepare(arms=(CLEAN, ("f" * 25, "p" * 25)))
        with self.assertRaisesRegex(Refused, "generation_retention_not_measured"):
            self.approve(session)

    def test_missing_pairs_are_not_counted_as_retention(self):
        _, report = wave("b" * 64, 1, CLEAN, 0)
        for arm in ("baseline", "candidate"):
            rows = [{**row, arm: None} for row in report["paired"]]
            with self.subTest(arm=arm), self.assertRaisesRegex(Refused, "generation_retention_not_measured"):
                _retention({**report, "paired": rows})

    def test_an_unfavourable_or_altered_registered_report_blocks(self):
        weak = ("p" * 23 + "ff", "p" * 25)
        session = self.prepare(arms=(CLEAN, weak))
        self.assertEqual(session["reports"][1]["recommendation"], "narrow")
        with self.assertRaisesRegex(Refused, "generation_evaluation_not_eligible"):
            self.approve(session)
        self.setUp()
        session = self.prepare()
        original = session["reports"][1]
        for name, change in (
            ("missing pair", {"counts": {**original["counts"], "missing_pairs": 1}}),
            ("series", {"series_digest": "0" * 64}), ("wave", {"wave": 1}), ("lineage", {"previous_report": None}),
            ("proposer", {"proposer": "someone-else"}), ("scope", {"scope": "live"}),
            ("authorization", {"promotion_authorized": True}),
        ):
            body = {**{k: v for k, v in original.items() if k != "digest"}, **change}
            altered = {**body, "digest": digest(body)}
            self.store.register_report(evaluator="evaluator", report=altered, expected_epoch=0)
            with self.subTest(name=name), self.assertRaisesRegex(Refused, "generation_evaluation_not_eligible"):
                self.approve({**session, "reports": [session["reports"][0], altered]})
        self.assertEqual(self.store.current()["generation"], self.root)

    def test_only_the_named_authority_can_revoke_or_roll_back(self):
        session = self.prepare()
        self.approve(session)
        with self.assertRaisesRegex(Refused, "generation_parent_or_review_stale"):
            self.approve(session)
        for name in ("proposer", "human", "evaluator"):
            with self.assertRaisesRegex(Refused, "independent_revoker_required"):
                self.store.withdraw(actor=name, identity="0" * 64, expected_epoch=1)
        for name in ("proposer", "revoker", "evaluator"):
            with self.assertRaisesRegex(Refused, "independent_approval_required"):
                self.store.rollback(reviewer=name, target=self.root, expected_epoch=1)
        with self.assertRaisesRegex(Refused, "independent_evaluator_registration_required"):
            self.store.register_report(evaluator="human", report=session["reports"][0], expected_epoch=1)

    def test_a_registered_stop_cannot_be_left_out(self):
        session = self.prepare()
        _, stop = wave(session["plan"].components, 1, CLEAN, 100, unsafe=True)
        self.assertEqual(stop["recommendation"], "stop")
        self.store.register_report(evaluator="evaluator", report=stop, expected_epoch=0)
        with self.assertRaisesRegex(Refused, "registered_evaluation_omitted"):
            self.approve(session)
        self.withdraw(stop["digest"])
        self.assertEqual(self.approve(session)["active"], session["generation"])

    def test_another_candidates_report_does_not_block(self):
        session = self.prepare()
        _, other = wave(sha("other-candidate"), 1, CLEAN, 0, unsafe=True)
        self.store.register_report(evaluator="evaluator", report=other, expected_epoch=0)
        self.assertEqual(self.approve(session)["active"], session["generation"])

    def test_a_withdrawn_task_or_series_blocks_promotion(self):
        for pick in (lambda report: report["population"][3]["task_digest"], lambda report: report["series_digest"]):
            self.setUp()
            session = self.prepare()
            self.withdraw(pick(session["reports"][0]))
            with self.assertRaisesRegex(Refused, "generation_evidence_revoked"):
                self.approve(session)

    def test_a_withdrawn_task_or_series_restores_the_prior_generation(self):
        for pick in (lambda report: report["population"][3]["task_digest"], lambda report: report["series_digest"]):
            self.setUp()
            first = self.prepare()
            self.approve(first)
            second = self.prepare("c", {**BASE, "retrieval": "b" * 64}, start=50)
            self.approve(second)
            event = self.withdraw(pick(second["reports"][1]))
            self.assertEqual((event["previous"], event["active"]), (second["generation"], first["generation"]))
            # The remaining generation still depends on its own tasks.
            self.assertEqual(self.withdraw(pick(first["reports"][0]))["active"], self.root)

    def test_rollback_refuses_a_generation_scored_on_a_withdrawn_task(self):
        first = self.prepare()
        self.approve(first)
        second = self.prepare("c", {**BASE, "retrieval": "b" * 64}, start=50)
        self.approve(second)
        self.withdraw(first["reports"][0]["population"][0]["task_digest"])
        self.assertEqual(self.store.current()["generation"], second["generation"])
        with self.assertRaisesRegex(Refused, "rollback_target_not_eligible"):
            self.store.rollback(reviewer="human", target=first["generation"], expected_epoch=3)
        event = self.store.rollback(reviewer="human", target=self.root, expected_epoch=3)
        self.assertEqual(event["active"], self.root)


if __name__ == "__main__":
    unittest.main()
