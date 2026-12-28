"""The isolated runner keeps a program in, and the escape check notices when a protection is missing (#1656).

Not collected by the hosted Python lane, which discovers only `test_*.py` and refuses skipped tests: GitHub's runners forbid
user namespaces to ordinary programs. Where they are forbidden these tests fail, they do not skip. Hosted CI checks the
receipt retained from this machine-dependent check instead. From `platform/ci`:

    PYTHONPATH=. python3 -B -m unittest tests.manual_intelligence_engineering_evaluation_isolated
"""
import subprocess
import unittest
from unittest.mock import patch

from intelligence.engineering_evaluation import isolated

REV = "a" * 40


class Contained(unittest.TestCase):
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
