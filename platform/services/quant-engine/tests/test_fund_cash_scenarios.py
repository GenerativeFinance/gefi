import copy
import json
from pathlib import Path
import unittest

from gefi_quant.cash import NumericalError
from gefi_quant.fund_cash import fund_cash_flow
from gefi_quant.fund_cash_scenarios import fund_cash_forecast_error, fund_cash_scenarios
from reference_study import execute

ZERO = {k: '0' for k in ('ordinaryCallMinor', 'recallCallMinor', 'investmentsMinor', 'recycledInvestmentMinor',
                         'feesMinor', 'expensesMinor', 'portfolioDistributionsMinor', 'lpDistributionsMinor',
                         'recallableLpDistributionsMinor', 'retainedForRecyclingMinor')}


def base(invest_end='2030-01-01'):
    """One LP (100). P0: call 100, invest 80, fees 10. P1: portfolio receipt 30, LP distribution 30. P2: empty."""
    dates = ['2026-01-01', '2027-01-01', '2028-01-01', '2029-01-01']
    periods = [{**ZERO, 'startDate': dates[i], 'endExclusive': dates[i + 1]} for i in range(3)]
    periods[0].update(ordinaryCallMinor='100', investmentsMinor='80', feesMinor='10')
    periods[1].update(portfolioDistributionsMinor='30', lpDistributionsMinor='30')
    return {'currency': 'USD', 'minorDigits': 2, 'startDate': '2026-01-01',
            'investmentPeriodEndExclusive': invest_end, 'recyclingEndExclusive': '2030-01-01',
            'recyclingLimitMinor': '0',
            'allocationPolicy': 'remaining_uncalled_commitment_and_original_commitment_distributions',
            'openingPolicy': 'new_fund_zero_prior_activity',
            'lps': [{'id': 'lpA', 'commitmentMinor': '100', 'callFulfillmentPpm': 1000000}], 'periods': periods}


def seeded(seed=1, count=4, invest_end='2030-01-01'):
    return {'requestedAssurance': 'none', 'mode': 'seeded_timing', 'base': base(invest_end), 'timing': {
        'seed': seed, 'scenarioCount': count,
        'investmentDelays': [{'delayPeriods': 0, 'weight': '0.5'}, {'delayPeriods': 1, 'weight': '0.5'}],
        'distributionDelays': [{'delayPeriods': 0, 'weight': '0.5'}, {'delayPeriods': 2, 'weight': '0.5'}],
        'quantiles': ['0.25', '0.5', '0.9']}}


def lcg_delays(seed, count):
    """Independent re-derivation: s' = (a*s + c) mod 2^64; u = s'/2^64; u < 1/2 -> first delay."""
    a, c, s, out = 6364136223846793005, 1442695040888963407, seed, []
    for _ in range(count):
        s = (a * s + c) % 2 ** 64
        d_inv = 0 if 2 * s < 2 ** 64 else 1
        s = (a * s + c) % 2 ** 64
        d_dist = 0 if 2 * s < 2 ** 64 else 2
        out.append([d_inv, d_dist])
    return out


# Hand cash table (fees 10 never shift): investment delay 0 -> P0 cash 100-80-10 = 10, no gap;
# delay 1 -> P0 cash -10 (gap 10), P1 -10+100-80 = 10. Distribution 30 in/30 out nets zero
# when kept; delay 2 lands at index 3 >= 3 periods -> beyond_term, distributed total 0.
HAND = {(0, 0): ('0', '10', '30'), (0, 2): ('0', '10', '0'), (1, 0): ('10', '-10', '30'), (1, 2): ('10', '-10', '0')}


