"""GEFI-INT-09.03 (#1649): memory and inference budget. Synthetic models and machines; expected bytes derived by hand."""
import copy
import json
from pathlib import Path
import sys
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "intelligence"))
from local_runtime import budget  # noqa: E402
from local_runtime.common import Refusal  # noqa: E402

FIXTURES = Path(__file__).resolve().parents[1] / "intelligence" / "local_runtime" / "fixtures"
GiB, MiB = 2**30, 2**20


def load(name):
    return json.loads((FIXTURES / name).read_text())


DENSE, MOE = load("models/synthetic-dense-8b-q4.json"), load("models/synthetic-moe-47b-a13b.json")
APPLE, CUDA, CPU = load("hardware/apple-m-unified-64g.json"), load("hardware/linux-cuda-24g.json"), load("hardware/linux-cpu-16g.json")


def profile(**overrides):
    raw = {"schema": budget.PROFILE_SCHEMA, "source": "assumed", "pool": "unified", "context_tokens": 8192,
           "concurrency": 1, "kv_bytes_per_element": 2, "runtime_fixed_bytes": 512 * MiB,
           "per_sequence_scratch_bytes": 64 * MiB, "os_reserve_bytes": 8 * GiB}
    raw.update(overrides)
    return raw


CUDA_32K = profile(pool="accelerator:nvidia_cuda", context_tokens=32768, os_reserve_bytes=0)


