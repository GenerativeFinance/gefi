"""Acceptance gaps of #1660: adverse regressions, missing arms, spent tasks and longitudinal totals."""

from concurrent.futures import ThreadPoolExecutor
from dataclasses import replace
from pathlib import Path
import tempfile
import unittest

from intelligence.canonical import digest
from intelligence.continual_adaptation.contracts import Refused
from intelligence.continual_adaptation.paired import Case, Observation, Plan, assess
from intelligence.continual_adaptation.wave_register import WaveRegister

HEX = "a" * 64


def plan(wave=1, *, start=0, series="series", size=20, skills=("valuation",), protected=(), waves=2,
         method="improved-retrieval"):
    cases = tuple(Case(f"task-{i:03}", digest({"task": i}), skills[(i - start) % len(skills)], i - start in protected)
                  for i in range(start, start + size))
    return Plan(series, method, HEX, HEX, wave, waves, 1, 10, cases, 12)


def arms(target, baseline, candidate):
    """One letter per case: p pass, f fail, u unavailable, - no observation at all."""
    names = {"p": "pass", "f": "fail", "u": "unavailable"}
    return tuple([Observation(case.task_id, case.task_digest, names[mark], 1, 1)
                  for case, mark in zip(target.cases, marks, strict=True) if mark != "-"]
                 for marks in (baseline, candidate))


def score(target, baseline, candidate):
    a, b = arms(target, baseline, candidate)
    return assess(target, baseline=a, candidate=b, evaluator="evaluator", proposer="proposer",
                  reviewers={"evaluator"}, exposure="sealed-clean")


GOOD = ("f" * 16 + "p" * 4, "p" * 20)
BAD = ("p" * 20, "f" * 20)


class AdverseRegressionTests(unittest.TestCase):
    def test_a_skill_with_a_net_loss_is_named_and_narrows_a_winning_total(self):
        # Every tenth case is debt: 2 debt losses against 18 valuation gains.
        target = plan(skills=("debt",) + ("valuation",) * 9)
        report = score(target, ("p" + "f" * 9) * 2, ("f" + "p" * 9) * 2)
        self.assertEqual((report["counts"]["gain"], report["counts"]["loss"]), (18, 2))
        self.assertEqual(report["exact_sign_p"], {"numerator": 211, "denominator": 524288})
        self.assertEqual(report["recommendation"], "narrow")
        self.assertEqual(report["adverse_regressions"], {
            "lost_tasks": ["task-000", "task-010"], "protected_unresolved": [], "baseline_only_missing": 0,
            "candidate_only_missing": 0, "skills_with_net_loss": [{"skill": "debt", "gain": 0, "loss": 2}]})

    def test_a_loss_offset_within_its_skill_is_listed_without_narrowing(self):
        report = score(plan(), "p" + "f" * 19, "f" + "p" * 19)
        self.assertEqual(report["recommendation"], "go_for_independent_review")
        self.assertEqual(report["adverse_regressions"]["lost_tasks"], ["task-000"])
        self.assertEqual(report["adverse_regressions"]["skills_with_net_loss"], [])

    def test_missing_results_are_attributed_to_their_arm(self):
        # Tasks 0-5 are protected. Only 0 and 1 passed the baseline and lack a candidate result.
        target = plan(protected=range(6))
        report = score(target, "ppu-fp" + "p" + "f" * 13, "u-p-up" + "u" + "p" * 13)
        self.assertEqual(report["counts"]["missing_pairs"], 6)
        adverse = report["adverse_regressions"]
        self.assertEqual((adverse["candidate_only_missing"], adverse["baseline_only_missing"]), (4, 1))
        self.assertEqual(adverse["protected_unresolved"], ["task-000", "task-001"])
        self.assertEqual(report["recommendation"], "narrow")

    def test_no_net_gain_or_an_inconclusive_wave_narrows(self):
        self.assertEqual(score(plan(), "p" * 20, "p" * 20)["recommendation"], "narrow")
        first, second = plan(), plan(2, start=20)
        weak = score(first, "f" * 3 + "p" * 17, "p" * 20)
        a, b = arms(second, *GOOD)
        later = assess(second, baseline=a, candidate=b, evaluator="evaluator", proposer="proposer",
                       reviewers={"evaluator"}, exposure="sealed-clean", previous=[weak])
        self.assertEqual((weak["recommendation"], later["recommendation"]), ("narrow", "narrow"))

    def test_a_clean_report_keeps_the_earlier_shape(self):
        self.assertNotIn("adverse_regressions", score(plan(), *GOOD))


class RegisterTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.path = Path(temp.name) / "waves.sqlite"
        self.register = WaveRegister(self.path, evaluators={"evaluator"})

    def open(self, target, evaluator="evaluator", proposer="proposer"):
        return self.register.register(target, evaluator=evaluator, proposer=proposer)

    def report(self, target, marks=GOOD, evaluator="evaluator"):
        a, b = arms(target, *marks)
        return self.register.report(target, evaluator=evaluator, baseline=a, candidate=b, exposure="sealed-clean")

    def test_two_registered_waves_give_a_longitudinal_total(self):
        first, second = plan(), plan(2, start=20)
        series = self.open(first)["series_digest"]
        self.assertEqual(self.register.summary(series)["registered_without_report"], 1)
        self.assertIsNone(self.register.summary(series)["net_gain_rate_bounds"])
        self.report(first)
        self.assertEqual(self.register.summary(series)["recommendation"], "incomplete")
        self.open(second)
        self.report(second, ("f" * 16 + "p" * 4, "-" + "p" * 19))
        summary = self.register.summary(series)
        self.assertEqual(summary["net_gain_by_wave"], [16, 15])
        self.assertEqual(summary["counts"]["missing_pairs"], 1)
        # 31 net of 40 registered pairs, plus or minus the one missing pair.
        self.assertEqual(summary["net_gain_rate_bounds"],
                         [{"numerator": 3, "denominator": 4}, {"numerator": 4, "denominator": 5}])
        self.assertEqual((summary["adverse_waves"], summary["recommendation"]), ([2], "narrow"))
        self.assertFalse(summary["promotion_authorized"])

    def test_two_clean_waves_reach_independent_review(self):
        for target in (plan(), plan(2, start=20)):
            series = self.open(target)["series_digest"]
            self.report(target)
        self.assertEqual(self.register.summary(series)["recommendation"], "go_for_independent_review")

    def test_a_stopped_series_cannot_continue_or_restart_on_its_tasks(self):
        self.open(plan())
        self.assertEqual(self.report(plan(), BAD)["recommendation"], "stop")
        with self.assertRaisesRegex(Refused, "series_already_stopped"):
            self.open(plan(2, start=20))
        with self.assertRaisesRegex(Refused, "paired_task_already_spent"):
            self.open(plan(series="renamed"))
        with self.assertRaisesRegex(Refused, "paired_task_already_spent"):
            self.open(plan(series="renamed", start=19))
        self.open(plan(series="renamed", start=20))

    def test_a_refused_registration_spends_nothing(self):
        self.open(plan())
        with self.assertRaisesRegex(Refused, "paired_task_already_spent"):
            self.open(plan(series="other", start=19))
        self.open(plan(series="third", start=20))

    def test_two_methods_may_share_a_population(self):
        self.open(plan())
        self.open(plan(series="organization", method="knowledge-organization"))

    def test_registration_order_and_one_report_per_wave(self):
        with self.assertRaisesRegex(Refused, "wave_registration_out_of_order"):
            self.open(plan(2, start=20))
        with self.assertRaisesRegex(Refused, "wave_not_registered"):
            self.report(plan())
        self.open(plan())
        with self.assertRaisesRegex(Refused, "wave_registration_out_of_order"):
            self.open(plan())
        with self.assertRaisesRegex(Refused, "previous_wave_not_reported"):
            self.open(plan(2, start=20))
        changed = plan()
        changed = replace(changed, cases=(replace(changed.cases[0], protected=True),) + changed.cases[1:])
        with self.assertRaisesRegex(Refused, "wave_not_registered"):
            self.report(changed)
        self.report(plan(), BAD)
        with self.assertRaisesRegex(Refused, "wave_already_reported"):
            self.report(plan())

    def test_the_registered_evaluator_scores_and_is_not_the_proposer(self):
        for evaluator, proposer in (("proposer", "proposer"), ("stranger", "proposer"), ("evaluator", "evaluator")):
            with self.subTest(evaluator=evaluator), self.assertRaisesRegex(Refused, "independent_evaluator_required"):
                self.open(plan(), evaluator, proposer)
        self.open(plan())
        with self.assertRaisesRegex(Refused, "independent_evaluator_required"):
            self.report(plan(), evaluator="stranger")
        other = WaveRegister(self.path, evaluators={"evaluator", "second"})
        a, b = arms(plan(), *GOOD)
        with self.assertRaisesRegex(Refused, "independent_evaluator_required"):
            other.report(plan(), evaluator="second", baseline=a, candidate=b, exposure="sealed-clean")
        with self.assertRaisesRegex(Refused, "independent_evaluator_required"):
            WaveRegister(self.path, evaluators=())
        with self.assertRaisesRegex(Refused, "series_unknown"):
            self.register.summary("0" * 64)

    def test_state_survives_reopen_and_a_changed_report_is_refused(self):
        series = self.open(plan())["series_digest"]
        self.report(plan(), BAD)
        reopened = WaveRegister(self.path, evaluators={"evaluator"})
        self.assertEqual(reopened.summary(series)["recommendation"], "stop")
        with reopened._transaction() as conn:
            conn.execute("""UPDATE waves SET report=CAST(replace(CAST(report AS TEXT), '"stop"', '"narrow"') AS BLOB)""")
        with self.assertRaisesRegex(Refused, "wave_report_integrity_failed"):
            reopened.summary(series)

    def test_only_one_concurrent_series_can_spend_a_population(self):
        def attempt(name):
            try:
                self.open(plan(series=name))
                return "registered"
            except Refused as error:
                return str(error)

        with ThreadPoolExecutor(2) as pool:
            self.assertEqual(sorted(pool.map(attempt, ("one", "two"))), ["paired_task_already_spent", "registered"])


if __name__ == "__main__":
    unittest.main()
