"""Read-only guest runtime observations; never infer unknown physical hardware."""
import os
from pathlib import Path
import platform
import re


def read(path):
    try:
        with path.open() as stream:
            value = stream.read(65537)
        return value.strip() if len(value) <= 65536 else None
    except (OSError, UnicodeError):
        return None


def hardware(proc=Path('/proc'), cgroup=Path('/sys/fs/cgroup')):
    cpuinfo = read(proc / 'cpuinfo')
    fields = {}
    if cpuinfo:
        for line in cpuinfo.splitlines():
            key, colon, value = line.partition(':')
            if colon and value.strip():
                fields.setdefault(key.strip(), value.strip())
    memory = read(proc / 'meminfo')
    match = re.search(r'^MemTotal:\s*([1-9][0-9]*)\s+kB$', memory or '', re.M)
    try:
        affinity = len(os.sched_getaffinity(0))
    except (AttributeError, OSError):
        affinity = None
    memory_max = read(cgroup / 'memory.max')
    if memory_max != 'max':
        memory_max = int(memory_max) if memory_max and re.fullmatch(r'[1-9][0-9]*', memory_max) else None
    cpu_max = read(cgroup / 'cpu.max')
    if not cpu_max or not re.fullmatch(r'(max|[1-9][0-9]*) [1-9][0-9]*', cpu_max):
        cpu_max = None
    cpuset = read(cgroup / 'cpuset.cpus.effective')
    if not cpuset or not re.fullmatch(r'[0-9]+(?:-[0-9]+)?(?:,[0-9]+(?:-[0-9]+)?)*', cpuset):
        cpuset = None
    return {'scope': 'reported_guest_environment_not_physical_host_attestation',
            'architecture': platform.machine(),
            'cpuModel': fields.get('model name'), 'cpuVendor': fields.get('vendor_id'),
            'cpuFamily': fields.get('cpu family'), 'cpuModelNumber': fields.get('model'),
            'cpuStepping': fields.get('stepping'),
            'logicalCpuCount': os.cpu_count(), 'schedulerAffinityCpuCount': affinity,
            'guestMemoryTotalBytes': int(match[1])*1024 if match else None,
            'visibleCgroupV2': {'cpuMax': cpu_max, 'cpusetCpusEffective': cpuset, 'memoryMax': memory_max,
                                'scope': 'visible_mount_root_values_not_proven_effective_job_limits'},
            'missingValues': 'unavailable; no defaults or inferred hardware identity',
            'perJobCpuSeconds': None, 'costMicros': None}
