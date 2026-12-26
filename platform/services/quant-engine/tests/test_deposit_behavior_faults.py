"""Rules of deposit-behavior-1.0.0 that no quant-engine test checked before (#1236, #195)."""
from copy import deepcopy
import unittest

from gefi_quant.cash import NumericalError
from gefi_quant.deposit_behavior import deposit_behavior
from test_deposit_behavior import PANEL


class DepositRules(unittest.TestCase):
    def refused(self, change, code, field):
        c = deepcopy(PANEL)
        change(c)
        with self.assertRaises(NumericalError) as raised:
            deposit_behavior(c)
        self.assertEqual((raised.exception.code, raised.exception.field), (code, field))

    def test_the_order_of_the_rates_does_not_matter(self):
        c = deepcopy(PANEL)
        rates = c['rateObservations']
        c['rateObservations'] = [rates[i] for i in (2, 0, 3, 1, 4, 6, 5)]
        self.assertEqual(deposit_behavior(c)['segments'], deposit_behavior(PANEL)['segments'])

    def test_settings_outside_their_range_are_refused(self):
        self.refused(lambda c: c.update(currency='eur'), 'INVALID_CURRENCY', 'currency')
        self.refused(lambda c: c.update(balanceReferenceDate=c['informationCutoff']), 'REFERENCE_AFTER_CUTOFF', 'balanceReferenceDate')
        self.refused(lambda c: c.update(retentionHorizonsDays=[0, 90]), 'INVALID_INTEGER', 'retentionHorizonsDays')
        self.refused(lambda c: c['segments'].append('retail'), 'SEGMENTS', 'segments')
        self.refused(lambda c: c['rateObservations'][0].update(segment='corporate'), 'UNKNOWN_SEGMENT', 'rateObservation.segment')

    def test_accounts_are_unique_end_after_they_open_and_have_no_negative_balance(self):
        self.refused(lambda c: c['accounts'].append(deepcopy(c['accounts'][0])), 'ACCOUNT_TERMS', 'r1')
        self.refused(lambda c: c['accounts'][0]['exit'].update(date='2025-12-31'), 'EXIT_TERMS', 'r1')
        self.refused(lambda c: c['accounts'][0]['snapshots'][0].update(balanceMinor='-1', surgeMinor='-2'), 'SNAPSHOT_TERMS', 'r1')


if __name__ == '__main__':
    unittest.main()
