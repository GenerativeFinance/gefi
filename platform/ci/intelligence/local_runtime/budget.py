"""Model memory and inference budget calculator (GEFI-INT-09.03, #1649).

Memory is counted in integer bytes as four separate parts:

- **Resident weights.** Every parameter stays in memory, including every MoE expert, so this uses `total_params`:
  ceil(total_params * bits_per_weight_milli / 8000). If the entry's weight files are larger, their byte count wins.
- **KV cache.** 2 (K and V) * layers * kv_heads * head_dim * kv_bytes_per_element * context_tokens * concurrency.
- **Runtime overhead.** A declared fixed amount plus declared scratch per concurrent sequence.
- **Operating system reserve.** For system and unified memory, a declared amount the model may not use.

Active parameters do not change memory. They drive per-token work: about 2 * active_params operations, and about
ceil(active_params * bits / 8000) weight bytes read per token. Both are reported as estimates, separately.

The profile numbers are assumptions declared by the caller (`source: "assumed"`), not measurements of a runtime.
Weights are never split across devices or offloaded to system memory: the chosen pool must hold everything.

`InferenceBudget` enforces a fixed allowance of calls, tokens, simulated time and, when declared, energy. A charge
that would exceed any limit is refused whole with `budget_exhausted:<dimension>`, and every later charge is refused.
"""
from .common import Refusal, ceil_div, digest, require_int
from . import hardware as hw
from . import registry

PROFILE_SCHEMA = "gefi.intel-local.budget-profile.v1"
ESTIMATE_SCHEMA = "gefi.intel-local.memory-estimate.v1"
BUDGET_SCHEMA = "gefi.intel-local.inference-budget.v1"
ACCELERATOR_POOLS = {f"accelerator:{kind}": kind for kind in ("nvidia_cuda", "amd_rocm", "dedicated")}
POOLS = ("unified", "system") + tuple(ACCELERATOR_POOLS)
DIMENSIONS = ("calls", "tokens", "simulated_us", "energy_mj")


def validate_profile(raw):
    if not isinstance(raw, dict) or raw.get("schema") != PROFILE_SCHEMA:
        raise Refusal("budget_profile_malformed:schema")
    allowed = {"schema", "source", "pool", "context_tokens", "concurrency", "kv_bytes_per_element",
               "runtime_fixed_bytes", "per_sequence_scratch_bytes", "os_reserve_bytes"}
    extra = sorted(set(raw) - allowed)
    if extra:
        raise Refusal(f"budget_profile_malformed:unknown_field:{extra[0]}")
    if raw.get("source") != "assumed":
        raise Refusal("budget_profile_malformed:source")
    if raw.get("pool") not in POOLS:
        raise Refusal("budget_profile_malformed:pool")
    out = {"schema": PROFILE_SCHEMA, "source": "assumed", "pool": raw["pool"]}
    for name, minimum in (("context_tokens", 1), ("concurrency", 1), ("kv_bytes_per_element", 1),
                          ("runtime_fixed_bytes", 0), ("per_sequence_scratch_bytes", 0), ("os_reserve_bytes", 0)):
        out[name] = require_int(raw.get(name), f"budget_profile_malformed:{name}", minimum)
    return out


def _available(snapshot, profile):
    pool, memory = profile["pool"], snapshot["memory"]
    if memory["kind"] == "unified":
        if pool != "unified":
            raise Refusal(f"memory_pool_mismatch:{pool}:unified")
        return memory["system_bytes"] - profile["os_reserve_bytes"]
    if pool == "unified":
        raise Refusal("memory_pool_mismatch:unified:discrete")
    if pool == "system":
        return memory["system_bytes"] - profile["os_reserve_bytes"]
    kind = ACCELERATOR_POOLS[pool]
    sizes = [a["memory_bytes"] for a in snapshot["accelerators"] if a["kind"] == kind]
    if not sizes:
        suffix = ":not_discovered" if snapshot["accelerator_discovery"] == "not_attempted" else ""
        raise Refusal(f"accelerator_missing:{kind}{suffix}")
    return max(sizes)  # one device; no split across devices is modelled


