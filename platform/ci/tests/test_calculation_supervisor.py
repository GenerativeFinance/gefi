"""The isolated calculation runner (#1521), without a container engine. check_container.py tests the real container."""
import hashlib
import importlib.util
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import threading
import unittest
from unittest import mock

PLATFORM = Path(__file__).resolve().parents[2]
FOLDER = PLATFORM / "services/calculation-supervisor"
STUDIES = PLATFORM / "services/quant-engine/tests/reference_studies"
_spec = importlib.util.spec_from_file_location("calculation_supervisor", FOLDER / "supervisor.py")
runner = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(runner)

MIB = 2**20
IMAGE = "sha256:" + "a" * 64
PROFILE = {"cpus": 1, "cpuSeconds": 60, "memoryBytes": 256 * MIB, "workspaceBytes": 8 * MIB, "wallSeconds": 60, "outputBytes": MIB,
           "processes": 32, "inputBytes": MIB, "grantSeconds": 300, "totalCpus": 2, "totalMemoryBytes": 256 * MIB}
LIMITS = {"cpus": 1, "cpuSeconds": 30, "memoryBytes": 128 * MIB, "workspaceBytes": MIB, "wallSeconds": 30, "outputBytes": MIB, "processes": 16}
NOW = 1_000_000.0
RUNWAY = json.dumps(json.loads((STUDIES / "runway-2026-12-04-inputs.json").read_text())["cases"][0]["input"]).encode()


class Engine(runner.Docker):
    """Runs the real worker as a plain process, so everything except the container's own limits is exercised."""

    def __init__(self, program=None):
        self.program = program or [sys.executable, "-c", "import sys; sys.path[:0] = [%r, %r]; import worker; sys.exit(worker.supervised(lambda: worker.main(sys.argv[1])))"
                                   % (str(FOLDER), str(PLATFORM / "services/quant-engine"))]
        self.containers, self.removable, self.calls, self.exit, self.oom = {}, True, [], 0, False

    def image(self, image):
        return {"id": image, "architecture": "amd64", "labels": {runner.LABEL_SOURCE: runner.source_digest()}, "volumes": {}}

    def create(self, name, owner, spec):
        self.calls.append("create")
        self.containers[name] = spec

    def start(self, container):
        self.process = subprocess.Popen([*self.program, self.containers[container]["entry"]], stdin=subprocess.PIPE,
                                        stdout=subprocess.PIPE, stderr=subprocess.PIPE)
        return self.process

    def state(self, container):
        code = self.process.poll()
        return {"running": code is None, "exitCode": code or 0, "outOfMemory": self.oom, "pid": 0}

    def usage(self, container):
        return {"cpuSeconds": None, "peakMemoryBytes": None}

    def remove(self, container):
        if not self.removable:
            raise runner.EngineError("no")
        self.containers.pop(container, None)

    def owned(self, owner):
        return set(self.containers)


def make(data=RUNWAY, **changes):
    entry = runner.ENTRIES[changes.get("entry", "runway")]
    return {"attemptId": "attempt-1", "jobId": "job-1", "environment": "staging", "image": IMAGE, "architecture": "amd64",
            "sourceSha256": runner.source_digest(), "entry": "runway", "modelVersion": entry["version"], "inputSha256": hashlib.sha256(data).hexdigest(),
            "inputBytes": len(data), "seed": None, "rounding": entry["rounding"], "tolerance": entry["tolerance"], "limits": dict(LIMITS),
            "grantExpiresAt": NOW + 200, **changes}


