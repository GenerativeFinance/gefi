from decimal import Decimal
from fractions import Fraction
import unittest

from gefi_quant.cash import NumericalError
from paper_attribution_reference import read_paper_performance


def period(start, end, snapshot, a, b, flow=0):
    return {'start': start, 'end': end, 'snapshotId': snapshot, 'openingBoundaryFlowMinor': str(flow),
            'groups': [{'id': key, 'openingMinor': str(opening), 'closingMinor': str(closing)}
                       for key, (opening, closing) in [('growth', a), ('income', b)]]}


def fixture():
    start, mid, end = '2024-01-01', '2024-12-31', '2025-12-31'  # Two ACT/365F years.
    return {
        'currency': 'USD', 'minorDigits': 2,
        'portfolio': [period(start, mid, 'paper-1', (60, 72), (40, 40)),
                      period(mid, end, 'paper-2', (90, 90), (50, 45), flow=28)],
        'benchmark': [period(start, mid, 'bench-1', (50, 55), (50, 50)),
                      period(mid, end, 'bench-2', (63, 63), (42, 42))],
    }


def exact(value):
    return Fraction(int(value['numerator']), int(value['denominator']))


class PaperAttributionReferenceTests(unittest.TestCase):
    def test_exact_twr_and_independent_linked_effects(self):
        result = read_paper_performance(fixture())
        p = exact(result['portfolioTimeWeightedReturn'])
        b = exact(result['benchmarkTimeWeightedReturn'])
        self.assertEqual(p, Fraction(2, 25))  # 1.12 × (135 / 140) - 1
        self.assertEqual(b, Fraction(1, 20))  # 105 / 100 × 1 - 1
        self.assertEqual(exact(result['attribution']['activeReturn']), Fraction(3, 100))
        periods = result['attribution']['periods']
        first = periods[0]['groups'][0]
        self.assertEqual(first['id'], 'growth')
        self.assertEqual({key: exact(value) for key, value in first['effects'].items()},
                         {'allocation': Fraction(1, 200), 'selection': Fraction(1, 20), 'interaction': Fraction(1, 100)})
        self.assertEqual([row['portfolioSnapshotId'] for row in periods], ['paper-1', 'paper-2'])
        self.assertEqual([row['benchmarkSnapshotId'] for row in periods], ['bench-1', 'bench-2'])
        investor = result['investorMoneyWeightedAct365f']
        self.assertEqual(investor['status'], 'unique')
        with self.subTest(method='cash-flow root for -100, -28, +135'):
            factor = (-Decimal(28) + Decimal(54784).sqrt()) / Decimal(200)
            self.assertLess(abs(Decimal(str(investor['annualRate'])) - (factor - 1)), Decimal('1e-12'))

    def test_display_rounding_residual_reconciles_every_visible_effect(self):
        c = fixture()
        c['portfolio'][1]['groups'][0]['closingMinor'] = '86'
        c['benchmark'][1]['groups'][0]['closingMinor'] = '64'
        attribution = read_paper_performance(c)['attribution']
        self.assertEqual(attribution['roundingResidualBps'], '-0.01')
        rounded = sum(Decimal(value) for p in attribution['periods'] for g in p['groups']
                      for value in g['displayBps'].values())
        self.assertEqual(rounded + Decimal(attribution['roundingResidualBps']), Decimal(attribution['activeReturnBps']))

    def test_missing_dates_and_groups_withhold_attribution(self):
        c = fixture()
        c['benchmark'].pop(0)
        missing_period = read_paper_performance(c)
        self.assertEqual(exact(missing_period['portfolioTimeWeightedReturn']), Fraction(2, 25))
        self.assertEqual(missing_period['attribution']['reason'], 'BENCHMARK_PERIODS_MISMATCH')
        c = fixture()
        c['benchmark'][0]['groups'][1]['id'] = 'other'
        self.assertEqual(read_paper_performance(c)['attribution']['reason'], 'BENCHMARK_GROUPS_MISMATCH')

    def test_unfunded_opening_and_missing_group_value_do_not_enter_calculation(self):
        c = fixture()
        c['portfolio'][1]['openingBoundaryFlowMinor'] = '27'
        with self.assertRaisesRegex(NumericalError, 'OPENING_VALUE_NOT_RECONCILED'):
            read_paper_performance(c)
        c = fixture()
        c['portfolio'][0]['groups'][0]['openingMinor'] = '0'
        with self.assertRaisesRegex(NumericalError, 'GROUP_RETURN_WITHOUT_OPENING_VALUE'):
            read_paper_performance(c)
