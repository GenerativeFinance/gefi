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
        self.assertEqual(self.client.get("/health").json()["service"], "gefi-quant-demo")

    def test_every_answer_says_it_is_a_demo(self):
        request = self.fixture["request"]
        calls = [self.client.get("/ready"), *(self.client.post(f"/v1/models/synthetic/{action}", json=request) for action in ("calculations", "validations"))]
        for response in calls:
            body = response.json()
            self.assertEqual((response.status_code, body["service"], body["mode"]), (200, "gefi-quant-demo", "demo"))
        self.assertFalse(calls[0].json()["productionReady"])

    def test_the_api_uses_the_demo_only_to_check_that_it_is_up(self):
        source = ROOT / "apps/api/src"
        readers = {path.name for path in source.rglob("*.ts") if not path.name.endswith(".test.ts") and "quantUrl" in path.read_text(encoding="utf-8")}
        # runtime-config.ts declares the address and readiness.ts probes it. A third file would be a second way to run a model.
        self.assertEqual(readers, {"runtime-config.ts", "readiness.ts"})
        self.assertEqual((source / "readiness.ts").read_text(encoding="utf-8").count("quantUrl"), 1)

    def test_shared_deterministic_summary_is_separate_from_stochastic_demo(self):
        request = self.fixture["request"]
        for case in json.loads((ROOT / "ci/fixtures/legacy-runway-states.json").read_text()):
            with self.subTest(case=case["case"]):
                response = self.client.post(f'/v1/models/{request["modelId"]}/calculations',
                                            json={**request, "assumptions": case["assumptions"]})
                self.assertEqual(response.status_code, 200)
                result = response.json()
                self.assertEqual(result["runway"], case["expected"])
                self.assertEqual(result["simulation"]["receiptTiming"], "growth_and_shock_before_first_receipt")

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

    def test_missing_and_invalid_inputs_cannot_produce_a_demo_result(self):
        request = self.fixture["request"]
        route = f'/v1/models/{request["modelId"]}/calculations'
        base = request["assumptions"]
        def assumption(key, value):
            return {"key": key, "value": value, "unit": "ratio"}

        cases = [
            (base[1:], "missing_required_assumption", "cash_on_hand"),
            (base[:1], "missing_required_assumption", "monthly_burn"),
            ([assumption("cash_on_hand", -1), *base[1:]], "negative_assumption", "cash_on_hand"),
            ([*base[:2], assumption("monthly_revenue", -1)], "negative_assumption", "monthly_revenue"),
            ([*base, assumption("revenue_growth_mom", -1.01)], "assumption_out_of_domain", "revenue_growth_mom"),
            ([*base, assumption("revenue_vol", -0.01)], "negative_assumption", "revenue_vol"),
        ]
        cases.extend(([*base[:2], assumption("monthly_revenue", value)], "non_numeric_assumption", "monthly_revenue")
                     for value in ("50000", True, None, float("nan"), float("inf")))
        for assumptions, code, key in cases:
            with self.subTest(code=code, key=key, value=assumptions[-1]["value"]):
                response = self.client.post(route, content=json.dumps({**request, "assumptions": assumptions}),
                                            headers={"content-type": "application/json"})
                self.assertEqual(response.status_code, 400)
                self.assertEqual(response.json()["detail"], {"error": "calculation_input_invalid", "code": code, "key": key})

    def test_omitted_revenue_growth_and_volatility_are_explicit_zero(self):
        request = self.fixture["request"]
        response = self.client.post(f'/v1/models/{request["modelId"]}/calculations',
                                    json={**request, "assumptions": request["assumptions"][:2]})
        self.assertEqual(response.status_code, 200)
        result = response.json()
        self.assertEqual(result["version"], 2)
        self.assertEqual(result["metrics"], {"runway_months": 10, "mc_p05_cash": -1_400_000,
                                             "mc_p50_cash": -1_400_000, "mc_p95_cash": -1_400_000})
        self.assertEqual(result["warnings"], [f"assumption {key} not supplied; 0 used"
                                             for key in ("monthly_revenue", "revenue_growth_mom", "revenue_vol")])

    def test_python_demo_applies_growth_before_the_first_receipt(self):
        request = self.fixture["request"]
        cash, burn, revenue = request["assumptions"]
        assumptions = [{**cash, "value": 100}, {**burn, "value": 20}, {**revenue, "value": 10},
                       {"key": "revenue_growth_mom", "value": -1, "unit": "percentage"}]
        response = self.client.post(f'/v1/models/{request["modelId"]}/calculations',
                                    json={**request, "assumptions": assumptions})
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["metrics"], {"runway_months": 10, "mc_p05_cash": -380,
                                                     "mc_p50_cash": -380, "mc_p95_cash": -380})

    def test_unbounded_flat_burn_is_distinct_from_an_out_of_range_number(self):
        request = self.fixture["request"]
        route = f'/v1/models/{request["modelId"]}/calculations'
        cash, burn, revenue = request["assumptions"]
        unbounded = self.client.post(route, json={**request, "assumptions": [cash, burn, {**revenue, "value": burn["value"]}]})
        self.assertEqual(unbounded.status_code, 200)
        self.assertIsNone(unbounded.json()["metrics"]["runway_months"])
        self.assertIn("runway_months is unbounded under flat net burn", unbounded.json()["warnings"])
        for assumptions, key in [
            ([{**cash, "value": 1e308}, {**burn, "value": 1e-308}], "runway_months"),
            ([cash, burn, {**revenue, "value": 1e308}], "mc_cash"),
        ]:
            with self.subTest(key=key):
                overflow = self.client.post(route, json={**request, "assumptions": assumptions})
                self.assertEqual(overflow.status_code, 400)
                self.assertEqual(overflow.json()["detail"],
                                 {"error": "calculation_input_invalid", "code": "calculation_out_of_range", "key": key})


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
