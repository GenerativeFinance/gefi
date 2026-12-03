from pathlib import Path
import tempfile
import unittest
import native_gate


class NativeGateTests(unittest.TestCase):
    def test_owner_gate_counts_distinguish_failures_skips_and_incomplete_logs(self):
        transcript = ("test_proof (test_adapter.NativeTests.test_proof) ... ok\n"
                      "test_context (test_adapter.NativeTests.test_context) ... FAIL\n"
                      "test_key (test_adapter.NativeTests.test_key) ... skipped 'backend missing'\n")
        self.assertEqual(native_gate.owner_gate_counts(transcript, 3),
                         {"collected": 3, "passed": 1, "failed": 1, "skipped": 1})
        self.assertIsNone(native_gate.owner_gate_counts(transcript, 4))

    def test_missing_required_implementation_is_blocked_with_zero_collection(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory)
            checks, _ = native_gate.run(path, path / "upstream", path / "wheels", path / "out")
            self.assertEqual(checks[0]["status"], "blocked")
            self.assertEqual(checks[0]["counts"]["collected"], 0)
            self.assertFalse(all(c["status"] == "passed" for c in checks))


    def test_public_proof_requires_all_named_negative_outcomes(self):
        cases = dict.fromkeys(native_gate.PUBLIC_OUTCOMES, True)
        self.assertTrue(native_gate.complete_public_outcomes(cases))
        self.assertFalse(native_gate.complete_public_outcomes({"genuine_positive": True}))
        self.assertFalse(native_gate.complete_public_outcomes({**cases, "wrong_output": "true"}))
        self.assertFalse(native_gate.complete_public_outcomes({**cases, "wrong_output": False}))
