"""#1638 to #1661: repair lessons reach the curriculum, and leave it when their evidence is withdrawn."""

from dataclasses import replace
import json
from pathlib import Path
import tempfile
import unittest

from intelligence import manifest
from intelligence.canonical import digest
from intelligence.continual_adaptation import repair_lessons
from intelligence.continual_adaptation.consolidation import consolidate, recheck, select
from intelligence.continual_adaptation.contracts import AdmittedInput, Refused
from intelligence.continual_adaptation.curriculum import build_curriculum
from intelligence.continual_adaptation.paired import Case, Observation, Plan, assess
from intelligence.repair import benchmark, retrieval
from intelligence.repair.history import observe, repair, replay

FIX, OTHER_FIX = "9" * 40, "8" * 40
EVIDENCE = {"before log": "1" * 64, "after log": "2" * 64, "fixture": "a" * 64, "environment": "b" * 64,
            "merge record": "c" * 64, "cause": "d" * 64}


def attempt(passed=True, log="2", revision=FIX, reviewer="fixture-review", author="fixture-author"):
    def run(commit, ok, evidence):
        return replay(target=benchmark.TARGET, revision=commit, fixture_sha256="a" * 64, environment_sha256="b" * 64,
                      evidence_sha256=evidence * 64, executor="fixture-replay",
                      counts={"collected": 1, "passed": int(ok), "failed": int(not ok), "skipped": 0})
    return repair(run(benchmark.REVISION, False, "1"), candidate_revision=revision, author=author,
                  after=run(revision, passed, log), reviewer=reviewer,
                  merge={"revision": revision, "pull_request": 1, "record_sha256": "c" * 64},
                  cause={"category": "timing", "evidence_sha256": "d" * 64} if reviewer else None)


def observed(revision, conclusion):
    """A CI run of the benchmark target at `revision`."""
    identity = {"repository": "GenerativeFinance/gefi", "sha": revision, "run_id": "100", "run_attempt": 1,
                "job": benchmark.TARGET.lane}
    failed = conclusion == "failure"
    report = {"lane": benchmark.TARGET.lane, "revision": revision, "status": "failed" if failed else "passed",
              "dirty": False, "source_sha256": "e" * 64,
              "producer": {"run_id": "100", "run_attempt": "1", "job": benchmark.TARGET.lane},
              "checks": [{"name": benchmark.TARGET.check, "status": "failed" if failed else "passed",
                          "reason": "test_failed" if failed else ""}]}
    with tempfile.TemporaryDirectory() as directory:
        root = Path(directory)
        (root / f"{benchmark.TARGET.lane}.json").write_text(json.dumps(report))
        (root / manifest.MANIFEST_NAME).write_text(json.dumps(manifest.build(root, benchmark.TARGET.lane, identity)))
        return observe(root, identity, benchmark.TARGET, conclusion=conclusion)


def admission(receipt, skill="credit", **changes):
    identity = receipt["receipt_sha256"]
    item = AdmittedInput("repair-" + identity[:8], digest(["version", identity]), identity, "collector", "curator",
                         frozenset({"practice"}), "practice", digest(["admission", identity]))
    return {identity: repair_lessons.Admission(skill, replace(item, **changes))}


def serve(receipts, **options):
    locator = benchmark._locator(benchmark.REVISION, benchmark.TARGET)
    arguments = {"target": benchmark.TARGET, "revision": benchmark.REVISION, "revoked": set(),
                 "admitted": {row["receipt_sha256"] for row in receipts}, "locate": benchmark._locator}
    return retrieval.retrieve([{"receipt": row, "locator": locator} for row in receipts], **(arguments | options))


def convert(receipts, admissions=None, holdout=frozenset()):
    if admissions is None:
        admissions = {key: value for row in receipts for key, value in admission(row).items()}
    return repair_lessons.practice_lessons([serve(receipts)], admissions=admissions, holdout=holdout)


def withdrawn(receipts, revoked=frozenset(), holdout=frozenset(), admitted=None):
    admitted = {row["receipt_sha256"] for row in receipts} if admitted is None else admitted
    return repair_lessons.withdrawals(receipts, admitted=admitted, revoked=revoked, holdout=holdout)


