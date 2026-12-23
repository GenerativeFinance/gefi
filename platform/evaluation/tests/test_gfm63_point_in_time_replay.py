"""Quotes that arrive after a GF-M63 decision cannot change it (#175)."""
from copy import deepcopy
import unittest

import gfm63_calendar_rule_replay as v1
import gfm63_point_in_time_replay as guarded


class PointInTimeReplayTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.rows = v1.load()[1]['episodes']

    def setUp(self):
        self.row = deepcopy(next(row for row in self.rows if row['id'] == 'dev-smooth'))

    def run_both(self, row):
        return tuple(module.episode(deepcopy(row), v1.Recorder()) for module in (v1, guarded))

    def revise(self, index, contract, at, first=False, **change):
        quotes = self.row['marks'][index]['quotes']
        revised = {**next(q for q in quotes if q['contractId'] == contract), 'sourceId': 'revised', 'availableAt': at, **change}
        quotes.insert(0 if first else len(quotes), revised)

    def test_registered_episodes_are_unchanged(self):
        for row in self.rows:
            before = deepcopy(row)
            old, new = self.run_both(row)
            self.assertEqual(old, new, row['id'])
            self.assertEqual(guarded.point_in_time(row), before)
            self.assertEqual(row, before)

    def test_a_later_revision_is_ignored_at_every_action_wherever_it_is_listed(self):
        expected = self.run_both(self.row)[1]
        for index in (0, 2, 3):
            for first in (False, True):
                for change in ({'bidSize': 0, 'askSize': 0}, {'bid': '900.00', 'ask': '900.02'}):
                    self.setUp()
                    after = self.row['marks'][index]['eventAt'].replace('16:00:00', '16:00:01')
                    for contract in ('NEAR', 'FAR', 'NEXT'):
                        self.revise(index, contract, after, first, **change)
                    old, new = self.run_both(self.row)
                    self.assertEqual(new, expected, (index, first, change))
                    if not first:
                        self.assertNotEqual(old, expected)  # the leak in v1

    def test_a_revision_in_time_is_used(self):
        at = self.row['marks'][0]['eventAt']
        self.row['marks'][0]['quotes'] = [{**q, 'availableAt': at.replace('16:00', '15:00')} for q in self.row['marks'][0]['quotes']]
        for contract in ('NEAR', 'FAR'):
            self.revise(0, contract, at, first=True, bidSize=0, askSize=0)
        self.assertEqual(guarded.episode(self.row, v1.Recorder())['status'], 'excluded_entry_liquidity')

    def test_a_contract_with_only_a_late_quote_is_still_unavailable(self):
        self.row['marks'][0]['quotes'][0]['availableAt'] = '2026-01-04T16:00:01Z'
        self.assertEqual(guarded.episode(self.row, v1.Recorder())['status'], 'excluded_entry_liquidity')
        self.revise(0, 'NEAR', '2026-01-04T17:00:00Z', first=True)
        before = deepcopy(self.row)
        kept = [q for q in guarded.point_in_time(self.row)['marks'][0]['quotes'] if q['contractId'] == 'NEAR']
        self.assertEqual([q['availableAt'] for q in kept], ['2026-01-04T16:00:01Z'])
        self.assertEqual(self.row, before)

    def test_early_ambiguous_and_local_times_are_refused(self):
        for at, message in (('2026-01-03T23:59:59Z', 'before its trading date'), ('2026-01-04T11:00:00-05:00', 'UTC availability')):
            row = deepcopy(self.row)
            row['marks'][0]['quotes'][0]['availableAt'] = at
            with self.assertRaisesRegex(ValueError, message):
                guarded.entry_signature(row)
        self.revise(0, 'NEAR', self.row['marks'][0]['quotes'][0]['availableAt'], bid='1')
        with self.assertRaisesRegex(ValueError, 'became available together'):
            guarded.entry_signature(self.row)


if __name__ == '__main__':
    unittest.main()