class FundCashScenarioTests(unittest.TestCase):
    def test_lcg_sequence_and_two_point_delays(self):
        # seed 1 uniforms (hand, 4 d.p.): .4232 .5094 .6484 .3829 .7954 .5005 .5539 .0654
        self.assertEqual(lcg_delays(1, 4), [[0, 2], [1, 0], [1, 2], [1, 0]])
        result = fund_cash_scenarios(seeded())
        self.assertEqual([s['sampledDelayPeriods'] for s in result['scenarios']], lcg_delays(1, 4))
        self.assertEqual(result['timingItems'], [{'itemIndex': 0, 'periodIndex': 0, 'kind': 'investment_call'},
                                                 {'itemIndex': 1, 'periodIndex': 1, 'kind': 'distribution_exit'}])

    def test_hand_scenario_metrics_and_beyond_term(self):
        result = fund_cash_scenarios(seeded())
        for scenario in result['scenarios']:
            gap, cash, dist = HAND[tuple(scenario['sampledDelayPeriods'])]
            self.assertEqual((scenario['maxFundingGapMinor'], scenario['minClosingCashMinor'],
                              scenario['totalDistributedMinor'], scenario['totalCalledMinor'],
                              scenario['endingUnfundedOriginalCommitmentMinor']), (gap, cash, dist, '100', '0'))
        dropped = result['scenarios'][0]['beyondTerm']
        self.assertEqual((dropped['distributionExitItems'], dropped['droppedLpDistributionsMinor'],
                          dropped['investmentCallItems']), (1, '30', 0))
        self.assertEqual((result['feasibleScenarioCount'], result['unfundedScenarioCount']), (4, 3))

    def test_nearest_rank_order_statistics(self):
        # N=4: ranks ceil(.25*4)=1, ceil(.5*4)=2, ceil(.9*4)=4.
        # gaps [0,10,10,10] -> 0,10,10; distributed [0,0,30,30] -> 0,0,30; min cash [-10,-10,-10,10] -> -10,-10,10.
        d = fund_cash_scenarios(seeded())['dispersion']['metrics']
        for metric, (lo, hi, qs) in {'maxFundingGapMinor': ('0', '10', ['0', '10', '10']),
                                     'totalDistributedMinor': ('0', '30', ['0', '0', '30']),
                                     'minClosingCashMinor': ('-10', '10', ['-10', '-10', '10'])}.items():
            self.assertEqual((d[metric]['min'], d[metric]['max']), (lo, hi))
            self.assertEqual([q['value'] for q in d[metric]['quantiles']], qs)
            self.assertEqual([q['rank'] for q in d[metric]['quantiles']], [1, 2, 4])

    def test_same_seed_identical_and_deterministic_mode(self):
        self.assertEqual(fund_cash_scenarios(seeded()), fund_cash_scenarios(seeded()))
        c = {'requestedAssurance': 'none', 'mode': 'deterministic', 'base': base(), 'timing': None}
        result = fund_cash_scenarios(c)
        self.assertEqual(result['plan'], fund_cash_flow(base()))
        self.assertEqual((result['baseline']['maxFundingGapMinor'], result['baseline']['minClosingCashMinor'],
                          result['callNotices'], result['experimentStatus']),
                         ('0', '10', 'not_issued_forecast_only', 'not_run'))

    def test_infeasible_shift_retained_not_dropped(self):
        # Investment window ends 2027-01-01: a delay of 1 puts the 80 investment in P1 -> slice 1 rejects.
        result = fund_cash_scenarios(seeded(invest_end='2027-01-01'))
        statuses = [s['status'] for s in result['scenarios']]
        self.assertEqual(statuses, ['computed', 'infeasible_shifted_plan', 'infeasible_shifted_plan',
                                    'infeasible_shifted_plan'])
        self.assertEqual(result['scenarios'][1]['errorCode'], 'INVESTMENT_PERIOD_EXCEEDED')
        self.assertIsNone(result['scenarios'][1]['maxFundingGapMinor'])
        self.assertEqual((result['infeasibleScenarioCount'], result['dispersion']['scenarioCount']), (3, 1))

    def test_invalid_timing_inputs(self):
        for mutate, code in [
            (lambda c: c['timing']['investmentDelays'][0].update(weight='0.4'), 'WEIGHTS_SUM'),
            (lambda c: c['timing']['investmentDelays'][1].update(delayPeriods=0), 'DUPLICATE_DELAY'),
            (lambda c: c['timing'].update(scenarioCount=1001), 'INVALID_INTEGER'),
            (lambda c: c['timing'].update(seed=-1), 'INVALID_INTEGER'),
            (lambda c: c['timing'].update(quantiles=['0']), 'QUANTILES'),
            (lambda c: c.update(mode='stochastic'), 'SCENARIO_MODE'),
            (lambda c: c['base'].update(currency='usd'), 'INVALID_CURRENCY'),
        ]:
            c = seeded()
            mutate(c)
            with self.assertRaises(NumericalError) as caught:
                fund_cash_scenarios(c)
            self.assertEqual(caught.exception.code, code)

    def test_immutability_and_proof_required(self):
        c = seeded()
        before = copy.deepcopy(c)
        fund_cash_scenarios(c)
        self.assertEqual(c, before)
        c['requestedAssurance'] = 'proof_required'
        self.assertEqual(fund_cash_scenarios(c)['code'], 'UNSUPPORTED_CAPABILITY')


