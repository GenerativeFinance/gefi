import copy
import json
from pathlib import Path
import unittest

from gefi_quant.cash import NumericalError
from gefi_quant.real_estate import underwrite_acquisition
from record_model_evidence import assert_subset
from reference_study import replay

CASES = json.loads(Path(__file__).with_name("real-estate-fixtures.json").read_text())[
    "cases"
]


class RealEstateTests(unittest.TestCase):
    def test_hand_rent_expenses_debt_refinancing_and_exit(self):
        for case in CASES:
            result = underwrite_acquisition(case["input"])
            assert_subset(case["expected"], result, 1e-12)
            for p in result["periods"]:
                self.assertEqual(p["rentResidualMinor"], "0")
                self.assertEqual(p["noiResidualMinor"], "0")
                self.assertEqual(p["cashResidualMinor"], "0")
            self.assertEqual(result["exit"]["exitResidualMinor"], "0")

    def test_noi_excludes_financing_and_exit_cap_is_not_defaulted(self):
        financed = underwrite_acquisition(CASES[0]["input"])
        unlevered = underwrite_acquisition(CASES[2]["input"])
        self.assertEqual(
            [r["noiMinor"] for r in financed["periods"]],
            [r["noiMinor"] for r in unlevered["periods"]],
        )
        self.assertNotEqual(
            financed["investorCashFlows"], unlevered["investorCashFlows"]
        )
        self.assertEqual(
            [r["grossSaleMinor"] for r in financed["exitSensitivities"]],
            ["1000", "800"],
        )
        self.assertEqual(financed["comparableCoverage"]["status"], "unavailable")
        self.assertEqual(financed["predictiveAccuracy"]["status"], "unavailable")
        refi = underwrite_acquisition(CASES[3]["input"])
        # Refinancing proceeds do not turn an operating funding requirement into yield.
        self.assertEqual(refi["periods"][1]["cashOnCash"]["numerator"], "-7")
        self.assertEqual(refi["periods"][1]["cashOnCash"]["denominator"], "5")

    def test_unfunded_acquisition_and_exit_do_not_report_successful_return(self):
        config = copy.deepcopy(CASES[0]["input"])
        config["equityContributionMinor"] = "300"
        result = underwrite_acquisition(config)
        self.assertEqual(result["acquisitionFundingGapMinor"], "100")
        self.assertEqual(result["investorIrr"]["status"], "unavailable")
        config = copy.deepcopy(CASES[0]["input"])
        config["exitNextYearNoiMinor"] = "20"
        result = underwrite_acquisition(config)
        self.assertEqual(result["exit"]["exitFundingGapMinor"], "400")
        self.assertEqual(result["computationStatus"], "unfunded_scenario")

    def test_missing_policy_invalid_rent_and_unsupported_payoff(self):
        for mutate in [
            lambda c: c.pop("exitCapRatePpm"),
            lambda c: c.update(noiDefinition="noi_after_interest"),
            lambda c: c["periods"][0]["rentRoll"][0].update(concessionsMinor="201"),
            lambda c: c["facilities"][0].update(prepayAllowed=False),
            lambda c: c.update(exitCapRatePpm=0),
        ]:
            config = copy.deepcopy(CASES[0]["input"])
            mutate(config)
            with self.assertRaises(NumericalError):
                underwrite_acquisition(config)

    def test_versioned_reference_study_replays(self):
        self.assertEqual(len(replay('real-estate-2026-12-04')), 7)



if __name__ == "__main__":
    unittest.main()
