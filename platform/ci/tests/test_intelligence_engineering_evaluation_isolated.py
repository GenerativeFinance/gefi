"""The isolated runner keeps a program in, and the escape check notices when a protection is missing (#1656)."""
import functools
import subprocess
import unittest
from unittest.mock import patch

from intelligence.engineering_evaluation import isolated
from intelligence.engineering_evaluation.common import Denied

REV = "a" * 40


@functools.cache
def refusal():
    """Why this machine can't isolate, or None. Some systems forbid user namespaces."""
    try:
        isolated.run({"main.py": b"pass"}, "main.py")
    except Denied as error:
        return str(error)
    return None


class FailsClosed(unittest.TestCase):
    """These hold on every machine, with or without namespaces."""

    def test_nothing_runs_when_a_setup_step_fails(self):
        broken = isolated._SETUP.replace('must(libc.umount2(b"/old", 2)', 'must(libc.umount2(b"/missing", 2)')
        for change in ({"_UNSHARE": ("/usr/bin/false",)}, {"_UNSHARE": ("/usr/bin/gefi-missing",)}, {"_SETUP": broken},
                       {"PYTHON": "/usr/bin/gefi-missing"}):
            with self.subTest(change=list(change)), patch.multiple(isolated, **change):
                with self.assertRaisesRegex(Denied, "isolation_unavailable"):
                    isolated.run({"main.py": b"print('ran')"}, "main.py")

    def test_a_machine_without_isolation_is_reported_as_blocked(self):
        with patch.object(isolated, "run", side_effect=Denied("isolation_unavailable")):
            report = isolated.escape_check(REV)
        self.assertEqual((report["state"], report["reason"], report["inside"], report["production_qualification"]),
                         ("blocked", "isolation_unavailable", {}, "not_run"))

    def test_an_attempt_that_does_not_work_outside_proves_nothing(self):
        inside = b'{"read a host file": "FileNotFoundError", "extra": "OSError"}'
        with patch.object(isolated, "run", return_value={"state": "exited", "exit_code": 0, "output": inside}), \
                patch.object(isolated.subprocess, "run", return_value=subprocess.CompletedProcess([], 0, b'{"read a host file": "Error"}')):
            self.assertEqual(isolated.escape_check(REV)["state"], "not_contained")

    def test_programs_and_limits_outside_the_contract_are_refused(self):
        for files, main in (({}, "main.py"), ({"main.py": "text"}, "main.py"), ({"../main.py": b""}, "../main.py"),
                            ({"/etc/main.py": b""}, "/etc/main.py"), ({"main.py": bytes(isolated.MAX_INPUT_BYTES + 1)}, "main.py")):
            with self.subTest(main=main), self.assertRaises(Denied):
                isolated.run(files, main)
        for limits in ({"seconds": 0}, {"seconds": 61}, {"memory_bytes": 1}, {"output_bytes": 2**30}):
            with self.subTest(limits=limits), self.assertRaises(Denied):
                isolated.run({"main.py": b""}, "main.py", **limits)


class Contained(unittest.TestCase):
    def setUp(self):
        if refusal():
            self.skipTest(f"this machine refuses namespaces: {refusal()}")

    def program(self, source, **limits):
        return isolated.run({"main.py": source.encode()}, "main.py", **limits)

    def test_every_attempt_fails_inside_and_works_outside(self):
        report = isolated.escape_check(REV)
        self.assertEqual(report["state"], "contained", report)
        self.assertEqual((len(report["inside"]), len(report["outside"])), (19, 10))

    def test_the_check_notices_each_missing_protection(self):
        def without(line):
            self.assertEqual(isolated._SETUP.count(line), 1, line)
            return {"_SETUP": isolated._SETUP.replace(line, "pass")}

        def sharing(option):
            return {"_UNSHARE": tuple(part for part in isolated._UNSHARE if part != option)}
        for change, attempt in (
                (sharing("--net"), "connect to a host port"),
                (sharing("--pid"), "signal a host process"),
                ({"_SETUP": isolated._SETUP.replace("range(64)", "range(0)").replace("must(libc.capset(", "(lambda *_: None)((")},
                 "mount a file system"),
                (without('read_only(new + "/work")'), "write to its own inputs"),
                (without('must(libc.mount(None, b"/", None, ctypes.c_ulong(0x20 | 0x1 | 0x2 | 0x4), None), "root_read_only")'),
                 "write to its root folder"),
                (without("resource.setrlimit(resource.RLIMIT_AS, (memory, memory))"), "use more memory than allowed")):
            with self.subTest(attempt), patch.multiple(isolated, **change):
                report = isolated.escape_check(REV)
                self.assertEqual((report["state"], report["inside"].get(attempt)), ("not_contained", True), report)

    def test_time_and_output_are_limited(self):
        self.assertEqual(self.program("import time; time.sleep(60)", seconds=1)["state"], "timed_out")
        self.assertNotEqual(self.program("while True: pass", seconds=1)["exit_code"], 0)
        flood = self.program("while True: print('x' * 1000)", output_bytes=100)
        self.assertEqual((flood["state"], flood["output"]), ("output_limit", b"x" * 100))

    def test_a_program_gets_its_inputs_and_returns_its_result(self):
        result = isolated.run({"main.py": b"print(open('/work/data/in.txt').read()); raise SystemExit(3)", "data/in.txt": b"given"}, "main.py")
        self.assertEqual(result, {"state": "exited", "exit_code": 3, "output": b"given\n"})

    def test_nothing_it_started_outlives_it(self):
        mark = "4242.125"
        self.program(f"import os, time\nif os.fork() == 0:\n  os.setsid()\n  os.execv('/usr/bin/sleep', ['sleep', '{mark}'])\ntime.sleep(0.3)")
        listed = subprocess.run(["ps", "-eo", "args"], capture_output=True, text=True, check=True).stdout
        self.assertNotIn(f"sleep {mark}", listed)


if __name__ == "__main__":
    unittest.main()
