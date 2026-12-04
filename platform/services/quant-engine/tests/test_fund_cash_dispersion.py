import copy
import json
from pathlib import Path
import unittest
from unittest import mock

from gefi_quant.cash import NumericalError
from gefi_quant import fund_cash_dispersion as module
from gefi_quant.fund_cash_dispersion import fund_cash_dispersion
from gefi_quant.fund_cash_scenarios import fund_cash_scenarios
from reference_study import execute

ZERO = {k: '0' for k in ('ordinaryCallMinor', 'recallCallMinor', 'investmentsMinor', 'recycledInvestmentMinor',
                         'feesMinor', 'expensesMinor', 'portfolioDistributionsMinor', 'lpDistributionsMinor',
                         'recallableLpDistributionsMinor', 'retainedForRecyclingMinor')}
DATES = ['2026-01-01', '2027-01-01', '2028-01-01', '2029-01-01', '2030-01-01']


def fund(periods, lps, invest_end):
    return {'currency': 'USD', 'minorDigits': 2, 'startDate': DATES[0], 'investmentPeriodEndExclusive': invest_end,
            'recyclingEndExclusive': '2031-01-01', 'recyclingLimitMinor': '0',
            'allocationPolicy': 'remaining_uncalled_commitment_and_original_commitment_distributions',
            'openingPolicy': 'new_fund_zero_prior_activity', 'lps': lps, 'periods': periods}


def one_lp(invest_end='2030-01-01'):
    """Slice-2 fixture. lpA 100. P0 call 100, invest 80, fee 10; P1 receipt 30, LP dist 30; P2 empty."""
    periods = [{**ZERO, 'startDate': DATES[i], 'endExclusive': DATES[i + 1]} for i in range(3)]
    periods[0].update(ordinaryCallMinor='100', investmentsMinor='80', feesMinor='10')
    periods[1].update(portfolioDistributionsMinor='30', lpDistributionsMinor='30')
    return fund(periods, [{'id': 'lpA', 'commitmentMinor': '100', 'callFulfillmentPpm': 1000000}], invest_end)


def two_lp():
    """lpA 60 (pays all), lpB 40 (pays half). P0 call 50 inv 40; P1 call 30 inv 30; P2 receipt/dist 20; P3 empty."""
    periods = [{**ZERO, 'startDate': DATES[i], 'endExclusive': DATES[i + 1]} for i in range(4)]
    periods[0].update(ordinaryCallMinor='50', investmentsMinor='40')
    periods[1].update(ordinaryCallMinor='30', investmentsMinor='30')
    periods[2].update(portfolioDistributionsMinor='20', lpDistributionsMinor='20')
    return fund(periods, [{'id': 'lpA', 'commitmentMinor': '60', 'callFulfillmentPpm': 1000000},
                          {'id': 'lpB', 'commitmentMinor': '40', 'callFulfillmentPpm': 500000}], '2031-01-01')


def delays(*pairs):
    return [{'delayPeriods': d, 'weight': w} for d, w in pairs]


def config(base=None, seed=1, count=4, inv=((0, '0.5'), (1, '0.5')), dist=((0, '0.5'), (2, '0.5')),
           quantiles=('0.25', '0.5', '0.9')):
    return {'requestedAssurance': 'none', 'base': base or one_lp(), 'timing': {
        'seed': seed, 'scenarioCount': count, 'investmentDelays': delays(*inv), 'distributionDelays': delays(*dist),
        'quantiles': list(quantiles)}}


def uniforms_below_half(seed, n):
    """Independent LCG: s' = (a*s + c) mod 2^64; True when s'/2^64 < 1/2 (first of two equal-weight delays)."""
    a, c, s, out = 6364136223846793005, 1442695040888963407, seed, []
    for _ in range(n):
        s = (a * s + c) % 2 ** 64
        out.append(2 * s < 2 ** 64)
    return out


def r(num, den=1):
    return {'numerator': str(num), 'denominator': str(den)}


def spread(result, period, metric):
    return result['periodDispersion']['periods'][period][metric]


