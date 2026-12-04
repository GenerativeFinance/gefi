import copy, json, unittest
from pathlib import Path
from gefi_quant.growth_equity import growth_equity
from gefi_quant.cash import NumericalError
from record_model_evidence import assert_subset
from reference_study import replay

CASES = json.loads(Path(__file__).with_name("growth-equity-fixtures.json").read_text())[
    "cases"
]


class GrowthEquityTests(unittest.TestCase):
    def test_hand_primary_secondary_mixed(self):
        for c in CASES:
            assert_subset(c["expected"], growth_equity(c["input"]), 0)

    def test_preference_breakpoint_and_split_invariance(self):
        c = copy.deepcopy(CASES[0]["input"])
        c["exitEquityProceedsMinor"] = "600"
        self.assertEqual(growth_equity(c)["investorExitProceedsMinor"], "200")
        c["exitEquityProceedsMinor"] = "2400"
        self.assertEqual(growth_equity(c)["investorExitProceedsMinor"], "400")
        c.update(preRoundCommonUnits="200", primaryUnits="40", priceMinorPerUnit="5")
        self.assertEqual(growth_equity(c)["investorExitProceedsMinor"], "400")

    def test_invalid_rights_overselling_and_issuer_fees(self):
        c = copy.deepcopy(CASES[1]["input"])
        c["secondaryUnits"] = "101"
        with self.assertRaisesRegex(NumericalError, "SHARE_DOMAIN"):
            growth_equity(c)
        c = copy.deepcopy(CASES[0]["input"])
        c["issuerFeesMinor"] = "251"
        self.assertEqual(
            growth_equity(c)["computationStatus"], "blocked_issuer_funding"
        )
        c["primaryPreference"]["conversionRight"] = "maybe"
        with self.assertRaises(NumericalError):
            growth_equity(c)

    def test_versioned_reference_study_replays(self):
        self.assertEqual(len(replay('growth-equity-2026-12-04')), 7)
