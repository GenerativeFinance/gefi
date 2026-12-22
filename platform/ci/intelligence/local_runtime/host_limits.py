"""Offline observation of Linux process affinity and visible cgroup v2 limits."""

from fractions import Fraction
import json
import os
from pathlib import Path, PurePosixPath
import re

from .common import Refusal, digest
from .hardware import probe_local, snapshot_digest

SCHEMA = "gefi.intel-local.host-limits.v1"


def _read(path):
    return Path(path).read_text(encoding="ascii")


def _absolute(value):
    decoded = re.sub(r"\\([0-7]{3})", lambda m: chr(int(m[1], 8)), value)
    path = PurePosixPath(decoded)
    if not path.is_absolute() or ".." in path.parts or "\x00" in decoded:
        raise ValueError("invalid cgroup path")
    return path


def _cgroup_dirs(membership, mountinfo):
    members = [line.split(":", 2)[2] for line in membership.splitlines() if line.startswith("0::")]
    if len(members) != 1:
        raise ValueError("unresolved cgroup v2 membership")
    member = _absolute(members[0])
    mounts = []
    for line in mountinfo.splitlines():
        first, separator, tail = line.partition(" - ")
        if not separator or tail.split()[0:1] != ["cgroup2"]:
            continue
        fields = first.split()
        root, mount = _absolute(fields[3]), _absolute(fields[4])
        if member.is_relative_to(root):
            mounts.append((root, mount))
    if not mounts:
        raise ValueError("unresolved cgroup v2 mount")
    # Prefer the mount exposing the widest partition of the visible ancestry.
    root, mount = min(mounts, key=lambda pair: (len(pair[0].parts), str(pair[1])))
    current = mount / member.relative_to(root)
    yield current
    while current != mount:
        current = current.parent
        yield current


def _nonnegative(text):
    value = text.strip()
    if re.fullmatch(r"[0-9]{1,20}", value) is None:
        raise ValueError("invalid nonnegative kernel quantity")
    return int(value)


def _available_ram(meminfo):
    for row in meminfo.splitlines():
        if row.startswith("MemAvailable:"):
            amount, unit = row.split()[1:]
            if unit == "kB":
                return _nonnegative(amount) * 1024
    raise ValueError("memory availability unobserved")


def _cgroup_limits(dirs, read):
    memory, cpus = [], []
    for directory in dirs:
        maximum = read(str(directory / "memory.max")).strip()
        if maximum != "max":
            limit = _nonnegative(maximum)
            used = _nonnegative(read(str(directory / "memory.current")))
            memory.append((limit, max(0, limit - used)))
        quota, period = read(str(directory / "cpu.max")).split()
        period_us = _nonnegative(period)
        if period_us == 0:
            raise ValueError("invalid CPU period")
        if quota != "max":
            cpus.append(Fraction(_nonnegative(quota), period_us))
    return memory, cpus


def observe(snapshot, *, read=_read, affinity=lambda: os.sched_getaffinity(0)):
    """Observe a planning bound. Unknown or unsupported kernel data leaves it unavailable."""
    body = {"schema": SCHEMA, "hardware_digest": snapshot_digest(snapshot), "status": "unavailable",
            "source": "linux_visible_cgroup_v2", "memory_ceiling_bytes": None,
            "memory_headroom_bytes": None, "effective_cpu_millicores": None, "reason": None}
    if snapshot["os"] != "linux":
        body.update(source=None, reason="host_limits_unsupported_os")
    else:
        try:
            dirs = _cgroup_dirs(read("/proc/self/cgroup"), read("/proc/self/mountinfo"))
            memory, cpus = _cgroup_limits(dirs, read)
            total = snapshot["memory"]["system_bytes"]
            available = _available_ram(read("/proc/meminfo"))
            affinity_count = len(affinity())
            if not affinity_count:
                raise ValueError("empty CPU affinity")
            body.update(status="observed",
                        memory_ceiling_bytes=min([total] + [limit for limit, _ in memory]),
                        memory_headroom_bytes=min([total, available] + [room for _, room in memory]),
                        effective_cpu_millicores=int(1000 * min([Fraction(affinity_count)] + cpus)))
        except (OSError, ValueError, IndexError, TypeError, KeyError, AttributeError):
            body["reason"] = "host_limits_unavailable"
    return {**body, "observation_digest": digest(SCHEMA, body)}


def verify(snapshot, observation):
    required = {"schema", "hardware_digest", "status", "source", "memory_ceiling_bytes",
                "memory_headroom_bytes", "effective_cpu_millicores", "reason", "observation_digest"}
    if not isinstance(observation, dict) or set(observation) != required or observation["schema"] != SCHEMA:
        raise Refusal("host_limits_malformed")
    body = {k: v for k, v in observation.items() if k != "observation_digest"}
    if observation["hardware_digest"] != snapshot_digest(snapshot):
        raise Refusal("host_limits_hardware_mismatch")
    if observation["observation_digest"] != digest(SCHEMA, body):
        raise Refusal("host_limits_digest_mismatch")
    measurements = [body[k] for k in ("memory_ceiling_bytes", "memory_headroom_bytes",
                                      "effective_cpu_millicores")]
    if observation["status"] == "observed":
        ceiling, headroom, cpu = measurements
        if (not all(type(value) is int and value >= 0 for value in measurements)
                or not headroom <= ceiling <= snapshot["memory"]["system_bytes"]
                or observation["source"] != "linux_visible_cgroup_v2" or snapshot["os"] != "linux"
                or observation["reason"] is not None):
            raise Refusal("host_limits_measurement_malformed")
    elif (observation["status"] != "unavailable" or any(value is not None for value in measurements)
          or observation["reason"] not in ("host_limits_unavailable", "host_limits_unsupported_os")):
        raise Refusal("host_limits_measurement_malformed")
    return observation


if __name__ == "__main__":
    hardware = probe_local()
    print(json.dumps({"hardware": hardware, "host_limits": observe(hardware)}, indent=2, sort_keys=True))
