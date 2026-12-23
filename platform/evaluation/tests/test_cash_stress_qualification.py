"""Synthetic reserve and path-cohort references for #1544."""
from copy import deepcopy
from fractions import Fraction
import json
from pathlib import Path
import unittest

from cash_stress_qualification import reverse_reserve_stress, summarize_path_closings
from gefi_quant.cash import NumericalError
from gefi_quant.cashflow_generator import generate_cash_flow_scenarios

PAIR = Path(__file__).resolve().parents[2] / 'apps/web/public/scenario-stress-worked-pair.json'
GRID = ['0', '0.1', '0.2', '0.4', '0.6', '0.7', '0.8']


def reference(end='2024-03-03'):
    flows = [('invoice', 'inflow', '100', '2024-02-29'),
             ('payroll', 'outflow', '80', '2024-03-01'),
             ('rent', 'outflow', '50', '2024-03-02')]
    return {
        'currency': 'USD', 'minorDigits': 2, 'asOfDate': '2024-02-28', 'horizonEndExclusive': end,
        'openingCashMinor': '100', 'openingRestrictedMinor': '40', 'collateral': [],
        'flows': [{'id': key, 'kind': kind, 'amountMinor': value, 'settlementDate': when,
                   'sourceId': f'terms-{key}', 'account': 'free', 'currency': 'USD', 'collateralId': None}
                  for key, kind, value, when in flows],
        'scenario': {'id': 'reference', 'ownerId': 'fixture', 'sourceId': 'synthetic-obligations',
                     'effectiveDate': '2024-02-28', 'inflowMultiplier': '1', 'outflowMultiplier': '1',
                     'inflowDelayDays': 0, 'collateralHaircut': '0'},
        'settlementOrder': 'inflows_before_outflows', 'requestedAssurance': 'none',
    }


class ReverseReserveStressTests(unittest.TestCase):
    def test_exact_grid_boundary_and_horizon_sensitivity(self):
        for end, lower, upper, date in [('2024-03-02', '0.6', '0.7', '2024-03-01'),
                                        ('2024-03-03', '0.1', '0.2', '2024-03-02')]:
            with self.subTest(end=end):
                c = reference(end)
                before = deepcopy(c)
                result = reverse_reserve_stress(c, GRID, 1, '60')
                self.assertEqual(c, before)
                self.assertEqual(result['status'], 'first_breaching_grid_step')
                self.assertEqual(result['firstBreachingDecline'], upper)
                rows = {row['decline']: row for row in result['observations']}
                self.assertEqual(rows[lower]['liquidity']['closingFreeMinor'], '60')
                breach = rows[upper]['breach']
                self.assertEqual((breach['date'], breach['free']['closingMinor']), (date, '50'))
                for row in rows.values():
                    for period in row['liquidity']['periods']:
                        cash = period['free']
                        self.assertEqual(int(cash['openingMinor']) + int(cash['availableInflowsMinor'])
                                         - int(cash['paidOutflowsMinor']), int(cash['closingMinor']))
                        self.assertEqual(period['restricted']['closingMinor'], '40')

    def test_truncated_settlement_never_uses_partial_day_closing(self):
        c = reference()
        c['openingCashMinor'] = '79'  # Payroll is due before the two-day delayed invoice.
        result = reverse_reserve_stress(c, GRID, 2, '60')
        self.assertEqual(result['status'], 'threshold_unavailable_after_unsettled_obligation')
        self.assertIsNone(result['firstBreachingDecline'])
        first = result['observations'][0]
        self.assertEqual(first['state'], 'unresolved')
        self.assertEqual(first['liquidity']['firstUnmetObligation']['gapMinor'], '1')
        self.assertEqual(first['liquidity']['firstUnmetObligation']['id'], 'payroll')

    def test_no_inference_beyond_grid_and_rejects_bad_grid(self):
        self.assertEqual(reverse_reserve_stress(reference(), ['0', '0.1'], 1, '60')['status'],
                         'not_reached_on_grid')
        self.assertEqual(reverse_reserve_stress(reference(), ['0'], 1, '101')['status'],
                         'at_grid_origin')
        for grid in (['0.1'], ['0', '0.2', '0.1'], ['0', '1.1']):
            with self.subTest(grid=grid), self.assertRaisesRegex(NumericalError, 'STRESS_GRID_ORDER'):
                reverse_reserve_stress(reference(), grid, 1, '60')


class CashPathCohortTests(unittest.TestCase):
    def test_actual_seeded_cohort_and_612_delivery_limit(self):
        pair = json.loads(PAIR.read_bytes())
        settings = {**pair['variants']['stress']['input'], 'paths': 1000}
        actual = generate_cash_flow_scenarios(settings)
        self.assertEqual(actual, generate_cash_flow_scenarios(settings))
        self.assertEqual(len(actual['paths']), 1000)
        values = {}
        for i, path in enumerate(actual['paths'], 1):
            independent = int(settings['openingCashMinor'])
            for receipt, payment, closing in zip(path['receiptsMinor'], path['paymentsMinor'],
                                                  path['closingCashMinor'], strict=True):
                independent += int(receipt) - int(payment)
                self.assertEqual(independent, int(closing))
            values[i] = str(independent)
        complete = summarize_path_closings(1000, values, {}, dict.fromkeys(values, '0.001'))
        expected_quantile = sorted(map(int, values.values()))[49]
        self.assertEqual(complete['sampleTail']['rank'], 50)
        self.assertEqual(complete['sampleTail']['closingMinor'], str(expected_quantile))
        mean = complete['weightedExpectation']['closingMinor']
        self.assertEqual(Fraction(int(mean['numerator']), int(mean['denominator'])),
                         Fraction(sum(map(int, values.values())), 1000))
        excluded = dict.fromkeys(range(613, 1001), 'simulated_delivery_omission')
        partial = summarize_path_closings(1000, {i: v for i, v in values.items() if i not in excluded}, excluded,
                                          dict.fromkeys(values, '0.001'))
        self.assertEqual((partial['completedCount'], len(partial['excluded'])), (612, 388))
        self.assertEqual(partial['excluded'], excluded)
        for field in ('sampleTail', 'weightedExpectation'):
            self.assertEqual(partial[field], {'status': 'unavailable', 'reason': 'INCOMPLETE_PATH_POPULATION'})

    def test_unweighted_and_incoherent_mass_have_no_expectation(self):
        values = {1: '100', 2: '200'}
        for weights, reason in [
            (None, 'WEIGHTS_NOT_DECLARED'),
            ({1: '1'}, 'WEIGHT_POPULATION_MISMATCH'),
            ({1: '0.4', 2: '0.5'}, 'WEIGHTS_NOT_PROBABILITY_MASS'),
            ({1: '-0.1', 2: '1.1'}, 'WEIGHTS_NOT_PROBABILITY_MASS'),
        ]:
            with self.subTest(weights=weights):
                result = summarize_path_closings(2, values, {}, weights)
                self.assertEqual(result['sampleTail']['kind'], 'unweighted_sample_quantile')
                self.assertEqual(result['weightedExpectation'], {'status': 'unavailable', 'reason': reason})
        with self.assertRaisesRegex(NumericalError, 'PATH_PARTITION'):
            summarize_path_closings(2, {1: '100'}, {1: 'duplicate'})
