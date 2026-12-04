"""GF-M22 versioned Session 02 reference study: hand-derived checks replay against the exact archive."""
import json
from pathlib import Path
import unittest
from reference_study import replay

PROFILE = 'accretion-dilution-2026-12-04'


class AccretionDilutionReferenceStudyTests(unittest.TestCase):
    def test_versioned_reference_study_replays_exactly(self):
        self.assertEqual(len(replay(PROFILE)), 8)

    def test_declared_checks_and_controlled_rejections(self):
        spec = json.loads((Path(__file__).parent / 'reference_studies' / f'{PROFILE}-inputs.json').read_text())
        self.assertEqual(sum(len(case['checks']) for case in spec['cases']), 33)
        self.assertEqual(sum(any(check['path'] == 'errorCode' for check in case['checks']) for case in spec['cases']), 1)


if __name__ == '__main__':
    unittest.main()
