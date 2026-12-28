import copy
from fractions import Fraction
import json
from pathlib import Path
import unittest
from gefi_quant.cash import NumericalError
from gefi_quant.runway import plan_runway
from reference_study import replay

CASES = json.loads((Path(__file__).resolve().parents[3] / "packages/calc/fixtures/runway-v1.json").read_text())["cases"]


class RunwayTests(unittest.TestCase):
    def test_hand_reconciled_model_cases(self):
        for case in CASES:
            with self.subTest(case=case["id"]):
                r, e = plan_runway(case["input"]), case["expected"]
                self.assertEqual([p["closingMinor"] for p in r["projection"]["periods"]], e["periodClosingMinor"])
                self.assertEqual(r["hiringCostByPeriodMinor"], e["hiringCostMinor"])
                self.assertEqual(r["projection"]["thresholdCrossing"]["date"], e["thresholdDate"])
                self.assertEqual(r["projection"]["zeroCashCrossing"]["date"], e["zeroDate"])
                self.assertEqual(r["dataFreshness"]["status"], e["freshness"])
                self.assertEqual(r["experimentStatus"], "not_run")
                self.assertEqual(r["alertDeliveryStatus"], "not_measured")

    def test_independent_proration_and_conservation(self):
        # Independent rational hand cases, rather than the production integer
        # proration helper: Jan 16..31 and Feb 1..14, end date excluded.
        self.assertEqual(Fraction(3100 * 16, 31), 1600)
        self.assertEqual(Fraction(3100 * 14, 28), 1550)
        r = plan_runway(CASES[1]["input"])
        self.assertEqual(sum(map(int, r["hiringCostByPeriodMinor"])), 3150)
        self.assertEqual(int(r["projection"]["periods"][-1]["closingMinor"]), 10000 - 3150)

    def test_stale_input_policy_and_date_boundaries(self):
        c = copy.deepcopy(CASES[0]["input"])
        c["sourceObservedOn"] = "2025-12-01"
        with self.assertRaisesRegex(NumericalError, "STALE_INPUT"): plan_runway(c)
        c["sourceObservedOn"] = "2026-01-02"
        with self.assertRaisesRegex(NumericalError, "FUTURE_OBSERVATION"): plan_runway(c)
        c["sourceObservedOn"] = "2025-12-25"
        self.assertEqual(plan_runway(c)["dataFreshness"]["ageDays"], 7)

    def test_the_declared_freshness_allowance_ends_at_3660_days(self):
        c = copy.deepcopy(CASES[0]["input"])
        c["maxAgeDays"] = 3660
        self.assertEqual(plan_runway(c)["dataFreshness"]["maxAgeDays"], 3660)
        c["maxAgeDays"] = 3661
        with self.assertRaisesRegex(NumericalError, "INVALID_INTEGER"): plan_runway(c)

    def test_invalid_hiring_and_funding(self):
        for amount in ["-1", "NaN", "1.5", 1, True]:
            c = copy.deepcopy(CASES[1]["input"])
            c["hires"][0]["monthlyCostMinor"] = amount
            with self.assertRaises(NumericalError): plan_runway(c)
        c = copy.deepcopy(CASES[3]["input"])
        c["funding"][0]["amountMinor"] = "0"
        with self.assertRaisesRegex(NumericalError, "FUNDING_AMOUNT"): plan_runway(c)

    def test_inputs_are_not_mutated(self):
        c = copy.deepcopy(CASES[1]["input"])
        before = copy.deepcopy(c)
        plan_runway(c)
        self.assertEqual(c, before)

    def test_versioned_reference_study_replays(self):
        self.assertEqual(len(replay('runway-2026-12-04')), 7)



if __name__ == "__main__": unittest.main()
