from copy import deepcopy
import json
from pathlib import Path
import unittest

from gefi_quant.cash import NumericalError
from gefi_quant.recapitalization import recapitalization_funding_priority
from gefi_quant.recapitalization_scenarios import recapitalization_scenarios
from record_model_evidence import assert_subset


FIXTURE = Path(__file__).with_name("recapitalization-fixtures.json")


def worked_inputs():
    refinance = json.loads(FIXTURE.read_text())["cases"][0]["input"]
    refinance["proposedDebt"]["periods"][0]["operatingCashFlowMinor"] = "25"
    return {
        "recapitalization": refinance,
        "floatingFacilityIds": ["loan"],
        "scenarios": [
            {"id": "downside", "referenceShockPpm": 100_000, "sweepPpm": 500_000},
            {"id": "base", "referenceShockPpm": 0, "sweepPpm": 0},
            {"id": "upside", "referenceShockPpm": -200_000, "sweepPpm": 500_000},
        ],
        "requestedAssurance": "none",
    }


def worked_expectations():
    return {
        "computationStatus": "computed_scenarios",
        "maturities": [{"facilityId": "loan", "maturityDate": "2030-01-01", "refinancedPrincipalMinor": "200"}],
        "scenarios": [
            {"id": name, "outcome": {
                "computationStatus": "computed",
                "closingResidualMinor": "0", "sourcesMinor": "220", "payoffMinor": "110", "transactionFeesMinor": "5",
                "distributionMinor": distribution, "retainedCashMinor": retained, "distributionWithheldForDebtFunding": withheld,
                "debtSchedule": {"periods": [{
                    "fundingShortfallMinor": "0", "closingCashMinor": cash, "cashResidualMinor": "0",
                    "facilities": [{"interestPaidMinor": interest, "sweepPrincipalPaidMinor": sweep,
                                    "closingPrincipalMinor": principal, "principalResidualMinor": "0"}],
                }]},
            }}
            for name, distribution, retained, withheld, interest, sweep, cash, principal in (
                ("downside", "0", "105", True, "40", "45", "45", "155"),
                ("base", "100", "5", False, "20", "0", "10", "200"),
                ("upside", "100", "5", False, "0", "15", "15", "185"),
            )
        ],
    }


class RecapitalizationScenariosTests(unittest.TestCase):
    def test_hand_refinance_reconciliation_rate_floor_and_sweep(self):
        supplied = worked_inputs()
        original = deepcopy(supplied)
        result = recapitalization_scenarios(supplied)
        assert_subset(worked_expectations(), result, 0)
        self.assertEqual(result["baseline"], recapitalization_funding_priority(original["recapitalization"]))
        self.assertEqual(supplied, original)
        self.assertEqual(recapitalization_scenarios(original), result)

    def test_shock_applies_only_to_selected_facility(self):
        supplied = worked_inputs()
        debt = supplied["recapitalization"]["proposedDebt"]
        loan = debt["facilities"][0]
        loan.update(commitmentMinor="150", openingPrincipalMinor="150")
        debt["facilities"].append({**loan, "id": "fixed", "priority": 1, "commitmentMinor": "50", "openingPrincipalMinor": "50"})
        debt["periods"][0]["actions"].append({**debt["periods"][0]["actions"][0], "facilityId": "fixed"})
        out = recapitalization_scenarios(supplied)
        rows = out["scenarios"][0]["outcome"]["debtSchedule"]["periods"][0]["facilities"]
        self.assertEqual([(row["facilityId"], row["interestPaidMinor"]) for row in rows], [("loan", "30"), ("fixed", "5")])

    def test_actual_default_after_withholding_is_retained(self):
        supplied = worked_inputs()
        supplied["scenarios"][0]["referenceShockPpm"] = 900_000
        down = recapitalization_scenarios(supplied)["scenarios"][0]["outcome"]
        self.assertEqual(down["computationStatus"], "blocked_debt_funding")
        self.assertTrue(down["distributionWithheldForDebtFunding"])
        self.assertEqual(down["distributionMinor"], "0")
        self.assertEqual(down["debtSchedule"]["periods"][0]["unpaidMandatoryMinor"], "70")

    def test_missing_or_duplicate_assumptions_and_proof_block(self):
        for change, code in (
            (lambda value: value.update(floatingFacilityIds=["unknown"]), "RECAP_FLOATING_FACILITIES"),
            (lambda value: value.update(floatingFacilityIds=[]), "RECAP_SHOCK_WITHOUT_FLOATING_FACILITY"),
            (lambda value: value["scenarios"][0].update(referenceShockPpm=1_000_000), "INVALID_INTEGER"),
            (lambda value: value["scenarios"][1].update(id="downside"), "DUPLICATE_ID"),
        ):
            with self.subTest(code=code):
                supplied = worked_inputs()
                change(supplied)
                with self.assertRaises(NumericalError) as error:
                    recapitalization_scenarios(supplied)
                self.assertEqual(error.exception.code, code)
        blocked = recapitalization_scenarios({**worked_inputs(), "requestedAssurance": "proof_required"})
        self.assertEqual(blocked["code"], "UNSUPPORTED_CAPABILITY")
