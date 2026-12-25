"""Local inference runtime abstraction (#1647): `gefi.intel-local.runtime.v1`.

A runtime spec names a runtime kind, its version and backend. `check_compatibility` decides, before anything is
loaded, whether that runtime can serve a model format on a hardware snapshot. Every refusal is named; nothing
falls back silently to another runtime or backend.

Runtime kinds (requirements are stated here, not discovered):

| kind | OS | arch | backends | weight formats | accelerator needed |
|---|---|---|---|---|---|
| `mlx` | darwin | arm64 | `metal` | `mlx` | `apple_gpu` (unified memory) |
| `llama_cpp` | darwin, linux | arm64, x86_64 | `cpu`, `metal`, `cuda`, `rocm` | `gguf` | per backend: none, `apple_gpu`, `nvidia_cuda`, `amd_rocm` |
| `linux_gpu` | linux | x86_64, arm64 | `cuda`, `rocm` | `safetensors` | `nvidia_cuda` or `amd_rocm` |
| `dedicated` | reserved for future dedicated inference infrastructure | | | | always refused: `runtime_reserved_not_available` |

Offline operation is part of the contract: a spec with `offline: false` is refused (`network_required`).

`InferenceAdapter` is the interface every real adapter will implement. Only `MockAdapter` exists: it performs no
inference, opens no file, network or process, and returns deterministic synthetic tokens whose latency is a stated
per-token constant, marked `measurement: "simulated"`. Real adapters need separately authorized model acquisition.
"""
import hashlib

from .common import HEX64, IDENT, REVISION, Refusal, digest, require_int, require_str
from .hardware import snapshot_digest, validate_snapshot

SCHEMA = "gefi.intel-local.runtime.v1"
CAPABILITY_SCHEMA = "gefi.intel-local.capability-receipt.v1"

RUNTIMES = {
    "mlx": {"os": ("darwin",), "arch": ("arm64",), "backends": {"metal": "apple_gpu"}, "formats": ("mlx",)},
    "llama_cpp": {"os": ("darwin", "linux"), "arch": ("arm64", "x86_64"),
                  "backends": {"cpu": None, "metal": "apple_gpu", "cuda": "nvidia_cuda", "rocm": "amd_rocm"}, "formats": ("gguf",)},
    "linux_gpu": {"os": ("linux",), "arch": ("x86_64", "arm64"), "backends": {"cuda": "nvidia_cuda", "rocm": "amd_rocm"},
                  "formats": ("safetensors",)},
    "dedicated": None,
}


def validate_spec(raw):
    if not isinstance(raw, dict) or raw.get("schema") != SCHEMA:
        raise Refusal("runtime_spec_malformed:schema")
    extra = sorted(set(raw) - {"schema", "kind", "version", "backend", "offline"})
    if extra:
        raise Refusal(f"runtime_spec_malformed:unknown_field:{extra[0]}")
    if not isinstance(raw.get("kind"), str) or raw["kind"] not in RUNTIMES:
        raise Refusal("runtime_unknown")
    require_str(raw.get("version"), "runtime_spec_malformed:version")
    require_str(raw.get("backend"), "runtime_spec_malformed:backend", IDENT)
    if type(raw.get("offline")) is not bool:
        raise Refusal("runtime_spec_malformed:offline")
    return {key: raw[key] for key in ("schema", "kind", "version", "backend", "offline")}


def check_compatibility(spec, hardware, model_format):
    """{"status": "compatible" | "refused", "reasons": [...]} for this runtime, hardware and weight format."""
    spec = validate_spec(spec)
    hardware = validate_snapshot(hardware)
    rules = RUNTIMES[spec["kind"]]
    if rules is None:
        return {"status": "refused", "reasons": ["runtime_reserved_not_available"]}
    reasons = []
    if not spec["offline"]:
        reasons.append("network_required")
    if hardware["os"] not in rules["os"]:
        reasons.append(f"os_unsupported:{hardware['os']}")
    if hardware["arch"] not in rules["arch"]:
        reasons.append(f"arch_unsupported:{hardware['arch']}")
    if spec["backend"] not in rules["backends"]:
        reasons.append(f"backend_unsupported:{spec['backend']}")
    else:
        needed = rules["backends"][spec["backend"]]
        if needed is not None and not any(a["kind"] == needed for a in hardware["accelerators"]):
            reasons.append(f"accelerator_missing:{needed}" + (":not_discovered" if hardware["accelerator_discovery"] == "not_attempted" else ""))
    if model_format not in rules["formats"]:
        reasons.append(f"format_unsupported:{model_format}")
    return {"status": "refused" if reasons else "compatible", "reasons": reasons}


