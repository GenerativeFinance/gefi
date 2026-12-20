"""GEFI-INT-09.01 (#1647): runtime contract, hardware discovery and the mock adapter. Synthetic fixtures only."""
import copy
import hashlib
import json
from pathlib import Path
import sys
import tempfile
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "intelligence"))
from local_runtime import hardware, runtime  # noqa: E402
from local_runtime.common import Refusal, canonical  # noqa: E402

FIXTURES = Path(__file__).resolve().parents[1] / "intelligence" / "local_runtime" / "fixtures" / "hardware"
REVISION = "a" * 40
WEIGHTS = "b" * 64
G = 1024 ** 3


def fixture(name):
    return json.loads((FIXTURES / f"{name}.json").read_text())


def spec(kind, backend, offline=True, version="0.0.0-synthetic"):
    return {"schema": runtime.SCHEMA, "kind": kind, "version": version, "backend": backend, "offline": offline}


APPLE, CUDA, CPU = fixture("apple-m-unified-64g"), fixture("linux-cuda-24g"), fixture("linux-cpu-16g")


class HardwareTests(unittest.TestCase):
    def test_fixtures_validate_and_digests_are_stable(self):
        for name in ("apple-m-unified-64g", "linux-cuda-24g", "linux-cpu-16g"):
            with self.subTest(name=name):
                snapshot = hardware.validate_snapshot(fixture(name))
                self.assertEqual(hardware.snapshot_digest(snapshot), hardware.snapshot_digest(fixture(name)))
        self.assertNotEqual(hardware.snapshot_digest(APPLE), hardware.snapshot_digest(CUDA))

    def test_malformed_or_contradictory_snapshots_are_refused_by_name(self):
        cases = {
            "hardware_snapshot_malformed:schema": lambda s: s.update(schema="other"),
            "hardware_snapshot_malformed:os": lambda s: s.update(os="windows"),
            "hardware_snapshot_malformed:memory.system_bytes": lambda s: s["memory"].update(system_bytes=0),
            "hardware_snapshot_malformed:apple_gpu_requires_unified_darwin_arm64": lambda s: s.update(os="linux"),
            "hardware_snapshot_malformed:accelerators_listed_without_discovery": lambda s: s.update(accelerator_discovery="not_attempted"),
            "hardware_snapshot_malformed:unknown_field:gpu_count": lambda s: s.update(gpu_count=1),
            "hardware_snapshot_malformed:missing:arch": lambda s: s.pop("arch"),
            "hardware_snapshot_malformed:memory.system_bytes_invalid": lambda s: s["memory"].update(system_bytes=1.5),
        }
        for reason, mutate in cases.items():
            raw = copy.deepcopy(APPLE)
            mutate(raw)
            with self.subTest(reason=reason), self.assertRaises(Refusal) as caught:
                hardware.snapshot_digest(raw)
            self.assertTrue(caught.exception.reason.startswith(reason), caught.exception.reason)
        unified_with_cuda = copy.deepcopy(CUDA)
        unified_with_cuda["memory"]["kind"] = "unified"
        with self.assertRaisesRegex(Refusal, "discrete_accelerator_on_unified_memory"):
            hardware.validate_snapshot(unified_with_cuda)

    def test_probe_is_offline_and_claims_no_unobserved_accelerator(self):
        with tempfile.NamedTemporaryFile("w", suffix="meminfo", delete=False) as meminfo:
            meminfo.write("MemFree:  1 kB\nMemTotal:       16384 kB\n")
        snapshot = hardware.probe_local(meminfo.name, system="Linux", machine="aarch64", cpu_count=4)
        self.assertEqual((snapshot["os"], snapshot["arch"], snapshot["memory"]),
                         ("linux", "arm64", {"kind": "discrete", "system_bytes": 16384 * 1024}))
        self.assertEqual((snapshot["accelerators"], snapshot["accelerator_discovery"]), ([], "not_attempted"))
        pages = {"SC_PHYS_PAGES": 4, "SC_PAGE_SIZE": 16384}
        mac = hardware.probe_local(system="Darwin", machine="arm64", cpu_count=8, sysconf=pages.__getitem__)
        self.assertEqual(mac["memory"], {"kind": "unified", "system_bytes": 65536})
        with self.assertRaisesRegex(Refusal, "os_unsupported:windows"):
            hardware.probe_local(system="Windows", machine="x86_64", cpu_count=1)
        # The real machine, as observed here: it must validate and never list an accelerator.
        local = hardware.probe_local()
        self.assertEqual(local["accelerators"], [])


