from copy import deepcopy
import json
from pathlib import Path
import unittest

from gefi_quant.cash import NumericalError
from gefi_quant.infrastructure_indexed_tariffs import infrastructure_indexed_tariffs
from record_model_evidence import assert_subset


FIXTURE = Path(__file__).with_name("infrastructure-fixtures.json")


def worked_inputs():
    concession = json.loads(FIXTURE.read_text())["cases"][0]["input"]
    for driver in concession["operatingDrivers"]:
        del driver["tariffMinorPerUnit"], driver["tariffCapMinorPerUnit"]
    return {
        "concession": concession,
        "tariffPeriodStarts": [row["startDate"] for row in concession["project"]["periods"]],
        "dataClass": "synthetic",
        "requestedAssurance": "none",
        "tariffs": {
            "currency": "USD", "minorDigits": 2, "periodCount": 3,
            "baseTariffMinorPerUnit": "2", "baseCapMinorPerUnit": "3", "capEscalation": "fixed_nominal",
            "escalation": {"type": "indexed", "lagPeriods": 1, "passThroughPpm": 1_000_000,
                           "periodFloorPpm": 0, "periodCapPpm": 500_000, "indexId": "synthetic-index"},
            "index": [
                {"offset": -1, "value": "100", "sourceId": "synthetic-older", "availableDate": "2025-12-31"},
                {"offset": 0, "value": "160", "sourceId": "synthetic-base", "availableDate": "2026-12-31"},
                {"offset": 1, "value": "240", "sourceId": "synthetic-later", "availableDate": "2027-12-31"},
            ],
            "deflator": None, "discretionary": [],
        },
    }


def worked_expectations():
    return {
        "computationStatus": "computed",
        "tariff": {"periods": [
            {"contractualTariffMinorPerUnit": "2", "appliedTariffMinorPerUnit": "2"},
            {"contractualTariffMinorPerUnit": "3", "appliedTariffMinorPerUnit": "3", "growthBounded": True},
            {"contractualTariffMinorPerUnit": "4", "appliedTariffMinorPerUnit": "3", "capBinding": True},
        ]},
        "concession": {
            "projectNpvMinor": {"numerator": "70", "denominator": "1"},
            "operatingTimeline": [
                {"operatingRevenueMinor": "0", "activeDays": 0},
                {"operatingRevenueMinor": "90", "appliedTariffMinorPerUnit": "3"},
                {"operatingRevenueMinor": "90", "appliedTariffMinorPerUnit": "3", "handbackCostMinor": "10"},
            ],
            "projectFinance": {"debtTailMinor": "0", "periods": [
                {"cfadsMinor": "0", "cashResidualMinor": "0"},
                {"cfadsMinor": "90", "cashResidualMinor": "0", "dscr": {"numerator": "9", "denominator": "4"}},
                {"cfadsMinor": "80", "cashResidualMinor": "0", "dscr": {"numerator": "2", "denominator": "1"}},
            ]},
        },
    }


class InfrastructureIndexedTariffsTests(unittest.TestCase):
    def test_dated_index_growth_cap_and_handback_cash(self):
        data = worked_inputs()
        original = deepcopy(data)
        result = infrastructure_indexed_tariffs(data)
        assert_subset(worked_expectations(), result, 0)
        self.assertEqual(data, original)
        self.assertEqual(result, infrastructure_indexed_tariffs(original))

    def test_early_termination_preserves_unposted_third_tariff_and_debt_tail(self):
        data = worked_inputs()
        data["concession"].update(terminationDate="2028-01-01", terminationCompensationMinor="15")
        result = infrastructure_indexed_tariffs(data)
        self.assertEqual(result["computationStatus"], "blocked_terminal_debt")
        self.assertEqual(result["concession"]["projectFinance"]["debtTailMinor"], "40")
        self.assertEqual(result["concession"]["projectFinance"]["periods"][-1]["cfadsMinor"], "95")
        self.assertFalse(result["tariffPeriodBinding"][-1]["includedInProjectFinance"])
        self.assertEqual(result["tariff"]["periods"][-1]["appliedTariffMinorPerUnit"], "3")

    def test_missing_dates_broken_order_future_index_and_money_mismatch(self):
        for mutate, code in (
            (lambda data: data["tariffs"].update(currency="EUR"), "TARIFF_PROJECT_MONEY_CONTEXT"),
            (lambda data: data["tariffPeriodStarts"].reverse(), "TARIFF_CONCESSION_PERIOD_BINDING"),
            (lambda data: data["tariffs"]["index"][1].update(availableDate="2027-01-01"), "INDEX_NOT_AVAILABLE_BEFORE_PERIOD"),
            (lambda data: data["tariffs"]["index"].pop(1), "INDEX_UNAVAILABLE"),
            (lambda data: data["concession"]["operatingDrivers"][0].update(tariffMinorPerUnit="1"), "INPUT_FIELDS"),
        ):
            with self.subTest(code=code):
                data = worked_inputs()
                mutate(data)
                with self.assertRaises(NumericalError) as error:
                    infrastructure_indexed_tariffs(data)
                self.assertEqual(error.exception.code, code)
        blocked = infrastructure_indexed_tariffs({**worked_inputs(), "requestedAssurance": "proof_required"})
        self.assertEqual(blocked["code"], "UNSUPPORTED_CAPABILITY")