def capability_receipt(spec, hardware, model_format, source_revision):
    """A reproducible record of one compatibility decision, bound to the hardware snapshot and source revision."""
    require_str(source_revision, "source_revision", REVISION)
    decision = check_compatibility(spec, hardware, model_format)
    body = {"schema": CAPABILITY_SCHEMA, "source_revision": source_revision, "runtime": validate_spec(spec),
            "hardware_digest": snapshot_digest(hardware), "model_format": model_format,
            "status": decision["status"], "reasons": decision["reasons"]}
    return {**body, "receipt_digest": digest(CAPABILITY_SCHEMA, body)}


def verify_capability_receipt(receipt):
    if not isinstance(receipt, dict) or receipt.get("schema") != CAPABILITY_SCHEMA:
        return ["receipt_malformed"]
    body = {k: v for k, v in receipt.items() if k != "receipt_digest"}
    try:
        return [] if digest(CAPABILITY_SCHEMA, body) == receipt.get("receipt_digest") else ["receipt_digest_mismatch"]
    except Refusal as refusal:
        return [refusal.reason]


class InferenceAdapter:
    """Interface for a local inference backend. Real implementations are not part of this change."""

    def describe(self):
        raise NotImplementedError

    def load(self, model):
        raise NotImplementedError

    def generate(self, request):
        raise NotImplementedError


class MockAdapter(InferenceAdapter):
    """Deterministic stand-in. `responses` maps prompt SHA-256 to a fixed reply; other prompts get synthetic tokens."""

    def __init__(self, spec, hardware, us_per_token=1000, max_context_tokens=4096, responses=None, energy_mj_per_token=None):
        self.spec = validate_spec(spec)
        self.hardware = validate_snapshot(hardware)
        self.us_per_token = require_int(us_per_token, "mock_us_per_token", 1)
        self.max_context_tokens = require_int(max_context_tokens, "mock_max_context_tokens", 1)
        self.energy_mj_per_token = None if energy_mj_per_token is None else require_int(energy_mj_per_token, "mock_energy", 0)
        self.responses = dict(responses or {})
        self.model = None
        self.network_calls = 0
        self.files_opened = 0

    def describe(self):
        return {"adapter": "mock", "runtime": self.spec, "measurement": "simulated", "inference": "none"}

    def load(self, model):
        if not isinstance(model, dict):
            raise Refusal("model_malformed")
        require_str(model.get("weight_digest"), "model_weight_digest", HEX64)
        decision = check_compatibility(self.spec, self.hardware, model.get("format"))
        if decision["status"] != "compatible":
            raise Refusal("runtime_incompatible:" + ",".join(decision["reasons"]))
        self.model = {"weight_digest": model["weight_digest"], "format": model["format"]}
        return {"loaded": self.model["weight_digest"]}

    def generate(self, request):
        if self.model is None:
            raise Refusal("model_not_loaded")
        prompt = require_str(request.get("prompt"), "request_prompt")
        max_tokens = require_int(request.get("max_tokens"), "request_max_tokens", 1)
        seed = require_int(request.get("seed", 0), "request_seed")
        prompt_tokens = len(prompt.split())
        if prompt_tokens + max_tokens > self.max_context_tokens:
            raise Refusal("context_exceeded")
        key = hashlib.sha256(prompt.encode()).hexdigest()
        if key in self.responses:
            words = self.responses[key].split()
        else:
            stream = hashlib.sha256(f"{self.model['weight_digest']}|{seed}|{prompt}".encode()).hexdigest()
            words = [f"tok{stream[i:i + 4]}" for i in range(0, 64, 4)]
        words = words[:max_tokens]
        tokens = len(words)
        return {"text": " ".join(words), "prompt_tokens": prompt_tokens, "completion_tokens": tokens,
                "latency_us": (prompt_tokens + tokens) * self.us_per_token, "measurement": "simulated",
                "energy_mj": None if self.energy_mj_per_token is None else tokens * self.energy_mj_per_token}
