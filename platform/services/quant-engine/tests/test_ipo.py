import copy, json, unittest
from pathlib import Path
from gefi_quant.ipo import ipo
from gefi_quant.cash import NumericalError
from record_model_evidence import assert_subset
from reference_study import replay

CASES = json.loads(Path(__file__).with_name("ipo-fixtures.json").read_text())["cases"]


class IPOTests(unittest.TestCase):
    def test_hand_conversion_mix_shoe_and_prices(self):
        for c in CASES:
            assert_subset(c["expected"], ipo(c["input"]), 0)

    def test_split_invariance(self):
        c = copy.deepcopy(CASES[0]["input"])
        before = ipo(c)
        c["splitNumerator"] = 2
        for k in [
            "primaryShares",
            "secondaryShares",
            "extraPrimaryShares",
            "extraSecondaryShares",
        ]:
            c[k] = str(2 * int(c[k]))
        c["pricePointsMinor"] = ["5", "10"]
        after = ipo(c)
        self.assertEqual(before["publicOwnership"], after["publicOwnership"])
        self.assertEqual(
            before["priceSensitivity"],
            [
                {**x, "priceMinorPerShare": str(int(x["priceMinorPerShare"]) * 2)}
                for x in after["priceSensitivity"]
            ],
        )

    def test_unresolved_conversion_oversale_and_fee_gap(self):
        c = copy.deepcopy(CASES[0]["input"])
        c["securities"][0]["conversionStatus"] = "unknown"
        with self.assertRaisesRegex(NumericalError, "UNRESOLVED"):
            ipo(c)
        c = copy.deepcopy(CASES[0]["input"])
        c["secondaryShares"] = "101"
        with self.assertRaisesRegex(NumericalError, "SHARE_DOMAIN"):
            ipo(c)
        c = copy.deepcopy(CASES[1]["input"])
        c["issuerFixedFeesMinor"] = "1"
        self.assertEqual(ipo(c)["priceSensitivity"][0]["issuerFundingGapMinor"], "1")

    def test_versioned_reference_study_replays(self):
        self.assertEqual(len(replay('ipo-2026-12-04')), 7)
