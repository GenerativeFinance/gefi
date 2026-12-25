"""Run one approved calculation in one isolated container (#1521). Synthetic data only; nothing in the platform calls it.

The supervisor is trusted and stays outside. The container is not trusted. It gets the input bytes on standard input
and gives output bytes on standard output, and nothing else: no network, no credential, no tenant name, no mounted
file, a read-only root and a private in-memory workspace that disappears with it.

    refuse   anything unpinned, unknown, oversized, expired or for another environment, before a container exists
    reserve  capacity in a journal on disk, so a restarted supervisor still counts it
    run      under the attempt's own CPU, memory, disk, process, time and output ceilings
    stop     and confirm that the container is gone; until then the capacity stays reserved
    publish  the whole output through the caller's `publish`, only after a confirmed stop and before the grant expires

An attempt id is used once. A failed, killed or interrupted attempt leaves a record and publishes nothing.
"""
from __future__ import annotations

from contextlib import suppress
import fcntl
import hashlib
import json
import os
from pathlib import Path
import queue
import re
import subprocess
import threading
import time

HERE = Path(__file__).resolve().parent
PLATFORM = HERE.parents[1]
ENTRIES = json.loads((HERE / "entries.json").read_text())["entries"]
LABEL_SOURCE = "org.gefi.calculation.source-sha256"
LABEL_OWNER = "org.gefi.calculation.supervisor"
WORKSPACE = "/work"
# "production" is absent on purpose: nothing here is approved for it (#1287).
ENVIRONMENTS = ("preview", "staging")
LIMITS = ("cpus", "cpuSeconds", "memoryBytes", "workspaceBytes", "wallSeconds", "outputBytes", "processes")
SPEC = {"attemptId", "jobId", "environment", "image", "architecture", "sourceSha256", "entry", "modelVersion",
        "inputSha256", "inputBytes", "seed", "rounding", "tolerance", "limits", "grantExpiresAt"}
ID = re.compile(r"[A-Za-z0-9][A-Za-z0-9._:-]{0,127}")
SHA = re.compile(r"[0-9a-f]{64}")
CODE = re.compile(rb"[A-Z][A-Z0-9_]{0,63}")
STOP_SECONDS = 10
KILLED = 137  # The kernel killed the calculation: over its memory, or over its CPU time.
MEMORY_REPORT_SECONDS = 2


class Refused(Exception):
    """The attempt was not started. The argument is a stable code."""


class EngineError(Exception):
    """The container engine did not answer, or refused a command."""


def source_digest(platform=PLATFORM):
    """Digest of every file the image is built from, with its path. The base image is pinned inside the Dockerfile."""
    files = [platform / "infra/docker/Dockerfile.calculation", *(platform / "services/calculation-supervisor" / name
             for name in ("worker.py", "entries.json")), *(platform / "services/quant-engine/gefi_quant").rglob("*.py")]
    total = hashlib.sha256()
    for path in sorted(files):
        total.update(f"{path.relative_to(platform).as_posix()}\0{hashlib.sha256(path.read_bytes()).hexdigest()}\n".encode())
    return total.hexdigest()


def seed_of(entry, request):
    value = request
    for key in entry["seedPath"] or ():
        value = value.get(key) if isinstance(value, dict) else None
    return value if entry["seedPath"] else None


