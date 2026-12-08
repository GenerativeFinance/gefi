from copy import deepcopy
import json
from pathlib import Path
import unittest

from gefi_quant.cash import NumericalError
from gefi_quant.re_development import re_development
from gefi_quant.re_development_phase_stress import re_development_phase_stress
from record_model_evidence import assert_subset


FIXTURE = Path(__file__).with_name("reference_studies") / "re-development-2026-12-04-inputs.json"


def worked_inputs():
    development = json.loads(FIXTURE.read_text())["cases"][0]["input"]
    return {
        "development": development,
        "requestedAssurance": "none",
        "scenarios": [
            {"id": "downside", "phaseId": "a", "costChangePpm": 250_000, "completionDelayMonths": 1, "absorptionDelayMonths": 1},
            {"id": "base", "phaseId": "a", "costChangePpm": 0, "completionDelayMonths": 0, "absorptionDelayMonths": 0},
            {"id": "upside", "phaseId": "a", "costChangePpm": -125_000, "completionDelayMonths": 0, "absorptionDelayMonths": 0},
        ],
    }


def worked_expectations():
    return {
        "computationStatus": "computed_scenarios",
        "scenarios": [
            {
                "id": "downside", "originalPhaseSpendMinor": "800000", "stressedPhaseSpendMinor": "1000000",
                "outsideHorizonContracts": [
                    {"id": "a1", "scheduledMonth": "2026-04-01", "units": "1", "priceMinorPerUnit": "900000"},
                    {"id": "a2", "scheduledMonth": "2026-05-01", "units": "1", "priceMinorPerUnit": "900000"},
                ],
                "outsideHorizonReceipts": [
                    {"id": "r1", "contractId": "a1", "amountMinor": "900000", "scheduledMonth": "2026-04-01"},
                    {"id": "r2", "contractId": "a2", "amountMinor": "900000", "scheduledMonth": "2026-05-01"},
                ],
                "outcome": {
                    "computationStatus": "blocked_funding", "unsoldUnits": "2", "collectionResidualMinor": "0",
                    "developerProfitMinor": None, "finalDistributionMinor": None, "developerIrr": None,
                    "months": [
                        {"cashCostMinor": "1270000", "collectedCashMinor": "0"},
                        {"cashCostMinor": "450000", "collectedCashMinor": "0"},
                        {"cashCostMinor": "50000", "collectedCashMinor": "1000000"},
                    ],
                    "debtSchedule": {"periods": [{"fundingShortfallMinor": "73720", "cashResidualMinor": "0"}]},
                },
            },
            {"id": "base", "stressedPhaseSpendMinor": "800000", "outsideHorizonContracts": [], "outsideHorizonReceipts": [],
             "outcome": {"collectionResidualMinor": "0", "developerProfitMinor": "1219200", "unsoldUnits": "0"}},
            {"id": "upside", "stressedPhaseSpendMinor": "700000", "outsideHorizonContracts": [], "outsideHorizonReceipts": [],
             "outcome": {"collectionResidualMinor": "0", "developerProfitMinor": "1319200", "unsoldUnits": "0"}},
        ],
    }


class RealEstateDevelopmentPhaseStressTests(unittest.TestCase):
    def test_independent_cost_funding_delayed_cash_and_unit_reconciliation(self):
        data = worked_inputs()
        original = deepcopy(data)
        result = re_development_phase_stress(data)
        assert_subset(worked_expectations(), result, 0)
        self.assertEqual(result["baseline"], re_development(original["development"]))
        self.assertEqual(result["scenarios"][1]["outcome"], result["baseline"])
        self.assertEqual(data, original)
        self.assertEqual(result, re_development_phase_stress(original))

    def test_partial_in_horizon_move_leaves_only_later_contract_pending(self):
        data = worked_inputs()
        target = data["scenarios"][0]
        target.update(costChangePpm=0, absorptionDelayMonths=0)
        result = re_development_phase_stress(data)["scenarios"][0]
        self.assertEqual([row["id"] for row in result["outsideHorizonContracts"]], ["a2"])
        self.assertEqual([row["id"] for row in result["outsideHorizonReceipts"]], ["r2"])
        self.assertEqual(result["outcome"]["months"][1]["collectedCashMinor"], "0")
        self.assertEqual(result["outcome"]["months"][2]["collectedCashMinor"], "1900000")
        self.assertEqual(result["outcome"]["collectionResidualMinor"], "0")

    def test_half_even_rounding_is_conserved_across_months(self):
        data = worked_inputs()
        for month in data["development"]["months"][:2]:
            month["phaseCosts"][0]["amountMinor"] = "1"
        data["scenarios"][0].update(costChangePpm=500_000, completionDelayMonths=0, absorptionDelayMonths=0)
        result = re_development_phase_stress(data)["scenarios"][0]
        self.assertEqual(result["originalPhaseSpendMinor"], "2")
        self.assertEqual(result["stressedPhaseSpendMinor"], "3")
        self.assertEqual([row["cashCostMinor"] for row in result["outcome"]["months"]], ["520002", "200001", "50000"])

    def test_invalid_phase_duplicate_identity_and_proof_refusal(self):
        for mutate, code in (
            (lambda data: data["scenarios"][0].update(phaseId="missing"), "DEVELOPMENT_SCENARIO_ID_OR_PHASE"),
            (lambda data: data["scenarios"][0].update(id="base"), "DEVELOPMENT_SCENARIO_ID_OR_PHASE"),
            (lambda data: data["scenarios"][0].update(absorptionDelayMonths=-1), "INVALID_INTEGER"),
        ):
            with self.subTest(code=code):
                data = worked_inputs()
                mutate(data)
                with self.assertRaises(NumericalError) as error:
                    re_development_phase_stress(data)
                self.assertEqual(error.exception.code, code)
        result = re_development_phase_stress({**worked_inputs(), "requestedAssurance": "proof_required"})
        self.assertEqual(result["code"], "UNSUPPORTED_CAPABILITY")
