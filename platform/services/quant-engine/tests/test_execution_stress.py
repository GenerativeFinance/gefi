import copy
import json
import unittest
from fractions import Fraction as F
from pathlib import Path
from gefi_quant.execution_stress import evaluate_execution_stress, _tail
from gefi_quant.cash import NumericalError
from reference_study import execute

STUDIES = Path(__file__).parent / 'reference_studies'


def fr(r):
    return F(int(r['numerator']), int(r['denominator']))


def market(mid, volumes, mids, eta='0', gamma='0', family='linear'):
    return {'id': mid, 'buckets': [{'bucket': i, 'marketVolume': v, 'midPriceMinor': m}
                                   for i, (v, m) in enumerate(zip(volumes, mids))],
            'temporaryImpact': eta, 'permanentImpact': gamma, 'impactFamily': family}


def config(**over):
    """Buy 100 @ arrival 1000, cap 1, zero impact; market A: volumes 100/300, mids 1000/1010."""
    c = {'order': {'side': 'buy', 'quantity': 100, 'arrivalPriceMinor': '1000', 'currency': 'USD', 'minorDigits': 2},
         'forecastVolumes': [100, 300], 'participationCap': '1',
         'markets': [market('A', [100, 300], ['1000', '1010'])],
         'cases': [{'id': 'A-base', 'market': 'A', 'kind': 'base'},
                   {'id': 'A-shock', 'market': 'A', 'kind': 'market_shock', 'startBucket': 1,
                    'priceShockMinor': '40', 'volumeMultiplier': '0.1'},
                   {'id': 'A-gap', 'market': 'A', 'kind': 'missing_liquidity', 'missingBuckets': [0]}],
         'policies': [{'id': 'wait', 'schedule': [0, 100]}, {'id': 'late', 'schedule': [0, 100, 5]}],
         'learnedPolicy': None, 'completionPenaltyBps': '100', 'tailQuantile': '0.5', 'requestedAssurance': 'none'}
    c.update(over)
    return c


def bps(r, policy, field='totalShortfallBps'):
    return [fr(run[field]) for run in r['policies'][policy]['runs']]