class SupervisorTest(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.folder, self.now, self.published = Path(folder.name), NOW, []

    def open(self, engine=None, environment="staging", **profile):
        supervisor = runner.Supervisor(self.folder, environment, {**PROFILE, **profile}, engine=engine or Engine(), clock=lambda: self.now)
        self.addCleanup(supervisor.close)
        return supervisor

    def run_one(self, supervisor, spec=None, data=RUNWAY):
        return supervisor.run(spec or make(data), data, lambda record, output: self.published.append((record, output)))

    def test_a_completed_attempt_publishes_the_whole_output_once_after_the_stop(self):
        engine = Engine()
        supervisor = self.open(engine)
        seen = []
        record = supervisor.run(make(), RUNWAY, lambda record, output: seen.append((record["status"], dict(engine.containers), output)))
        self.assertEqual((record["status"], record["reason"], record["reserved"]), ("completed", None, False))
        ((status, containers, output),) = seen
        self.assertEqual((status, containers), ("publishing", {}))
        self.assertEqual(json.loads(output), json.loads((STUDIES / "runway-2026-12-04-observed.json").read_text())["cases"][0]["observed"])
        self.assertEqual(record["output"], {"sha256": hashlib.sha256(output).hexdigest(), "bytes": len(output)})
        self.assertEqual(supervisor.record("attempt-1"), record)

    def test_anything_unpinned_or_different_is_refused_before_a_container_exists(self):
        engine = Engine()
        supervisor = self.open(engine)
        monte = json.dumps({"seed": "42"}).encode()
        cases = {
            "spec_fields": {**make(), "network": "bridge"}, "spec_identity": make(attemptId="../x"),
            "environment_mismatch": make(environment="preview"), "image_unpinned": make(image="gefi-calculation:latest"),
            "build_unpinned": make(architecture="any"), "workload_unsupported": make(modelVersion="x") | {"entry": "shell"},
            "workload_pins": make(modelVersion="runway-0.9.0"), "input_digest": make(inputSha256="0" * 64),
            "seed_mismatch": make(seed="7"), "limit_fields": make(limits={**LIMITS, "gpu": 1}),
            "limit_value": make(limits={**LIMITS, "wallSeconds": 0}), "over_profile": make(limits={**LIMITS, "memoryBytes": 257 * MIB}),
            "grant_expired": make(grantExpiresAt=NOW),
        }
        for reason, spec in cases.items():
            with self.subTest(reason), self.assertRaises(runner.Refused) as refusal:
                self.run_one(supervisor, spec)
            self.assertEqual(str(refusal.exception), reason)
        for reason, spec, data in (("workload_pins", make(rounding="up"), RUNWAY), ("workload_pins", make(tolerance="1e-6"), RUNWAY),
                                   ("seed_mismatch", make(monte, entry="monte-carlo", seed="43"), monte), ("input_json", make(b"{"), b"{"),
                                   ("limit_value", make(limits={**LIMITS, "cpus": True}), RUNWAY),
                                   ("limit_value", make(limits={**LIMITS, "cpus": float("nan")}), RUNWAY),
                                   ("grant_expired", make(grantExpiresAt=NOW + 301), RUNWAY)):
            with self.subTest(reason), self.assertRaisesRegex(runner.Refused, f"^{reason}$"):
                self.run_one(supervisor, spec, data)
        self.assertEqual((engine.calls, supervisor.records(), self.published), ([], [], []))

    def test_an_image_that_is_not_the_pinned_build_is_refused(self):
        for change in ({"labels": {}}, {"labels": {runner.LABEL_SOURCE: "0" * 64}}, {"architecture": "arm64"}, {"volumes": {"/data": {}}},
                       {"id": "sha256:" + "b" * 64}):
            with self.subTest(change):
                engine = Engine()
                found = {**engine.image(IMAGE), **change}
                engine.image = lambda _, found=found: found
                supervisor = self.open(engine)
                with self.assertRaisesRegex(runner.Refused, "^image_mismatch$"):
                    self.run_one(supervisor)
                self.assertEqual(engine.calls, [])
                supervisor.close()

    def test_production_is_not_an_environment_and_a_state_directory_serves_only_one(self):
        with self.assertRaisesRegex(runner.Refused, "environment_unapproved"):
            self.open(environment="production")
        first = self.open()
        with self.assertRaisesRegex(runner.Refused, "supervisor_already_running"):
            self.open()
        first.close()
        with self.assertRaisesRegex(runner.Refused, "environment_mismatch"):
            self.open(environment="preview")

    def test_capacity_is_reserved_atomically_and_an_attempt_id_is_used_once(self):
        engine, supervisor = Engine([sys.executable, "-c", "import time; time.sleep(60)"]), None
        supervisor = self.open(engine, totalMemoryBytes=128 * MIB)
        results, refused = [], []
        thread = threading.Thread(target=lambda: results.append(self.run_one(supervisor)))
        thread.start()
        while not (supervisor.record("attempt-1") or {}).get("status") == "running":
            pass
        for attempt in ("attempt-1", "attempt-2"):
            with self.assertRaises(runner.Refused) as refusal:
                self.run_one(supervisor, make(attemptId=attempt))
            refused.append(str(refusal.exception))
        self.assertEqual(refused, ["attempt_already_used", "capacity_reserved"])
        self.assertTrue(supervisor.cancel("attempt-1"))
        thread.join(20)
        self.assertEqual((results[0]["reason"], supervisor.reserved(), self.published), ("cancelled", {"cpus": 0, "memoryBytes": 0}, []))
        self.assertFalse(supervisor.cancel("attempt-1"))

    def test_partial_oversized_trailing_or_failed_output_is_never_published(self):
        body = "import sys; sys.stdin.buffer.readline(); w = sys.stdout.buffer.write; "
        for name, (code, reason) in {
            "short": ("w(b'10\\nabc')", "output_incomplete"), "none": ("pass", "output_missing"), "no length": ("w(b'{}\\n')", "output_missing"),
            "large": ("w(b'99999999\\n')", "output_limit"), "trailing": ("w(b'2\\n{}x')", "output_trailing"),
            "exit code": ("w(b'2\\n{}'); sys.exit(4)", "worker_exit:4"),
            "message": ("print('customer 12', file=sys.stderr); sys.exit(1)", "worker_exit:1"),
            "code": ("print('STALE_INPUT', file=sys.stderr); sys.exit(2)", "worker:STALE_INPUT"),
        }.items():
            with self.subTest(name):
                supervisor = self.open(Engine([sys.executable, "-c", body + code]))
                record = self.run_one(supervisor, make(attemptId=name.replace(" ", "-")))
                self.assertEqual((record["status"], record["reason"], record["reserved"], record["output"]), ("failed", reason, False, None))
                supervisor.close()
        self.assertEqual(self.published, [])

    def test_a_memory_kill_or_an_expired_grant_wins_over_a_complete_output(self):
        engine = Engine()
        engine.oom = True
        supervisor = self.open(engine)
        self.assertEqual(self.run_one(supervisor)["reason"], "memory_limit")
        engine.oom = False
        original = engine.remove

        def slow_remove(container):
            self.now = NOW + 500  # The grant runs out while the container is being stopped.
            original(container)
        engine.remove = slow_remove
        self.assertEqual(self.run_one(supervisor, make(attemptId="late"))["reason"], "grant_expired")
        self.assertEqual(self.published, [])

    def test_the_worker_names_a_memory_kill_that_the_engine_does_not_report(self):
        program = ("import os, sys; sys.path.insert(0, %r); import worker; worker.memory_kills = lambda: %d; "
                   "sys.exit(worker.supervised(lambda: %s))")
        kill = "os.kill(os.getpid(), 9)"
        for name, kills, run, reason in (("memory", 1, kill, "memory_limit"), ("another kill", 0, kill, "worker_exit:137"),
                                         ("a failure after a kill elsewhere", 1, "4", "worker_exit:4"),
                                         ("another signal", 1, "os.kill(os.getpid(), 15)", "worker_exit:143")):
            with self.subTest(name):
                supervisor = self.open(Engine([sys.executable, "-c", program % (str(FOLDER), kills, run)]))
                record = self.run_one(supervisor, make(attemptId=name.replace(" ", "-")))
                self.assertEqual((record["status"], record["reason"], record["output"]), ("failed", reason, None))
                supervisor.close()
        self.assertEqual(self.published, [])

    def test_the_container_check_tells_a_run_that_never_answered_from_one_that_did_not_stop(self):
        sys.path.insert(0, str(FOLDER))
        self.addCleanup(sys.path.remove, str(FOLDER))
        spec = importlib.util.spec_from_file_location("calculation_check_container", FOLDER / "check_container.py")
        check = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(check)
        for number, (answer, reason) in enumerate((("", "wall_limit"), ("print(2); print('{}', end='', flush=True); ", "did_not_exit"))):
            with self.subTest(reason), mock.patch.object(runner, "STOP_SECONDS", 1):
                supervisor = self.open(Engine([sys.executable, "-c", f"import time; {answer}time.sleep(60)"]))
                record = self.run_one(supervisor, make(attemptId=f"slow-{number}", limits={**LIMITS, "wallSeconds": 1}))
                supervisor.close()
                with self.assertRaises(SystemExit) as failure:
                    check.expect("a case", (record["status"], None), ("completed", {}), record)
                self.assertIn(f"\n  supervisor: {{'status': 'failed', 'reason': '{reason}', 'wallSeconds': {record['wallSeconds']}, 'usage': ", str(failure.exception))

    def test_cpu_over_the_ceiling_is_refused_even_if_the_kernel_did_not_stop_it(self):
        engine = Engine()
        engine.usage = lambda _: {"cpuSeconds": 31.0, "peakMemoryBytes": 1}  # Several processes, each under its own limit.
        record = self.run_one(self.open(engine))
        self.assertEqual((record["status"], record["reason"], self.published), ("failed", "cpu_limit", []))

    def test_an_unconfirmed_stop_keeps_the_capacity_and_publishes_nothing(self):
        engine = Engine()
        engine.removable = False
        supervisor = self.open(engine)
        record = self.run_one(supervisor)
        self.assertEqual((record["status"], record["reason"], record["reserved"]), ("stop_unconfirmed", "completed_but_not_stopped", True))
        supervisor.close()
        supervisor = self.open(engine)  # A restart does not release it either.
        self.assertEqual(supervisor.recover()[0]["status"], "stop_unconfirmed")
        self.assertEqual(supervisor.reserved()["memoryBytes"], 128 * MIB)
        engine.removable = True
        self.assertEqual([(r["status"], r["reserved"]) for r in supervisor.recover()], [("failed", False)])
        self.assertEqual((supervisor.recover(), self.published), ([], []))

    def test_an_engine_that_does_not_answer_counts_as_still_running(self):
        engine = Engine()

        def silent(_):
            raise runner.EngineError("timeout")
        engine.owned = silent
        self.assertEqual(self.run_one(self.open(engine))["status"], "stop_unconfirmed")

    def test_a_failed_publication_is_recorded_and_an_interrupted_one_is_unknown(self):
        supervisor = self.open()

        def refuse(record, output):
            raise ValueError("customer 12")
        record = supervisor.run(make(), RUNWAY, refuse)
        self.assertEqual((record["status"], record["reason"], record["reserved"]), ("failed", "publication_failed", False))

        def die(record, output):
            raise KeyboardInterrupt
        with self.assertRaises(KeyboardInterrupt):
            supervisor.run(make(attemptId="attempt-2"), RUNWAY, die)
        supervisor.close()
        self.assertEqual([(r["spec"]["attemptId"], r["status"]) for r in self.open().recover()], [("attempt-2", "publication_unknown")])

    def test_the_container_command_shares_nothing_with_the_host(self):
        calls = []
        engine = runner.Docker()
        engine._run = lambda *arguments: calls.append(list(arguments))
        engine.create("name", "owner", make())
        (command,) = calls
        pairs = set(zip(command, command[1:]))
        for pair in (("--network", "none"), ("--ipc", "none"), ("--cap-drop", "ALL"), ("--security-opt", "no-new-privileges"), ("--user", "10001:10001"),
                     ("--log-driver", "none"), ("--pull", "never"), ("--memory", str(128 * MIB)), ("--memory-swap", str(128 * MIB)),
                     ("--pids-limit", "16"), ("--ulimit", "cpu=30"), ("--restart", "no")):
            self.assertIn(pair, pairs)
        self.assertIn("--read-only", command)
        self.assertEqual(command[-2:], [IMAGE, "runway"])
        for flag in ("--volume", "-v", "--mount", "--privileged", "--device", "--publish", "--env-file", "--volumes-from", "--pid"):
            self.assertNotIn(flag, command)
        self.assertEqual([value for flag, value in pairs if flag == "--env"], ["PYTHONHASHSEED=0"])
        for private in ("job-1", "attempt-1"):
            self.assertNotIn(private, " ".join(command))

    def test_every_registered_calculation_has_a_seed_rounding_and_tolerance_statement(self):
        sys.path.insert(0, str(PLATFORM / "services/quant-engine"))
        self.addCleanup(sys.path.pop, 0)
        for name, entry in runner.ENTRIES.items():
            with self.subTest(name):
                self.assertEqual(set(entry), {"module", "function", "version", "seedPath", "rounding", "tolerance"})
                source = (PLATFORM / f"services/quant-engine/gefi_quant/{entry['module']}.py").read_text()
                self.assertIn(f"def {entry['function']}(", source)
                self.assertIn(entry["version"], source)
                self.assertEqual("seed" in source.lower(), entry["seedPath"] is not None)


if __name__ == "__main__":
    unittest.main()
