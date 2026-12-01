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


if __name__ == "__main__":
    unittest.main()
