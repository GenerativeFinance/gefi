#!/usr/bin/env python3
"""Exercise the isolated runner against a real container engine (#1521) and write what was observed.

    python3 platform/services/calculation-supervisor/check_container.py --out <directory>

Builds the calculation image and a hostile variant of it, then checks: frozen reference results, first and repeated
starts, isolation, every ceiling, forced stop, a killed supervisor and a failed cleanup. Exits 1 on the first difference.
Needs Docker and Python 3.12. Synthetic inputs only. It removes the containers it starts and the hostile image.
"""
import argparse
import hashlib
import json
import os
from pathlib import Path
import platform as machine
import signal
import subprocess
import sys
import tempfile
import threading
import time

import supervisor as runner

STUDIES = runner.PLATFORM / "services/quant-engine/tests/reference_studies"
FROZEN = {"runway": "runway-2026-12-04", "stat-arb-backtest": "stat-arb-deterministic-2026-12-04", "monte-carlo": "monte-carlo-2026-12-04"}
MIB = 2**20
PROFILE = {"cpus": 1, "cpuSeconds": 60, "memoryBytes": 512 * MIB, "workspaceBytes": 64 * MIB, "wallSeconds": 60,
           "outputBytes": 32 * MIB, "processes": 64, "inputBytes": 4 * MIB, "grantSeconds": 300,
           "totalCpus": 2, "totalMemoryBytes": 640 * MIB}
LIMITS = {"cpus": 1, "cpuSeconds": 30, "memoryBytes": 128 * MIB, "workspaceBytes": 8 * MIB, "wallSeconds": 30,
          "outputBytes": 4 * MIB, "processes": 16}
MEMORY_KILLS = 20
counter = iter(range(10**6))


def expect(name, observed, expected, record=None):
    """`record` is the supervisor's own account of the attempt. For a run that takes too long, `wall_limit` means that no answer
    arrived, and `did_not_exit` that one arrived but the worker did not stop."""
    if observed != expected:
        account = "" if record is None else f"\n  supervisor: {({key: record[key] for key in ('status', 'reason', 'wallSeconds', 'usage')})!r}"
        raise SystemExit(f"FAILED {name}\n  observed: {observed!r:.600}\n  expected: {expected!r:.600}{account}")
    print(f"ok  {name}", flush=True)


def build(extra=(), tag="gefi-calculation-check", file="infra/docker/Dockerfile.calculation", context=runner.PLATFORM):
    subprocess.run(["docker", "build", "--quiet", "--build-arg", f"SOURCE_SHA256={runner.source_digest()}", "--tag", tag,
                    "--file", str(Path(context) / file), *extra, str(context)], check=True, stdout=subprocess.DEVNULL)
    return json.loads(subprocess.check_output(["docker", "image", "inspect", tag]))[0]


def make_spec(image, entry, data, **changes):
    known = runner.ENTRIES[entry]
    seed = runner.seed_of(known, json.loads(data))
    limits = {**LIMITS, **changes.pop("limits", {})}
    return {"attemptId": f"attempt-{os.getpid()}-{next(counter)}", "jobId": "job-synthetic", "environment": "staging",
            "image": image["Id"], "architecture": image["Architecture"], "sourceSha256": runner.source_digest(), "entry": entry,
            "modelVersion": known["version"], "inputSha256": hashlib.sha256(data).hexdigest(), "inputBytes": len(data),
            "seed": seed, "rounding": known["rounding"], "tolerance": known["tolerance"], "limits": limits,
            "grantExpiresAt": time.time() + 240, **changes}


def encode(value):
    return json.dumps(value).encode()


class Runs:
    """A supervisor plus what it published."""

    def __init__(self, state, engine=None):
        self.published = {}
        self.supervisor = runner.Supervisor(state, "staging", PROFILE, engine=engine)

    def go(self, spec, data):
        def publish(record, output):
            self.published[record["spec"]["attemptId"]] = output
        return self.supervisor.run(spec, data, publish)

    def output(self, record):
        return self.published.get(record["spec"]["attemptId"])


def references(runs, image):
    rows = []
    for entry, study in FROZEN.items():
        recorded = json.loads((STUDIES / f"{study}-observed.json").read_text())
        expect(f"{study} is a passed study", recorded["status"], "passed")  # Failed attempts are kept beside it.
        cases = recorded["cases"]
        # Every attempt is a new container. The first case runs twice to compare the first start of this workload with a repeat.
        for position, case in enumerate([cases[0], *cases]):
            data = encode(case["input"])
            record, frozen = runs.go(make_spec(image, entry, data), data), case["observed"]
            if "errorCode" in frozen:
                expect(f"{entry} {case['id']} refused as recorded", (record["status"], record["reason"]), ("failed", f"worker:{frozen['errorCode']}"))
                expect(f"{entry} {case['id']} published nothing", runs.output(record), None)
            else:
                expect(f"{entry} {case['id']} equals the frozen output", (record["status"], json.loads(runs.output(record) or b"null")), ("completed", frozen), record)
            rows.append({"entry": entry, "case": case["id"], "start": "repeat" if position else "first", "status": record["status"],
                         "reason": record["reason"], "wallSeconds": record["wallSeconds"], **record["usage"]})
    return rows


