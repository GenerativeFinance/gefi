import copy, json, unittest
from pathlib import Path
from gefi_quant.renewable import renewable
from gefi_quant.cash import NumericalError
from record_model_evidence import assert_subset
from reference_study import replay

CASES = json.loads(Path(__file__).with_name("renewable-fixtures.json").read_text())[
    "cases"
]


class RenewableTests(unittest.TestCase):
    def test_hand_mw_hours_energy_and_signed_cash(self):
        for c in CASES:
            assert_subset(c["expected"], renewable(c["input"]), 0)

    def test_physical_envelope_and_cod_delay(self):
        c = copy.deepcopy(CASES[0]["input"])
        c["intervals"][0].update(
            capacityFactorPpm=1000000, outageHours=0, curtailmentPpm=0
        )
        r = renewable(c)
        self.assertEqual(
            r["generation"][0]["generationMwh"],
            {"numerator": "8784", "denominator": "1"},
        )
        c["commercialOperationDate"] = "2025-01-01"
        r = renewable(c)
        self.assertEqual(r["generation"][0]["activeHours"], 0)

    def test_overgeneration_outages_and_invented_probability_rejected(self):
        for field, value in [("capacityFactorPpm", 1000001), ("outageHours", 8785)]:
            c = copy.deepcopy(CASES[0]["input"])
            c["intervals"][0][field] = value
            with self.assertRaises(NumericalError):
                renewable(c)
        c = copy.deepcopy(CASES[0]["input"])
        c["resourcePolicy"] = "P90"
        with self.assertRaises(NumericalError):
            renewable(c)

    def test_versioned_reference_study_replays(self):
        self.assertEqual(len(replay('renewable-2026-12-04')), 6)
