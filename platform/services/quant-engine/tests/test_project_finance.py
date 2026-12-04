import copy
import json
from pathlib import Path
import unittest

from gefi_quant.cash import NumericalError
from gefi_quant.project_finance import project_finance
from record_model_evidence import assert_subset
from reference_study import replay

CASES = json.loads(
    Path(__file__).with_name("project-finance-fixtures.json").read_text()
)["cases"]


class ProjectFinanceTests(unittest.TestCase):
    def test_hand_linked_debt_reserves_construction_and_sculpting(self):
        for case in CASES:
            result = project_finance(case["input"])
            assert_subset(case["expected"], result, 0)
            for row in result["periods"]:
                self.assertEqual(row["cashResidualMinor"], "0")
                for loan in row["debt"]["facilities"]:
                    self.assertEqual(loan["principalResidualMinor"], "0")

    def test_sponsor_cash_is_not_project_economics(self):
        result = project_finance(CASES[0]["input"])
        self.assertEqual(result["sponsorCashFlows"][0]["amountMinor"], "-30")
        self.assertEqual(result["projectCashFlows"][0]["amountMinor"], "-100")
        self.assertNotEqual(result["sponsorCashFlows"], result["projectCashFlows"])
        self.assertEqual(result["periods"][1]["closingReserveMinor"], "10")

    def test_incomplete_loan_life_traps_distributions(self):
        config = copy.deepcopy(CASES[0]["input"])
        config["facilities"][0]["maturityDate"] = "2030-01-01"
        result = project_finance(config)
        self.assertEqual(
            result["periods"][1]["llcr"]["reason"], "incomplete_loan_life_cashflows"
        )
        self.assertEqual(result["periods"][1]["covenantStatus"], "unavailable")
        self.assertEqual(result["periods"][1]["sponsorDistributionMinor"], "0")

    def test_missing_covenants_timing_and_reserves(self):
        for mutate in [
            lambda c: c.pop("cfadsDefinition"),
            lambda c: c.update(reservePolicy="unknown"),
            lambda c: c.update(reserveCashMinor="-1"),
            lambda c: c["periods"][1].update(startDate="2027-01-02"),
        ]:
            config = copy.deepcopy(CASES[0]["input"])
            mutate(config)
            with self.assertRaises(NumericalError):
                project_finance(config)

    def test_versioned_reference_study_replays(self):
        self.assertEqual(len(replay('project-finance-2026-12-04')), 7)


if __name__ == "__main__":
    unittest.main()
