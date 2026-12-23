"""#1242: waterfall-checks-1.1.0 reports displayed payouts that fall as proceeds rise."""
from fractions import Fraction as F
import json
from unittest import TestCase, main, mock

from gefi_quant.cash import NumericalError
from gefi_quant.waterfall import distribute_waterfall
from gefi_quant.waterfall_checks import check_waterfall as check_100
from gefi_quant.waterfall_checks_110 import check_waterfall
from reference_study import replay
from test_waterfall_checks import ONE_X, ONE_X_DECLARED, STUDIES, common, config, frac

STUDY = 'waterfall-checks-2026-12-04'


def holders(*shares):
    return [{**common(count), 'id': key} for key, count in zip('abc', shares)]


def falls(result):
    return [(f['toProceedsMinor'], f['classId'], f['recoveryChangeMinor'], frac(f['recoveryExactChangeMinor']), f['cause'])
            for f in result['displayedPayoutFalls']]


class DisplayedPayoutFalls(TestCase):
    def test_one_three_three_fall_is_listed_for_class_a(self):
        # Exact payouts are proceeds/7, 3*proceeds/7 and 3*proceeds/7.
        # 70,000,003: a = 10,000,000 3/7, b = c = 30,000,001 2/7; one spare cent goes to a.
        # 70,000,004: a = 10,000,000 4/7, b = c = 30,000,001 5/7; two spare cents go to b and c.
        r = check_waterfall(config(holders(1, 3, 3), [], 70_000_003, 70_000_004, 1))
        self.assertEqual(r['displayedPayoutFalls'], [{
            'check': 'displayed_payout_fall', 'classId': 'a',
            'fromProceedsMinor': '70000003', 'toProceedsMinor': '70000004',
            'fromRecoveryMinor': '10000001', 'toRecoveryMinor': '10000000', 'recoveryChangeMinor': '-1',
            'recoveryExactChangeMinor': {'numerator': '1', 'denominator': '7'}, 'cause': 'rounding_only'}])
        adjustments = [[frac(row['pennyAdjustmentMinor']) for row in point['classes']] for point in r['recoveries']]
        self.assertEqual(adjustments, [[F(4, 7), F(-2, 7), F(-2, 7)], [F(-4, 7), F(2, 7), F(2, 7)]])
        # Reported, not a violation: the declared rounding rule permits it.
        self.assertEqual(r['checkOutcome'], 'all_declared_checks_satisfied')
        self.assertEqual(r['summary']['displayedPayoutFalls'], 1)

    def test_two_cycles_list_only_the_two_known_falls(self):
        r = check_waterfall(config(holders(1, 3, 3), [], 70_000_000, 70_000_014, 1))
        self.assertEqual(falls(r), [('70000004', 'a', '-1', F(1, 7), 'rounding_only'),
                                    ('70000011', 'a', '-1', F(1, 7), 'rounding_only')])
        for point in r['recoveries']:
            self.assertEqual(sum(frac(row['pennyAdjustmentMinor']) for row in point['classes']), 0)

    def test_equal_holders_have_no_fall(self):
        r = check_waterfall(config(holders(1, 1, 1), [], 0, 12, 1))
        self.assertEqual((r['displayedPayoutFalls'], r['summary']['displayedPayoutFalls']), ([], 0))

    def test_an_exact_fall_is_not_attributed_to_rounding(self):
        # Stand-in: slice 1 moves 10 from common to preferred at 300 only. Common falls from 100 at 200 to 90
        # at 300, and preferred from 210 at 300 to 200 at 400, both exactly and as displayed. Neither is a
        # rounding effect.
        def shifted(cfg):
            result = distribute_waterfall(cfg)
            if cfg['proceedsMinor'] == '300':
                for row, value in zip(result['classes'], (90, 210)):
                    row.update(payoutMinor=str(value), payoutExactMinor={'numerator': str(value), 'denominator': '1'})
            return result
        with mock.patch('gefi_quant.waterfall_grid.distribute_waterfall', shifted):
            r = check_waterfall(config(ONE_X, ONE_X_DECLARED))
        self.assertEqual(falls(r), [('300', 'common', '-10', F(-10), 'exact_recovery_fell'),
                                    ('400', 'preferred', '-10', F(-10), 'exact_recovery_fell')])

    def test_neighbours_of_a_failed_point_are_counted_as_not_compared(self):
        def failing(cfg):
            if 150 <= int(cfg['proceedsMinor']) <= 250:
                raise NumericalError('NO_UNIQUE_STABLE_ELECTION_PAYOUT', 'classes')
            return distribute_waterfall(cfg)
        with mock.patch('gefi_quant.waterfall_grid.distribute_waterfall', failing):
            r = check_waterfall(config(ONE_X, ONE_X_DECLARED))
        self.assertEqual(r['summary']['adjacentPointsNotCompared'], 2)
        self.assertIsNone(r['recoveries'][2]['classes'])

    def test_everything_else_equals_1_0_0_on_the_recorded_study(self):
        self.assertEqual(len(replay(STUDY)), 8)
        for case in json.loads((STUDIES / f'{STUDY}-inputs.json').read_text())['cases']:
            with self.subTest(case=case['id']):
                try:
                    old = check_100(case['input'])
                except NumericalError as error:
                    with self.assertRaises(NumericalError) as revised:
                        check_waterfall(case['input'])
                    self.assertEqual((revised.exception.code, revised.exception.field), (error.code, error.field))
                    continue
                new = check_waterfall(case['input'])
                self.assertEqual(new.pop('modelVersion'), 'waterfall-checks-1.1.0')
                self.assertEqual(old.pop('modelVersion'), 'waterfall-checks-1.0.0')
                if 'recoveries' in old:
                    self.assertEqual(new.pop('baseChecksVersion'), 'waterfall-checks-1.0.0')
                    del new['displayedPayoutFalls']
                    for key in ('displayedPayoutFalls', 'adjacentPointsNotCompared'):
                        del new['summary'][key]
                    for key in ('pennyAdjustmentMinor', 'recoveryChangeMinor', 'recoveryExactChangeMinor'):
                        del new['units'][key]
                    for point in new['recoveries']:
                        for row in point['classes'] or []:
                            del row['pennyAdjustmentMinor']
                self.assertEqual(new, old)

    def test_proof_request_is_still_blocked(self):
        r = check_waterfall({**config(ONE_X, ONE_X_DECLARED), 'requestedAssurance': 'proof_required'})
        self.assertEqual((r['modelVersion'], r['computationStatus']), ('waterfall-checks-1.1.0', 'blocked'))


if __name__ == '__main__':
    main()
