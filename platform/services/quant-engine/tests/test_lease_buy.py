import copy
from fractions import Fraction
import json
from pathlib import Path
import unittest

from gefi_quant.cash import NumericalError
from gefi_quant.lease_buy import lease_vs_buy
from record_model_evidence import assert_subset
from reference_study import replay

CASES = json.loads(Path(__file__).with_name("lease-buy-fixtures.json").read_text())[
    "cases"
]


class LeaseBuyTests(unittest.TestCase):
    def test_hand_equivalence_residual_and_termination(self):
        for case in CASES:
            assert_subset(case["expected"], lease_vs_buy(case["input"]), 0)

    def test_break_even_and_residual_sensitivity(self):
        config = copy.deepcopy(CASES[2]["input"])
        config["purchaseResidualMinor"] = "30"
        self.assertEqual(lease_vs_buy(config)["lowerPresentCost"], "equal")
        rows = lease_vs_buy(CASES[0]["input"])["residualSensitivities"]
        values = [
            Fraction(
                int(r["buyPresentCostExactMinor"]["numerator"]),
                int(r["buyPresentCostExactMinor"]["denominator"]),
            )
            for r in rows
        ]
        self.assertEqual(values, [100, 80])
        self.assertEqual(lease_vs_buy(config)["accounting"]["status"], "unavailable")

    def test_missing_policy_common_horizon_and_post_termination_payments(self):
        for mutate in [
            lambda c: c.pop("economicPolicy"),
            lambda c: c.update(economicPolicy="assume_us_tax"),
            lambda c: c["periods"][0].update(date="2027-01-02"),
            lambda c: c.update(leaseDepositRefundMinor="1"),
        ]:
            config = copy.deepcopy(CASES[0]["input"])
            mutate(config)
            with self.assertRaises(NumericalError):
                lease_vs_buy(config)
        config = copy.deepcopy(CASES[2]["input"])
        config["periods"][1]["leasePaymentMinor"] = "1"
        with self.assertRaises(NumericalError):
            lease_vs_buy(config)

    def test_versioned_reference_study_replays(self):
        self.assertEqual(len(replay('lease-buy-2026-12-04')), 6)



if __name__ == "__main__":
    unittest.main()