def check_spec(spec, data, environment, profile, now):
    """Refuse the attempt unless every pin is present and agrees. Reads no container engine and reserves nothing."""
    if not isinstance(spec, dict) or set(spec) != SPEC:
        raise Refused("spec_fields")
    if not all(isinstance(spec[key], str) and ID.fullmatch(spec[key]) for key in ("attemptId", "jobId")):
        raise Refused("spec_identity")
    if spec["environment"] != environment:
        raise Refused("environment_mismatch")
    if not isinstance(spec["image"], str) or not re.fullmatch(r"sha256:[0-9a-f]{64}", spec["image"]):
        raise Refused("image_unpinned")  # A tag can move. Only the image's own content id is accepted.
    if spec["architecture"] not in ("amd64", "arm64") or not SHA.fullmatch(str(spec["sourceSha256"])):
        raise Refused("build_unpinned")
    entry = ENTRIES.get(spec["entry"])
    if entry is None:
        raise Refused("workload_unsupported")
    if any(spec[key] != entry[name] for key, name in (("modelVersion", "version"), ("rounding", "rounding"), ("tolerance", "tolerance"))):
        raise Refused("workload_pins")
    if spec["inputBytes"] != len(data) or spec["inputSha256"] != hashlib.sha256(data).hexdigest():
        raise Refused("input_digest")
    try:
        seed = seed_of(entry, json.loads(data))
    except (ValueError, RecursionError):
        raise Refused("input_json") from None
    if spec["seed"] != seed or (entry["seedPath"] and not isinstance(seed, str)):
        raise Refused("seed_mismatch")
    limits = spec["limits"]
    if not isinstance(limits, dict) or set(limits) != set(LIMITS):
        raise Refused("limit_fields")
    if any(type(value) not in ((int, float) if key == "cpus" else (int,)) or not value > 0 for key, value in limits.items()):
        raise Refused("limit_value")
    if any(limits[key] > profile[key] for key in LIMITS) or len(data) > profile["inputBytes"]:
        raise Refused("over_profile")
    expires = spec["grantExpiresAt"]
    if type(expires) not in (int, float) or not now < expires <= now + profile["grantSeconds"]:
        raise Refused("grant_expired")


class Docker:
    """The few engine calls the supervisor needs, through the `docker` command."""

    def __init__(self, command=("docker",)):
        self.command = tuple(command)

    def _run(self, *arguments):
        try:
            result = subprocess.run([*self.command, *arguments], capture_output=True, text=True, timeout=60)
        except (OSError, subprocess.TimeoutExpired) as error:
            raise EngineError(type(error).__name__) from None
        if result.returncode:
            raise EngineError(result.stderr.strip().splitlines()[-1][:200] if result.stderr.strip() else "engine_failed")
        return result.stdout.strip()

    def image(self, image):
        found = json.loads(self._run("image", "inspect", image))[0]
        return {"id": found["Id"], "architecture": found["Architecture"], "labels": found["Config"].get("Labels") or {},
                "volumes": found["Config"].get("Volumes") or {}}

    def create(self, name, owner, spec):
        limits = spec["limits"]
        return self._run(
            "create", "--interactive", "--pull", "never", "--name", name, "--label", f"{LABEL_OWNER}={owner}",
            "--network", "none", "--ipc", "none", "--read-only", "--cap-drop", "ALL",
            "--security-opt", "no-new-privileges", "--user", "10001:10001",
            # The engine must keep no copy of the input or output in its own log.
            "--log-driver", "none", "--restart", "no", "--hostname", "calculation", "--env", "PYTHONHASHSEED=0",
            "--workdir", WORKSPACE,
            "--tmpfs", f"{WORKSPACE}:rw,noexec,nosuid,nodev,mode=0700,uid=10001,gid=10001,size={limits['workspaceBytes']}",
            "--cpus", str(limits["cpus"]), "--ulimit", f"cpu={limits['cpuSeconds']}", "--ulimit", "core=0",
            "--memory", str(limits["memoryBytes"]), "--memory-swap", str(limits["memoryBytes"]),
            "--pids-limit", str(limits["processes"]), spec["image"], spec["entry"])

    def start(self, container):
        return subprocess.Popen([*self.command, "start", "--attach", "--interactive", container],
                                stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE)

    def state(self, container):
        found = json.loads(self._run("container", "inspect", container))[0]["State"]
        return {"running": found["Running"], "exitCode": found["ExitCode"], "outOfMemory": found["OOMKilled"], "pid": found["Pid"]}

    def remove(self, container):
        self._run("rm", "--force", "--volumes", container)

    def owned(self, owner):
        """Every container this supervisor made that still exists, by name."""
        lines = self._run("ps", "--all", "--no-trunc", "--filter", f"label={LABEL_OWNER}={owner}", "--format", "{{.Names}}")
        return set(lines.split())

    def usage(self, container):
        """CPU seconds and peak memory of the whole container, from the host's own counters. None where they cannot be read."""
        usage = {"cpuSeconds": None, "peakMemoryBytes": None}
        with suppress(OSError, ValueError, KeyError, EngineError):
            groups = dict(line.split(":", 2)[1:] for line in Path(f"/proc/{self.state(container)['pid']}/cgroup").read_text().splitlines())
            root = Path("/sys/fs/cgroup")
            if "" in groups and (unified := Path(f"{root}{groups['']}") / "memory.peak").is_file():
                usage["peakMemoryBytes"] = int(unified.read_text())
                stat = dict(line.split() for line in unified.with_name("cpu.stat").read_text().splitlines())
                usage["cpuSeconds"] = int(stat["usage_usec"]) / 1e6
            else:
                usage["peakMemoryBytes"] = int(Path(f"{root}/memory{groups['memory']}/memory.max_usage_in_bytes").read_text())
                account = next(name for name in groups if "cpuacct" in name.split(","))
                usage["cpuSeconds"] = int(Path(f"{root}/{account}{groups[account]}/cpuacct.usage").read_text()) / 1e9
        return usage


