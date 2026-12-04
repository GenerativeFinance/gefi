"""Replay Session 04's reference studies for the reopened GF-M39, GF-M73 and GF-M75 slices."""
import json
from pathlib import Path
import unittest
from reference_study import replay

STUDIES = Path(__file__).with_name('reference_studies')
PROFILES = {
    'fund-cash-dispersion-2026-12-04': 8, 'execution-stress-2026-12-04': 8,
    'strategy-nonlinear-costs-2026-12-04': 7,
}


class Session04ReopenedReceiptTests(unittest.TestCase):
    def test_receipts_passed_and_replay_unchanged(self):
        for profile, count in PROFILES.items():
            with self.subTest(profile=profile):
                receipt = json.loads((STUDIES / f'{profile}-observed.json').read_text())
                self.assertEqual((receipt['status'], receipt['experimentStatus']), ('passed', 'not_run'))
                self.assertGreater(receipt['collectedMethods'], 0)
                self.assertEqual(len(replay(profile)), count)


if __name__ == '__main__':
    unittest.main()
