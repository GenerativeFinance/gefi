"""Replay Session 04's slice-3 reference studies for Session 03 models (GF-M33..GF-M41)."""
import json
from pathlib import Path
import unittest
from reference_study import replay

STUDIES = Path(__file__).with_name('reference_studies')
PROFILES = {
    'vc-portfolio-attribution-2026-12-04': 8, 'cap-table-retirement-2026-12-04': 7,
    'waterfall-checks-2026-12-04': 8, 'conversion-scenarios-2026-12-04': 7,
    'follow-on-portfolio-2026-12-04': 8, 'fund-cash-stress-2026-12-04': 8,
    'fund-fx-2026-12-04': 8, 'capital-budgeting-dates-2026-12-04': 8,
}


class Session04SliceThreeReceiptTests(unittest.TestCase):
    def test_receipts_passed_and_replay_unchanged(self):
        for profile, count in PROFILES.items():
            with self.subTest(profile=profile):
                receipt = json.loads((STUDIES / f'{profile}-observed.json').read_text())
                self.assertEqual((receipt['status'], receipt['experimentStatus']), ('passed', 'not_run'))
                self.assertGreater(receipt['collectedMethods'], 0)
                self.assertEqual(len(replay(profile)), count)


if __name__ == '__main__':
    unittest.main()
