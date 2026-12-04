"""Replay Session 04's follow-up reference studies for Session 03 models (GF-M33..GF-M41)."""
import json
from pathlib import Path
import unittest
from reference_study import replay

STUDIES = Path(__file__).with_name('reference_studies')
PROFILES = {
    'vc-portfolio-s04-2026-12-04': 7, 'vc-portfolio-net-2026-12-04': 8,
    'cap-table-s04-2026-12-04': 8, 'cap-table-ledger-2026-12-04': 7,
    'waterfall-s04-2026-12-04': 8, 'waterfall-grid-2026-12-04': 8,
    'conversion-s04-2026-12-04': 7, 'conversion-settlement-2026-12-04': 8,
    'follow-on-s04-2026-12-04': 7, 'follow-on-preferred-2026-12-04': 8,
    'fund-cash-s04-2026-12-04': 6, 'fund-cash-scenarios-2026-12-04': 6,
    'fund-performance-s04-2026-12-04': 6, 'fund-pme-2026-12-04': 8,
    'capital-budgeting-s04-2026-12-04': 7, 'capital-budgeting-sensitivity-2026-12-04': 8,
}


class Session04FollowUpReceiptTests(unittest.TestCase):
    def test_receipts_passed_and_replay_unchanged(self):
        for profile, count in PROFILES.items():
            with self.subTest(profile=profile):
                receipt = json.loads((STUDIES / f'{profile}-observed.json').read_text())
                self.assertEqual((receipt['status'], receipt['experimentStatus']), ('passed', 'not_run'))
                self.assertGreater(receipt['collectedMethods'], 0)
                self.assertEqual(len(replay(profile)), count)


if __name__ == '__main__':
    unittest.main()
