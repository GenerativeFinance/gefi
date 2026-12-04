import copy
from fractions import Fraction
import json
from pathlib import Path
import unittest
from gefi_quant.cash import NumericalError
from gefi_quant.working_capital import (
    working_capital_period,
    ratio_days,
    schedule_collections,
    forecast_working_capital,
)
from reference_study import replay

CASES = json.loads(
    (
        Path(__file__).resolve().parents[3]
        / "packages/calc/fixtures/working-capital-v1.json"
    ).read_text()
)["cases"]


class WorkingCapitalTests(unittest.TestCase):
    def test_hand_reconciled_balances_and_distinct_denominators(self):
        for c in CASES:
            with self.subTest(case=c["id"]):
                r, e = working_capital_period(c["input"]), c["expected"]
                for field in [
                    "closing",
                    "cashGeneratedMinor",
                    "changeWorkingCapitalMinor",
                ]:
                    self.assertEqual(r[field], e[field])
                self.assertEqual(r["reconciliationResidualMinor"], "0")
                self.assertEqual(
                    int(r["cashGeneratedMinor"]),
                    int(r["operatingIncomeBeforeOtherExpensesMinor"])
                    - int(r["changeWorkingCapitalMinor"]),
                )
                for name, ratio in r["ratios"].items():
                    if "ratioStatus" in e:
                        self.assertEqual(ratio["status"], e["ratioStatus"])
                    else:
                        self.assertEqual(
                            Fraction(
                                int(ratio["numerator"]), int(ratio["denominator"])
                            ),
                            Fraction(
                                int(e[name]["numerator"]), int(e[name]["denominator"])
                            ),
                        )

    def test_missing_and_undefined_are_not_zero_days(self):
        self.assertEqual(ratio_days(None, "100", "1000", 30)["status"], "unavailable")
        self.assertEqual(ratio_days("100", "100", "0", 30)["status"], "undefined")
        c = copy.deepcopy(CASES[0]["input"])
        c["creditSalesMinor"] = None
        with self.assertRaisesRegex(NumericalError, "MISSING_OBSERVATION"):
            working_capital_period(c)

    def test_linked_forecast_and_period_boundaries(self):
        c = CASES[0]["input"]
        p = {
            k: v
            for k, v in c.items()
            if k not in ["currency", "minorDigits", "opening"]
        }
        p2 = {**p, "startDate": "2026-05-01", "endExclusive": "2026-06-01"}
        forecast = {
            "currency": "USD",
            "minorDigits": 2,
            "opening": c["opening"],
            "periods": [p, p2],
        }
        r = forecast_working_capital(forecast)
        self.assertEqual(
            r["closing"],
            {
                "receivablesMinor": "1800",
                "inventoryMinor": "1300",
                "payablesMinor": "900",
            },
        )
        self.assertEqual([p["periodDays"] for p in r["periods"]], [30, 31])
        forecast["periods"][1] = {**p2, "startDate": "2026-05-02"}
        with self.assertRaisesRegex(NumericalError, "NONCONTIGUOUS_PERIODS"):
            forecast_working_capital(forecast)

    def test_collection_delay_ageing_and_missing_due_dates(self):
        c = {
            "currency": "USD",
            "minorDigits": 2,
            "asOfDate": "2026-02-01",
            "endExclusive": "2026-03-01",
            "delayDays": 15,
            "invoices": [
                {
                    "id": "a",
                    "dueDate": "2026-01-31",
                    "unpaidMinor": "1000",
                    "currency": "USD",
                },
                {
                    "id": "b",
                    "dueDate": "2026-01-01",
                    "unpaidMinor": "200",
                    "currency": "USD",
                },
                {
                    "id": "c",
                    "dueDate": "2026-02-20",
                    "unpaidMinor": "300",
                    "currency": "USD",
                },
                {"id": "d", "dueDate": None, "unpaidMinor": "400", "currency": "USD"},
            ],
        }
        r = schedule_collections(c)
        self.assertEqual(r["rows"][0]["collectionDate"], "2026-02-15")
        self.assertEqual(
            r["amountByStatusMinor"],
            {
                "scheduled": "1000",
                "deferred": "300",
                "overdue_unresolved": "200",
                "missing_due_date": "400",
                "settled": "0",
            },
        )
        self.assertEqual(r["openingReceivablesMinor"], "1900")
        self.assertEqual(r["ageingReconciliationResidualMinor"], "0")
        c["invoices"] = [
            {
                "id": "cutoff",
                "dueDate": "2026-02-14",
                "unpaidMinor": "1",
                "currency": "USD",
            }
        ]
        self.assertEqual(schedule_collections(c)["rows"][0]["status"], "deferred")

    def test_impossible_balances_and_denominator_domains(self):
        c = copy.deepcopy(CASES[0]["input"])
        c["collectionsMinor"] = "99999"
        with self.assertRaisesRegex(NumericalError, "NEGATIVE_CLOSING_BALANCE"):
            working_capital_period(c)
        c = copy.deepcopy(CASES[0]["input"])
        c["creditPurchasesMinor"] = "1501"
        with self.assertRaisesRegex(NumericalError, "CREDIT_PURCHASES_EXCEED_TOTAL"):
            working_capital_period(c)
        with self.assertRaises(NumericalError):
            ratio_days("1", "2", "-1", 30)

    def test_versioned_reference_study_replays(self):
        self.assertEqual(len(replay('working-capital-2026-12-04')), 6)

    def test_versioned_forecast_reference_study_replays(self):
        self.assertEqual(len(replay('working-capital-forecast-2026-12-04')), 6)



if __name__ == "__main__":
    unittest.main()