class ExecutionStressTests(unittest.TestCase):
    def test_derived_cases_and_baseline_schedules(self):
        # Shock from bucket 1: mid 1010+40 = 1050, volume floor(300*0.1) = 30. Gap: bucket 0 volume null.
        # Baselines (forecast 100/300, cap 1): TWAP [50,50], VWAP [25,75], front-loaded [100,0].
        r = evaluate_execution_stress(config())
        sc = {s['scenarioId']: s for s in r['scenarios']}
        self.assertEqual((sc['A-shock']['marketVolumes'], sc['A-shock']['midPricesMinor']), ([100, 30], ['1000', '1050']))
        self.assertEqual(sc['A-gap']['marketVolumes'], [None, 300])
        self.assertEqual([s['scenarioStatus'] for s in r['scenarios']], ['completion_feasible'] * 3)
        self.assertEqual([s['capacityShares'] for s in r['scenarios']], [400, 130, 300])
        self.assertEqual(r['baselineSchedules'], {'twap': [50, 50], 'vwap': [25, 75], 'arrival_front_loaded': [100, 0]})
        self.assertEqual((r['experimentStatus'], r['routing'], r['modelVersion']),
                         ('not_run', 'not_supported_simulation_only', 'execution-stress-1.0.0'))
        self.assertEqual(r['rankingClaim'][:4], 'none')

    def test_unchanged_shortfall_and_completion_penalty_hand_computed(self):
        # TWAP: base 50@1000 + 50@1010 -> 500 minor = 50 bps of 100000.
        # shock: 50@1000, bucket 1 clipped to 30 (cap) @1050 -> 1500; 20 unfilled marked at 1050 -> +1000;
        #        total 2500 -> 250 bps; penalty 100 bps * 20/100 = 20 bps (20*1000*100/10000 = 200 minor) -> 270.
        # gap:   bucket 0 null, 50@1010 -> 500; 50 unfilled at 1010 -> +500; 100 bps; penalty 50 -> 150 bps.
        r = evaluate_execution_stress(config())
        self.assertEqual(bps(r, 'twap'), [50, 250, 100])
        self.assertEqual(bps(r, 'twap', 'penalisedShortfallBps'), [50, 270, 150])
        shock = r['policies']['twap']['runs'][1]
        self.assertEqual((shock['executionStatus'], shock['unfilledShares']), ('incomplete_unfilled', 20))
        self.assertEqual(fr(shock['completionPenaltyMinor']), 200)
        self.assertEqual(fr(shock['penalisedShortfallMinor']), 2700)
        self.assertEqual(shock['violations']['over_participation_cap'], 1)
        # VWAP: base 75@1010 -> 750 = 75 bps; shock 30@1050 + 45 unfilled @1050 -> 1500+2250 = 375 (+45) bps;
        # gap 75@1010 + 25 unfilled @1010 -> 1000 = 100 (+25) bps.
        self.assertEqual(bps(r, 'vwap'), [75, 375, 100])
        self.assertEqual(bps(r, 'vwap', 'penalisedShortfallBps'), [75, 420, 125])
        # Front-loaded [100,0]: 0, 0; gap: nothing fills, 100 unfilled @1010 -> 100 bps (+100) -> 200.
        self.assertEqual(bps(r, 'arrival_front_loaded', 'penalisedShortfallBps'), [0, 0, 200])

    def test_tail_cost_quantile_rule_hand_computed(self):
        # alpha .5, N 3 -> k = ceil(1.5) = 2. TWAP total sorted 50,100,250: VaR 100,
        # CVaR = 100 + 150/(.5*3) = 200 (= (250/3 + 100/6)/.5). Penalised 50,150,270: VaR 150, CVaR 150 + 120/1.5 = 230.
        r = evaluate_execution_stress(config())
        tail = r['policies']['twap']['summary']['tail']
        self.assertEqual((fr(tail['totalShortfallBps']['valueAtRiskBps']), fr(tail['totalShortfallBps']['conditionalValueAtRiskBps'])), (100, 200))
        self.assertEqual((fr(tail['penalisedShortfallBps']['valueAtRiskBps']), fr(tail['penalisedShortfallBps']['conditionalValueAtRiskBps'])), (150, 230))
        self.assertEqual((tail['totalShortfallBps']['orderStatisticIndex'], tail['totalShortfallBps']['tailResolution']), (2, 'order_statistic'))
        # VWAP penalised 75,125,420: CVaR = 125 + 295/1.5 = 965/3.
        self.assertEqual(fr(r['policies']['vwap']['summary']['tail']['penalisedShortfallBps']['conditionalValueAtRiskBps']), F(965, 3))
        # alpha .9 -> k = ceil(2.7) = 3: VaR = CVaR = worst = 270.
        t9 = evaluate_execution_stress(config(tailQuantile='0.9'))['policies']['twap']['summary']['tail']['penalisedShortfallBps']
        self.assertEqual((fr(t9['valueAtRiskBps']), fr(t9['conditionalValueAtRiskBps']), t9['tailResolution']),
                         (270, 270, 'worst_scenario_only'))

    def test_tail_function_fractional_weights(self):
        # 10,20,30,40, alpha .7: k = ceil(2.8) = 3, VaR 30; tail mass .3 = 40 (.25) + 30 (.05) -> 11.5/.3 = 115/3.
        # alpha .25: k = 1, VaR 10; CVaR = mean of the top 75% = (20+30+40)/3 = 30.
        t = _tail([F(40), F(10), F(30), F(20)], F(7, 10))
        self.assertEqual((fr(t['valueAtRiskBps']), fr(t['conditionalValueAtRiskBps'])), (30, F(115, 3)))
        t = _tail([F(40), F(10), F(30), F(20)], F(1, 4))
        self.assertEqual((fr(t['valueAtRiskBps']), fr(t['conditionalValueAtRiskBps'])), (10, 30))

    def test_supplied_policy_versus_baselines_and_by_case_kind(self):
        # wait [0,100]: base 100@1010 = 100 bps; shock 30@1050 + 70 unfilled @1050 -> 5000 = 500 (+70) bps;
        # gap 100@1010 = 100 bps. Mean penalised 770/3 vs TWAP 470/3 -> +100; CVaR 1240/3 - 230 = 550/3;
        # completion 2/3 - 1/3 = 1/3. Under-execution in the shock is visible only through the penalty/completion.
        r = evaluate_execution_stress(config())
        self.assertEqual(bps(r, 'wait'), [100, 500, 100])
        d = r['policyMinusBaseline']['wait']['twap']
        self.assertEqual((fr(d['meanPenalisedShortfallBps']), fr(d['cvarPenalisedShortfallBps']), fr(d['completionRate'])),
                         (100, F(550, 3), F(1, 3)))
        self.assertEqual(fr(d['meanTotalShortfallBps']), F(700 - 400, 3))
        kind = r['policies']['wait']['byCaseKind']
        self.assertEqual(kind['market_shock']['scenarioIds'], ['A-shock'])
        self.assertEqual((fr(kind['market_shock']['meanPenalisedShortfallBps']), kind['market_shock']['unfilledShares']), (570, 70))
        self.assertEqual(fr(kind['missing_liquidity']['completionRate']), 1)
        self.assertEqual(set(r['policyMinusBaseline']), {'wait', 'late'})
        self.assertEqual(r['policies']['twap']['policyKind'], 'baseline')

    def test_after_horizon_violation_counted_not_executed(self):
        # late [0,100,5]: same fills as wait; the 5 shares at index 2 >= horizon 2 count once per case (3 total).
        r = evaluate_execution_stress(config())
        late = r['policies']['late']['summary']
        self.assertEqual(bps(r, 'late'), [100, 500, 100])
        self.assertEqual(late['violationsByType']['after_horizon'], 3)
        self.assertEqual(late['violationsByType']['over_participation_cap'], 1)
        self.assertEqual(late['totalViolations'], 4)

    def test_sell_side_negative_shock(self):
        # Sell 100, mids 1000/990, shock -20 from bucket 1 -> 970. TWAP [50,50]:
        # base 50*(1000-990) = 500 -> 50 bps; shock 50*(1000-970) = 1500 -> 150 bps.
        c = config(markets=[market('S', [100, 100], ['1000', '990'])], forecastVolumes=[100, 100], policies=[],
                   cases=[{'id': 's', 'market': 'S', 'kind': 'base'},
                          {'id': 's-shock', 'market': 'S', 'kind': 'market_shock', 'startBucket': 1,
                           'priceShockMinor': '-20', 'volumeMultiplier': '1'}])
        c['order']['side'] = 'sell'
        r = evaluate_execution_stress(c)
        self.assertEqual(bps(r, 'twap'), [50, 150])
        self.assertEqual(r['policyMinusBaseline'], {})

    def test_unavailable_and_infeasible_scenarios_retained(self):
        # cap .1: capacity floor(10)+floor(30) = 40 < 100 -> infeasible_full_completion; all buckets missing or
        # volume multiplied by 0 -> unavailable_no_liquidity. TWAP fills 10+30 = 40 in base; 0 in the others.
        c = config(participationCap='0.1', policies=[],
                   cases=[{'id': 'base', 'market': 'A', 'kind': 'base'},
                          {'id': 'dark', 'market': 'A', 'kind': 'missing_liquidity', 'missingBuckets': [1, 0]},
                          {'id': 'halt', 'market': 'A', 'kind': 'market_shock', 'startBucket': 0,
                           'priceShockMinor': '0', 'volumeMultiplier': '0'}])
        r = evaluate_execution_stress(c)
        self.assertEqual([s['scenarioStatus'] for s in r['scenarios']],
                         ['infeasible_full_completion', 'unavailable_no_liquidity', 'unavailable_no_liquidity'])
        self.assertEqual([run['filledShares'] for run in r['policies']['twap']['runs']], [40, 0, 0])
        # dark/halt: nothing fills, 100 unfilled marked at 1010 -> 100 bps; penalty 100 -> 200 bps each.
        self.assertEqual(bps(r, 'twap', 'penalisedShortfallBps')[1:], [200, 200])
        self.assertEqual(fr(r['policies']['twap']['summary']['completionRate']), 0)

    def test_square_root_family_runs(self):
        # Volumes 400, eta .1, flat 1000, TWAP [50,50] buy: participation .125, sqrtT = .353553390593
        # -> 2*50*1000*.1*.353553390593 minor = 3535.53390593 -> 353.553390593 bps (no unfilled).
        c = config(markets=[market('Q', [400, 400], ['1000', '1000'], eta='0.1', family='square_root')],
                   forecastVolumes=[400, 400], policies=[], cases=[{'id': 'q', 'market': 'Q', 'kind': 'base'}])
        r = evaluate_execution_stress(c)
        self.assertEqual(bps(r, 'twap'), [F('353.553390593')])
        self.assertEqual(r['scenarios'][0]['impactFamily'], 'square_root')

    def test_learned_policy_on_same_cases(self):
        # Slice-2 training on rise 1000 -> 1100 (seed 7, epsilon 1, alpha 1, 30 episodes) learns 'trade all now'.
        # Base B (1000 -> 1050): learned [100,0] -> 0 bps; TWAP 50@1050 -> 2500 minor = 250 bps.
        # Shock B (+10, volumes *.5 = 50/50): learned 100 clipped to 50 @1010 (500) then final 50 @1060 (3000)
        # -> 350 bps; TWAP the same 350. Mean learned - TWAP = 175 - 300 = -125.
        rise = market('rise', [100, 100], ['1000', '1100'])
        learning = {'seed': 7, 'episodes': 30, 'learningRate': '1', 'epsilon': '1', 'remainingBins': 4,
                    'actionGrid': ['0', '0.5', '1'], 'curveChunk': 10}
        c = config(markets=[market('B', [100, 100], ['1000', '1050'])], forecastVolumes=[100, 100], policies=[],
                   cases=[{'id': 'b', 'market': 'B', 'kind': 'base'},
                          {'id': 'b-shock', 'market': 'B', 'kind': 'market_shock', 'startBucket': 0,
                           'priceShockMinor': '10', 'volumeMultiplier': '0.5'}],
                   learnedPolicy={'trainScenarios': [rise], 'learning': learning})
        r = evaluate_execution_stress(c)
        runs = r['policies']['learned']['runs']
        self.assertEqual([run['proposedSchedule'] for run in runs], [[100, 0], [100, 50]])
        self.assertEqual(bps(r, 'learned'), [0, 350])
        self.assertEqual(bps(r, 'twap'), [250, 350])
        self.assertEqual(runs[1]['violations']['over_participation_cap'], 1)
        self.assertEqual(fr(r['policyMinusBaseline']['learned']['twap']['meanTotalShortfallBps']), -125)
        prov = r['learnedPolicyProvenance']
        self.assertEqual((prov['modelVersion'], prov['trainScenarioIds']), ('execution-policy-1.0.0', ['rise']))
        self.assertEqual(prov['scenarioAccess']['training'], {'rise': 30})

    def test_error_codes(self):
        shock = {'id': 'x', 'market': 'A', 'kind': 'market_shock', 'startBucket': 0, 'priceShockMinor': '0', 'volumeMultiplier': '1'}
        cases = [
            ({'completionPenaltyBps': '-1'}, 'PENALTY_RANGE'),
            ({'tailQuantile': '1'}, 'TAIL_QUANTILE_RANGE'),
            ({'tailQuantile': '0'}, 'TAIL_QUANTILE_RANGE'),
            ({'cases': [{'id': 'x', 'market': 'A', 'kind': 'crash'}]}, 'INVALID_CASE_KIND'),
            ({'cases': [{'id': 'x', 'market': 'Z', 'kind': 'base'}]}, 'UNKNOWN_MARKET'),
            ({'cases': [{'id': 'x', 'market': 'A', 'kind': 'missing_liquidity', 'missingBuckets': []}]}, 'MISSING_BUCKETS'),
            ({'cases': [{'id': 'x', 'market': 'A', 'kind': 'missing_liquidity', 'missingBuckets': [0, 0]}]}, 'MISSING_BUCKETS'),
            ({'cases': [{**shock, 'volumeMultiplier': '11'}]}, 'VOLUME_MULTIPLIER_RANGE'),
            ({'cases': [{**shock, 'priceShockMinor': '-1000'}]}, 'NONPOSITIVE_PRICE'),
            ({'cases': [{**shock, 'startBucket': 2}]}, 'INVALID_INTEGER'),
            ({'cases': [{'id': 'x', 'market': 'A', 'kind': 'base'}] * 2}, 'DUPLICATE_SCENARIO_ID'),
            ({'policies': [{'id': 'twap', 'schedule': [1, 1]}]}, 'POLICY_ID_RESERVED'),
            ({'forecastVolumes': [100, 100, 100]}, 'SCENARIO_HORIZON_MISMATCH'),
            ({'markets': [market('A', [1], ['1']), market('A', [1], ['1'])]}, 'DUPLICATE_MARKET_ID'),
        ]
        for over, code in cases:
            with self.assertRaises(NumericalError) as e:
                evaluate_execution_stress(config(**over))
            self.assertEqual(e.exception.code, code, over)

    def test_proof_required_blocked_and_inputs_not_mutated(self):
        r = evaluate_execution_stress(config(requestedAssurance='proof_required'))
        self.assertEqual((r['computationStatus'], r['code']), ('blocked', 'UNSUPPORTED_CAPABILITY'))
        c = config()
        before = copy.deepcopy(c)
        evaluate_execution_stress(c)
        self.assertEqual(c, before)

    def test_reference_study_spec(self):
        name = 'execution-stress-2026-12-04'
        spec = json.loads((STUDIES / (name + '-inputs.json')).read_text())
        self.assertEqual(spec['profile'], name)
        self.assertEqual(len(execute(spec)), 8)


if __name__ == '__main__':
    unittest.main()
