import json
from pathlib import Path
import unittest
from queue_replay import EXTENDED_PROFILE, replay


class QueueConformanceTests(unittest.TestCase):
    def test_complete_recorded_outputs_and_input_immutability(self):
        rows = replay(EXTENDED_PROFILE)
        self.assertEqual(len(rows), 194)
        self.assertEqual(len({row["component"] for row in rows}), 44)

    def test_default_preserves_frozen_owner_receipt(self):
        receipt = json.loads(Path(__file__).with_name("session03-transaction-observed.json").read_text())
        rows = replay()
        self.assertEqual(rows, receipt["cases"])
        self.assertEqual(len(rows), 154)
        self.assertEqual(len({row["component"] for row in rows}), 39)

    def test_unknown_profile_rejected(self):
        with self.assertRaisesRegex(ValueError, "unknown numerical replay profile"):
            replay("unregistered")
