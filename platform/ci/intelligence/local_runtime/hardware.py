"""Hardware capability discovery (#1647): `gefi.intel-local.hardware.v1`.

A snapshot states what a machine offers to a local runtime: OS and architecture, whether memory is unified (Apple
Silicon) or split between system RAM and accelerator memory (Linux GPU), the accelerators present and their memory,
and the logical CPU count. Two sources exist:

- `validate_snapshot(raw)` normalizes a declared or fixture snapshot and refuses a malformed one by name.
- `probe_local()` reads the local machine with the standard library only: no network, no subprocess, no vendor tool.
  It can read total system memory on Linux (`/proc/meminfo`) and macOS (`sysconf`), but it cannot see GPUs or their
  memory without running a vendor tool, so it records `accelerator_discovery: "not_attempted"` and lists none. A
  runtime that needs an accelerator then refuses with `accelerator_missing`, which is the honest outcome.

A snapshot never claims a capability it did not observe or that was not declared.
"""
import os
import platform

from .common import IDENT, Refusal, digest, require_int, require_str

SCHEMA = "gefi.intel-local.hardware.v1"
OS_NAMES = ("darwin", "linux")
ARCHES = ("arm64", "x86_64")
MEMORY_KINDS = ("unified", "discrete")
ACCELERATOR_KINDS = ("apple_gpu", "nvidia_cuda", "amd_rocm", "dedicated")
SOURCES = ("probe", "declared", "fixture")
DISCOVERY = ("observed", "declared", "not_attempted")
ARCH_ALIASES = {"aarch64": "arm64", "arm64": "arm64", "amd64": "x86_64", "x86_64": "x86_64"}


def validate_snapshot(raw):
    if not isinstance(raw, dict) or raw.get("schema") != SCHEMA:
        raise Refusal("hardware_snapshot_malformed:schema")
    known = {"schema", "source", "os", "arch", "memory", "accelerators", "accelerator_discovery", "cpu_logical_cores", "label"}
    extra = sorted(set(raw) - known)
    if extra:
        raise Refusal(f"hardware_snapshot_malformed:unknown_field:{extra[0]}")
    try:
        source = raw["source"]
        if source not in SOURCES:
            raise Refusal("hardware_snapshot_malformed:source")
        if raw["os"] not in OS_NAMES:
            raise Refusal("hardware_snapshot_malformed:os")
        if raw["arch"] not in ARCHES:
            raise Refusal("hardware_snapshot_malformed:arch")
        memory = raw["memory"]
        if not isinstance(memory, dict) or memory.get("kind") not in MEMORY_KINDS:
            raise Refusal("hardware_snapshot_malformed:memory.kind")
        system_bytes = require_int(memory.get("system_bytes"), "hardware_snapshot_malformed:memory.system_bytes", 1)
        discovery = raw["accelerator_discovery"]
        if discovery not in DISCOVERY:
            raise Refusal("hardware_snapshot_malformed:accelerator_discovery")
        accelerators = raw["accelerators"]
        if not isinstance(accelerators, list):
            raise Refusal("hardware_snapshot_malformed:accelerators")
        cores = require_int(raw["cpu_logical_cores"], "hardware_snapshot_malformed:cpu_logical_cores", 1)
    except KeyError as missing:
        raise Refusal(f"hardware_snapshot_malformed:missing:{missing.args[0]}") from None

    normalized = []
    for index, accelerator in enumerate(accelerators):
        if not isinstance(accelerator, dict) or accelerator.get("kind") not in ACCELERATOR_KINDS:
            raise Refusal(f"hardware_snapshot_malformed:accelerators[{index}].kind")
        name = require_str(accelerator.get("name"), f"hardware_snapshot_malformed:accelerators[{index}].name")
        memory_bytes = accelerator.get("memory_bytes")
        if accelerator["kind"] == "apple_gpu":
            if memory_bytes is not None:
                raise Refusal(f"hardware_snapshot_malformed:accelerators[{index}].unified_gpu_has_own_memory")
        else:
            require_int(memory_bytes, f"hardware_snapshot_malformed:accelerators[{index}].memory_bytes", 1)
        normalized.append({"kind": accelerator["kind"], "name": name, "memory_bytes": memory_bytes})

    if discovery == "not_attempted" and normalized:
        raise Refusal("hardware_snapshot_malformed:accelerators_listed_without_discovery")
    apple = [a for a in normalized if a["kind"] == "apple_gpu"]
    if apple and (memory["kind"] != "unified" or raw["os"] != "darwin" or raw["arch"] != "arm64"):
        raise Refusal("hardware_snapshot_malformed:apple_gpu_requires_unified_darwin_arm64")
    if memory["kind"] == "unified" and any(a["kind"] != "apple_gpu" for a in normalized):
        raise Refusal("hardware_snapshot_malformed:discrete_accelerator_on_unified_memory")
    if source == "probe" and discovery == "declared":
        raise Refusal("hardware_snapshot_malformed:probe_cannot_declare")

    snapshot = {"schema": SCHEMA, "source": source, "os": raw["os"], "arch": raw["arch"],
                "memory": {"kind": memory["kind"], "system_bytes": system_bytes},
                "accelerators": sorted(normalized, key=lambda a: (a["kind"], a["name"])),
                "accelerator_discovery": discovery, "cpu_logical_cores": cores}
    if raw.get("label") is not None:
        snapshot["label"] = require_str(raw["label"], "hardware_snapshot_malformed:label", IDENT)
    return snapshot


def snapshot_digest(snapshot):
    return digest(SCHEMA, validate_snapshot(snapshot))


def _linux_memory_bytes(meminfo_path):
    with open(meminfo_path, encoding="ascii") as stream:
        for line in stream:
            if line.startswith("MemTotal:"):
                value, unit = line.split()[1:3]
                if unit != "kB":
                    raise Refusal("hardware_probe_failed:meminfo_unit")
                return int(value) * 1024
    raise Refusal("hardware_probe_failed:meminfo_total_missing")


def probe_local(meminfo_path="/proc/meminfo", system=None, machine=None, cpu_count=None, sysconf=None):
    """Observe this machine without network or subprocess. Parameters exist so tests can stand in for the OS."""
    system = (system or platform.system()).lower()
    arch = ARCH_ALIASES.get((machine or platform.machine()).lower())
    if system not in OS_NAMES:
        raise Refusal(f"hardware_probe_failed:os_unsupported:{system}")
    if arch is None:
        raise Refusal("hardware_probe_failed:arch_unsupported")
    if system == "linux":
        memory = _linux_memory_bytes(meminfo_path)
    else:
        read = sysconf or os.sysconf
        memory = int(read("SC_PHYS_PAGES")) * int(read("SC_PAGE_SIZE"))
    cores = cpu_count if cpu_count is not None else os.cpu_count()
    if not cores:
        raise Refusal("hardware_probe_failed:cpu_count_unavailable")
    unified = system == "darwin" and arch == "arm64"
    return validate_snapshot({"schema": SCHEMA, "source": "probe", "os": system, "arch": arch,
                              "memory": {"kind": "unified" if unified else "discrete", "system_bytes": memory},
                              "accelerators": [], "accelerator_discovery": "not_attempted", "cpu_logical_cores": cores})