class FundCashDispersionTests(unittest.TestCase):
    # Seed 1 uniforms (4 d.p.), drawn inv then dist per scenario: [.4232->0, .5094->2], [.6484->1, .3829->0],
    # [.7954->1, .5005->2], [.5539->1, .0654->0]. The call bundle (planned 2026-01-01) lands in P0 once (S0)
    # and in P1 three times (S1-S3).
    def test_call_date_distribution_counts_frequencies_quantiles(self):
        result = fund_cash_dispersion(config())
        self.assertEqual(result['computationStatus'], 'computed_provisional')
        self.assertEqual([s['callDates'] for s in result['scenarios']],
                         [['2026-01-01'], ['2027-01-01'], ['2027-01-01'], ['2027-01-01']])
        (item,) = result['callDateDistributions']
        self.assertEqual((item['plannedCallDate'], item['scenarioCount']), ('2026-01-01', 4))
        self.assertEqual(item['outcomes'], [
            {'callDate': '2026-01-01', 'count': 1, 'feasibleCount': 1, 'frequency': r(1, 4)},
            {'callDate': '2027-01-01', 'count': 3, 'feasibleCount': 3, 'frequency': r(3, 4)}])
        # N=4: ranks ceil(.25*4)=1, ceil(.5*4)=2, ceil(.9*4)=4 over sorted landings [P0, P1, P1, P1].
        self.assertEqual([(q['rank'], q['callDate']) for q in item['quantiles']],
                         [(1, '2026-01-01'), (2, '2027-01-01'), (4, '2027-01-01')])
        # N=3 (first three scenarios): ranks ceil(.75)=1, ceil(1.5)=2, ceil(2.7)=3.
        three = fund_cash_dispersion(config(count=3))['callDateDistributions'][0]['quantiles']
        self.assertEqual([(q['rank'], q['callDate']) for q in three],
                         [(1, '2026-01-01'), (2, '2027-01-01'), (3, '2027-01-01')])

    def test_per_period_dispersion_of_calls_cash_and_gap(self):
        # Call in P0 (S0): cash 100-80-10 = 10, gap 0. Call in P1 (S1-S3): P0 cash -10, gap 10; P1 -10+100-80 = 10.
        # The 30 receipt/30 distribution nets to zero wherever it lands. P0 cash [10,-10,-10,-10] -> mean -20/4 = -5.
        result = fund_cash_dispersion(config())
        self.assertEqual(spread(result, 0, 'calledMinor'),
                         {'min': '0', 'max': '100', 'range': '100', 'mean': r(25), 'nonzeroCount': 1,
                          'quantiles': [{'p': '0.25', 'rank': 1, 'value': '0'}, {'p': '0.5', 'rank': 2, 'value': '0'},
                                        {'p': '0.9', 'rank': 4, 'value': '100'}]})
        self.assertEqual(spread(result, 1, 'calledMinor')['mean'], r(75))
        cash, gap = spread(result, 0, 'closingCashMinor'), spread(result, 0, 'fundingGapMinor')
        self.assertEqual((cash['min'], cash['max'], cash['range'], cash['mean']), ('-10', '10', '20', r(-5)))
        self.assertEqual([q['value'] for q in cash['quantiles']], ['-10', '-10', '10'])
        self.assertEqual((gap['mean'], gap['nonzeroCount'], [q['value'] for q in gap['quantiles']]),
                         (r(15, 2), 3, ['0', '10', '10']))
        for period in (1, 2):
            self.assertEqual((spread(result, period, 'closingCashMinor')['range'],
                              spread(result, period, 'closingCashMinor')['mean'],
                              spread(result, period, 'fundingGapMinor')['max']), ('0', r(10), '0'))

    def test_first_funding_gap_date_distribution(self):
        dist = fund_cash_dispersion(config())['firstFundingGapDateDistribution']
        self.assertEqual(dist['outcomes'], [
            {'firstFundingGapDate': '2026-01-01', 'count': 3, 'frequency': r(3, 4)},
            {'firstFundingGapDate': 'no_funding_gap', 'count': 1, 'frequency': r(1, 4)}])

    def test_two_call_items_with_partial_fulfilment(self):
        # Draw order per scenario: item0 (P0 call), item1 (P1 call), dist (degenerate delay 0, still one draw).
        below = uniforms_below_half(1, 12)
        sampled = [[0 if below[3 * s] else 1, 0 if below[3 * s + 1] else 1] for s in range(4)]
        self.assertEqual(sampled, [[0, 1], [0, 1], [1, 0], [0, 1]])
        # A = [0,1]: P0 call 50 -> 30/20, lpB pays 10, paid 40, cash 40-40 = 0; P2 call 30 -> 18/12, paid 24,
        #   cash 0+24+20-30-20 = -6 (gap 6). B = [1,0]: P1 call 80 -> 48/32, paid 64, cash 64-70 = -6 (gap 6).
        result = fund_cash_dispersion(config(two_lp(), dist=((0, '1'),)))
        first, second = result['callDateDistributions']
        self.assertEqual([(o['callDate'], o['count']) for o in first['outcomes']], [('2026-01-01', 3), ('2027-01-01', 1)])
        self.assertEqual([(o['callDate'], o['count']) for o in second['outcomes']], [('2027-01-01', 1), ('2028-01-01', 3)])
        self.assertEqual([q['callDate'] for q in second['quantiles']], ['2027-01-01', '2028-01-01', '2028-01-01'])
        self.assertEqual([spread(result, p, 'calledMinor')['mean'] for p in range(4)], [r(75, 2), r(20), r(45, 2), r(0)])
        self.assertEqual([spread(result, p, 'paidMinor')['mean'] for p in range(4)], [r(30), r(16), r(18), r(0)])
        self.assertEqual(spread(result, 1, 'fundingGapMinor')['mean'], r(3, 2))
        self.assertEqual(spread(result, 1, 'closingCashMinor')['quantiles'][2]['value'], '0')
        self.assertEqual(result['firstFundingGapDateDistribution']['outcomes'], [
            {'firstFundingGapDate': '2027-01-01', 'count': 1, 'frequency': r(1, 4)},
            {'firstFundingGapDate': '2028-01-01', 'count': 3, 'frequency': r(3, 4)}])

    def test_degenerate_delay_has_zero_dispersion(self):
        # Every scenario delays the call one period: P0 cash -10 (gap 10), P1 and P2 cash 10. Ranges are all 0.
        result = fund_cash_dispersion(config(inv=((1, '1'),), dist=((0, '1'),), count=5))
        (item,) = result['callDateDistributions']
        self.assertEqual(item['outcomes'], [{'callDate': '2027-01-01', 'count': 5, 'feasibleCount': 5,
                                             'frequency': r(1)}])
        for p in range(3):
            for metric in ('calledMinor', 'paidMinor', 'closingCashMinor', 'fundingGapMinor'):
                self.assertEqual(spread(result, p, metric)['range'], '0')
        self.assertEqual(spread(result, 0, 'fundingGapMinor')['mean'], r(10))

    def test_beyond_term_call_is_kept_and_sorted_last(self):
        # Delay 3 on a 3-period plan drops the call bundle: only the fee runs, cash -10 and gap 10 every period.
        result = fund_cash_dispersion(config(inv=((3, '1'),), dist=((0, '1'),), count=2))
        (item,) = result['callDateDistributions']
        self.assertEqual(item['outcomes'], [{'callDate': 'beyond_term', 'count': 2, 'feasibleCount': 2,
                                             'frequency': r(1)}])
        self.assertEqual({q['callDate'] for q in item['quantiles']}, {'beyond_term'})
        self.assertEqual([spread(result, p, 'closingCashMinor')['max'] for p in range(3)], ['-10'] * 3)
        self.assertEqual([spread(result, p, 'calledMinor')['max'] for p in range(3)], ['0'] * 3)
        # Mixed: delay 0 or 3 with seed 1 -> S0 lands P0 (.4232 < .5), S1 beyond (.6484): beyond sorts after P0.
        mixed = fund_cash_dispersion(config(inv=((0, '0.5'), (3, '0.5')), count=2))['callDateDistributions'][0]
        self.assertEqual([(o['callDate'], o['count']) for o in mixed['outcomes']], [('2026-01-01', 1), ('beyond_term', 1)])
        self.assertEqual([q['callDate'] for q in mixed['quantiles']], ['2026-01-01', '2026-01-01', 'beyond_term'])

    def test_infeasible_scenarios_retained_in_call_dates_excluded_from_dispersion(self):
        # Investment window ends 2027-01-01: the three P1 landings are rejected by slice 1.
        result = fund_cash_dispersion(config(one_lp('2027-01-01')))
        self.assertEqual((result['feasibleScenarioCount'], result['infeasibleScenarioCount']), (1, 3))
        self.assertEqual([s['errorCode'] for s in result['scenarios']], [None] + ['INVESTMENT_PERIOD_EXCEEDED'] * 3)
        self.assertEqual([(o['callDate'], o['count'], o['feasibleCount']) for o in
                          result['callDateDistributions'][0]['outcomes']],
                         [('2026-01-01', 1, 1), ('2027-01-01', 3, 0)])
        self.assertEqual(result['periodDispersion']['scenarioCount'], 1)
        self.assertEqual(spread(result, 0, 'closingCashMinor')['mean'], r(10))
        self.assertEqual(result['consistencyCheck']['status'], 'passed')

    def test_no_feasible_scenario_is_unavailable(self):
        result = fund_cash_dispersion(config(one_lp('2027-01-01'), inv=((1, '1'),), count=3))
        self.assertEqual(result['computationStatus'], 'unavailable_no_feasible_scenarios')
        self.assertEqual((result['periodDispersion']['periods'], result['firstFundingGapDateDistribution']['outcomes']),
                         (None, None))
        self.assertEqual(result['callDateDistributions'][0]['outcomes'],
                         [{'callDate': '2027-01-01', 'count': 3, 'feasibleCount': 0, 'frequency': r(1)}])

    def test_consistency_check_reports_mismatch(self):
        def tampered(c):
            out = fund_cash_scenarios(c)
            out['scenarios'][2]['maxFundingGapMinor'] = '999'
            return out

        with mock.patch.object(module, 'fund_cash_scenarios', tampered):
            result = fund_cash_dispersion(config())
        self.assertEqual(result['computationStatus'], 'failed_consistency_with_scenarios')
        self.assertEqual(result['consistencyCheck']['mismatchedScenarioIndices'], [2])
        self.assertEqual(fund_cash_dispersion(config())['consistencyCheck']['status'], 'passed')

    def test_reproducible_from_seed(self):
        self.assertEqual(fund_cash_dispersion(config(seed=7)), fund_cash_dispersion(config(seed=7)))
        below = uniforms_below_half(7, 8)
        expected = [['2026-01-01' if below[2 * s] else '2027-01-01'] for s in range(4)]
        result = fund_cash_dispersion(config(seed=7))
        self.assertEqual([s['callDates'] for s in result['scenarios']], expected)
        self.assertEqual(result['generator']['seed'], 7)
        self.assertEqual(result['scenarioModelVersion'], 'fund-cash-scenarios-1.0.0')

    def test_invalid_inputs(self):
        for mutate, code in [
            (lambda c: c['timing']['investmentDelays'][0].update(weight='0.4'), 'WEIGHTS_SUM'),
            (lambda c: c['timing'].update(quantiles=['1.5']), 'QUANTILES'),
            (lambda c: c.update(mode='seeded_timing'), 'INPUT_FIELDS'),
            (lambda c: c.update(timing=None), 'INPUT_FIELDS'),
            (lambda c: c['base']['periods'][0].update(feesMinor='-1'), 'NEGATIVE_DOMAIN'),
            (lambda c: c.update(requestedAssurance='maybe'), 'ASSURANCE_POLICY'),
        ]:
            c = config()
            mutate(c)
            with self.assertRaises(NumericalError) as caught:
                fund_cash_dispersion(c)
            self.assertEqual(caught.exception.code, code)

    def test_immutability_proof_required_and_labels(self):
        c = config()
        before = copy.deepcopy(c)
        result = fund_cash_dispersion(c)
        self.assertEqual(c, before)
        self.assertEqual((result['experimentStatus'], result['callNotices'], result['modelVersion']),
                         ('not_run', 'not_issued_forecast_only', 'fund-cash-dispersion-1.0.0'))
        c['requestedAssurance'] = 'proof_required'
        self.assertEqual(fund_cash_dispersion(c)['code'], 'UNSUPPORTED_CAPABILITY')

    def test_reference_study_spec_executes(self):
        name = 'fund-cash-dispersion-2026-12-04'
        spec = json.loads((Path(__file__).parent / 'reference_studies' / (name + '-inputs.json')).read_text())
        self.assertEqual((spec['profile'], spec['module'], spec['entry']),
                         (name, 'fund_cash_dispersion', 'fund_cash_dispersion'))
        self.assertEqual(len(execute(spec)), 8)


if __name__ == '__main__':
    unittest.main()
