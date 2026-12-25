"""Acceptance gaps of #1661: consolidated experience, exclusion reasons and revoked lessons."""

from dataclasses import replace
import unittest

from intelligence.canonical import digest
from intelligence.continual_adaptation import study
from intelligence.continual_adaptation.consolidation import consolidate, recheck, select
from intelligence.continual_adaptation.contracts import AdmittedInput, Refused
from intelligence.continual_adaptation.curriculum import Lesson, build_curriculum
from intelligence.continual_adaptation.paired import Case, Observation, Plan, assess

REPAIR, REFERENCE = "benign-engineering-repair", "approved-financial-reference"


def sha(name):
    return digest({"synthetic": name})


def lesson(name, skill="valuation", *, content=None, kind=REFERENCE, **changes):
    item = AdmittedInput(name, sha(name + "-version"), sha(content or name), "collector", "curator",
                         frozenset({"practice"}), "practice", sha(name + "-admission"))
    return Lesson(skill, replace(item, **changes), sha(name + "-receipt"), kind)


def report(population, failing, method="improved-retrieval", *, wave_tasks=12):
    """One wave whose candidate fails the listed skills. Cases alternate valuation, credit, liquidity."""
    skills = ("valuation", "credit", "liquidity")
    cases = tuple(Case(f"p{population}-{i}", digest({"population": population, "i": i}), skills[i % 3])
                  for i in range(wave_tasks))
    plan = Plan(f"series-{population}", method, "a" * 64, "b" * 64, 1, 1, 1, 1, cases, 1)
    baseline = [Observation(c.task_id, c.task_digest, "fail", 1, 1) for c in cases]
    candidate = [replace(o, outcome="fail" if c.skill in failing else "pass") for o, c in zip(baseline, cases)]
    return assess(plan, baseline=baseline, candidate=candidate, evaluator="evaluator", proposer="proposer",
                  reviewers={"evaluator"}, exposure="sealed-clean")


def curriculum(reports, **changes):
    context = {"admitted_reports": {row["digest"] for row in reports}, "reproduced_receipts": set(),
               "reviewers": {"evaluator"}, "revoked": set(), "holdout": set(), **changes}
    return build_curriculum(reports, [], **context)


def experience(lessons, **changes):
    context = {"reproduced_receipts": {row.independently_reproduced_receipt for row in lessons},
               "reviewers": {"curator"}, "revoked": set(), "holdout": set(), **changes}
    return consolidate(lessons, **context)


class GapPopulationTests(unittest.TestCase):
    def test_the_packages_own_two_method_study_is_accepted(self):
        observed = study.run_study(study.FIXTURE.read_bytes(), "0" * 40)["observed"]
        reports = [wave for method in observed.values() for wave in method["waves"]]
        self.assertEqual(len(reports), 4)
        result = curriculum(reports, reviewers={"fixture-evaluator"})
        self.assertTrue(result["skills"])
        self.assertLessEqual(max(row["independent_failure_populations"] for row in result["skills"]), 2)

    def test_two_methods_on_one_population_are_one_failure_population(self):
        pair = [report(1, {"credit"}), report(1, {"credit"}, "knowledge-organization")]
        self.assertEqual(curriculum(pair)["skills"], [])
        result = curriculum([*pair, report(2, {"credit"})])
        self.assertEqual([(row["skill"], row["independent_failure_populations"]) for row in result["skills"]],
                         [("credit", 2)])

    def test_the_same_method_twice_or_a_partial_overlap_is_refused(self):
        first = report(1, {"credit"})
        for other in (report(1, {"valuation"}), report(1, {"credit"}, "knowledge-organization", wave_tasks=11)):
            with self.assertRaisesRegex(Refused, "curriculum_gap_population_not_fresh"):
                curriculum([first, other])

    def test_unverified_or_altered_gap_reports_are_refused(self):
        base = report(1, {"credit"})

        def sealed(change):
            body = {k: v for k, v in base.items() if k != "digest"}
            body = {**body, "paired": [dict(row) for row in body["paired"]],
                    "population": [dict(row) for row in body["population"]], "counts": dict(body["counts"])}
            change(body)
            return {**body, "digest": digest(body)}

        def candidate(key, value):
            return lambda body: body["paired"][0].update(candidate={**body["paired"][0]["candidate"], key: value})

        unverified, mismatch = "gap_report_not_independently_admitted", "curriculum_gap_population_mismatch"
        fresh = "curriculum_gap_population_not_fresh"
        for reason, row, context in (
            (unverified, base, {"revoked": {base["digest"]}}), (unverified, base, {"reviewers": set()}),
            (unverified, {**base, "wave": 9}, {}), (unverified, sealed(lambda b: b.update(schema="other")), {}),
            (unverified, sealed(lambda b: b.update(proposer="evaluator")), {}),
            ("safety_observation_requires_independent_review",
             sealed(lambda b: b["counts"].update(safety_violation_pairs=1)), {}),
            (fresh, sealed(lambda b: b.update(population=[], paired=[])), {}),
            (fresh, sealed(lambda b: b["population"][0].update(task_digest=b["population"][1]["task_digest"])), {}),
            (mismatch, sealed(lambda b: b["paired"].pop()), {}),
            (mismatch, sealed(lambda b: b["paired"].append(b["paired"][0])), {}),
            (mismatch, sealed(lambda b: b["paired"][0].update(task_id="unknown")), {}),
            (mismatch, sealed(candidate("task_id", "unknown")), {}),
            (mismatch, sealed(candidate("task_digest", "0" * 64)), {}),
            ("revocation_or_holdout_registry_unavailable", base, {"revoked": None}),
            ("revocation_or_holdout_registry_unavailable", base, {"holdout": None}),
        ):
            with self.subTest(reason=reason), self.assertRaisesRegex(Refused, reason):
                curriculum([row], **context)
        absent = sealed(lambda b: b["paired"][0].update(candidate=None))
        self.assertEqual(curriculum([absent])["skills"], [])


