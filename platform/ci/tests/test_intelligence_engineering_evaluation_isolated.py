"""The isolated runner never falls back to the host, and its escape receipt is current (#1656).

`manual_intelligence_engineering_evaluation_isolated.py` holds the tests that need user namespaces.
"""
import json
from pathlib import Path
import subprocess
import unittest
from unittest.mock import patch

from intelligence.canonical import digest
from intelligence.engineering_evaluation import isolated
from intelligence.engineering_evaluation.common import Denied

REV = "a" * 40
RECEIPT = Path(isolated.__file__).parent / "evidence/escape-check.json"


class FailsClosed(unittest.TestCase):
    """These hold on every machine, with or without user namespaces."""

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

    def test_the_retained_receipt_is_for_this_runner(self):
        receipt = json.loads(RECEIPT.read_text())
        body = {key: value for key, value in receipt.items() if key != "digest"}
        self.assertEqual(receipt["digest"], digest(body))
        self.assertEqual(receipt["runner_sha256"], isolated.runner_sha256(), "the runner changed: run the manual tests and make a new receipt")
        self.assertEqual((receipt["state"], receipt["reason"], receipt["production_qualification"]), ("contained", None, "not_run"))
        self.assertEqual((len(receipt["inside"]), len(receipt["outside"])), (19, 10))
        self.assertNotIn(True, receipt["inside"].values())
        self.assertEqual(set(receipt["outside"].values()), {True})


if __name__ == "__main__":
    unittest.main()