def error_config(kind='plan_config', observations=None, cutoff='2028-01-01'):
    value = base() if kind == 'plan_config' else fund_cash_flow(base())
    return {'requestedAssurance': 'none', 'forecast': {'kind': kind, 'value': value}, 'currency': 'USD',
            'minorDigits': 2, 'observationCutoffExclusive': cutoff, 'observations': observations if observations
            is not None else [
                {'period': '2026-01-01', 'calledMinor': '90', 'distributedMinor': '0', 'sourceRef': 'stmt-2026'},
                {'period': '2027-01-01', 'calledMinor': '0', 'distributedMinor': '35', 'sourceRef': 'stmt-2027'},
                {'period': '2026-06-01', 'calledMinor': '5', 'distributedMinor': '0', 'sourceRef': 'stmt-mid'}]}


class FundCashForecastErrorTests(unittest.TestCase):
    def test_hand_errors_mae_and_cumulative(self):
        # Called: 90-100 = -10, 0-0 = 0 -> MAE 10/2 = 5, cumulative -10.
        # Distributed: 0-0 = 0, 35-30 = 5 -> MAE 5/2, cumulative 5.
        for kind in ('plan_config', 'plan_output'):
            r = fund_cash_forecast_error(error_config(kind))
            self.assertEqual([p['calledErrorMinor'] for p in r['periods']], ['-10', '0'])
            self.assertEqual([p['cumulativeDistributedErrorMinor'] for p in r['periods']], ['0', '5'])
            self.assertEqual(r['meanAbsoluteError'], {'calledMinor': {'numerator': '5', 'denominator': '1'},
                                                      'distributedMinor': {'numerator': '5', 'denominator': '2'}})
            self.assertEqual(r['cumulativeError'], {'calledMinor': '-10', 'distributedMinor': '5'})
            self.assertEqual(r['callNotices'], 'not_issued_forecast_only')

    def test_unmatched_listed_not_imputed(self):
        r = fund_cash_forecast_error(error_config())
        self.assertEqual(r['unmatchedRealisedPeriods'],
                         [{'period': '2026-06-01', 'sourceRef': 'stmt-mid', 'reason': 'no_forecast_period_start'}])
        self.assertEqual(r['unmatchedForecastPeriods'],
                         [{'period': '2028-01-01', 'reason': 'not_observable_before_cutoff'}])
        empty = fund_cash_forecast_error(error_config(observations=[]))
        self.assertEqual((empty['computationStatus'], empty['meanAbsoluteError']['calledMinor']),
                         ('unavailable_no_matched_periods', None))

    def test_look_ahead_and_invalid_observations(self):
        late = {'period': '2028-01-01', 'calledMinor': '0', 'distributedMinor': '0', 'sourceRef': 'late'}
        for c, code in [
            (error_config(observations=[late]), 'LOOK_AHEAD'),
            (error_config(observations=[{**late, 'period': '2027-01-01'}], cutoff='2027-06-01'), 'LOOK_AHEAD'),
            (error_config(observations=[{**late, 'period': '2026-01-01'}] * 2), 'DUPLICATE_OBSERVATION'),
            (error_config(observations=[{**late, 'period': '2026-01-01', 'calledMinor': '-1'}]), 'NEGATIVE_DOMAIN'),
            ({**error_config(), 'currency': 'EUR'}, 'CURRENCY_MISMATCH'),
        ]:
            with self.assertRaises(NumericalError) as caught:
                fund_cash_forecast_error(c)
            self.assertEqual(caught.exception.code, code)
        c = error_config('plan_output')
        c['forecast']['value']['modelVersion'] = 'other'
        with self.assertRaises(NumericalError) as caught:
            fund_cash_forecast_error(c)
        self.assertEqual(caught.exception.code, 'FORECAST_SOURCE')

    def test_forecast_error_immutability_and_proof_required(self):
        c = error_config('plan_output')
        before = copy.deepcopy(c)
        fund_cash_forecast_error(c)
        self.assertEqual(c, before)
        c['requestedAssurance'] = 'proof_required'
        self.assertEqual(fund_cash_forecast_error(c)['code'], 'UNSUPPORTED_CAPABILITY')


class ReferenceStudyInputTests(unittest.TestCase):
    def test_reference_study_specs_execute(self):
        root = Path(__file__).parent / 'reference_studies'
        for name, count in (('fund-cash-s04-2026-12-04', 6), ('fund-cash-scenarios-2026-12-04', 6)):
            spec = json.loads((root / (name + '-inputs.json')).read_text())
            self.assertEqual(spec['profile'], name)
            self.assertEqual(len(execute(spec)), count)


if __name__ == '__main__':
    unittest.main()
