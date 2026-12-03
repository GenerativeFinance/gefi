import importlib.util
import json
from pathlib import Path
import sys
import unittest

from fastapi.testclient import TestClient
import numpy as np

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "services/fl-coordinator"))
from coordinator import run_round, domain_hash

spec = importlib.util.spec_from_file_location("gefi_quant", ROOT / "services/quant-engine/main.py")
quant = importlib.util.module_from_spec(spec)
sys.modules[spec.name] = quant
spec.loader.exec_module(quant)


class QuantContractTests(unittest.TestCase):
    def setUp(self):
        self.client = TestClient(quant.app)
        self.fixture = json.loads((ROOT / "ci/fixtures/runway.json").read_text())

    def test_health_identifies_quant_backend(self):
        self.assertEqual(self.client.get("/health").json()["service"], "gefi-quant-engine")

    def test_shared_typescript_python_runway_fixture(self):
        request = self.fixture["request"]
        response = self.client.post(f'/v1/models/{request["modelId"]}/calculations', json=request)
        self.assertEqual(response.status_code, 200)
        result = response.json()
        self.assertEqual(result["engine"], "python")
        self.assertEqual(result["metrics"]["runway_months"], self.fixture["expected"]["runway_months"])
        self.assertLessEqual(result["metrics"]["mc_p05_cash"], result["metrics"]["mc_p50_cash"])
        self.assertLessEqual(result["metrics"]["mc_p50_cash"], result["metrics"]["mc_p95_cash"])

    def test_malformed_calculation_rejected(self):
        self.assertEqual(self.client.post("/v1/models/synthetic/calculations", json={}).status_code, 422)

    def test_missing_assumptions_return_warnings(self):
        request = {**self.fixture["request"], "assumptions": []}
        result = self.client.post("/v1/models/synthetic/validations", json=request).json()
        self.assertEqual(len(result["warnings"]), 2)


class FederatedReferenceTests(unittest.TestCase):
    def test_below_minimum_cohort_is_rejected(self):
        with self.assertRaisesRegex(ValueError, "invalid_cohort_bounds"):
            run_round(num_clients=2, simulation=True)

    def test_seeded_round_is_deterministic_without_raw_updates(self):
        result = run_round(num_clients=3, seed=42, simulation=True)
        self.assertEqual(result, run_round(num_clients=3, seed=42, simulation=True))
        self.assertEqual(len(set(result["update_commitments"])), 3)
        self.assertNotIn("gradients", result)
        self.assertNotIn("masked_updates", result)
        self.assertTrue(np.isfinite(result["accuracy"]))

    def test_hash_domains_differ(self):
        self.assertNotEqual(domain_hash("update", b"synthetic"), domain_hash("model", b"synthetic"))
