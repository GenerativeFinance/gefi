"""The two hand-run tools for recorded model faults (#1236): replay.py --recorded and compare.py."""
import json
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

PLATFORM = Path(__file__).resolve().parents[2]
FAULTS = PLATFORM / "ci/financial-faults"
RECORD = json.loads((FAULTS / "gfm31-financed-startup.json").read_text())
INTEREST = next(f for f in RECORD["faults"] if f["id"] == "unpaid-interest-lost")


def run(tool, faults, *options):
    with tempfile.TemporaryDirectory() as folder:
        path = Path(folder) / "record.json"
        path.write_text(json.dumps({**RECORD, "faults": faults}))
        done = subprocess.run([sys.executable, str(FAULTS / tool), str(path), *options], capture_output=True, text=True)
    return done.returncode, done.stdout + done.stderr


class ReplayRecordedTests(unittest.TestCase):
    def test_the_record_holds(self):
        code, out = run("replay.py", RECORD["faults"], "--recorded", "--jobs", "2")
        self.assertEqual(code, 0, out)
        self.assertEqual([line.split(";")[0] for line in out.splitlines()],
                         ["control: clean", "unpaid-interest-lost: detected", "unpaid-fees-lost: detected"])

    def test_a_record_that_does_not_hold_fails(self):
        harmless = {**INTEREST, "new": INTEREST["old"] + "                # no change\n"}
        wrong = {"undetected": (harmless, "escaped"),
                 "stale": ({**INTEREST, "old": "not in the file"}, "record is stale"),
                 "failing control": ({**INTEREST, "old": INTEREST["old"], "new": INTEREST["old"],
                                      "expectedFailingTests": ["test_paid_opening_arrears.PaidOpeningArrears.test_renamed"]}, "control_failed")}
        for name, (fault, message) in wrong.items():
            with self.subTest(name):
                code, out = run("replay.py", [fault], "--recorded")
                self.assertEqual(code, 1, out)
                self.assertIn(message, out)

    def test_a_fault_that_breaks_the_setup_of_its_tests_is_detected(self):
        record = json.loads((FAULTS / "gfm06-credit-oracle.json").read_text())
        code, out = run("replay.py", [f for f in record["faults"] if f["id"] == "policy-equal-refused"], "--recorded")
        self.assertEqual(code, 0, out)
        self.assertIn("policy-equal-refused: detected", out)
        self.assertIn("Ran 0 tests", out)

    def test_a_test_that_cannot_be_loaded_does_not_hold(self):
        code, out = run("replay.py", [{**INTEREST, "expectedFailingTests": ["test_no_such_file.Missing.test_x"]}], "--recorded")
        self.assertEqual(code, 1, out)

    def test_a_record_without_tests_is_an_error_not_a_pass(self):
        code, out = run("replay.py", [{**INTEREST, "expectedFailingTests": [], "acceptedEscape": "x"}], "--recorded")
        self.assertNotEqual(code, 0, out)
        self.assertIn("names no test", out)


class CompareTests(unittest.TestCase):
    def compared(self, new, count="0"):
        control = next(f for f in RECORD["faults"] if f["id"] == "control")
        named = {**control, "expectedFailingTests": INTEREST["expectedFailingTests"]}
        return run("compare.py", [named, {**INTEREST, "expectedFailingTests": [], "new": new, "acceptedEscape": "claimed"}],
                   "--inputs", count)

    def test_a_wrong_claim_is_disproved_with_the_input(self):
        code, out = self.compared("")
        self.assertEqual(code, 1, out)
        self.assertIn("unpaid-interest-lost: NOT EQUIVALENT", out)
        self.assertIn('answer changed: {"function": "financed_startup_model", "input": {', out)

    def test_a_harmless_change_shows_no_difference(self):
        code, out = self.compared(INTEREST["old"] + "                # no change\n", "40")
        self.assertEqual(code, 0, out)
        self.assertIn("unpaid-interest-lost: no difference", out)
        self.assertRegex(out, r"'result': [1-9]")


if __name__ == "__main__":
    unittest.main()
