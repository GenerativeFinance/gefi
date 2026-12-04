import copy, json, unittest
from pathlib import Path
from gefi_quant.carve_out import carve_out
from gefi_quant.cash import NumericalError
from record_model_evidence import assert_subset
from reference_study import replay

CASES = json.loads(Path(__file__).with_name("carve-out-fixtures.json").read_text())[
    "cases"
]


class CarveTests(unittest.TestCase):
    def test_known_segment_and_unmapped_lines(self):
        for c in CASES:
            assert_subset(c["expected"], carve_out(c["input"]), 0)

    def test_duplicate_missing_and_signed_expense(self):
        for mode in ["duplicate", "missing", "negative"]:
            c = copy.deepcopy(CASES[0]["input"])
            if mode == "duplicate":
                c["ledgerLines"].append(copy.deepcopy(c["ledgerLines"][0]))
            elif mode == "missing":
                c["ledgerLines"].pop()
            else:
                c["ledgerLines"][3]["amountMinor"] = "-200"
            with self.assertRaises(NumericalError):
                carve_out(c)

    def test_allocation_and_transition_are_not_reported_history(self):
        c = copy.deepcopy(CASES[0]["input"])
        before = carve_out(c)
        c["separation"]["pools"][0].update(
            basis="usage", parentDriver="1", spinDriver="3"
        )
        c["separation"]["transitionEndExclusive"] = "2026-01-01"
        c["dependencies"][0]["status"] = "resolved"
        after = carve_out(c)
        self.assertEqual(
            before["columns"]["reportedHistory"], after["columns"]["reportedHistory"]
        )
        self.assertEqual(
            after["columns"]["allocatedHistory"]["allocatedContributionMinor"], "125"
        )
        self.assertEqual(
            after["columns"]["standaloneForecast"][0]["operatingCashMinor"], "135"
        )
        self.assertEqual(after["unresolvedDiligenceCount"], 0)

    def test_versioned_reference_study_replays(self):
        self.assertEqual(len(replay('carve-out-2026-12-04')), 7)