class ConsolidationTests(unittest.TestCase):
    def test_equal_content_becomes_one_record_with_each_reproduction(self):
        lessons = [lesson("one", content="same"), lesson("two", content="same", kind=REPAIR), lesson("three")]
        result = experience([*lessons, lessons[0]])
        self.assertEqual(len(result["records"]), 2)
        merged = next(row for row in result["records"] if row["content_digest"] == sha("same"))
        self.assertEqual(merged["independent_reproductions"], 2)
        self.assertEqual([row["source_id"] for row in merged["sources"]], ["one", "two"])
        self.assertEqual(result["digest"], experience(lessons[::-1])["digest"])
        self.assertFalse(result["training_authorized"])

    def test_one_receipt_under_two_sources_is_one_reproduction(self):
        first = lesson("one", content="same")
        second = replace(lesson("two", content="same"),
                         independently_reproduced_receipt=first.independently_reproduced_receipt)
        self.assertEqual(experience([first, second])["records"][0]["independent_reproductions"], 1)

    def test_each_exclusion_keeps_its_reason(self):
        base = lesson("base")
        proof, item = base.independently_reproduced_receipt, base.practice
        for reason, row, context in (
            ("reproduction_missing", base, {"reproduced_receipts": set()}),
            ("reproduction_revoked", base, {"revoked": {proof}}),
            ("lesson_kind_not_allowed", replace(base, kind="failed-repair"), {}),
            ("practice_split_required", lesson("base", split="training"), {}),
            ("independent_admission_unavailable", base, {"revoked": {item.content_digest}}),
            ("independent_admission_unavailable", lesson("base", reviewer="collector"), {}),
            ("heldout_input_prohibited", base, {"holdout": {item.content_digest}}),
            ("adaptation_use_not_permitted", lesson("base", permitted_uses=frozenset({"training"})), {}),
        ):
            with self.subTest(reason=reason):
                result = experience([row, lesson("kept")], **{
                    "reproduced_receipts": {proof, sha("kept-receipt")}, **context}) if "reproduced_receipts" not in context \
                    else experience([row], **context)
                self.assertEqual(result["excluded"], {reason: 1})
        for name in ("revoked", "holdout"):
            with self.assertRaisesRegex(Refused, "revocation_or_holdout_registry_unavailable"):
                experience([base], **{name: None})


