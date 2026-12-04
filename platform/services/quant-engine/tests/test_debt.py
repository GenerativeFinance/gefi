import copy
from fractions import Fraction
import json
from pathlib import Path
import random
import unittest
from gefi_quant.cash import NumericalError
from gefi_quant.debt import debt_schedule, year_fraction
from reference_study import replay

CASES = json.loads((Path(__file__).with_name("debt-fixtures.json")).read_text())[
    "cases"
]


def subset(expected, observed):
    if isinstance(expected, dict):
        for k, v in expected.items():
            subset(v, observed[k])
    elif isinstance(expected, list):
        assert len(expected) == len(observed), (expected, observed)
        for a, b in zip(expected, observed):
            subset(a, b)
    else:
        assert expected == observed, (expected, observed)


class DebtTests(unittest.TestCase):
    def test_hand_reconciled_schedules(self):
        for c in CASES:
            with self.subTest(case=c["id"]):
                r = debt_schedule(c["input"])
                subset(c["expected"], r)
                for period in r["periods"]:
                    self.assertEqual(period["cashResidualMinor"], "0")
                    for row in period["facilities"]:
                        self.assertEqual(row["principalResidualMinor"], "0")

    def test_independent_year_fractions_and_reset_interest(self):
        self.assertEqual(
            year_fraction("2023-12-31", "2024-01-02", "ACT/ACT_ISDA"),
            Fraction(1, 365) + Fraction(1, 366),
        )
        self.assertEqual(
            year_fraction("2024-02-28", "2024-03-01", "ACT/365F"), Fraction(2, 365)
        )
        self.assertEqual(
            year_fraction("2024-02-28", "2024-03-01", "ACT/360"), Fraction(2, 360)
        )
        self.assertEqual(
            Fraction(360000 * 10 * 15, 100 * 360)
            + Fraction(360000 * 20 * 16, 100 * 360),
            4700,
        )
        r = debt_schedule(CASES[1]["input"])["periods"][0]["facilities"][0]
        self.assertEqual(r["accruedInterestMinor"], "4700")
        self.assertEqual(
            [p["effectiveRatePpm"] for p in r["segments"]], [100000, 200000]
        )

    def test_interest_fees_do_not_become_principal_and_undefined_cost_is_explicit(self):
        r = debt_schedule(CASES[8]["input"])["periods"][0]["facilities"][0]
        self.assertEqual(r["closingPrincipalMinor"], "0")
        self.assertEqual(r["annualizedAccrualCost"]["status"], "undefined")
        r = debt_schedule(CASES[0]["input"])["periods"][0]["facilities"][0]
        self.assertEqual(
            Fraction(
                int(r["annualizedAccrualCost"]["numerator"]),
                int(r["annualizedAccrualCost"]["denominator"]),
            ),
            Fraction(12, 100),
        )

    def test_principal_and_cash_invariants_with_capacity_exhaustion(self):
        rng = random.Random(160)
        for _ in range(100):
            c = copy.deepcopy(CASES[5]["input"])
            principal = rng.randrange(10000)
            commitment = principal + rng.randrange(10000)
            c["openingCashMinor"] = str(rng.randrange(10000))
            c["facilities"][0].update(
                openingPrincipalMinor=str(principal), commitmentMinor=str(commitment)
            )
            c["periods"][0]["actions"][0].update(
                drawMinor=str(rng.randrange(20000)),
                scheduledPrincipalMinor=str(rng.randrange(10000)),
            )
            r = debt_schedule(c)["periods"][0]
            f = r["facilities"][0]
            self.assertEqual(
                int(f["openingPrincipalMinor"])
                + int(f["drawMinor"])
                - int(f["mandatoryPrincipalPaidMinor"])
                - int(f["sweepPrincipalPaidMinor"]),
                int(f["closingPrincipalMinor"]),
            )
            self.assertLessEqual(int(f["closingPrincipalMinor"]), commitment)
            self.assertEqual(
                int(r["openingCashMinor"])
                + int(r["operatingCashFlowMinor"])
                + int(r["drawsMinor"])
                - int(r["cashPaidMinor"]),
                int(r["closingCashMinor"]),
            )

    def test_linked_periods_and_stop_on_unfunded_contractual_payments(self):
        c = copy.deepcopy(CASES[5]["input"])
        c.update(openingCashMinor="0")
        c["facilities"][0].update(openingPrincipalMinor="1000", commitmentMinor="2000")
        c["periods"][0].update(
            operatingCashFlowMinor="0",
            actions=[
                {
                    "facilityId": "loan",
                    "drawMinor": "200",
                    "scheduledPrincipalMinor": "100",
                    "fixedFeeMinor": "0",
                }
            ],
        )
        c["periods"].append(
            {
                "startDate": "2026-02-01",
                "endExclusive": "2026-03-01",
                "operatingCashFlowMinor": "100",
                "actions": [
                    {
                        "facilityId": "loan",
                        "drawMinor": "0",
                        "scheduledPrincipalMinor": "200",
                        "fixedFeeMinor": "0",
                    }
                ],
            }
        )
        r = debt_schedule(c)
        self.assertEqual([p["closingCashMinor"] for p in r["periods"]], ["100", "0"])
        self.assertEqual(
            [p["facilities"][0]["closingPrincipalMinor"] for p in r["periods"]],
            ["1100", "900"],
        )
        c = copy.deepcopy(CASES[6]["input"])
        c["periods"].append(
            {**c["periods"][0], "startDate": "2026-02-01", "endExclusive": "2026-03-01"}
        )
        r = debt_schedule(c)
        self.assertEqual(r["computationStatus"], "blocked")
        self.assertEqual(r["blockedPeriodIndex"], 1)
        self.assertEqual(len(r["periods"]), 1)

    def test_missing_ambiguous_and_unsupported_contract_clauses(self):
        c = copy.deepcopy(CASES[0]["input"])
        del c["facilities"][0]["dayCount"]
        with self.assertRaisesRegex(NumericalError, "INPUT_FIELDS"):
            debt_schedule(c)
        for patch, code in [
            ({"dayCount": "ACT/ACT"}, "UNSUPPORTED_DAY_COUNT"),
            ({"maturityDate": "2026-01-15"}, "MATURITY_PERIOD_BOUNDARY_REQUIRED"),
            ({"prepaymentFeePolicy": "guess"}, "UNSUPPORTED_FACILITY_CLAUSE"),
            (
                {"ratePath": [{"effectiveDate": "2026-01-02", "referenceRatePpm": 0}]},
                "MISSING_OPENING_RATE",
            ),
        ]:
            c = copy.deepcopy(CASES[0]["input"])
            c["facilities"][0].update(patch)
            with self.assertRaisesRegex(NumericalError, code):
                debt_schedule(c)

    def test_versioned_reference_study_replays(self):
        self.assertEqual(len(replay('debt-2026-12-04')), 7)



if __name__ == "__main__":
    unittest.main()
