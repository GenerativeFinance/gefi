"""Verify the registered GF-M60 bond stresses and unavailable exit evidence."""

from copy import deepcopy
from fractions import Fraction
import json
import unittest

import fixed_income_paper_stress as stress


class FixedIncomePaperStressTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.protocol = stress.load_protocol()
        cls.retained = json.loads(stress.RESULT.read_bytes())
        cls.rows = cls.retained["scenarios"]

    def test_registered_paths_reproduce_without_empirical_claim(self):
        observed = stress.verify(self.protocol, self.retained)
        self.assertEqual(observed["measured"], self.protocol["criteria"])
        self.assertEqual(observed["empiricalStatus"], "not_run")
        self.assertEqual(sum(row["audit"]["decimalFieldsChecked"] for row in self.rows.values()), 441)

    def test_coupon_calendar_and_face_hedge_reconcile_independently(self):
        case = self.rows["coupon-window"]
        legs = case["entry"]["legs"]
        self.assertEqual(stress.exact(legs["long"]["accruedPer100"]), Fraction(17, 80))
        self.assertEqual(stress.exact(legs["short"]["accruedPer100"]), Fraction(1819, 1448))
        self.assertEqual((legs["short"]["lots"], legs["short"]["face"]), (102, 10_200_000))
        self.assertAlmostEqual(case["entry"]["hedge"]["residualDv01"], 19.10752232, places=5)
        self.assertEqual([stress.exact(row["long"]["accruedPer100"]) for row in case["accrualByMark"][1:]],
                         [Fraction(179, 80), 0, Fraction(1, 40)])
        self.assertEqual(case["observed"]["cashFlows"], [
            {"date": "2026-05-15", "leg": "short", "amount": -216_750},
            {"date": "2026-08-15", "leg": "long", "amount": 225_000},
        ])

    def test_execution_cost_stress_preserves_matched_marks(self):
        base = self.rows["coupon-window"]["observed"]
        wide = self.rows["wide-execution-spread"]["observed"]
        before, after = (case["decomposition"] for case in (base, wide))
        for key in ("couponCarry", "dirtyPriceChange", "repoFinancing"):
            self.assertEqual(before[key], after[key])
        self.assertEqual(base["peakMarginDemand"], wide["peakMarginDemand"])
        self.assertAlmostEqual(wide["netOutcome"] - base["netOutcome"], -36094.18, places=2)

    def test_rate_change_affects_subsequent_carry_and_margin(self):
        base, spike = (self.rows[name] for name in ("coupon-window", "funding-spike"))
        old, new = (case["financingIntervals"] for case in (base, spike))
        self.assertEqual(old[0], new[0])
        self.assertEqual((new[1]["repoRateAtStart"], new[1]["reverseRepoRateAtStart"]), ("0.09", "0.025"))
        self.assertLess(new[1]["longRepoExpense"], old[1]["longRepoExpense"])
        self.assertLess(new[1]["shortReverseRepoIncome"], old[1]["shortReverseRepoIncome"])
        self.assertGreater(spike["observed"]["peakMarginDemand"], 3 * base["observed"]["peakMarginDemand"])

    def test_unavailable_exits_retain_nonconverged_marks_with_no_net_value(self):
        for name, terminal, convergence in (
            ("funding-withdrawn", "2026-08-14", "non_convergence_partial"),
            ("curve-twist-no-exit", "2026-08-17", "non_convergence_widened"),
        ):
            with self.subTest(case=name):
                case = self.rows[name]
                result = case["observed"]
                self.assertEqual(case["lastDiagnosticMark"], terminal)
                self.assertEqual(result["convergence"], convergence)
                self.assertIsNone(result["netOutcome"])
                self.assertIsNone(result["netReturnOnGrossEntryDirty"])
                self.assertIsNone(result["decomposition"]["exitCost"])
                self.assertGreater(result["peakMarginDemand"], 0)

    def test_substituted_hedge_and_invented_unavailable_return_fail_readback(self):
        for mutate in (
            lambda r: r["scenarios"]["coupon-window"]["entry"]["legs"]["short"].update(face=102),
            lambda r: r["scenarios"]["funding-withdrawn"]["observed"].update(netOutcome=0),
            lambda r: r["scenarios"]["curve-twist"]["observed"]["marks"][-1].update(marginDemand=0),
        ):
            copy = deepcopy(self.retained)
            mutate(copy)
            with self.assertRaises(ValueError):
                stress.verify(self.protocol, copy)