def gap_reports():
    """Two fresh populations in which the candidate fails every credit task."""
    reports = []
    for population in (1, 2):
        cases = tuple(Case(f"p{population}-{i}", digest([population, i]), ("credit", "liquidity")[i % 2]) for i in range(12))
        plan = Plan(f"series-{population}", "improved-retrieval", "a" * 64, "b" * 64, 1, 1, 1, 1, cases, 1)
        before = [Observation(c.task_id, c.task_digest, "fail", 1, 1) for c in cases]
        after = [replace(o, outcome="fail" if c.skill == "credit" else "pass") for o, c in zip(before, cases)]
        reports.append(assess(plan, baseline=before, candidate=after, evaluator="evaluator", proposer="proposer",
                              reviewers={"evaluator"}, exposure="sealed-clean"))
    return reports


class Issued:
    """A curriculum and a practice selection issued from one repair catalog."""

    def __init__(self, receipts):
        self.receipts, converted, reports = receipts, convert(receipts), gap_reports()
        self.reports = reports
        context = {"reproduced_receipts": converted["reproduced_receipts"], "reviewers": {"evaluator", "curator"},
                   "revoked": withdrawn(receipts), "holdout": set()}
        self.curriculum = build_curriculum(reports, converted["lessons"], admitted_reports={r["digest"] for r in reports}, **context)
        self.experience = consolidate(converted["lessons"], **context)
        self.selection = select(self.curriculum, self.experience, gap_reports=reports, per_skill=2,
                                revoked=context["revoked"], holdout=set())

    def recheck(self, revoked):
        return recheck(self.selection, self.curriculum, self.experience, gap_reports=self.reports,
                       revoked=revoked, holdout=set())


