import copy, json, unittest
from pathlib import Path
from datetime import date
from gefi_quant.lbo import lbo
from gefi_quant.sparse_dated_returns import sparse_dated_irrs
from record_model_evidence import assert_subset

CASES = json.loads(Path(__file__).with_name("lbo-fixtures.json").read_text())["cases"]


class LBOTests(unittest.TestCase):
    def test_hand_sweep_exit_and_insolvency(self):
        for c in CASES:
            assert_subset(c["expected"], lbo(c["input"]), 0)
        self.assertAlmostEqual(
            lbo(CASES[0]["input"])["irr"]["annualRate"], 1.3, places=10
        )

    def test_early_exit_revolver_and_capped_overpayment(self):
        c = copy.deepcopy(CASES[0]["input"])
        d = c["debt"]
        p = d["periods"][0]
        p["endExclusive"] = "2026-07-01"
        p["operatingCashFlowMinor"] = "60"
        r = lbo(c)
        self.assertEqual(r["creditorPayoutMinor"], "150")
        p["operatingCashFlowMinor"] = "1000"
        self.assertEqual(lbo(c)["creditorPayoutMinor"], "0")
        p["operatingCashFlowMinor"] = "0"
        d["facilities"][0].update(
            kind="revolver", drawPolicy="up_to_commitment", commitmentMinor="300"
        )
        p["actions"][0]["drawMinor"] = "50"
        r = lbo(c)
        self.assertEqual(r["debtSchedule"]["periods"][0]["drawsMinor"], "50")

    def test_return_primitive_preserves_multiple_roots_and_no_scalar_guess(self):
        r = sparse_dated_irrs(
            {date(2021, 1, 1): -100, date(2022, 1, 1): 230, date(2023, 1, 1): -132}
        )
        self.assertEqual(r["status"], "multiple")
        self.assertEqual(len(r["roots"]), 2)
        self.assertIsNone(r["annualRate"])
