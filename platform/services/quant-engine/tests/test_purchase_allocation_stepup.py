import copy, json, unittest
from pathlib import Path
from gefi_quant.purchase_allocation_stepup import purchase_allocation_stepup
from gefi_quant.cash import NumericalError
from record_model_evidence import assert_subset
from reference_study import replay

CASES = json.loads(
    Path(__file__).with_name("purchase-allocation-stepup-fixtures.json").read_text()
)["cases"]


class StepupTests(unittest.TestCase):
    def test_hand_book_fair_incremental_and_missing_values(self):
        for c in CASES:
            before = copy.deepcopy(c["input"])
            assert_subset(c["expected"], purchase_allocation_stepup(c["input"]), 0)
            self.assertEqual(before, c["input"])

    def test_negative_increment_and_truncated_life_not_disguised(self):
        c = copy.deepcopy(CASES[0]["input"])
        c["bookAssets"][0].update(bookValueMinor="120", remainingLifeMonths=3)
        c["bookEquityMinor"] = "100"
        r = purchase_allocation_stepup(c)
        self.assertEqual(
            [x["incrementalChargeMinor"] for x in r["months"]], ["-7", "-6", "-7"]
        )
        c["allocation"]["horizonMonths"] = 1
        r = purchase_allocation_stepup(c)
        self.assertEqual(r["months"][0]["incrementalChargeMinor"], "-7")
        self.assertEqual(r["chargeBridgeResidualMinor"], "0")

    def test_book_equity_perimeter_and_review_constraints(self):
        for mode in ["equity", "missing", "duplicate", "bargain"]:
            c = copy.deepcopy(CASES[0]["input"])
            if mode == "equity":
                c["bookEquityMinor"] = "41"
            elif mode == "missing":
                c["bookAssets"] = []
            elif mode == "duplicate":
                c["bookLiabilities"][0]["id"] = "unknown"
            else:
                c["allocation"].update(
                    cashConsiderationMinor="0",
                    stockFairValueMinor="0",
                    contingentFairValueMinor="0",
                )
                self.assertIsNone(purchase_allocation_stepup(c)["months"])
                continue
            with self.assertRaises(NumericalError):
                purchase_allocation_stepup(c)

    def test_versioned_reference_study_replays(self):
        self.assertEqual(len(replay('purchase-allocation-stepup-2026-12-04')), 7)