class RepairLessons(unittest.TestCase):
    def test_a_reproduced_repair_reaches_the_curriculum_for_a_repeated_gap(self):
        receipt = attempt()
        issued = Issued([receipt])
        self.assertEqual([(row["skill"], row["state"], [p["reproduction_receipt"] for p in row["practice"]])
                          for row in issued.curriculum["skills"]],
                         [("credit", "practice_ready", [receipt["after"]["receipt_sha256"]])])
        self.assertEqual([row["content_digest"] for row in issued.experience["records"]], [receipt["receipt_sha256"]])
        self.assertEqual(issued.recheck(withdrawn([receipt]))["state"], "current")

    def test_revoking_any_repair_evidence_makes_an_issued_selection_stale(self):
        receipt = attempt()
        issued = Issued([receipt])
        parts = {**EVIDENCE, "before replay": receipt["before"]["receipt_sha256"],
                 "after replay": receipt["after"]["receipt_sha256"], "repair receipt": receipt["receipt_sha256"]}
        for name, part in parts.items():
            with self.subTest(name):
                result = issued.recheck(withdrawn([receipt], {part}))
                self.assertEqual((result["state"], [row["state"] for row in result["replacement"]["skills"]]),
                                 ("stale", ["admitted_practice_missing"]))
        # Without the translation the curriculum cannot see that the reviewed cause was withdrawn.
        self.assertEqual(issued.recheck({EVIDENCE["cause"]})["state"], "current")

    def test_a_later_failure_at_the_same_fix_revision_withdraws_the_lesson(self):
        fixed, failed, elsewhere = attempt(), attempt(False, "3"), attempt(False, "3", OTHER_FIX)
        issued, identity = Issued([fixed]), fixed["receipt_sha256"]
        self.assertEqual(issued.recheck(withdrawn([fixed, failed]))["state"], "stale")
        self.assertEqual(withdrawn([fixed, elsewhere]), set())
        # A failure that is itself revoked, or was never admitted, contests nothing.
        self.assertNotIn(identity, withdrawn([fixed, failed], {failed["receipt_sha256"]}))
        self.assertNotIn(identity, withdrawn([fixed, failed], admitted={identity}))
        self.assertIn(identity, withdrawn([fixed], admitted=set()))
        self.assertEqual(convert([fixed, failed])["excluded"], {"contested_correction": 1, "unsuccessful_repair": 1})

    def test_a_follow_up_repair_that_starts_from_the_failing_fix_contests_it(self):
        fixed = attempt()
        follow_up = repair(replay(target=benchmark.TARGET, revision=FIX, fixture_sha256="a" * 64, environment_sha256="b" * 64,
                                  evidence_sha256="3" * 64, executor="fixture-replay",
                                  counts={"collected": 1, "passed": 0, "failed": 1, "skipped": 0}),
                           candidate_revision=OTHER_FIX, author="someone")
        served = serve([fixed, follow_up])
        self.assertEqual((served["correction"], served["contested"]), (None, [fixed["receipt_sha256"]]))
        self.assertEqual(Issued([fixed]).recheck(withdrawn([fixed, follow_up]))["state"], "stale")

    def test_an_observed_failure_at_the_fix_revision_contests_it(self):
        fixed, identity = attempt(), attempt()["receipt_sha256"]
        for conclusion, contested in (("failure", True), ("success", False)):
            seen = observed(FIX, conclusion)
            served = serve([fixed, seen])
            self.assertEqual((served["correction"] is None, identity in withdrawn([fixed, seen])), (contested, contested))
        failure = observed(FIX, "failure")
        self.assertNotIn(identity, withdrawn([fixed, failure], {failure["manifest_sha256"]}))
        self.assertNotIn(identity, withdrawn([fixed, failure], admitted={identity}))

    def test_an_author_in_other_letter_case_cannot_admit_their_own_repair(self):
        receipt = attempt(author="Curator")
        self.assertEqual(convert([receipt])["excluded"], {"admitted_by_repair_author": 1})

    def test_only_admitted_independent_corrections_become_lessons(self):
        receipt, unreviewed = attempt(), attempt(reviewer=None)
        identity = receipt["receipt_sha256"]
        for expected, receipts, admissions, holdout in (
                ("merged_fix", [unreviewed], None, set()),
                ("unsuccessful_repair", [attempt(False)], None, set()),
                ("curriculum_admission_missing", [receipt], {}, set()),
                ("admission_for_other_content", [receipt], admission(receipt, content_digest="e" * 64), set()),
                ("admitted_by_repair_author", [receipt], admission(receipt, reviewer="fixture-author"), set()),
                ("heldout_evidence", [receipt], None, {EVIDENCE["fixture"]})):
            with self.subTest(expected):
                self.assertEqual(convert(receipts, admissions, holdout),
                                 {"lessons": [], "reproduced_receipts": set(), "excluded": {expected: 1}})
        self.assertIn(identity, withdrawn([receipt], holdout={EVIDENCE["fixture"]}))

    def test_one_reproduction_behind_two_receipts_counts_once(self):
        first, second = attempt(), attempt(reviewer="second-review")
        issued = Issued([first, second])
        self.assertEqual(len(issued.experience["records"]), 2)
        self.assertEqual(convert([first, second])["reproduced_receipts"], {first["after"]["receipt_sha256"]})
        both = repair_lessons.practice_lessons([serve([first]), serve([first])], admissions=admission(first), holdout=set())
        self.assertEqual(len(both["lessons"]), 1)

    def test_missing_authority_and_altered_receipts_are_refused(self):
        receipt = attempt()
        altered = {**receipt, "author": "someone-else"}
        blocked = serve([receipt], revoked=None)
        for reason, call in (
                ("admission_or_holdout_registry_unavailable", lambda: convert([receipt], holdout=None)),
                ("repair_lessons_unavailable", lambda: repair_lessons.practice_lessons([blocked], admissions={}, holdout=set())),
                ("repair_receipt_invalid", lambda: withdrawn([altered])),
                ("repair_receipt_invalid", lambda: withdrawn([None], admitted=set())),
                ("repair_receipt_invalid", lambda: repair_lessons.practice_lessons(
                    [{**serve([receipt]), "items": [{"state": "independently_reproduced_correction", "receipt": altered}]}],
                    admissions=admission(receipt), holdout=set())),
                ("repair_catalog_authority_unavailable", lambda: withdrawn([receipt], None))):
            with self.subTest(reason), self.assertRaisesRegex(Refused, reason):
                call()


if __name__ == "__main__":
    unittest.main()
