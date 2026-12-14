"""Verify retained paired results without fetching pending PRs or fitting a policy."""

import copy
from fractions import Fraction
import json
import unittest

import execution_paper_transfer as study


class ExecutionPaperTransferTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.record = json.loads(study.RESULT.read_bytes())
        cls.rows = {(r["scenarioId"], r["simulator"], r["policy"]): r for r in cls.record["rows"]}

    def test_registered_population_and_exact_retained_ledger(self):
        self.assertEqual(study.verify(self.record), {
            "policyScenarioRows": 36, "reconciliationMismatches": 0,
            "executedConstraintViolations": 0, "allMissingLiquidityScenarioRows": 6,
        })
        self.assertEqual(len(self.rows), 36)
        self.assertEqual(self.record["empiricalExperimentStatus"], "not_run")

    def test_first_action_is_fixed_and_only_acknowledged_fills_change_the_final_action(self):
        for row in self.rows.values():
            if row["policy"] == "learned":
                with self.subTest(case=row["scenarioId"], simulator=row["simulator"]):
                    first, final = row["decisionSchedule"]
                    self.assertEqual(first, 10)
                    self.assertEqual(final, min(10 - row["buckets"][0]["filledShares"], 5))
        delayed = self.rows["latency-selloff", "displayed-book", "learned"]
        self.assertEqual([r["arrivingDecisionBucket"] for r in delayed["buckets"]], [None, 0])
        self.assertEqual(delayed["expiredShares"], 5)

    def test_no_liquidity_and_constrained_orders_remain_in_every_policy_population(self):
        no_fill = [row for key, row in self.rows.items() if key[0] == "no-liquidity"]
        for row in no_fill:
            self.assertEqual(row["completionStatus"], "incomplete_unfilled")
            self.assertEqual((row["filledShares"], row["unfilledShares"]), (0, 10))
            self.assertEqual(study.fraction(row["completionPenaltyMinor"]), 500)
            self.assertEqual(study.fraction(row["penalizedCostBps"]), 5500)
        for variant in ("linear-impact", "displayed-book"):
            row = self.rows["participation-squeeze", variant, "learned"]
            self.assertTrue(row["buckets"][0]["proposalOverParticipationCap"])
            self.assertEqual(row["buckets"][0]["filledShares"], 2)
            self.assertEqual(row["unfilledShares"], 3)

    def test_cost_order_changes_and_tail_keeps_all_cases(self):
        summary = self.record["summary"]
        self.assertTrue(summary["rankingChanged"])
        self.assertEqual(summary["ranking"], {
            "linear-impact": [["twap"], ["learned"], ["arrival"]],
            "displayed-book": [["learned"], ["twap"], ["arrival"]],
        })
        book = summary["bySimulator"]["displayed-book"]["learned"]
        self.assertEqual((book["completed"], book["filledShares"], book["noFillCases"]), (2, 39, 1))
        self.assertEqual(study.fraction(book["worstThirdMeanBps"]), Fraction(1034141, 250))

    def test_substituted_policy_path_gap_and_tail_are_rejected(self):
        for change in (
            lambda r: r["policy"]["state"].update(greedyAction="0"),
            lambda r: r["rows"][0].update(scenarioId="substituted"),
            lambda r: r["rows"].pop(),
            lambda r: r["rows"][0]["buckets"][0].update(filledShares=11),
            lambda r: r["summary"]["bySimulator"]["displayed-book"]["learned"].update(worstThirdMeanBps=study.ratio(0)),
        ):
            candidate = copy.deepcopy(self.record)
            change(candidate)
            with self.assertRaises(ValueError):
                study.verify(candidate)
