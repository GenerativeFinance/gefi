from pathlib import Path
import tempfile
import unittest
import native_gate


class NativeGateTests(unittest.TestCase):
    def test_missing_required_implementation_is_blocked_with_zero_collection(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory)
            checks, _ = native_gate.run(path, path / "upstream", path / "wheels", path / "out")
            self.assertEqual(checks[0]["status"], "blocked")
            self.assertEqual(checks[0]["counts"]["collected"], 0)
            self.assertFalse(all(c["status"] == "passed" for c in checks))
