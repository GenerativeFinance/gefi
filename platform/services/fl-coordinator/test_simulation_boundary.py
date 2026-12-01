"""Public fixtures must never be admitted as private federation."""
import json
import subprocess
import sys
import unittest
from pathlib import Path
from unittest.mock import patch
import coordinator

class BoundaryTests(unittest.TestCase):
    def test_default_and_invalid_modes_fail_before_training(self):
        with patch.object(coordinator, "synthetic_financial_risk", side_effect=AssertionError("allocated data")):
            for mode in [False, None, 1, "true"]:
                with self.assertRaisesRegex(RuntimeError, "unavailable"):
                    coordinator.run_round(simulation=mode)
    def test_invalid_cohorts_and_seeds_fail_before_training(self):
        with patch.object(coordinator, "synthetic_financial_risk", side_effect=AssertionError("allocated data")):
            for count in [0, -1, 65, True, 3.0]:
                with self.assertRaises(ValueError):
                    coordinator.run_round(count, simulation=True)
            for seed in [-1, True, 2**32, 1.5]:
                with self.assertRaises(ValueError):
                    coordinator.run_round(seed=seed, simulation=True)
    def test_explicit_public_fixture_has_no_privacy_or_proof_success(self):
        result=coordinator.run_round(simulation=True)
        self.assertTrue(result["simulation"])
        self.assertFalse(result["proof_verified"])
        self.assertFalse(result["private_aggregation"])
        self.assertEqual(result["differential_privacy"], "unavailable")
        self.assertIsNone(result["privacy"]["epsilon_spent"])
        self.assertIsNone(result["privacy"]["accountant_version"])
    def test_client_and_coordinator_cli_require_simulation(self):
        here=Path(__file__).resolve().parent
        benchmark=here.parents[1]/"research/benchmarks/fl_slice_bench.py"
        for path,args in [(here/"coordinator.py", []),(here/"flower_app.py", []),(here.parent/"fl-client/client.py",["--participant-id","public-fixture"]),(benchmark,[])]:
            denied=subprocess.run([sys.executable,str(path),*args],capture_output=True,text=True)
            self.assertNotEqual(denied.returncode,0)
            self.assertEqual(denied.stdout,"")
            allowed=subprocess.run([sys.executable,str(path),*args,"--simulation"],capture_output=True,text=True,check=True)
            result=json.loads(allowed.stdout)
            self.assertTrue(result["simulation"])
            self.assertFalse(result["proof_verified"])
            if "dp_applied" in result:
                self.assertFalse(result["dp_applied"])
                self.assertNotIn("masked_update_b64_len",result)

if __name__ == "__main__":
    unittest.main()
