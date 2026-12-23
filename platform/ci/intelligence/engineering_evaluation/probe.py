"""Test whether a fixed inert namespace can start on the current Linux executor."""

import argparse
import json
from pathlib import Path
import platform
import subprocess
import time

from ..canonical import digest
from .common import SHA, identify

_COMMAND = (
    "/usr/bin/prlimit", "--cpu=2", "--as=536870912", "--nofile=64", "--",
    "/usr/bin/bwrap", "--unshare-all", "--die-with-parent", "--new-session",
    "--ro-bind", "/usr", "/usr", "--ro-bind-try", "/lib", "/lib",
    "--ro-bind-try", "/lib64", "/lib64", "--tmpfs", "/tmp", "--clearenv",
    "--", "/usr/bin/true",
)


def namespace_probe(revision):
    identify(revision, SHA)
    started = time.perf_counter_ns()
    exit_code = None
    state = "blocked"
    try:
        result = subprocess.run(_COMMAND, stdin=subprocess.DEVNULL, capture_output=True,
                                timeout=3, env={}, check=False, cwd="/")
        exit_code = result.returncode
        if result.returncode == 0:
            state, reason = "started", None
        elif b"Read-only file system" in result.stderr and b"uid map" in result.stderr:
            reason = "uid_map_read_only"
        else:
            reason = "namespace_setup_refused"
    except FileNotFoundError:
        reason = "probe_runtime_unavailable"
    except subprocess.TimeoutExpired:
        reason = "namespace_probe_timeout"
    except OSError:
        reason = "namespace_probe_os_error"
    body = {"schema": "gefi.int11.namespace-probe.v1", "source_revision": revision,
            "state": state, "reason": reason, "exit_code": exit_code,
            "os": platform.system(), "arch": platform.machine(),
            "wall_ns": time.perf_counter_ns() - started, "capability_qualification": "not_run"}
    return {**body, "digest": digest(body)}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source-revision", required=True)
    parser.add_argument("--output", type=Path, required=True)
    args = parser.parse_args()
    report = namespace_probe(args.source_revision)
    with args.output.open("x", encoding="utf-8") as out:
        json.dump(report, out, indent=2, sort_keys=True)
        out.write("\n")
    return 0 if report["state"] == "started" else 2


if __name__ == "__main__":
    raise SystemExit(main())
