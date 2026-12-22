import json
from pathlib import Path
import unittest

from intelligence.local_runtime import budget, hardware, host_limits, preflight, registry
from intelligence.local_runtime.common import Refusal

FIXTURES = Path(__file__).resolve().parents[1] / "intelligence/local_runtime/fixtures"
SOURCE = "a" * 40
GIB = 1024**3


def fixture(path):
    return json.loads((FIXTURES / path).read_text())


def kernel(max_memory=16 * GIB, current=2 * GIB):
    return {
        "/proc/self/cgroup": "0::/jobs/session\n",
        "/proc/self/mountinfo": "1 2 0:34 / /sys/fs/cgroup rw - cgroup2 cgroup rw\n",
        "/proc/meminfo": "MemAvailable: 50000000 kB\n",
        "/sys/fs/cgroup/jobs/session/memory.max": "max",
        "/sys/fs/cgroup/jobs/session/cpu.max": "max 100000",
        "/sys/fs/cgroup/jobs/memory.max": str(max_memory),
        "/sys/fs/cgroup/jobs/memory.current": str(current),
        "/sys/fs/cgroup/jobs/cpu.max": "250000 100000",
        "/sys/fs/cgroup/memory.max": str(32 * GIB),
        "/sys/fs/cgroup/memory.current": str(8 * GIB),
        "/sys/fs/cgroup/cpu.max": "400000 100000",
    }


def config(engine="llama_cpp", backend="cpu", device=None):
    return {"schema": preflight.CONFIG_SCHEMA, "engine": engine, "version": "1.0.0",
            "runtime_artifact_sha256": "b" * 64, "backend": backend, "device": device, "offline": True}


def setup(model):
    registration = registry.Registry()
    registration.register(model)
    return registration


def profile(pool="system"):
    return {"schema": budget.PROFILE_SCHEMA, "source": "assumed", "pool": pool, "context_tokens": 4096,
            "concurrency": 2, "kv_bytes_per_element": 2, "runtime_fixed_bytes": 64 * 1024**2,
            "per_sequence_scratch_bytes": 64 * 1024**2, "os_reserve_bytes": 512 * 1024**2}


def review(machine, *, model=None, cfg=None, mem=None, policy=None, limits=None, weights=True, room=None):
    if model is None:
        model = fixture("models/synthetic-dense-8b-q4.json")
    if limits is None and machine["os"] == "linux":
        limits = host_limits.observe(machine, read=kernel().__getitem__, affinity=lambda: range(5))
    return preflight.assess(
        model_registry=setup(model), model_id=model["model_id"], revision=model["revision"],
        revocations=policy if policy is not None else {"schema": registry.REVOCATIONS_SCHEMA, "epoch": 4, "revoked": []},
        observed_weights=model["weights"] if weights else None, config=cfg or config(), snapshot=machine,
        limits=limits, profile=mem or profile(), source_revision=SOURCE, device_headroom_bytes=room,
    )


class HostLimitsTests(unittest.TestCase):
    def setUp(self):
        self.machine = fixture("hardware/linux-cpu-16g.json")

    def test_parent_memory_process_affinity_and_fractional_quota(self):
        observed = host_limits.observe(self.machine, read=kernel().__getitem__, affinity=lambda: range(5))
        self.assertEqual((observed["memory_ceiling_bytes"], observed["memory_headroom_bytes"]), (16 * GIB, 14 * GIB))
        self.assertEqual(observed["effective_cpu_millicores"], 2500)
        self.assertEqual(host_limits.verify(self.machine, observed), observed)

    def test_remapped_mount_and_more_restrictive_root_usage(self):
        files = kernel()
        files["/proc/self/mountinfo"] = "1 2 0:34 /jobs /custom\\040mount rw - cgroup2 cgroup rw\n"
        files["/custom mount/session/memory.max"] = "max"
        files["/custom mount/session/cpu.max"] = "200000 100000"
        files["/custom mount/memory.max"] = str(8 * GIB)
        files["/custom mount/memory.current"] = str(7 * GIB)
        files["/custom mount/cpu.max"] = "max 100000"
        observed = host_limits.observe(self.machine, read=files.__getitem__, affinity=lambda: range(1))
        self.assertEqual((observed["memory_headroom_bytes"], observed["effective_cpu_millicores"]), (GIB, 1000))

    def test_fail_closed_on_missing_or_malformed_kernel_records(self):
        for record, value in (
            ("/proc/self/cgroup", "3:memory:/jobs/session"), ("/proc/self/cgroup", "0::/jobs/../other"),
            ("/proc/meminfo", "MemAvailable: 1024 MiB"), ("/sys/fs/cgroup/jobs/cpu.max", "25000 0"),
        ):
            files = kernel()
            files[record] = value
            with self.subTest(path=record):
                observation = host_limits.observe(self.machine, read=files.__getitem__, affinity=lambda: [0])
                self.assertEqual(observation["status"], "unavailable")
                self.assertIsNone(observation["memory_headroom_bytes"])

    def test_memory_headroom_zero_under_pressure_and_digest_mismatch(self):
        observation = host_limits.observe(self.machine, read=kernel(current=18 * GIB).__getitem__,
                                          affinity=lambda: range(5))
        self.assertEqual(observation["memory_headroom_bytes"], 0)
        with self.assertRaisesRegex(Refusal, "host_limits_digest_mismatch"):
            host_limits.verify(self.machine, {**observation, "memory_headroom_bytes": GIB})
        foreign = {**self.machine, "label": "other-fixture"}
        with self.assertRaisesRegex(Refusal, "host_limits_hardware_mismatch"):
            host_limits.verify(foreign, observation)


