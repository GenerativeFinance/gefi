import copy
from fractions import Fraction
import json
from pathlib import Path
import random
import unittest

from gefi_quant.cash import NumericalError
from gefi_quant.financed_startup import financed_startup_model
from record_model_evidence import assert_subset
from reference_study import replay

CASES = json.loads(
    Path(__file__).with_name("financed-startup-fixtures.json").read_text()
)["cases"]


class FinancedStartupTests(unittest.TestCase):
    def test_hand_linked_statements_and_accrual(self):
        for case in CASES:
            with self.subTest(case=case["id"]):
                observed = financed_startup_model(case["input"])
                assert_subset(case["expected"], observed, 0)
                for row in observed["periods"]:
                    for residual in (
                        "cashResidualMinor",
                        "receivableResidualMinor",
                        "debtCashToProjectionResidualMinor",
                        "balanceSheetResidualMinor",
                    ):
                        self.assertEqual(row[residual], "0")
        # Independent Fraction accrual: 500 * 12% * 31/365 = 1860/365.
        self.assertEqual(round(Fraction(500 * 12 * 31, 100 * 365)), 5)

    def test_settlement_dates_and_default_truncation_share_projection(self):
        observed = financed_startup_model(CASES[1]["input"])
        self.assertEqual(len(observed["periods"]), 4)
        self.assertEqual(len(observed["projection"]["periods"]), 4)
        point = observed["projection"]["points"][
            observed["projection"]["zeroCashCrossing"]["pointIndex"]
        ]
        self.assertEqual(point["date"], "2026-04-30")
        self.assertEqual(point["closingMinor"], "0")
        self.assertTrue(
            all(p["date"] < "2026-05-01" for p in observed["projection"]["points"])
        )
        row = observed["periods"][0]
        self.assertEqual(row["debt"]["cashEvents"][1]["date"], "2026-01-31")
        self.assertEqual(
            row["debt"]["kernelBoundaryCashEvents"][1]["date"], "2026-02-01"
        )
        self.assertEqual(observed["periods"][-1]["closingDebtPrincipalMinor"], "114")
        self.assertEqual(observed["periods"][-1]["debtFundingShortfallMinor"], "14")

    def test_delayed_receipts_midmonth_cash_deficits_and_no_double_counting(self):
        config = copy.deepcopy(CASES[0]["input"])
        config["operating"].update(
            openingCashMinor="100",
            openingCustomers=2,
            monthlyPriceMinor="100",
            collectionDelayDays=15,
            grossMarginPpm=1_000_000,
        )
        config["facilities"][0]["ratePath"][0]["referenceRatePpm"] = 0
        config["debtActionsByPeriod"][0][0]["drawMinor"] = "0"
        for actions in config["debtActionsByPeriod"]:
            actions[0]["scheduledPrincipalMinor"] = "0"
        config["debtActionsByPeriod"][1][0]["fixedFeeMinor"] = "60"
        # January revenue is receivable; February 15 collection funds the fee.
        result = financed_startup_model(config)
        self.assertEqual(result["periods"][0]["receiptsMinor"], "0")
        self.assertEqual(result["periods"][1]["receiptsMinor"], "200")
        self.assertEqual(result["periods"][1]["debtFeeExpenseMinor"], "60")
        self.assertEqual(result["periods"][1]["debtServiceCashPaidMinor"], "60")
        self.assertEqual(result["periods"][1]["closingCashMinor"], "140")
        self.assertEqual(result["periods"][1]["balanceSheetResidualMinor"], "0")
        self.assertIn("2026-02-15", [p["date"] for p in result["projection"]["points"]])

    def test_seeded_financed_accounting_conservation_and_input_immutability(self):
        rng = random.Random(144)
        for _ in range(50):
            config = copy.deepcopy(CASES[0]["input"])
            config["operating"]["openingCashMinor"] = "10000"
            for period in config["operating"]["periods"]:
                period["operatingExpenseMinor"] = str(rng.randrange(0, 100))
            config["facilities"][0]["ratePath"][0]["referenceRatePpm"] = rng.randrange(
                0, 250001
            )
            original = copy.deepcopy(config)
            result = financed_startup_model(config)
            self.assertEqual(config, original)
            for row in result["periods"]:
                self.assertEqual(row["balanceSheetResidualMinor"], "0")
                self.assertEqual(row["debtCashToProjectionResidualMinor"], "0")
                self.assertGreaterEqual(int(row["closingDebtPrincipalMinor"]), 0)

    def test_missing_or_ambiguous_financing_terms_are_not_assumed(self):
        for mutate in (
            lambda c: c.pop("debtSettlementPolicy"),
            lambda c: c.update(debtSettlementPolicy="silently_move_boundary"),
            lambda c: c["operating"].update(financingPolicy="equity_only_no_debt"),
            lambda c: c["debtActionsByPeriod"].pop(),
            lambda c: c["facilities"][0].pop("dayCount"),
        ):
            config = copy.deepcopy(CASES[0]["input"])
            mutate(config)
            with self.assertRaises(NumericalError):
                financed_startup_model(config)

    def test_versioned_reference_study_replays(self):
        self.assertEqual(len(replay('financed-startup-2026-12-04')), 6)



if __name__ == "__main__":
    unittest.main()
