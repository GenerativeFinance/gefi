"""The frozen study of fund-cash-model-1.0.0, with hand-derived cash, multiples and rates (#151)."""
import json
import unittest

from reference_study import ROOT, execute, replay

STUDY = 'fund-cash-model-2026-12-27'


class FundCashModelStudy(unittest.TestCase):
    def test_every_hand_check_holds_and_the_archive_replays(self):
        self.assertEqual(len(replay(STUDY)), 8)

    def test_a_wrong_expectation_fails(self):
        spec = json.loads((ROOT / 'reference_studies' / f'{STUDY}-inputs.json').read_text())
        spec['cases'][0]['checks'][0]['expected'] = '34001'
        with self.assertRaises(AssertionError):
            execute(spec)


if __name__ == '__main__':
    unittest.main()
