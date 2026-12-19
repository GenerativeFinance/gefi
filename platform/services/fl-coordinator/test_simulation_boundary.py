"""Public fixtures must never be admitted as private federation."""
import contextlib
import importlib.util
import io
import json
import subprocess
import sys
import unittest
from pathlib import Path
from unittest.mock import patch
import numpy as np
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
    def test_malformed_local_updates_are_refused_before_any_aggregate(self):
        # #78: every slot is checked first; one bad slot refuses the cohort instead of being dropped or coerced.
        good = [np.array([1., 3.]), np.array([7., -1.])]
        cases = [
            ("empty cohort", [], [], "invalid_cohort_bounds"),
            ("cohort above bound", [np.array([1.])] * 65, [0.] * 65, "invalid_cohort_bounds"),
            ("bias count differs", good, [2.], "invalid_cohort_bounds"),
            ("not a list", tuple(good)[0], [2., 8.], "invalid_cohort_bounds"),
            ("nested list instead of vector", [[1., 3.], [7., -1.]], [2., 8.], "invalid_update_shape"),
            ("matrix update", [np.ones((2, 2)), np.ones((2, 2))], [2., 8.], "invalid_update_shape"),
            ("scalar update", [np.float64(1.), np.float64(2.)], [2., 8.], "invalid_update_shape"),
            ("empty vector", [np.array([]), np.array([])], [2., 8.], "invalid_update_dimensions"),
            ("vector above bound", [np.zeros(4097)] * 2, [2., 8.], "invalid_update_dimensions"),
            ("mismatched dimensions", [np.array([1., 3.]), np.array([7., -1., 0.])], [2., 8.], "dimension_mismatch"),
            ("boolean update", [np.array([True, False])] * 2, [2., 8.], "invalid_update_dtype"),
            ("complex update", [np.array([1 + 1j, 2.])] * 2, [2., 8.], "invalid_update_dtype"),
            ("object update", [np.array(["1", "3"], dtype=object)] * 2, [2., 8.], "invalid_update_dtype"),
            ("hex text update", [np.array(["0a", "ff"])] * 2, [2., 8.], "invalid_update_dtype"),
            ("NaN in one slot", [good[0], np.array([np.nan, 1.])], [2., 8.], "non_finite_update"),
            ("infinity in one slot", [good[0], np.array([np.inf, 1.])], [2., 8.], "non_finite_update"),
            ("NaN bias", good, [2., float("nan")], "non_finite_update"),
            ("boolean bias", good, [True, 8.], "invalid_update_dtype"),
            ("text bias", good, ["2", 8.], "invalid_update_dtype"),
            ("aggregate overflows", [np.array([1.7e308]), np.array([1.7e308])], [0., 0.], "non_finite_aggregate"),
        ]
        for label, weights, biases, code in cases:
            with self.subTest(label), self.assertRaises(ValueError) as refused:
                coordinator.fedavg(weights, biases)
            self.assertEqual(str(refused.exception), code, label)
        w, b = coordinator.fedavg(good, [2., 8.])
        np.testing.assert_array_equal(w, [4., 1.])
        self.assertEqual(b, 5.)
    def test_simulation_round_refuses_a_non_finite_local_update_before_masking(self):
        nan_step = lambda *args, **kwargs: (np.array([np.nan, 0., 0., 0.]), 0.0)
        with patch.object(coordinator, "train_logreg_step", side_effect=nan_step), \
                patch.object(coordinator, "domain_hash", side_effect=AssertionError("committed a malformed update")):
            with self.assertRaisesRegex(ValueError, "^non_finite_update$"):
                coordinator.run_round(simulation=True)
    def test_participant_client_refuses_malformed_local_inputs_without_output(self):
        client = Path(__file__).resolve().parent.parent / "fl-client/client.py"
        for label, args in [
            ("participant id with path characters", ["--participant-id", "../other"]),
            ("empty participant id", ["--participant-id", ""]),
            ("oversized participant id", ["--participant-id", "p" * 129]),
            ("short model hash", ["--participant-id", "p", "--model-version-hash", "a" * 63]),
            ("uppercase model hash", ["--participant-id", "p", "--model-version-hash", "A" * 64]),
            ("negative seed", ["--participant-id", "p", "--seed", "-1"]),
            ("seed above bound", ["--participant-id", "p", "--seed", str(2**32)]),
        ]:
            with self.subTest(label):
                denied = subprocess.run([sys.executable, str(client), *args, "--simulation"], capture_output=True, text=True)
                self.assertEqual(denied.returncode, 2, label)
                self.assertEqual(denied.stdout, "", label)
    def test_participant_client_refuses_a_non_finite_local_update_without_commitment(self):
        path = Path(__file__).resolve().parent.parent / "fl-client/client.py"
        spec = importlib.util.spec_from_file_location("fl_client_under_test", path)
        client = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(client)
        stdout, stderr = io.StringIO(), io.StringIO()
        with patch.object(client, "train_logreg_step", return_value=(np.array([np.inf, 0., 0., 0.]), 0.0)), \
                patch.object(client, "domain_hash", side_effect=AssertionError("committed a malformed update")), \
                patch.object(sys, "argv", ["client.py", "--participant-id", "p", "--simulation"]), \
                contextlib.redirect_stdout(stdout), contextlib.redirect_stderr(stderr):
            with self.assertRaises(SystemExit) as exited:
                client.main()
        self.assertEqual(exited.exception.code, 2)
        self.assertEqual(stdout.getvalue(), "")
        self.assertIn("non_finite_update", stderr.getvalue())

if __name__ == "__main__":
    unittest.main()
