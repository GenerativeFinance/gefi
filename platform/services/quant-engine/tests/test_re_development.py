import copy, json, unittest
from pathlib import Path
from gefi_quant.re_development import re_development
from gefi_quant.cash import NumericalError
from record_model_evidence import assert_subset
from reference_study import replay

CASES = json.loads(
    Path(__file__).with_name("re-development-fixtures.json").read_text()
)["cases"]


class DevelopmentTests(unittest.TestCase):
    def test_hand_phases_sales_collections_unsold(self):
        for c in CASES:
            assert_subset(c["expected"], re_development(c["input"]), 0)

    def test_delayed_availability_oversales_and_overcollection(self):
        for mode in ["delay", "oversell", "collect"]:
            c = copy.deepcopy(CASES[0]["input"])
            if mode == "delay":
                c["phases"][1]["completionDate"] = "2026-03-01"
            elif mode == "oversell":
                c["months"][0]["contracts"][0]["units"] = "3"
            else:
                c["months"][0]["receipts"][0]["amountMinor"] = "101"
            with self.assertRaises(NumericalError):
                re_development(c)

    def test_overrun_and_early_funding_gap_not_hidden_by_later_sales(self):
        c = copy.deepcopy(CASES[0]["input"])
        c["months"][0]["phaseCosts"][0]["amountMinor"] = "400"
        r = re_development(c)
        self.assertEqual(r["phaseBudgets"][0]["varianceMinor"], "300")
        self.assertEqual(r["computationStatus"], "blocked_funding")
        self.assertIsNone(r["developerIrr"])

    def test_versioned_reference_study_replays(self):
        self.assertEqual(len(replay('re-development-2026-12-04')), 7)
