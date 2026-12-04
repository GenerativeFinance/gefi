import copy
import json
from pathlib import Path
import unittest

from gefi_quant.cash import NumericalError
from gefi_quant.startup import startup_model
from record_model_evidence import assert_subset
from reference_study import replay

CASES = json.loads(Path(__file__).with_name("startup-fixtures.json").read_text())[
    "cases"
]


class StartupTests(unittest.TestCase):
    def test_independent_connected_statements(self):
        for case in CASES:
            with self.subTest(case=case["id"]):
                observed = startup_model(case["input"])
                assert_subset(case["expected"], observed, 0)
                for row in observed["periods"]:
                    self.assertEqual(row["cashResidualMinor"], "0")
                    self.assertEqual(row["receivableResidualMinor"], "0")
                    self.assertEqual(row["balanceSheetResidualMinor"], "0")
                self.assertEqual(observed["experimentStatus"], "not_run")
                self.assertEqual(observed["forecastError"]["status"], "unavailable")

    def test_cohort_retention_and_cash_crossing_share_series(self):
        result = startup_model(CASES[0]["input"])
        self.assertEqual(
            result["periods"][1]["cohorts"],
            [
                {"cohort": "opening", "customers": 9},
                {"cohort": "0", "customers": 2},
                {"cohort": "1", "customers": 2},
            ],
        )
        result = startup_model(CASES[2]["input"])
        crossing = result["projection"]["thresholdCrossing"]
        point = result["projection"]["points"][crossing["pointIndex"]]
        self.assertEqual(point["date"], crossing["date"])
        self.assertLess(int(point["closingMinor"]), 100)
        self.assertEqual(result["projection"]["points"][1]["closingMinor"], "100")

    def test_opening_missing_invoice_is_carried_not_collected(self):
        config = copy.deepcopy(CASES[1]["input"])
        config["openingInvoices"] = [
            {
                "id": "unresolved",
                "dueDate": None,
                "unpaidMinor": "400",
                "currency": "USD",
            }
        ]
        observed = startup_model(config)
        self.assertEqual(observed["periods"][0]["closingReceivablesMinor"], "400")
        self.assertEqual(observed["periods"][0]["closingCashMinor"], "900")
        self.assertEqual(observed["periods"][0]["closingEquityMinor"], "1300")
        self.assertEqual(observed["periods"][0]["balanceSheetResidualMinor"], "0")

    def test_invalid_policy_missing_driver_and_immutability(self):
        original = copy.deepcopy(CASES[0]["input"])
        startup_model(original)
        self.assertEqual(original, CASES[0]["input"])
        for mutate in [
            lambda c: c.pop("churnPpm"),
            lambda c: c.update(financingPolicy="automatic_debt"),
            lambda c: c["periods"][0].update(conversionPpm=1_000_001),
            lambda c: c.update(monthlyPriceMinor=None),
        ]:
            config = copy.deepcopy(original)
            mutate(config)
            with self.assertRaises(NumericalError):
                startup_model(config)

    def test_versioned_reference_study_replays(self):
        self.assertEqual(len(replay('startup-2026-12-04')), 6)



if __name__ == "__main__":
    unittest.main()
