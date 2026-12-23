import copy, json, unittest
from pathlib import Path
from gefi_quant.spin_off import spin_off
from gefi_quant.cash import NumericalError
from record_model_evidence import assert_subset
from reference_study import replay

CASES = json.loads(Path(__file__).with_name("spin-off-fixtures.json").read_text())[
    "cases"
]


class SpinTests(unittest.TestCase):
    def test_independent_history_allocation_and_forecast(self):
        for c in CASES:
            assert_subset(c["expected"], spin_off(c["input"]), 0)

    def test_missing_double_count_and_overallocation(self):
        for mutation in ["missing", "duplicate", "excess"]:
            c = copy.deepcopy(CASES[0]["input"])
            if mutation == "missing":
                c["periods"][0]["poolOutcomes"] = []
            elif mutation == "duplicate":
                c["pools"] *= 2
            else:
                c["periods"][0]["poolOutcomes"][0]["parentCostMinor"] = "71"
            with self.assertRaises(NumericalError):
                spin_off(c)

    def test_usage_partial_transition_and_cash_deficit(self):
        c = copy.deepcopy(CASES[0]["input"])
        c["pools"][0].update(basis="usage", parentDriver="1", spinDriver="3")
        c["transitionEndExclusive"] = "2026-07-01"
        r = spin_off(c)
        self.assertEqual(r["historicalAllocations"][0]["spinAllocatedMinor"], "75")
        self.assertEqual(r["periods"][0]["transitionFeeMinor"], "10")
        c["periods"][0]["spinNewCostMinor"] = "400"
        r = spin_off(c)
        self.assertEqual(r["computationStatus"], "blocked_funding")
        self.assertEqual(r["periods"][0]["combinedResidualMinor"], "0")

    def test_headcount_basis_changes_history_without_reallocating_standalone_costs(self):
        c = copy.deepcopy(CASES[0]["input"])
        baseline = spin_off(c)
        c["pools"][0].update(basis="headcount", parentDriver="3", spinDriver="1")
        output = spin_off(c)
        allocation = output["historicalAllocations"][0]
        self.assertEqual(allocation["parentAllocatedMinor"], "75")
        self.assertEqual(allocation["spinAllocatedMinor"], "25")
        self.assertEqual(output["periods"], baseline["periods"])

    def test_delayed_separation_with_unresolved_cost_has_no_forecast(self):
        fixture = json.loads(Path(__file__).with_name("spin-off-delay-diagnostic.json").read_text())
        cases = json.loads((Path(__file__).parent / "reference_studies" /
                            "spin-off-2026-12-04-inputs.json").read_text())["cases"]
        c = next(item["input"] for item in cases if item["id"] == fixture["baseCase"])
        c["transitionStartDate"] = fixture["transitionStartDate"]
        c["periods"][0]["poolOutcomes"] = fixture["poolOutcomes"]
        with self.assertRaises(NumericalError) as raised:
            spin_off(c)
        self.assertEqual(raised.exception.code, fixture["errorCode"])
        self.assertEqual(raised.exception.field, fixture["field"])

    def test_versioned_reference_study_replays(self):
        self.assertEqual(len(replay('spin-off-2026-12-04')), 6)