def estimate(entry_raw, snapshot_raw, profile_raw):
    """Return the memory estimate for one model, machine and profile, with its digest."""
    entry = registry.validate_entry(entry_raw)
    snapshot = hw.validate_snapshot(snapshot_raw)
    profile = validate_profile(profile_raw)
    arch, bits = entry["architecture"], entry["quantization"]["bits_per_weight_milli"]
    if profile["context_tokens"] > arch["max_context_tokens"]:
        raise Refusal("context_exceeds_model_max")
    computed = ceil_div(arch["total_params"] * bits, 8000)
    declared = sum(w["bytes"] for w in entry["weights"])
    weights = max(computed, declared)
    kv_per_token = 2 * arch["layers"] * arch["kv_heads"] * arch["head_dim"] * profile["kv_bytes_per_element"]
    kv = kv_per_token * profile["context_tokens"] * profile["concurrency"]
    overhead = profile["runtime_fixed_bytes"] + profile["per_sequence_scratch_bytes"] * profile["concurrency"]
    required = weights + kv + overhead
    available = _available(snapshot, profile)
    after_fixed = available - weights - profile["runtime_fixed_bytes"]
    per_sequence = kv_per_token * profile["context_tokens"] + profile["per_sequence_scratch_bytes"]
    max_concurrency = max(0, after_fixed // per_sequence)
    context_room = after_fixed - profile["per_sequence_scratch_bytes"] * profile["concurrency"]
    max_context = min(arch["max_context_tokens"], max(0, context_room // (kv_per_token * profile["concurrency"])))
    body = {
        "schema": ESTIMATE_SCHEMA,
        "status": "fits" if required <= available else "insufficient_memory",
        "model": {"model_id": entry["model_id"], "revision": entry["revision"], "entry_digest": registry.entry_digest(entry)},
        "hardware_digest": hw.snapshot_digest(snapshot),
        "profile": profile,
        "parameters": {"total": arch["total_params"], "active_per_token": arch["active_params"],
                       "mixture_of_experts": arch["experts"] is not None},
        "memory_bytes": {"resident_weights": weights, "resident_weights_from_params": computed,
                         "resident_weights_from_files": declared, "kv_cache": kv, "kv_cache_per_token": kv_per_token,
                         "runtime_overhead": overhead, "required": required, "available": available,
                         "headroom": available - required},
        "limits": {"max_concurrency_at_context": max_concurrency, "max_context_at_concurrency": max_context},
        "per_token_estimate": {"operations": 2 * arch["active_params"],
                               "weight_bytes_read": ceil_div(arch["active_params"] * bits, 8000)},
    }
    return {**body, "estimate_digest": digest(ESTIMATE_SCHEMA, body)}


class InferenceBudget:
    """A fixed, all-or-nothing allowance. Limits are integers; `energy_mj` is optional."""

    def __init__(self, limits):
        if not isinstance(limits, dict) or not limits or set(limits) - set(DIMENSIONS):
            raise Refusal("budget_malformed:dimensions")
        for name in ("calls", "tokens", "simulated_us"):
            if name not in limits:
                raise Refusal(f"budget_malformed:missing:{name}")
        self.limits = {name: require_int(value, f"budget_malformed:{name}", 0) for name, value in sorted(limits.items())}
        self.spent = {name: 0 for name in self.limits}
        self.exhausted = None

    def charge(self, *, tokens, simulated_us, energy_mj=None):
        if self.exhausted is not None:
            raise Refusal(f"budget_exhausted:{self.exhausted}")
        cost = {"calls": 1, "tokens": require_int(tokens, "charge_tokens", 0),
                "simulated_us": require_int(simulated_us, "charge_simulated_us", 0)}
        if "energy_mj" in self.limits:
            if energy_mj is None:
                raise Refusal("budget_unenforceable:energy_mj_unmeasured")
            cost["energy_mj"] = require_int(energy_mj, "charge_energy_mj", 0)
        for name in self.limits:
            if self.spent[name] + cost[name] > self.limits[name]:
                self.exhausted = name
                raise Refusal(f"budget_exhausted:{name}")
        for name in self.limits:
            self.spent[name] += cost[name]

    def remaining(self):
        return {name: self.limits[name] - self.spent[name] for name in self.limits}

    def record(self):
        return {"schema": BUDGET_SCHEMA, "limits": dict(self.limits), "spent": dict(self.spent), "exhausted": self.exhausted}
