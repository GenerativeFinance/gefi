import copy
import json
from pathlib import Path
import unittest

from gefi_quant.cash import NumericalError
from gefi_quant.fund_cash import fund_cash_flow
from record_model_evidence import assert_subset

CASES = json.loads(Path(__file__).with_name("fund-cash-fixtures.json").read_text())[
    "cases"
]


class FundCashTests(unittest.TestCase):
    def test_hand_calls_distributions_defaults_and_recycling(self):
        for case in CASES:
            result = fund_cash_flow(case["input"])
            assert_subset(case["expected"], result, 0)
            for row in result["periods"]:
                self.assertEqual(row["cashResidualMinor"], "0")
                self.assertEqual(row["recyclingResidualMinor"], "0")
                for lp in row["lps"]:
                    self.assertEqual(lp["commitmentResidualMinor"], "0")
        lp = fund_cash_flow(CASES[1]["input"])["periods"][0]["lps"][0]
        self.assertEqual(lp["unpaidCallsMinor"], "60")
        self.assertEqual(lp["unfundedOriginalCommitmentMinor"], "60")

    def test_no_recycled_double_call_and_lp_allocations(self):
        result = fund_cash_flow(CASES[0]["input"])
        self.assertEqual(
            [r["actualContributionsMinor"] for r in result["periods"]],
            ["100", "0", "10"],
        )
        self.assertEqual(
            [lp["distributionMinor"] for lp in result["periods"][1]["lps"]],
            ["18", "12"],
        )
        self.assertEqual(
            [lp["recallCallMinor"] for lp in result["periods"][2]["lps"]], ["6", "4"]
        )
        self.assertEqual(result["periods"][1]["cumulativeRecycledInvestmentMinor"], "5")

    def test_policy_ends_must_be_after_the_start(self):
        # Owner decision, 24 December 2026 (#151): an end on or before the start is an input mistake.
        start = CASES[0]["input"]["startDate"]
        for key in ("investmentPeriodEndExclusive", "recyclingEndExclusive"):
            for end in ("2000-01-01", start):
                with self.subTest(key=key, end=end), self.assertRaises(NumericalError) as caught:
                    fund_cash_flow({**copy.deepcopy(CASES[0]["input"]), key: end})
                self.assertEqual((caught.exception.code, caught.exception.field), ("DATE_ORDER", "policyEnd"))

    def test_capacity_recycling_limits_and_dates(self):
        for mutate in [
            lambda c: c.update(recyclingLimitMinor="4"),
            lambda c: c["periods"][0].update(ordinaryCallMinor="101"),
            lambda c: c["periods"][0].update(recallCallMinor="1"),
            lambda c: c["periods"][1].update(recycledInvestmentMinor="6"),
            lambda c: c.update(investmentPeriodEndExclusive="2026-06-01"),
            lambda c: c["periods"][1].update(startDate="2027-01-02"),
        ]:
            config = copy.deepcopy(CASES[0]["input"])
            mutate(config)
            with self.assertRaises(NumericalError):
                fund_cash_flow(config)

    def test_recallable_amount_is_part_of_the_lp_distribution(self):
        # 30 is distributed in period 2 and 10 recalled in period 3.
        config = copy.deepcopy(CASES[0]["input"])
        config["periods"][1]["recallableLpDistributionsMinor"] = "30"
        self.assertEqual(fund_cash_flow(config)["endingRecallableUncalledMinor"], "20")
        config["periods"][1]["recallableLpDistributionsMinor"] = "31"
        with self.assertRaisesRegex(NumericalError, "RECALLABLE_EXCEEDS_DISTRIBUTION"):
            fund_cash_flow(config)

    def test_retention_for_recycling_is_part_of_the_portfolio_receipts(self):
        # Period 2 receives 40, distributes 30 and recycles 5: reserve 40 - 5 = 35, cash 15 + 40 - 30 - 5 = 20.
        config = copy.deepcopy(CASES[0]["input"])
        config["periods"][1]["retainedForRecyclingMinor"] = "40"
        period = fund_cash_flow(config)["periods"][1]
        self.assertEqual(
            (period["closingRecyclingReserveMinor"], period["fundingGapMinor"]), ("35", "15")
        )
        config["periods"][1]["retainedForRecyclingMinor"] = "41"
        with self.assertRaisesRegex(NumericalError, "RECYCLING_DOUBLE_COUNT"):
            fund_cash_flow(config)



if __name__ == "__main__":
    unittest.main()