class CompatibilityTests(unittest.TestCase):
    def test_supported_pairs_are_compatible(self):
        for name, args in {"mlx on apple": (spec("mlx", "metal"), APPLE, "mlx"),
                           "llama.cpp metal on apple": (spec("llama_cpp", "metal"), APPLE, "gguf"),
                           "llama.cpp cpu on linux": (spec("llama_cpp", "cpu"), CPU, "gguf"),
                           "llama.cpp cuda": (spec("llama_cpp", "cuda"), CUDA, "gguf"),
                           "linux gpu cuda": (spec("linux_gpu", "cuda"), CUDA, "safetensors")}.items():
            with self.subTest(name=name):
                self.assertEqual(runtime.check_compatibility(*args), {"status": "compatible", "reasons": []})

    def test_incompatible_runtimes_are_refused_with_every_reason(self):
        cases = [
            ((spec("mlx", "metal"), CUDA, "mlx"), ["os_unsupported:linux", "arch_unsupported:x86_64", "accelerator_missing:apple_gpu"]),
            ((spec("mlx", "metal"), APPLE, "gguf"), ["format_unsupported:gguf"]),
            ((spec("linux_gpu", "cuda"), CPU, "safetensors"), ["accelerator_missing:nvidia_cuda"]),
            ((spec("linux_gpu", "rocm"), CUDA, "safetensors"), ["accelerator_missing:amd_rocm"]),
            ((spec("llama_cpp", "vulkan"), CPU, "gguf"), ["backend_unsupported:vulkan"]),
            ((spec("llama_cpp", "cpu", offline=False), CPU, "gguf"), ["network_required"]),
            ((spec("dedicated", "any"), CUDA, "safetensors"), ["runtime_reserved_not_available"]),
        ]
        for args, reasons in cases:
            with self.subTest(reasons=reasons):
                self.assertEqual(runtime.check_compatibility(*args), {"status": "refused", "reasons": reasons})

    def test_a_probe_that_did_not_look_for_gpus_never_satisfies_a_gpu_runtime(self):
        probed = {**APPLE, "source": "probe", "accelerators": [], "accelerator_discovery": "not_attempted"}
        self.assertEqual(runtime.check_compatibility(spec("mlx", "metal"), probed, "mlx")["reasons"],
                         ["accelerator_missing:apple_gpu:not_discovered"])

    def test_unknown_or_malformed_specs_are_refused(self):
        for raw, reason in ((spec("vllm", "cuda"), "runtime_unknown"), ({**spec("mlx", "metal"), "offline": "yes"}, "runtime_spec_malformed:offline"),
                            ({**spec("mlx", "metal"), "endpoint": "http://x"}, "runtime_spec_malformed:unknown_field:endpoint")):
            with self.subTest(reason=reason), self.assertRaisesRegex(Refusal, reason):
                runtime.check_compatibility(raw, APPLE, "mlx")

    def test_capability_receipts_are_reproducible_and_tamper_evident(self):
        first = runtime.capability_receipt(spec("mlx", "metal"), APPLE, "mlx", REVISION)
        self.assertEqual(first, runtime.capability_receipt(spec("mlx", "metal"), copy.deepcopy(APPLE), "mlx", REVISION))
        self.assertEqual(runtime.verify_capability_receipt(first), [])
        refused = runtime.capability_receipt(spec("mlx", "metal"), CUDA, "mlx", REVISION)
        self.assertEqual(refused["status"], "refused")
        self.assertEqual(runtime.verify_capability_receipt(refused), [])
        forged = {**refused, "status": "compatible", "reasons": []}
        self.assertEqual(runtime.verify_capability_receipt(forged), ["receipt_digest_mismatch"])
        with self.assertRaisesRegex(Refusal, "source_revision_invalid"):
            runtime.capability_receipt(spec("mlx", "metal"), APPLE, "mlx", "main")


class MockAdapterTests(unittest.TestCase):
    def adapter(self, **options):
        return runtime.MockAdapter(spec("llama_cpp", "cpu"), CPU, **options)

    def test_generation_is_deterministic_simulated_and_offline(self):
        adapter = self.adapter()
        adapter.load({"weight_digest": WEIGHTS, "format": "gguf"})
        request = {"prompt": "two plus two", "max_tokens": 5, "seed": 7}
        first, second = adapter.generate(request), adapter.generate(dict(request))
        self.assertEqual(first, second)
        self.assertEqual((first["completion_tokens"], first["latency_us"], first["measurement"], first["energy_mj"]),
                         (5, 8000, "simulated", None))
        self.assertNotEqual(first["text"], adapter.generate({**request, "seed": 8})["text"])
        self.assertEqual((adapter.network_calls, adapter.files_opened), (0, 0))
        self.assertEqual(adapter.describe()["inference"], "none")

    def test_fixed_responses_and_energy_when_declared(self):
        prompt = "capital of the synthetic country"
        adapter = self.adapter(responses={hashlib.sha256(prompt.encode()).hexdigest(): "Fictionia City"}, energy_mj_per_token=3)
        adapter.load({"weight_digest": WEIGHTS, "format": "gguf"})
        result = adapter.generate({"prompt": prompt, "max_tokens": 10})
        self.assertEqual((result["text"], result["energy_mj"]), ("Fictionia City", 6))

    def test_refusals(self):
        adapter = self.adapter(max_context_tokens=8)
        with self.assertRaisesRegex(Refusal, "model_not_loaded"):
            adapter.generate({"prompt": "x", "max_tokens": 1})
        with self.assertRaisesRegex(Refusal, "runtime_incompatible:format_unsupported:mlx"):
            adapter.load({"weight_digest": WEIGHTS, "format": "mlx"})
        with self.assertRaisesRegex(Refusal, "model_weight_digest_invalid"):
            adapter.load({"weight_digest": "latest", "format": "gguf"})
        adapter.load({"weight_digest": WEIGHTS, "format": "gguf"})
        with self.assertRaisesRegex(Refusal, "context_exceeded"):
            adapter.generate({"prompt": "a b c d", "max_tokens": 5})
        with self.assertRaisesRegex(Refusal, "request_max_tokens_invalid"):
            adapter.generate({"prompt": "a", "max_tokens": 0})
        gpu = runtime.MockAdapter(spec("linux_gpu", "cuda"), CPU)
        with self.assertRaisesRegex(Refusal, "accelerator_missing:nvidia_cuda"):
            gpu.load({"weight_digest": WEIGHTS, "format": "safetensors"})

    def test_canonical_encoding_refuses_floats(self):
        with self.assertRaisesRegex(Refusal, "float_not_allowed"):
            canonical({"latency": 1.0})


if __name__ == "__main__":
    unittest.main()