class PreflightTests(unittest.TestCase):
    def setUp(self):
        self.cpu = fixture("hardware/linux-cpu-16g.json")
        self.gpu = fixture("hardware/linux-cuda-24g.json")
        self.apple = fixture("hardware/apple-m-unified-64g.json")
        self.model = fixture("models/synthetic-dense-8b-q4.json")

    def test_named_cpu_engines_pin_distinct_implementations(self):
        llama, ollama = [review(self.cpu, cfg=config(engine)) for engine in ("llama_cpp", "ollama")]
        for result in (llama, ollama):
            self.assertEqual((result["status"], result["authorization"], result["inference"]),
                             ("planning_candidate", "not_granted", "not_run"))
            self.assertEqual(result["quantization"], self.model["quantization"])
        self.assertEqual(llama["memory_estimate"], ollama["memory_estimate"])
        self.assertNotEqual(llama["receipt_digest"], ollama["receipt_digest"])

    def test_rights_revocations_and_missing_weights_refuse(self):
        unresolved = fixture("models/synthetic-unresolved.json")
        self.assertIn("license_unresolved", review(self.cpu, model=unresolved)["reasons"])
        self.assertIn("weights_unverified", review(self.cpu, weights=False)["reasons"])
        revoked = {"schema": registry.REVOCATIONS_SCHEMA, "epoch": 5,
                   "revoked": [{"model_id": self.model["model_id"], "reason": "withdrawn"}]}
        self.assertIn("model_revoked:withdrawn", review(self.cpu, policy=revoked)["reasons"])

    def test_pressure_and_pool_do_not_fall_back(self):
        limit = host_limits.observe(self.cpu, read=kernel(current=14 * GIB).__getitem__, affinity=lambda: [0])
        result = review(self.cpu, limits=limit)
        self.assertEqual(result["memory_estimate"]["status"], "fits")
        self.assertIn("insufficient_memory_headroom", result["reasons"])
        self.assertIn("backend_memory_pool_mismatch", review(self.cpu, mem=profile("unified"))["reasons"])

    def test_mlx_and_vllm_profiles_keep_compatibility_separate_from_availability(self):
        mlx = {**self.model, "format": "mlx"}
        result = review(self.apple, model=mlx, cfg=config("mlx", "metal"), mem=profile("unified"))
        self.assertEqual(result["reasons"], ["host_memory_headroom_unavailable"])
        accelerator = self.gpu["accelerators"][0]["name"]
        cfg = config("vllm", "cuda", accelerator)
        safetensors = {**self.model, "format": "safetensors"}
        planned = review(self.gpu, model=safetensors, cfg=cfg, mem=profile("accelerator:nvidia_cuda"), room=16 * GIB)
        self.assertEqual((planned["status"], planned["memory_headroom_source"]),
                         ("planning_candidate", "caller_declared"))
        refused = review(self.gpu, model=safetensors, cfg=cfg, mem=profile("accelerator:nvidia_cuda"))
        self.assertIn("device_headroom_unavailable", refused["reasons"])
        wrong = review(self.gpu, cfg=cfg, mem=profile("accelerator:nvidia_cuda"))
        self.assertIn("format_unsupported:gguf", wrong["reasons"])

    def test_accelerator_budget_cannot_use_bytes_from_a_larger_device(self):
        first = self.gpu["accelerators"][0]
        machine = {**self.gpu, "accelerators": [first, {**first, "name": "small", "memory_bytes": GIB}]}
        settings = config("llama_cpp", "cuda", "small")
        result = review(machine, cfg=settings, mem=profile("accelerator:nvidia_cuda"), room=GIB)
        self.assertEqual(result["memory_estimate"]["memory_bytes"]["available"], GIB)
        self.assertIn("insufficient_planned_memory", result["reasons"])
        with self.assertRaisesRegex(Refusal, "device_headroom_exceeds_capacity"):
            review(machine, cfg=settings, mem=profile("accelerator:nvidia_cuda"), room=2 * GIB)

    def test_mutable_or_network_enabled_runtime_profiles_fail(self):
        with self.assertRaisesRegex(Refusal, "runtime_version_invalid"):
            review(self.cpu, cfg={**config(), "version": "latest"})
        with self.assertRaisesRegex(Refusal, "engine_backend_unsupported"):
            review(self.cpu, cfg=config("mlx", "cpu"))
        self.assertIn("network_required", review(self.cpu, cfg={**config(), "offline": False})["reasons"])
