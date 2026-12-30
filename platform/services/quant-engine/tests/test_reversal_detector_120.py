"""reversal-detector-1.2.0 (#166): its hand-calculated study, and what differs from 1.1.0. Made-up prices only."""
import copy
import json
import unittest
from pathlib import Path

from gefi_quant.reversal_detector_110 import reversal_detector as detector_110
from gefi_quant.reversal_detector_120 import reversal_detector
from reference_study import execute
from test_reversal_detector import config, zigzag

SPEC = json.loads((Path(__file__).parent / 'reference_studies/reversal-detector-120-2026-12-29-inputs.json').read_text())
CASES = {case['id']: case['input'] for case in SPEC['cases']}


def both(name):
    return detector_110(copy.deepcopy(CASES[name])), reversal_detector(copy.deepcopy(CASES[name]))


class ReversalDetector120(unittest.TestCase):
    def test_every_hand_check_holds(self):
        self.assertEqual(len(execute(SPEC)), 10)

    def test_binary_rounding_hid_turns(self):
        old, new = both('turns_of_exactly_ten_percent')
        self.assertEqual([label['bar'] for label in new['labels']], [3, 4, 11, 13])
        self.assertLess(len(old['labels']), 4)

    def test_the_median_of_two_values(self):
        old, new = both('middle_of_two_values')
        self.assertEqual((old['evaluation']['leadLag']['median'], new['evaluation']['leadLag']['median']), (0, -0.5))

    def test_the_rate_is_that_of_each_direction(self):
        c = config(zigzag())
        rate = reversal_detector(c)['trainingBaseRate']
        # Training days 4 to 26 with a turn on days 6 (top), 12 (bottom), 18 (top) and 24 (bottom).
        self.assertEqual((rate['bars'], rate['top'], rate['bottom']), (23, 2 / 23, 2 / 23))
        self.assertEqual(detector_110(c)['trainingBaseRate'], 4 / 23)

    def test_an_outcome_after_the_training_period_is_not_counted(self):
        c = config(zigzag())
        c['partitions'] = [{'id': 'a', 'role': 'train', 'start': 3, 'end': 10}, {'id': 'b', 'role': 'test', 'start': 42, 'end': 60}]
        # The top of day 6 is confirmed on day 10. Its window ends on day 12.
        self.assertEqual(detector_110(c)['trainingBaseRate'], 0)
        self.assertIsNone(reversal_detector(c)['trainingBaseRate'])
        c['partitions'][0]['end'] = 13
        self.assertEqual(reversal_detector(c)['trainingBaseRate'], {'bars': 3, 'top': 1 / 3, 'bottom': 0})

    def test_nothing_else_changes(self):
        # Moves of a few whole units: binary rounding hides nothing here, and all matches are on time.
        c = config(zigzag())
        old, new = detector_110(c), reversal_detector(c)
        self.assertEqual((old.pop('modelVersion'), new.pop('modelVersion')), ('reversal-detector-1.1.0', 'reversal-detector-1.2.0'))
        for out in (old, new):
            out.pop('trainingBaseRate')
            out['evaluation']['baselines'].pop('trainingBaseRateBrier')
        self.close(old, new)

    def close(self, a, b, path=''):
        if isinstance(a, dict):
            self.assertEqual(a.keys(), b.keys(), path)
            for key in a:
                self.close(a[key], b[key], f'{path}.{key}')
        elif isinstance(a, list):
            self.assertEqual(len(a), len(b), path)
            for i, pair in enumerate(zip(a, b)):
                self.close(*pair, f'{path}[{i}]')
        elif type(a) is float or type(b) is float:
            self.assertAlmostEqual(a, b, 12, path)
        else:
            self.assertEqual(a, b, path)

    def test_the_order_of_the_partitions_changes_nothing(self):
        c = config(zigzag())
        c['partitions'] = [{'id': 'a', 'role': 'train', 'start': 0, 'end': 24}, {'id': 'b', 'role': 'test', 'start': 36, 'end': 48}, {'id': 'c', 'role': 'test', 'start': 48, 'end': 60}]
        c['signals'] = [{'direction': 'top' if i < 48 else 'bottom', 'probability': '0.9'} for i in range(72)]
        turned = {**c, 'partitions': c['partitions'][::-1]}
        first, second = reversal_detector(c), reversal_detector(turned)
        self.assertEqual(first['evaluation'], second['evaluation'])
        self.assertEqual([trade['signalBar'] for trade in second['evaluation']['trades']], list(range(36, 60)))
        self.assertNotEqual(*(detector_110(request)['evaluation']['overall']['maxDrawdown'] for request in (c, turned)))

    def test_the_request_is_not_changed(self):
        c = copy.deepcopy(CASES['turns_of_exactly_ten_percent'])
        reversal_detector(c)
        self.assertEqual(c, CASES['turns_of_exactly_ten_percent'])

    def test_a_probability_of_one_is_in_the_last_bin(self):
        c = copy.deepcopy(CASES['turns_of_exactly_ten_percent'])
        c['signals'][11]['probability'] = '1'
        self.assertEqual([row['count'] for row in reversal_detector(c)['evaluation']['calibration']], [0, 4])

    def test_the_nearest_turn_is_matched_and_the_earlier_of_two(self):
        c = copy.deepcopy(CASES['turns_of_exactly_ten_percent'])
        c['prices'] = ['100', '100', '100', '110', '99', '100', '101', '111', '99.9', '99.8', '105', '110', '99', '98', '97', '96', '95', '94', '93', '92']
        c['regimes'], c['signals'] = ['calm'] * 20, [None] * 20
        c['partitions'] = [{'id': 'test', 'role': 'test', 'start': 2, 'end': 12}, {'id': 'train', 'role': 'train', 'start': 16, 'end': 18}]
        c['evaluation']['matchToleranceBars'] = 3
        c['signals'][9] = c['signals'][10] = {'direction': 'top', 'probability': '0.9'}
        out = reversal_detector(c)
        self.assertEqual([label['bar'] for label in out['labels'] if label['direction'] == 'top'], [3, 7, 11])
        # Day 9 is two days from 7 and from 11. Day 10 is nearer to 11.
        self.assertEqual(out['evaluation']['leadLag']['values'], [-1, 2])


if __name__ == '__main__':
    unittest.main()