class Unreported(runner.Docker):
    """Hides the engine's own report of a memory kill, which can come late or never, and notes what it was."""

    def __init__(self):
        super().__init__()
        self.reported = {}

    def state(self, container):
        found = super().state(container)
        self.reported[container] = found["outOfMemory"]
        return {**found, "outOfMemory": False}


def memory(state, runs, image):
    request = json.loads((STUDIES / f"{FROZEN['monte-carlo']}-inputs.json").read_text())["cases"][2]["input"]
    request = {**request, "paths": 20_000, "steps": 1,
               "states": [{**request["states"][0], "id": f"state-{index}"} for index in range(8)],
               "correlation": [[int(row == column) for column in range(8)] for row in range(8)]}
    data = encode(request)
    fits = runs.go(make_spec(image, "monte-carlo", data, limits={"memoryBytes": 256 * MIB}), data)
    expect("memory-sensitive run fits in 256 MiB", fits["status"], "completed", fits)
    again = runs.go(make_spec(image, "monte-carlo", data, limits={"memoryBytes": 256 * MIB}), data)
    expect("same seed, same bytes", again["output"], fits["output"])
    print(f"    peak memory: {fits['usage']}", flush=True)
    tight = runs.go(make_spec(image, "monte-carlo", data, limits={"memoryBytes": 12 * MIB}), data)
    expect("the same run is killed at 12 MiB", (tight["status"], tight["reason"], runs.output(tight)), ("failed", "memory_limit", None))
    # The worker must name every kill by itself.
    engine = Unreported()
    repeated = Runs(state / "memory", engine)
    reasons = [repeated.go(make_spec(image, "monte-carlo", data, limits={"memoryBytes": 12 * MIB}), data)["reason"] for _ in range(MEMORY_KILLS)]
    missed = sum(not reported for reported in engine.reported.values())
    print(f"    memory kills the engine had not reported at the exit: {missed} of {len(engine.reported)}", flush=True)
    expect("every repeated kill is recorded as one of memory without the engine's report", reasons, ["memory_limit"] * MEMORY_KILLS)
    rows = [{"memoryLimit": record["spec"]["limits"]["memoryBytes"], "status": record["status"], "reason": record["reason"],
             "wallSeconds": record["wallSeconds"], **record["usage"]} for record in (fits, again, tight)]
    return {"runs": rows, "repeatedKills": {"attempts": len(engine.reported), "unreportedByEngine": missed}}


def isolation(runs, probe):
    def look(name, action="look", **limits):
        data = encode({"action": action, "name": name, "fill": 16 * MIB, "seed": None})
        record = runs.go(make_spec(probe, "runway", data, limits=limits), data)
        return record, json.loads(runs.output(record) or b"null")

    first, seen = look("first")
    expect("probe ran", (first["status"], first["reason"]), ("completed", None))
    expect("the workspace starts empty and is writable", (seen["workspace"], seen["leaveFile"]["ok"]), ([], True))
    for name in ("writeRoot", "writeTmp", "becomeRoot", "internet", "metadata", "host", "resolve", "engineSocket", "overfill"):
        expect(f"refused: {name}", seen[name]["ok"], False)
    expect("only the loopback interface exists", seen["interfaces"], ["lo"])
    expect("unprivileged", (seen["uid"], int(seen["capabilities"], 16), seen["noNewPrivileges"]), (10001, 0, "1"))
    expect("sees only its own process", seen["processes"], 1)
    given = {entry.split("=", 1)[0] for entry in probe["Config"]["Env"]} | {"HOME", "HOSTNAME", "PYTHONHASHSEED"}
    expect("no variable beyond the image's own", sorted(set(seen["environment"]) - given), [])
    expect("the next attempt sees no previous workspace", look("second")[1]["workspace"], [])
    crowd, seen_crowd = look("crowd", action="forks", processes=8)
    expect("process ceiling", (crowd["status"], seen_crowd["children"]), ("completed", 7))
    return seen


def ceilings(runs, probe):
    def go(action, **changes):
        data = encode({"action": action})
        if seconds := changes.pop("grantSeconds", None):
            changes["grantExpiresAt"] = time.time() + seconds
        return runs.go(make_spec(probe, "runway", data, **changes), data)

    for name, action, changes, reason in (
        ("wall time", "sleep", {"limits": {"wallSeconds": 2}}, "wall_limit"),
        ("CPU time", "spin", {"limits": {"cpuSeconds": 1}}, "worker_exit:137"),
        ("output size", "large_output", {}, "output_limit"),
        ("a truncated output", "short_output", {}, "output_incomplete"),
        ("output followed by a failure", "output_then_fail", {}, "worker_exit:3"),
        ("an error message with a value in it", "leak_error", {}, "worker_exit:1"),
        ("the grant running out", "sleep", {"grantSeconds": 3}, "grant_expired"),
    ):
        record = go(action, **changes)
        expect(f"stopped by {name}", (record["status"], record["reason"], runs.output(record)), ("failed", reason, None))
    expect("nothing stays reserved", runs.supervisor.reserved(), {"cpus": 0, "memoryBytes": 0})