class MemoryEstimateTests(unittest.TestCase):
    def test_dense_model_on_unified_memory_counts_each_part(self):
        result = budget.estimate(DENSE, APPLE, profile())
        memory = result["memory_bytes"]
        # 8e9 params * 4.5 bits / 8 = 4.5e9 bytes; KV per token = 2 * 32 layers * 8 heads * 128 dims * 2 bytes.
        self.assertEqual(memory["resident_weights"], 4_500_000_000)
        self.assertEqual(memory["kv_cache_per_token"], 131_072)
        self.assertEqual(memory["kv_cache"], 131_072 * 8192)
        self.assertEqual(memory["runtime_overhead"], 512 * MiB + 64 * MiB)
        self.assertEqual(memory["available"], 64 * GiB - 8 * GiB)
        self.assertEqual(memory["required"], 4_500_000_000 + GiB + 576 * MiB)
        self.assertEqual(memory["headroom"], memory["available"] - memory["required"])
        self.assertEqual(result["status"], "fits")
        # (56 GiB - 4.5e9 - 512 MiB) // (1 GiB KV + 64 MiB scratch) = 48 sequences of 8192 tokens.
        self.assertEqual(result["limits"], {"max_concurrency_at_context": 48, "max_context_at_concurrency": 32768})
        self.assertEqual(result["parameters"], {"total": 8_000_000_000, "active_per_token": 8_000_000_000, "mixture_of_experts": False})

    def test_moe_memory_follows_total_parameters_and_compute_follows_active(self):
        result = budget.estimate(MOE, CUDA, CUDA_32K)
        memory = result["memory_bytes"]
        self.assertEqual(memory["resident_weights"], 23_500_000_000)  # all 47e9 params at 4 bits stay resident
        self.assertEqual(memory["resident_weights_from_params"], 23_500_000_000)
        # With understated weight files, the parameter count still keeps every expert resident.
        understated = copy.deepcopy(MOE)
        understated["weights"] = understated["weights"][:1]
        self.assertEqual(budget.estimate(understated, CUDA, CUDA_32K)["memory_bytes"]["resident_weights"], 23_500_000_000)
        self.assertEqual(result["per_token_estimate"], {"operations": 26_000_000_000, "weight_bytes_read": 6_500_000_000})
        self.assertEqual(result["parameters"]["mixture_of_experts"], True)
        self.assertEqual(memory["available"], 24 * GiB)
        self.assertEqual(result["status"], "insufficient_memory")
        self.assertEqual(memory["headroom"], 24 * GiB - (23_500_000_000 + 4 * GiB + 576 * MiB))
        # Only (24 GiB - 23.5e9 - 512 MiB - 64 MiB) // 128 KiB tokens of KV fit for one sequence.
        self.assertEqual(result["limits"], {"max_concurrency_at_context": 0, "max_context_at_concurrency": 12709})
        # Counting only active parameters would wrongly say it fits: a dense 13e9 model of the same shape does.
        as_if_active = copy.deepcopy(MOE)
        as_if_active["architecture"].update(total_params=13_000_000_000, experts=None)
        as_if_active["weights"] = [{"path": "w.safetensors", "sha256": "b" * 64, "bytes": 6_500_000_000}]
        self.assertEqual(budget.estimate(as_if_active, CUDA, CUDA_32K)["status"], "fits")

    def test_the_same_moe_model_fits_unified_memory(self):
        result = budget.estimate(MOE, APPLE, profile(context_tokens=32768))
        self.assertEqual((result["status"], result["memory_bytes"]["resident_weights"]), ("fits", 23_500_000_000))

    def test_kv_cache_scales_with_context_concurrency_and_element_size(self):
        base = budget.estimate(DENSE, APPLE, profile())["memory_bytes"]["kv_cache"]
        for change, factor in (({"context_tokens": 16384}, 2), ({"concurrency": 4}, 4), ({"kv_bytes_per_element": 1}, 0.5)):
            with self.subTest(change=change):
                self.assertEqual(budget.estimate(DENSE, APPLE, profile(**change))["memory_bytes"]["kv_cache"], int(base * factor))
        overhead = budget.estimate(DENSE, APPLE, profile(concurrency=4))["memory_bytes"]["runtime_overhead"]
        self.assertEqual(overhead, 512 * MiB + 4 * 64 * MiB)

    def test_larger_weight_files_override_the_parameter_estimate(self):
        heavier = copy.deepcopy(DENSE)
        heavier["weights"][0]["bytes"] = 5_000_000_000
        memory = budget.estimate(heavier, APPLE, profile())["memory_bytes"]
        self.assertEqual((memory["resident_weights_from_params"], memory["resident_weights_from_files"], memory["resident_weights"]),
                         (4_500_000_000, 5_000_000_000, 5_000_000_000))

    def test_insufficient_memory_on_a_small_cpu_machine(self):
        result = budget.estimate(MOE, CPU, profile(pool="system", os_reserve_bytes=2 * GiB))
        self.assertEqual(result["status"], "insufficient_memory")
        self.assertEqual(result["limits"], {"max_concurrency_at_context": 0, "max_context_at_concurrency": 0})
        self.assertLess(result["memory_bytes"]["headroom"], 0)

    def test_estimate_digest_is_reproducible_and_bound_to_inputs(self):
        first, again = budget.estimate(DENSE, APPLE, profile()), budget.estimate(copy.deepcopy(DENSE), copy.deepcopy(APPLE), profile())
        self.assertEqual(first["estimate_digest"], again["estimate_digest"])
        self.assertNotEqual(first["estimate_digest"], budget.estimate(DENSE, APPLE, profile(concurrency=2))["estimate_digest"])
        self.assertEqual(first["model"]["revision"], DENSE["revision"])


