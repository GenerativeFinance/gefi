"""GF-M55 1.1.0: equal positions tie, and a release cannot precede its own period."""
import copy
import json
from pathlib import Path
import unittest

from gefi_quant.cash import NumericalError
from gefi_quant.macro_signal import macro_signal as macro_100
from gefi_quant.macro_signal_110 import VERSION, macro_signal

EXAMPLE = json.loads((Path(__file__).resolve().parents[1] / 'declarations/macro-signal-1.0.0-example.json').read_text())['input']


def config():
    return copy.deepcopy(EXAMPLE)


class MacroSignal110Tests(unittest.TestCase):
    def close(self, a, b, path=''):
        if isinstance(a, dict):
            self.assertEqual(set(a), set(b), path)
            for key in a:
                self.close(a[key], b[key], f'{path}.{key}')
        elif isinstance(a, list):
            self.assertEqual(len(a), len(b), path)
            for i, (x, y) in enumerate(zip(a, b)):
                self.close(x, y, f'{path}.{i}')
        elif isinstance(a, float):
            self.assertAlmostEqual(a, b, delta=1e-12, msg=path)
        elif path not in ('.modelVersion',):
            self.assertEqual(a, b, path)

    def test_agrees_with_1_0_0_where_nothing_ties(self):
        self.close(macro_100(config()), macro_signal(config()))
        self.assertEqual(macro_signal(config())['modelVersion'], VERSION)

    def test_equal_positions_share_a_rank(self):
        c = config()
        series = c['series'][0]
        theme = series['theme']
        # Two equal exposures and one that differs. The frozen replay holds the tie that binary64 splits.
        c['assets'] = [dict(id=k, exposures={theme: v}) for k, v in (('a', '0.3'), ('b', '0.3'), ('c', '0.1'))]
        c['baselines']['unchangedExposure'] = dict.fromkeys('abc', '0')
        for event in c['events']:
            event['forwardReturns'] = dict(a='0.02', b='0.01', c='0.03')
        for event in macro_signal(c)['events']:
            if event['positions']['a']:
                self.assertEqual(event['positions']['a'], event['positions']['b'])
                self.assertAlmostEqual(abs(event['informationCoefficient']), 3 / 12 ** .5, delta=1e-12)

    def test_a_consensus_period_in_another_format_is_refused(self):
        c = config()
        c['consensus'].append({**c['consensus'][0], 'period': 'Dec-2025'})
        macro_100(c)
        with self.assertRaisesRegex(NumericalError, 'PERIOD_FORMAT'):
            macro_signal(c)

    def test_release_before_its_period_is_refused(self):
        c = config()
        row = c['releases'][0]
        year, month = row['period'].split('-')
        first_day = f'{year}-{month}-01'
        c['consensus'] = [k for k in c['consensus'] if (k['series'], k['period']) != (row['series'], row['period'])]
        row['publishedOn'] = first_day
        macro_signal(c)  # the first day itself is allowed
        row['publishedOn'] = f'{int(year) - 1}-12-31'
        macro_100(c)
        with self.assertRaisesRegex(NumericalError, 'RELEASE_BEFORE_PERIOD'):
            macro_signal(c)

    def test_quarters_and_unreadable_periods(self):
        c = config()
        c['consensus'] = []
        c['releases'] = [{**c['releases'][0], 'period': '2025-Q4', 'publishedOn': '2025-10-01'}]
        macro_signal(c)
        for period, code in (('2026-Q1', 'RELEASE_BEFORE_PERIOD'), ('2025-13', 'PERIOD_FORMAT'), ('Dec-2025', 'PERIOD_FORMAT'), ('2025-Q5', 'PERIOD_FORMAT')):
            c['releases'][0]['period'] = period
            with self.subTest(period=period), self.assertRaisesRegex(NumericalError, code):
                macro_signal(c)

    def test_proof_required_is_blocked(self):
        self.assertEqual(macro_signal({**config(), 'requestedAssurance': 'proof_required'})['computationStatus'], 'blocked')


if __name__ == '__main__':
    unittest.main()