def running(owner):
    return bool(subprocess.check_output(["docker", "ps", "--quiet", "--filter", f"label={runner.LABEL_OWNER}={owner}"], text=True).split())


def wait_until(condition, seconds=20):
    end = time.monotonic() + seconds
    while not condition():
        if time.monotonic() > end:
            raise SystemExit("FAILED: timed out waiting")
        time.sleep(0.1)


def interruptions(state, probe):
    data = encode({"action": "sleep"})
    runs = Runs(state / "cancel")
    spec, results = make_spec(probe, "runway", data), []
    thread = threading.Thread(target=lambda: results.append(runs.go(spec, data)))
    thread.start()
    wait_until(lambda: running(runs.supervisor.owner))
    expect("a running attempt holds its capacity", runs.supervisor.reserved()["memoryBytes"], LIMITS["memoryBytes"])
    runs.supervisor.cancel(spec["attemptId"])
    thread.join(30)
    expect("forced stop", (results[0]["status"], results[0]["reason"], running(runs.supervisor.owner)), ("failed", "cancelled", False))

    # A supervisor killed in the middle: its container is still running when the next one starts.
    folder, spec = state / "killed", make_spec(probe, "runway", data)
    child = os.fork()
    if child == 0:
        Runs(folder).go(spec, data)
        os._exit(0)
    owner = hashlib.sha256(str(folder.resolve()).encode()).hexdigest()[:32]
    wait_until(lambda: running(owner))
    os.kill(child, signal.SIGKILL)
    os.waitpid(child, 0)
    expect("the calculation outlives a killed supervisor", running(owner), True)
    runs = Runs(folder)
    expect("its capacity is still reserved", runs.supervisor.reserved()["memoryBytes"], LIMITS["memoryBytes"])
    recovered = runs.supervisor.recover()
    expect("the next supervisor stops it and releases the capacity",
           ([(r["status"], r["reason"]) for r in recovered], running(owner), runs.supervisor.reserved()["cpus"], runs.published),
           ([("failed", "supervisor_restarted")], False, 0, {}))
    try:
        runs.go(spec, data)
        raise SystemExit("FAILED: an attempt id was used twice")
    except runner.Refused as refusal:
        expect("the attempt id cannot run again", str(refusal), "attempt_already_used")

    class CannotRemove(runner.Docker):
        broken = True

        def remove(self, container):
            if self.broken:
                raise runner.EngineError("cannot remove")
            super().remove(container)

    engine = CannotRemove()
    runs = Runs(state / "cleanup", engine)
    spec = make_spec(probe, "runway", data, limits={"wallSeconds": 1})
    record = runs.go(spec, data)
    expect("a failed cleanup keeps the reservation", (record["status"], record["reserved"], running(runs.supervisor.owner)), ("stop_unconfirmed", True, True))
    expect("recovery cannot release it either while the container runs", runs.supervisor.recover()[0]["status"], "stop_unconfirmed")
    engine.broken = False
    recovered = runs.supervisor.recover()
    expect("once the stop is confirmed the capacity is released, and nothing was published",
           (recovered[0]["status"], recovered[0]["reason"], runs.supervisor.reserved()["cpus"], runs.published), ("failed", "wall_limit", 0, {}))


def main():
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--out", required=True, type=Path)
    parser.add_argument("--build-option", action="append", default=[], help="passed to docker build")
    arguments = parser.parse_args()
    image = build(arguments.build_option)
    with tempfile.TemporaryDirectory(prefix="gefi-calculation-") as temporary:
        state = Path(temporary)
        context = state / "probe"
        context.mkdir()
        (context / "probe.py").write_bytes((runner.HERE / "probe.py").read_bytes())
        (context / "Dockerfile").write_text("FROM gefi-calculation-check\nCOPY probe.py /app/worker.py\n")
        probe = build(["--pull=false"], "gefi-calculation-check-probe", "Dockerfile", context)
        try:
            runs = Runs(state / "main")
            report = {"schema": "gefi.isolated-calculation-check/v1", "sourceSha256": runner.source_digest(), "imageId": image["Id"],
                      "architecture": image["Architecture"], "engine": subprocess.check_output(["docker", "version", "--format", "{{.Server.Version}}"], text=True).strip(),
                      "host": f"{machine.system()} {machine.release()}", "limits": LIMITS,
                      "references": references(runs, image), "memory": memory(state, runs, image), "isolation": isolation(runs, probe)}
            ceilings(runs, probe)
            interruptions(state, probe)
        finally:
            subprocess.run(["docker", "image", "rm", "--force", "gefi-calculation-check-probe"], stdout=subprocess.DEVNULL, check=False)
    report["missingMeasurements"] = sum(row[key] is None for row in report["references"] if row["status"] == "completed" for key in ("cpuSeconds", "peakMemoryBytes"))
    arguments.out.mkdir(parents=True, exist_ok=True)
    (arguments.out / "isolated-calculation.json").write_text(json.dumps(report, indent=1) + "\n")
    print(f"PASS: report in {arguments.out}")


if __name__ == "__main__":
    sys.exit(main())
