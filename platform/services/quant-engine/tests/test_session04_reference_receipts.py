"""Replay Session 04's versioned reference studies against their recorded receipts."""
import json
from pathlib import Path
import unittest
from reference_study import replay

STUDIES = Path(__file__).with_name('reference_studies')
PROFILES = {
    'value-low-vol-2026-12-04': 6, 'value-low-vol-analysis-2026-12-04': 6,
    'risk-parity-costs-2026-12-04': 6, 'risk-parity-realised-2026-12-04': 6,
    'boosted-alpha-2026-12-04': 7, 'boosted-alpha-evaluation-2026-12-04': 7,
    'sentiment-signal-2026-12-04': 6, 'sentiment-outcomes-2026-12-04': 7,
    'execution-sim-2026-12-04': 7, 'execution-policy-2026-12-04': 8,
    'alt-data-2026-12-04': 6, 'alt-data-panel-2026-12-04': 6,
    'strategy-construction-2026-12-04': 7, 'strategy-outcomes-2026-12-04': 7,
}


class Session04ReferenceReceiptTests(unittest.TestCase):
    def test_receipts_passed_and_replay_unchanged(self):
        for profile, count in PROFILES.items():
            with self.subTest(profile=profile):
                receipt = json.loads((STUDIES / f'{profile}-observed.json').read_text())
                self.assertEqual((receipt['status'], receipt['experimentStatus']), ('passed', 'not_run'))
                self.assertGreater(receipt['collectedMethods'], 0)
                self.assertEqual(len(replay(profile)), count)


if __name__ == '__main__':
    unittest.main()
