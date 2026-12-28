import copy
import json
from pathlib import Path
import unittest

from gefi_quant.cash import NumericalError
from gefi_quant.vc_valuation import vc_valuation
from record_model_evidence import assert_subset
from reference_study import replay

CASES = json.loads(Path(__file__).with_name("vc-valuation-fixtures.json").read_text())[
    "cases"
]


class VCTests(unittest.TestCase):
    def test_hand_solved_ownership_and_return_cases(self):
        for case in CASES:
            result = vc_valuation(case["input"])
            assert_subset(case["expected"], result, 0)
            self.assertEqual(result["prePlusInvestmentResidualMinor"], "0")
            self.assertEqual(
                result["targetProceedsResidualExactMinor"]["numerator"], "0"
            )

    def test_exit_equity_bridge_and_missing_valuations(self):
        config = copy.deepcopy(CASES[0]["input"])
        config["exitNetDebtMinor"] = "1000"
        self.assertEqual(vc_valuation(config)["impliedPostMoneyMinor"], "900")
        config["exitNetDebtMinor"] = "10000"
        self.assertEqual(vc_valuation(config)["reason"], "no_exit_equity")
        config = copy.deepcopy(CASES[0]["input"])
        config["dilutionRounds"] = [{"date": "2027-01-01", "dilutionPpm": 1000000}]
        self.assertIsNone(vc_valuation(config)["impliedPostMoneyMinor"])

    def test_rate_units_timing_and_invalid_domains(self):
        for mutate in [
            lambda c: c.pop("target"),
            lambda c: c.update(investmentMinor="0"),
            lambda c: c["target"].update(dayCount="ACT/365F"),
            lambda c: c.update(exitDate="2025-01-01"),
            lambda c: c.update(exitMultiplePpm=None),
        ]:
            config = copy.deepcopy(CASES[0]["input"])
            mutate(config)
            with self.assertRaises(NumericalError):
                vc_valuation(config)
        config = copy.deepcopy(CASES[2]["input"])
        config["exitDate"] = "2028-01-02"
        with self.assertRaisesRegex(NumericalError, "WHOLE_365_DAY_YEARS_REQUIRED"):
            vc_valuation(config)

    def test_displayed_pre_money_is_the_rounded_post_money_less_the_investment(self):
        # Exit 5005 at 10x: post-money 500.5 shows as 500 (half to even), so pre-money shows as 500 - 101 = 399.
        # Rounding the exact pre-money 399.5 on its own would show 400.
        config = copy.deepcopy(CASES[0]["input"])
        config.update(investmentMinor="101", exitMetricMinor="5005", exitMultiplePpm=1000000)
        result = vc_valuation(config)
        self.assertEqual(result["impliedPreMoneyExactMinor"], {"numerator": "799", "denominator": "2"})
        self.assertEqual((result["impliedPostMoneyMinor"], result["impliedPreMoneyMinor"]), ("500", "399"))

    def test_versioned_reference_study_replays(self):
        self.assertEqual(len(replay('vc-valuation-2026-12-04')), 7)



if __name__ == "__main__":
    unittest.main()
