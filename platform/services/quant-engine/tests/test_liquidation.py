import copy, json
from pathlib import Path
import unittest
from gefi_quant.cash import NumericalError
from gefi_quant.liquidation import liquidation
from record_model_evidence import assert_subset

CASES = json.loads(Path(__file__).with_name("liquidation-fixtures.json").read_text())[
    "cases"
]


class LiquidationTests(unittest.TestCase):
    def test_hand_recoveries_priority_and_contested_conservation(self):
        for c in CASES:
            r = liquidation(c["input"])
            assert_subset(c["expected"], r, 0)
            self.assertEqual(r["conservationResidualMinor"], "0")
            for row, claim in zip(r["claims"], c["input"]["claims"]):
                self.assertLessEqual(
                    int(row["paidMinor"]) + int(row["reservedMinor"]),
                    int(claim["allowedClaimMinor"]),
                )

    def test_equal_rank_rounding_and_exhausted_estate(self):
        c = copy.deepcopy(CASES[0]["input"])
        c["claims"][1]["priority"] = 0
        r = liquidation(c)
        self.assertEqual([x["paidMinor"] for x in r["claims"]], ["23", "47"])
        c["assets"][0]["recoveryPpm"] = 0
        r = liquidation(c)
        self.assertEqual(r["terminalFundingGapMinor"], "10")
        self.assertEqual(r["paidMinor"], "0")
        self.assertEqual(r["conservationResidualMinor"], "0")

    def test_invalid_priority_and_missing_recovery_fail(self):
        for mutate in (
            lambda c: c["claims"][0].update(priority=-1),
            lambda c: c["assets"][0].pop("recoveryPpm"),
            lambda c: c["assets"][0].update(realisationDate="2027-01-01"),
        ):
            c = copy.deepcopy(CASES[0]["input"])
            mutate(c)
            with self.assertRaises(NumericalError):
                liquidation(c)