class RefusalTests(unittest.TestCase):
    def test_pool_must_exist_on_the_machine(self):
        probed = {"schema": "gefi.intel-local.hardware.v1", "source": "probe", "os": "linux", "arch": "x86_64",
                  "memory": {"kind": "discrete", "system_bytes": 64 * GiB}, "accelerators": [],
                  "accelerator_discovery": "not_attempted", "cpu_logical_cores": 8}
        cases = [(DENSE, CUDA, profile(), "memory_pool_mismatch:unified:discrete"),
                 (DENSE, APPLE, profile(pool="system"), "memory_pool_mismatch:system:unified"),
                 (DENSE, CPU, profile(pool="accelerator:nvidia_cuda"), "accelerator_missing:nvidia_cuda"),
                 (DENSE, probed, profile(pool="accelerator:nvidia_cuda"), "accelerator_missing:nvidia_cuda:not_discovered"),
                 (DENSE, CUDA, profile(pool="accelerator:dedicated"), "accelerator_missing:dedicated")]
        for entry, machine, chosen, reason in cases:
            with self.subTest(reason=reason), self.assertRaises(Refusal) as caught:
                budget.estimate(entry, machine, chosen)
            self.assertEqual(caught.exception.reason, reason)

    def test_profiles_are_declared_assumptions_with_integer_values(self):
        cases = {"budget_profile_malformed:source": profile(source="measured"),
                 "budget_profile_malformed:context_tokens_invalid": profile(context_tokens=0),
                 "budget_profile_malformed:kv_bytes_per_element_invalid": profile(kv_bytes_per_element=1.5),
                 "budget_profile_malformed:unknown_field:offload": dict(profile(), offload=True),
                 "budget_profile_malformed:pool": profile(pool="gpu"),
                 "context_exceeds_model_max": profile(context_tokens=32769)}
        for reason, raw in cases.items():
            with self.subTest(reason=reason), self.assertRaises(Refusal) as caught:
                budget.estimate(DENSE, APPLE, raw)
            self.assertEqual(caught.exception.reason, reason)


class InferenceBudgetTests(unittest.TestCase):
    def test_a_charge_beyond_any_limit_is_refused_whole_and_the_budget_stays_exhausted(self):
        allowance = budget.InferenceBudget({"calls": 10, "tokens": 100, "simulated_us": 1_000_000})
        allowance.charge(tokens=60, simulated_us=60_000)
        with self.assertRaisesRegex(Refusal, "budget_exhausted:tokens"):
            allowance.charge(tokens=41, simulated_us=1)
        self.assertEqual(allowance.spent, {"calls": 1, "simulated_us": 60_000, "tokens": 60})
        with self.assertRaisesRegex(Refusal, "budget_exhausted:tokens"):
            allowance.charge(tokens=1, simulated_us=1)
        self.assertEqual(allowance.record()["exhausted"], "tokens")

    def test_calls_and_time_are_limits_too(self):
        calls = budget.InferenceBudget({"calls": 1, "tokens": 100, "simulated_us": 100})
        calls.charge(tokens=1, simulated_us=1)
        with self.assertRaisesRegex(Refusal, "budget_exhausted:calls"):
            calls.charge(tokens=1, simulated_us=1)
        time = budget.InferenceBudget({"calls": 5, "tokens": 100, "simulated_us": 100})
        with self.assertRaisesRegex(Refusal, "budget_exhausted:simulated_us"):
            time.charge(tokens=1, simulated_us=101)
        self.assertEqual(time.remaining(), {"calls": 5, "simulated_us": 100, "tokens": 100})

    def test_an_energy_limit_cannot_be_enforced_without_an_energy_value(self):
        allowance = budget.InferenceBudget({"calls": 5, "tokens": 100, "simulated_us": 100, "energy_mj": 50})
        with self.assertRaisesRegex(Refusal, "budget_unenforceable:energy_mj_unmeasured"):
            allowance.charge(tokens=1, simulated_us=1)
        allowance.charge(tokens=1, simulated_us=1, energy_mj=50)
        with self.assertRaisesRegex(Refusal, "budget_exhausted:energy_mj"):
            allowance.charge(tokens=1, simulated_us=1, energy_mj=1)

    def test_malformed_limits_are_refused(self):
        for limits, reason in (({"calls": 1, "tokens": 1}, "budget_malformed:missing:simulated_us"),
                               ({"calls": 1, "tokens": 1, "simulated_us": 1, "dollars": 1}, "budget_malformed:dimensions"),
                               ({"calls": 1, "tokens": -1, "simulated_us": 1}, "budget_malformed:tokens_invalid")):
            with self.subTest(reason=reason), self.assertRaises(Refusal) as caught:
                budget.InferenceBudget(limits)
            self.assertEqual(caught.exception.reason, reason)


if __name__ == "__main__":
    unittest.main()