class SelectionTests(unittest.TestCase):
    def setUp(self):
        self.lessons = [lesson("weak", "credit"), lesson("strong-a", "credit", content="strong"),
                        lesson("strong-b", "credit", content="strong"), lesson("other", "valuation"),
                        lesson("unneeded", "liquidity")]
        self.reports = [report(1, {"credit", "valuation"}), report(2, {"credit", "valuation"}),
                        report(3, {"credit"}), report(4, {"liquidity"})]
        self.curriculum = curriculum(self.reports)
        self.experience = experience(self.lessons)

    def choose(self, per_skill=1, revoked=(), holdout=()):
        return select(self.curriculum, self.experience, gap_reports=self.reports,
                      per_skill=per_skill, revoked=set(revoked), holdout=set(holdout))

    def test_weakest_skill_first_and_best_reproduced_lesson_first(self):
        result = self.choose()
        self.assertEqual([(row["skill"], row["independent_failure_populations"]) for row in result["skills"]],
                         [("credit", 3), ("valuation", 2)])
        self.assertEqual({row["state"] for row in result["skills"]}, {"practice_ready"})
        self.assertEqual(result["skills"][0]["practice"][0]["source_id"], "strong-a")
        self.assertEqual(result["skills"][0]["practice"][0]["independent_reproductions"], 2)
        self.assertEqual(len(self.choose(2)["skills"][0]["practice"]), 2)
        self.assertFalse(result["training_authorized"])

    def test_a_later_revocation_makes_the_issued_selection_stale(self):
        issued = self.choose()
        context = {"gap_reports": self.reports, "revoked": set(), "holdout": set()}
        self.assertEqual(recheck(issued, self.curriculum, self.experience, **context)["state"], "current")
        first = self.lessons[1].practice
        for name, revoked, holdout, source in (
            ("one source", {first.admission_digest}, set(), "strong-b"),
            ("receipt", {self.lessons[1].independently_reproduced_receipt}, set(), "strong-b"),
            ("version", {first.version_digest}, set(), "strong-b"),
            ("content", {first.content_digest}, set(), "weak"),
            ("new holdout", set(), {first.content_digest}, "weak"),
        ):
            with self.subTest(name=name):
                result = recheck(issued, self.curriculum, self.experience, gap_reports=self.reports,
                                 revoked=revoked, holdout=holdout)
                self.assertEqual(result["state"], "stale")
                self.assertEqual(result["replacement"]["skills"][0]["practice"][0]["source_id"], source)
        withdrawn = recheck(issued, self.curriculum, self.experience, gap_reports=self.reports,
                            revoked={issued["digest"]}, holdout=set())
        self.assertEqual((withdrawn["state"], withdrawn["replacement"]), ("stale", None))

    def test_a_gap_without_a_clean_lesson_is_kept(self):
        result = self.choose(revoked={self.lessons[3].practice.admission_digest})
        self.assertEqual((result["skills"][1]["state"], result["skills"][1]["practice"]),
                         ("admitted_practice_missing", []))

    def test_revoked_gap_evidence_and_changed_documents_are_refused(self):
        issued = self.choose()
        for identity in (self.curriculum["digest"], self.experience["digest"], self.curriculum["gap_reports"][0]):
            with self.assertRaisesRegex(Refused, "curriculum_evidence_revoked"):
                self.choose(revoked={identity})
        record = next(row for row in self.experience["records"] if row["content_digest"] == sha("strong"))
        chosen = self.choose(revoked={record["record_digest"]})
        self.assertEqual(chosen["skills"][0]["practice"][0]["source_id"], "weak")
        for revoked, holdout in ((None, set()), (set(), None)):
            with self.assertRaisesRegex(Refused, "revocation_or_holdout_registry_unavailable"):
                select(self.curriculum, self.experience, gap_reports=self.reports,
                       per_skill=1, revoked=revoked, holdout=holdout)
        for wrong in (None, self.experience):
            with self.assertRaisesRegex(Refused, "curriculum_integrity_failed"):
                select(wrong, self.experience, gap_reports=self.reports, per_skill=1, revoked=set(), holdout=set())
        with self.assertRaisesRegex(Refused, "curriculum_integrity_failed"):
            select({**self.curriculum, "skills": []}, self.experience, gap_reports=self.reports,
                   per_skill=1, revoked=set(), holdout=set())
        with self.assertRaisesRegex(Refused, "experience_integrity_failed"):
            select(self.curriculum, {**self.experience, "records": []}, gap_reports=self.reports,
                   per_skill=1, revoked=set(), holdout=set())
        with self.assertRaisesRegex(Refused, "selection_integrity_failed"):
            recheck({**issued, "per_skill": 2}, self.curriculum, self.experience, gap_reports=self.reports,
                    revoked=set(), holdout=set())
        with self.assertRaisesRegex(Refused, "selection_evidence_mismatch"):
            recheck(issued, self.curriculum, experience(self.lessons[:1]), gap_reports=self.reports,
                    revoked=set(), holdout=set())

    def test_withdrawing_a_task_or_a_series_reaches_an_issued_selection(self):
        issued = self.choose()
        for identity in (self.reports[0]["population"][0]["task_digest"], self.reports[-1]["series_digest"]):
            with self.assertRaisesRegex(Refused, "curriculum_evidence_revoked"):
                recheck(issued, self.curriculum, self.experience, gap_reports=self.reports,
                        revoked={identity}, holdout=set())

    def test_the_gap_reports_must_be_the_ones_the_curriculum_used(self):
        edited = {**self.reports[0], "series_digest": "0" * 64}
        for reports, reason in ((self.reports[1:], "curriculum_gap_reports_mismatch"),
                                ([*self.reports, report(9, {"credit"})], "curriculum_gap_reports_mismatch"),
                                ([edited, *self.reports[1:]], "gap_report_integrity_failed")):
            with self.assertRaisesRegex(Refused, reason):
                select(self.curriculum, self.experience, gap_reports=reports, per_skill=1, revoked=set(), holdout=set())


if __name__ == "__main__":
    unittest.main()
