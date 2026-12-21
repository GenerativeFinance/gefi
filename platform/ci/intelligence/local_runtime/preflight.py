"""Plan one explicitly named local runtime without loading weights or contacting a service."""

import re

from . import budget, hardware, host_limits, registry, runtime
from .common import HEX64, REVISION, Refusal, digest, require_int, require_str

CONFIG_SCHEMA = "gefi.intel-local.backend-profile.v1"
RECEIPT_SCHEMA = "gefi.intel-local.preflight.v1"
VERSION = re.compile(r"(?:[a-f0-9]{40}|v?[0-9]+\.[0-9]+(?:\.[0-9]+)?(?:[-+][a-zA-Z0-9.-]+)?)")
_ENGINES = {
    "mlx": ("mlx", ("metal",)),
    "llama_cpp": ("llama_cpp", ("cpu", "metal", "cuda", "rocm")),
    "ollama": ("llama_cpp", ("cpu", "metal", "cuda", "rocm")),
    "vllm": ("linux_gpu", ("cuda", "rocm")),
}


def _config(raw):
    keys = {"schema", "engine", "version", "runtime_artifact_sha256", "backend", "offline", "device"}
    if not isinstance(raw, dict) or set(raw) != keys or raw["schema"] != CONFIG_SCHEMA:
        raise Refusal("backend_profile_malformed")
    if not isinstance(raw["engine"], str) or raw["engine"] not in _ENGINES:
        raise Refusal("backend_engine_unknown")
    kind, backends = _ENGINES[raw["engine"]]
    if raw["backend"] not in backends:
        raise Refusal("engine_backend_unsupported")
    if type(raw["offline"]) is not bool:
        raise Refusal("backend_offline_flag_invalid")
    if raw["backend"] in ("cuda", "rocm"):
        require_str(raw["device"], "backend_device")
    elif raw["device"] is not None:
        raise Refusal("backend_device_not_applicable")
    require_str(raw["runtime_artifact_sha256"], "runtime_artifact_sha256", HEX64)
    return dict(raw), {
        "schema": runtime.SCHEMA, "kind": kind,
        "version": require_str(raw["version"], "runtime_version", VERSION),
        "backend": raw["backend"], "offline": raw["offline"],
    }


def assess(*, model_registry, model_id, revision, revocations, observed_weights, config,
           snapshot, limits, profile, source_revision, device_headroom_bytes=None):
    """Return a planning receipt. The receipt cannot grant runtime or acquisition authority."""
    require_str(source_revision, "source_revision", REVISION)
    cfg, spec = _config(config)
    machine = hardware.validate_snapshot(snapshot)
    plan = budget.validate_profile(profile)
    entry = model_registry.get(model_id, revision)
    review = model_registry.prereview(model_id, revision, revocations=revocations,
                                      observed_weights=observed_weights)
    capability = runtime.capability_receipt(spec, machine, entry["format"], source_revision)
    reasons = list(review["reasons"]) + capability["reasons"]
    accelerator = runtime.RUNTIMES[spec["kind"]]["backends"][spec["backend"]]
    discrete = spec["backend"] in ("cuda", "rocm")
    required_pool = f"accelerator:{accelerator}" if discrete else (
        "unified" if machine["memory"]["kind"] == "unified" else "system")
    if plan["pool"] != required_pool:
        reasons.append("backend_memory_pool_mismatch")

    observed = host_limits.verify(machine, limits) if limits is not None else None
    selected = machine
    room = None
    if discrete:
        devices = [item for item in machine["accelerators"]
                   if item["kind"] == accelerator and item["name"] == cfg["device"]]
        if len(devices) != 1:
            reasons.append("backend_device_unavailable_or_ambiguous")
            selected = None
        else:
            selected = {**machine, "accelerators": devices}
            if device_headroom_bytes is None:
                reasons.append("device_headroom_unavailable")
            else:
                room = require_int(device_headroom_bytes, "device_headroom_bytes")
                if room > devices[0]["memory_bytes"]:
                    raise Refusal("device_headroom_exceeds_capacity")
    elif device_headroom_bytes is not None:
        raise Refusal("device_headroom_not_applicable")
    elif not observed or observed["status"] != "observed":
        reasons.append("host_memory_headroom_unavailable")
    else:
        room = max(0, observed["memory_headroom_bytes"] - plan["os_reserve_bytes"])
        if not observed["effective_cpu_millicores"]:
            reasons.append("host_cpu_capacity_exhausted")

    estimate = None
    if selected is not None and plan["pool"] == required_pool and capability["status"] == "compatible":
        try:
            estimate = budget.estimate(entry, selected, plan)
        except Refusal as refusal:
            reasons.append(refusal.reason)
        if estimate:
            memory = estimate["memory_bytes"]
            if memory["required"] > memory["available"]:
                reasons.append("insufficient_planned_memory")
            if room is not None and memory["required"] > room:
                reasons.append("insufficient_memory_headroom")
    body = {
        "schema": RECEIPT_SCHEMA, "source_revision": source_revision,
        "status": "blocked" if reasons else "planning_candidate", "reasons": reasons,
        "authorization": "not_granted", "inference": "not_run", "engine_profile": cfg,
        "model_entry_digest": registry.entry_digest(entry), "model_weight_digest": registry.weight_digest(entry),
        "quantization": entry["quantization"], "revocation_epoch": review["revocation_epoch"],
        "revocation_state_digest": digest(registry.REVOCATIONS_SCHEMA, revocations) if revocations is not None else None,
        "capability_receipt_digest": capability["receipt_digest"],
        "host_limits_digest": observed["observation_digest"] if observed else None,
        "memory_estimate": estimate, "memory_headroom_budget_bytes": room,
        "memory_headroom_source": None if room is None else ("caller_declared" if discrete else "host_observation"),
    }
    return {**body, "receipt_digest": digest(RECEIPT_SCHEMA, body)}