class Supervisor:
    """One per environment and state directory. A second one on the same directory is refused."""

    def __init__(self, state, environment, profile, engine=None, clock=time.time):
        if environment not in ENVIRONMENTS:
            raise Refused("environment_unapproved")
        self.directory, self.environment, self.profile = Path(state), environment, dict(profile)
        self.engine, self.clock = engine or Docker(), clock
        self.directory.mkdir(mode=0o700, parents=True, exist_ok=True)
        self._lock_file = open(self.directory / "lock", "a+")
        try:
            fcntl.flock(self._lock_file, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except OSError:
            self._lock_file.close()
            raise Refused("supervisor_already_running") from None
        binding = self.directory / "environment"
        if not binding.exists():
            binding.write_text(environment)
        if binding.read_text() != environment:
            self.close()
            raise Refused("environment_mismatch")
        self.owner = hashlib.sha256(str(self.directory.resolve()).encode()).hexdigest()[:32]
        self._mutex, self._cancelled = threading.Lock(), {}

    def close(self):
        self._lock_file.close()

    # The journal: one file per attempt, replaced whole and flushed before the step it announces.
    def _path(self, attempt):
        return self.directory / f"attempt-{hashlib.sha256(attempt.encode()).hexdigest()}.json"

    def _name(self, attempt):
        return f"gefi-calc-{self.environment}-{hashlib.sha256(f'{self.owner}:{attempt}'.encode()).hexdigest()[:32]}"

    def _write(self, record):
        path, temporary = self._path(record["spec"]["attemptId"]), self.directory / f".{threading.get_ident()}.tmp"
        with open(temporary, "w") as handle:
            json.dump(record, handle, sort_keys=True, indent=1)
            handle.flush()
            os.fsync(handle.fileno())
        os.replace(temporary, path)
        folder = os.open(self.directory, os.O_RDONLY)
        try:
            os.fsync(folder)
        finally:
            os.close(folder)
        return record

    def records(self):
        return [json.loads(path.read_text()) for path in sorted(self.directory.glob("attempt-*.json"))]

    def record(self, attempt):
        path = self._path(attempt)
        return json.loads(path.read_text()) if path.is_file() else None

    def reserved(self):
        held = [record["spec"]["limits"] for record in self.records() if record["reserved"]]
        return {"cpus": sum(limits["cpus"] for limits in held), "memoryBytes": sum(limits["memoryBytes"] for limits in held)}

    def _reserve(self, spec):
        with self._mutex:
            if self._path(spec["attemptId"]).exists():
                raise Refused("attempt_already_used")
            held = self.reserved()
            if (held["cpus"] + spec["limits"]["cpus"] > self.profile["totalCpus"]
                    or held["memoryBytes"] + spec["limits"]["memoryBytes"] > self.profile["totalMemoryBytes"]):
                raise Refused("capacity_reserved")
            self._cancelled[spec["attemptId"]] = threading.Event()
            return self._write({"spec": spec, "container": self._name(spec["attemptId"]), "status": "reserved", "reason": None,
                                "reserved": True, "reservedAt": self.clock(), "finishedAt": None, "wallSeconds": None,
                                "usage": {"cpuSeconds": None, "peakMemoryBytes": None}, "output": None})

    def run(self, spec, data, publish):
        """Run the attempt and return its record. `publish(record, output)` is called at most once, with the whole output."""
        data = bytes(data)
        check_spec(spec, data, self.environment, self.profile, self.clock())
        try:
            image = self.engine.image(spec["image"])
        except EngineError:
            raise Refused("image_unavailable") from None
        if (image["id"] != spec["image"] or image["architecture"] != spec["architecture"] or image["volumes"]
                or image["labels"].get(LABEL_SOURCE) != spec["sourceSha256"]):
            raise Refused("image_mismatch")
        record = self._reserve(json.loads(json.dumps(spec)))
        try:
            return self._attempt(record, data, publish)
        finally:
            self._cancelled.pop(spec["attemptId"], None)

    def _attempt(self, record, data, publish):
        spec = record["spec"]
        reason, output = "engine_unavailable", None
        started = time.monotonic()
        try:
            self.engine.create(record["container"], self.owner, spec)
            record["status"] = "running"
            self._write(record)
            reason, output = self._execute(record, data)
        except (EngineError, OSError):
            pass
        finally:
            record["wallSeconds"] = round(time.monotonic() - started, 3)
            stopped = self._stop(record["container"])
        if output is not None and self.clock() >= spec["grantExpiresAt"]:
            reason, output = "grant_expired", None
        if not stopped:
            # The calculation may still be running. Its capacity stays reserved until recover() sees it gone.
            return self._write({**record, "status": "stop_unconfirmed", "reason": reason or "completed_but_not_stopped"})
        if output is None:
            return self._finish(record, "failed", reason)
        record["output"] = {"sha256": hashlib.sha256(output).hexdigest(), "bytes": len(output)}
        record["status"] = "publishing"
        self._write(record)
        try:
            publish(json.loads(json.dumps(record)), output)
        except Exception:
            return self._finish(record, "failed", "publication_failed")
        return self._finish(record, "completed", None)

    def cancel(self, attempt):
        """Ask a running attempt to stop. The call to run() returns once the stop is confirmed or has failed."""
        event = self._cancelled.get(attempt)
        if event:
            event.set()
        return event is not None

    def _finish(self, record, status, reason):
        return self._write({**record, "status": status, "reason": reason, "reserved": False, "finishedAt": self.clock()})

    def _execute(self, record, data):
        """(reason, None) or (None, output). Waits no longer than the wall limit or the grant, whichever ends first."""
        spec, container = record["spec"], record["container"]
        limit = spec["limits"]["outputBytes"]
        cancelled, answers, codes = self._cancelled[spec["attemptId"]], queue.Queue(), queue.Queue()
        wall = time.monotonic() + spec["limits"]["wallSeconds"]
        process = self.engine.start(container)

        def write():
            with suppress(OSError, ValueError):
                process.stdin.write(b"%d\n" % len(data) + data)
                process.stdin.flush()

        def read():
            with suppress(OSError, ValueError):
                head = process.stdout.readline(32)
                if not re.fullmatch(rb"[0-9]{1,18}\n", head):
                    return answers.put(("output_missing", None))
                if int(head) > limit:
                    return answers.put(("output_limit", None))
                body = process.stdout.read(int(head))
                if len(body) != int(head):
                    return answers.put(("output_incomplete", None))
                answers.put((None, body))
                return answers.put(("output_trailing" if process.stdout.read(1) else None, None))
            answers.put(("output_missing", None))

        def errors():
            first = b""
            with suppress(OSError, ValueError):
                while chunk := process.stderr.read1(4096):  # Drained to the end, but only the first line can be kept.
                    first = (first + chunk)[:128]
            code = first.split(b"\n", 1)[0].strip()
            codes.put(code.decode() if CODE.fullmatch(code) else None)

        def answer():
            while True:
                if cancelled.is_set():
                    return "cancelled", None
                if self.clock() >= spec["grantExpiresAt"]:
                    return "grant_expired", None
                if time.monotonic() >= wall:
                    return "wall_limit", None
                with suppress(queue.Empty):
                    return answers.get(timeout=0.05)

        threads = [threading.Thread(target=target, daemon=True) for target in (write, read, errors)]
        for thread in threads:
            thread.start()
        try:
            reason, output = answer()
            if reason in ("cancelled", "grant_expired", "wall_limit", "output_limit"):
                return reason, None
            if output is not None:
                record["usage"] = self.engine.usage(container)  # The worker waits, so the container still exists.
                with suppress(OSError, ValueError):
                    process.stdin.close()
                reason, _ = answer()
            with suppress(subprocess.TimeoutExpired):
                process.wait(timeout=STOP_SECONDS)
            state = self.engine.state(container)
            # The engine records the exit and the out-of-memory kill separately, so the second can follow the first.
            late = time.monotonic() + MEMORY_REPORT_SECONDS
            while state["exitCode"] == KILLED and not state["outOfMemory"] and time.monotonic() < late:
                time.sleep(0.05)
                state = self.engine.state(container)
            if state["outOfMemory"]:
                return "memory_limit", None
            if state["running"]:
                return "did_not_exit", None
            if state["exitCode"]:
                code = None
                with suppress(queue.Empty):
                    code = codes.get(timeout=1)
                return f"worker:{code}" if code else f"worker_exit:{state['exitCode']}", None
            if reason or output is None:
                return reason or "output_missing", None
            spent = record["usage"]["cpuSeconds"]
            if spent is not None and spent > spec["limits"]["cpuSeconds"]:
                return "cpu_limit", None
            return None, output
        finally:
            process.kill()
            process.wait()
            for thread in threads:
                thread.join(timeout=1)
            for stream in (process.stdin, process.stdout, process.stderr):
                with suppress(OSError, ValueError):
                    stream.close()

    def _stop(self, container):
        """True only when the engine itself says that no container with this name exists."""
        for _ in range(3):
            with suppress(EngineError):
                self.engine.remove(container)
            with suppress(EngineError):
                if container not in self.engine.owned(self.owner):
                    return True
            time.sleep(0.05)
        return False

    def recover(self):
        """After a restart or a failed stop: stop what is left, then release its capacity. Never publishes.

        Call it before the first run() of a new process. An attempt that was publishing may or may not have reached the
        output store, so it is reported as unknown and the store decides.
        """
        changed = []
        with self._mutex:
            for record in self.records():
                if not record["reserved"] or record["spec"]["attemptId"] in self._cancelled:
                    continue
                if not self._stop(record["container"]):
                    changed.append(self._write({**record, "status": "stop_unconfirmed", "reason": record["reason"] or "supervisor_restarted"}))
                elif record["status"] == "publishing":
                    changed.append(self._finish(record, "publication_unknown", "supervisor_restarted"))
                else:
                    changed.append(self._finish(record, "failed", record["reason"] or "supervisor_restarted"))
        return changed
