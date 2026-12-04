import copy, json, unittest
from pathlib import Path
from gefi_quant.infrastructure import infrastructure
from gefi_quant.cash import NumericalError
from record_model_evidence import assert_subset
from reference_study import replay

CASES = json.loads(
    Path(__file__).with_name("infrastructure-fixtures.json").read_text()
)["cases"]


class InfraTests(unittest.TestCase):
    def test_independent_cap_delay_and_termination(self):
        for c in CASES:
            assert_subset(c["expected"], infrastructure(c["input"]), 0)

    def test_maintenance_spike_and_terminal_debt_visible(self):
        c = copy.deepcopy(CASES[0]["input"])
        c["project"]["periods"][1]["maintenanceCapexMinor"] = "100"
        r = infrastructure(c)
        self.assertNotEqual(r["computationStatus"], "computed")
        c = copy.deepcopy(CASES[0]["input"])
        c["terminationDate"] = "2028-01-01"
        c["handbackCostMinor"] = "0"
        self.assertEqual(
            infrastructure(c)["computationStatus"], "blocked_terminal_debt"
        )

    def test_timing_and_hidden_revenue_rejected(self):
        c = copy.deepcopy(CASES[0]["input"])
        c["terminationDate"] = "2027-06-01"
        with self.assertRaises(NumericalError):
            infrastructure(c)
        c = copy.deepcopy(CASES[0]["input"])
        c["project"]["periods"][0]["revenueMinor"] = "1"
        with self.assertRaises(NumericalError):
            infrastructure(c)

    def test_terminal_obligation_rejects_noncanonical_money(self):
        for value in ["01", True, -1, None]:
            c = copy.deepcopy(CASES[0]["input"])
            c["project"]["periods"][-1]["maintenanceCapexMinor"] = value
            with self.assertRaises(NumericalError):
                infrastructure(c)

    def test_versioned_reference_study_replays(self):
        self.assertEqual(len(replay('infrastructure-2026-12-04')), 7)
