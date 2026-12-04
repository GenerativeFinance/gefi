import copy
import unittest
from fractions import Fraction as F
from gefi_quant.execution_sim import simulate_execution, compare_schedules, baseline_schedules
from gefi_quant.cash import NumericalError


def fr(r):
    return F(int(r['numerator']), int(r['denominator']))


def bucket(i, volume, mid):
    return {'bucket': i, 'marketVolume': volume, 'midPriceMinor': mid}


def config(side='buy', quantity=100, schedule=None, eta='0', gamma='0', cap='0.1', buckets=None):
    return {'order': {'side': side, 'quantity': quantity, 'arrivalPriceMinor': '1000', 'currency': 'USD', 'minorDigits': 2},
            'market': {'buckets': buckets or [bucket(0, 1000, '1000'), bucket(1, 1000, '1010')],
                       'participationCap': cap, 'temporaryImpact': eta, 'permanentImpact': gamma},
            'schedule': schedule if schedule is not None else [50, 50], 'requestedAssurance': 'none'}


def scenarios():
    flat = [bucket(i, 1000, '1000') for i in range(4)]
    shock = [bucket(0, 1000, '1000'), bucket(1, 400, '1050'), bucket(2, 1500, '1080'), bucket(3, 1000, '1060')]
    gap = [bucket(0, 1000, '1000'), bucket(1, None, '1000'), bucket(2, 1000, '995'), bucket(3, 1000, '990')]
    return [{'id': 'flat', 'buckets': flat, 'temporaryImpact': '0.1', 'permanentImpact': '0.05'},
            {'id': 'shock', 'buckets': shock, 'temporaryImpact': '0.3', 'permanentImpact': '0.1'},
            {'id': 'gap', 'buckets': gap, 'temporaryImpact': '0', 'permanentImpact': '0'}]


def compare_config(schedule):
    return {'order': {'side': 'buy', 'quantity': 200, 'arrivalPriceMinor': '1000', 'currency': 'USD', 'minorDigits': 2},
            'schedule': schedule, 'forecastVolumes': [1000, 1000, 1000, 1000], 'participationCap': '0.1',
            'scenarios': scenarios(), 'requestedAssurance': 'none'}


class ExecutionSimTests(unittest.TestCase):
    def test_two_bucket_zero_impact_buy_hand_computed(self):
        # 50 @ 1000 and 50 @ 1010 vs arrival 1000: shortfall 50*0 + 50*10 = 500 minor;
        # filled arrival notional 100*1000 = 100000 -> 500/100000*10000 = 50 bps; cash -(50000+50500).
        r = simulate_execution(config())
        self.assertEqual(r['executionStatus'], 'complete')
        self.assertEqual(r['routing'], 'not_supported_simulation_only')
        self.assertEqual(fr(r['executionShortfallMinor']), 500)
        self.assertEqual(fr(r['executionShortfallBps']), 50)
        self.assertEqual(fr(r['totalShortfallBps']), 50)
        self.assertEqual(fr(r['opportunityCostMinor']), 0)
        self.assertEqual(fr(r['cashMinor']), -100500)
        self.assertEqual(fr(r['averageFillPriceMinor']), 1005)
        self.assertEqual([fr(v) for v in r['completionTrajectory']], [F(1, 2), 1])
        self.assertEqual(r['quantityResidual'], 0)
        self.assertEqual(r['experimentStatus'], 'not_run')

    def test_sell_side_reverses_sign_and_cash(self):
        # Selling into a rising path is favourable: 50*(1000-1000) + 50*(1000-1010) = -500 -> -50 bps; cash +100500.
        r = simulate_execution(config(side='sell'))
        self.assertEqual(fr(r['executionShortfallMinor']), -500)
        self.assertEqual(fr(r['executionShortfallBps']), -50)
        self.assertEqual(fr(r['cashMinor']), 100500)

    def test_temporary_and_permanent_impact_hand_computed(self):
        # eta .5, gamma .2, mids 1000/1000, volumes 1000/1000 (horizon volume 2000), schedule 60/40.
        # b0: mid 1000, part .06 -> price 1000*1.03 = 1030.
        # b1: mid 1000*(1+.2*60/2000) = 1006, part .04 -> price 1006*1.02 = 1026.12.
        # shortfall 60*30 + 40*26.12 = 2844.8 minor = 284.48 bps of 100000.
        bs = [bucket(0, 1000, '1000'), bucket(1, 1000, '1000')]
        r = simulate_execution(config(schedule=[60, 40], eta='0.5', gamma='0.2', buckets=bs))
        self.assertEqual(fr(r['buckets'][0]['fillPriceMinor']), 1030)
        self.assertEqual(fr(r['buckets'][1]['impactedMidMinor']), 1006)
        self.assertEqual(fr(r['buckets'][1]['fillPriceMinor']), F('1026.12'))
        self.assertEqual(fr(r['executionShortfallMinor']), F('2844.8'))
        self.assertEqual(fr(r['executionShortfallBps']), F('284.48'))
        self.assertEqual(fr(r['cashMinor']), F('-102844.8'))
        # Final mid after all 100 shares: 1000*(1+.2*100/2000) = 1010 (no unfilled, so no opportunity cost).
        self.assertEqual(fr(r['finalImpactedMidMinor']), 1010)

    def test_participation_cap_clipping_and_violation_counts(self):
        # cap .1 * 1000 = 100 per bucket: 150 -> 100; remaining 0 shares proposed in bucket 1 -> 50 unfilled.
        r = simulate_execution(config(quantity=150, schedule=[150, 0]))
        self.assertEqual(r['buckets'][0]['executedShares'], 100)
        self.assertEqual(r['violations']['over_participation_cap'], 1)
        self.assertEqual((r['filledShares'], r['unfilledShares']), (100, 50))
        self.assertEqual(r['executionStatus'], 'incomplete_unfilled')
        # Non-integer cap: floor(.15 * 333) = floor(49.95) = 49.
        bs = [bucket(0, 333, '1000'), bucket(1, 1000, '1000')]
        r = simulate_execution(config(schedule=[60, 40], cap='0.15', buckets=bs))
        self.assertEqual(r['buckets'][0]['executedShares'], 49)
        self.assertEqual(r['unfilledShares'], 11)

    def test_negative_excess_and_after_horizon_actions(self):
        r = simulate_execution(config(schedule=[-5, 80, 30, 0, -2]))
        self.assertEqual(r['buckets'][0]['executedShares'], 0)
        self.assertEqual(r['buckets'][1]['executedShares'], 80)
        self.assertEqual(r['violations'], {'negative_slice': 1, 'over_participation_cap': 0,
                                           'exceeds_remaining_quantity': 0, 'after_horizon': 2})
        self.assertEqual(r['notExecutedAfterHorizon'], [{'index': 2, 'proposedShares': 30}, {'index': 4, 'proposedShares': -2}])
        r = simulate_execution(config(schedule=[80, 80]))
        self.assertEqual(r['buckets'][1]['executedShares'], 20)
        self.assertEqual(r['violations']['exceeds_remaining_quantity'], 1)
        self.assertEqual(r['totalViolations'], 1)

    def test_missing_liquidity_is_incomplete_with_opportunity_cost(self):
        # Bucket 1 volume null: 50 filled @1000 (0 shortfall), 50 unfilled at last mid 1010:
        # opportunity 50*(1010-1000) = 500; total bps = 500/(1000*100)*10000 = 50; execution bps 0.
        bs = [bucket(0, 1000, '1000'), bucket(1, None, '1010')]
        r = simulate_execution(config(buckets=bs))
        self.assertEqual(r['buckets'][1]['state'], 'missing_liquidity')
        self.assertEqual(r['executionStatus'], 'incomplete_unfilled')
        self.assertEqual(r['missingLiquidityBuckets'], 1)
        self.assertEqual(fr(r['executionShortfallBps']), 0)
        self.assertEqual(fr(r['opportunityCostMinor']), 500)
        self.assertEqual(fr(r['totalShortfallBps']), 50)
        self.assertEqual(r['totalViolations'], 0)
        r = simulate_execution(config(schedule=[0, 100], buckets=bs))
        self.assertIsNone(r['executionShortfallBps'])
        self.assertIsNone(r['averageFillPriceMinor'])

    def test_quantity_conservation_over_deterministic_schedules(self):
        bs = [bucket(i, None if i % 7 == 3 else (i * 37) % 500, str(1000 + (i * 13) % 40)) for i in range(20)]
        seed = 12345
        for case in range(200):
            sched = []
            for _ in range(25):
                seed = (seed * 1103515245 + 12345) % 2 ** 31
                sched.append(seed % 120 - 20)
            c = config(side='buy' if case % 2 else 'sell', quantity=300 + case, schedule=sched,
                       eta='0.2', gamma='0.1', cap='0.25', buckets=copy.deepcopy(bs))
            r = simulate_execution(c)
            q = c['order']['quantity']
            self.assertEqual(r['filledShares'] + r['unfilledShares'], q)
            self.assertEqual(r['quantityResidual'], 0)
            self.assertEqual(sum(b['executedShares'] for b in r['buckets']), r['filledShares'])
            traj = [fr(v) for v in r['completionTrajectory']]
            self.assertEqual(traj, sorted(traj))
            for b in r['buckets']:
                self.assertGreaterEqual(b['executedShares'], 0)
                if b['marketVolume'] is None:
                    self.assertEqual(b['executedShares'], 0)
                else:
                    self.assertLessEqual(b['executedShares'], F(1, 4) * b['marketVolume'])
            self.assertEqual(r['violations']['after_horizon'], sum(1 for v in sched[20:] if v != 0))

    def test_baseline_rounding_sums_exactly(self):
        # TWAP 10/4 = 2 r2 -> [3,3,2,2]; VWAP [1,1,1] ideal 3.33 each -> [4,3,3] (tie -> earliest);
        # VWAP [5,3,2] q7 ideal 3.5/2.1/1.4 -> floors 3/2/1, remainder to .5 -> [4,2,1];
        # front-loaded cap .1 forecast [500,300,200] limits 50/30/20, q70 -> [50,20,0].
        self.assertEqual(baseline_schedules(10, [1, 1, 1, 1], F(1))['twap'], [3, 3, 2, 2])
        self.assertEqual(baseline_schedules(10, [1, 1, 1], F(1))['vwap'], [4, 3, 3])
        self.assertEqual(baseline_schedules(7, [5, 3, 2], F(1))['vwap'], [4, 2, 1])
        self.assertEqual(baseline_schedules(70, [500, 300, 200], F(1, 10))['arrival_front_loaded'], [50, 20, 0])
        for q in range(1, 120, 7):
            for profile in ([3, 0, 7, 1, 1], [1] * 13, [999, 1, 0, 2]):
                b = baseline_schedules(q, profile, F(1))
                self.assertEqual(sum(b['twap']), q)
                self.assertEqual(sum(b['vwap']), q)
                self.assertEqual(max(b['twap']) - min(b['twap']), 0 if q % len(profile) == 0 else 1)

    def test_compare_schedules_across_scenarios(self):
        c = compare_config([50, 50, 50, 50])
        r = compare_schedules(c)
        self.assertEqual(r['scenarioIds'], ['flat', 'shock', 'gap'])
        self.assertEqual(set(r['schedules']), {'supplied', 'twap', 'vwap', 'arrival_front_loaded'})
        # Supplied equals TWAP here, so all differences to TWAP are exactly zero.
        self.assertEqual(r['schedules']['twap']['schedule'], [50, 50, 50, 50])
        self.assertEqual(r['suppliedMinusBaseline']['twap'], {'meanTotalShortfallBps': {'numerator': '0', 'denominator': '1'},
                                                              'worstTotalShortfallBps': {'numerator': '0', 'denominator': '1'},
                                                              'completionRate': {'numerator': '0', 'denominator': '1'},
                                                              'totalViolations': 0})
        # Gap scenario (zero impact): 50 shares miss bucket 1 -> incomplete; 'shock' bucket 1 cap 40 < 50 -> clipped.
        sup = r['schedules']['supplied']
        self.assertEqual(fr(sup['completionRate']), F(1, 3))
        self.assertEqual(sup['violationsByType']['over_participation_cap'], 1)
        gap = sup['scenarios'][2]
        # gap: fills 50@1000, 50@995, 50@990 -> shortfall -250-500 = -750; unfilled 50 * (990-1000) = -500;
        # total -1250 / (1000*200) * 10000 = -62.5 bps.
        self.assertEqual(fr(gap['totalShortfallBps']), F('-62.5'))
        flat = sup['scenarios'][0]
        means = [fr(s['totalShortfallBps']) for s in sup['scenarios']]
        self.assertEqual(fr(sup['meanTotalShortfallBps']), sum(means) / 3)
        self.assertEqual(fr(sup['worstTotalShortfallBps']), max(means))
        self.assertGreater(fr(flat['totalShortfallBps']), 0)
        # A front-loaded supplied schedule: differences are exactly supplied - baseline.
        r = compare_schedules(compare_config([100, 100, 0, 0]))
        s, v = r['schedules']['supplied'], r['schedules']['vwap']
        self.assertEqual(fr(r['suppliedMinusBaseline']['vwap']['meanTotalShortfallBps']),
                         fr(s['meanTotalShortfallBps']) - fr(v['meanTotalShortfallBps']))
        self.assertEqual(r['suppliedMinusBaseline']['vwap']['totalViolations'], s['totalViolations'] - v['totalViolations'])
        self.assertTrue(r['rankingClaim'].startswith('none'))

    def test_invalid_inputs_raise_specific_codes(self):
        cases = [(lambda c: c['order'].update(side='hold'), 'INVALID_SIDE'),
                 (lambda c: c['order'].update(quantity=0), 'INVALID_INTEGER'),
                 (lambda c: c['order'].update(arrivalPriceMinor='0'), 'NONPOSITIVE_PRICE'),
                 (lambda c: c['market'].update(participationCap='0'), 'PARTICIPATION_CAP_RANGE'),
                 (lambda c: c['market'].update(temporaryImpact='1'), 'IMPACT_RANGE'),
                 (lambda c: c['market']['buckets'][1].update(bucket=5), 'BUCKET_INDEX'),
                 (lambda c: c['market'].update(buckets=[bucket(i, 1, '1') for i in range(391)]), 'BUCKET_COUNT'),
                 (lambda c: c.update(schedule=[True, 1]), 'INVALID_SCHEDULE'),
                 (lambda c: c.update(schedule=[]), 'SCHEDULE_LENGTH'),
                 (lambda c: c['order'].update(currency='usd'), 'INVALID_CURRENCY'),
                 (lambda c: c.update(extra=1), 'INPUT_FIELDS')]
        for mutate, code in cases:
            c = config()
            mutate(c)
            with self.assertRaises(NumericalError) as e:
                simulate_execution(c)
            self.assertEqual(e.exception.code, code)
        c = compare_config([50, 50, 50, 50])
        c['scenarios'][1]['id'] = 'flat'
        with self.assertRaises(NumericalError) as e:
            compare_schedules(c)
        self.assertEqual(e.exception.code, 'DUPLICATE_SCENARIO_ID')
        c = compare_config([50, 50, 50, 50])
        c['forecastVolumes'] = [1000, 1000, 1000]
        with self.assertRaises(NumericalError) as e:
            compare_schedules(c)
        self.assertEqual(e.exception.code, 'SCENARIO_HORIZON_MISMATCH')

    def test_proof_required_blocked(self):
        for fn, c in ((simulate_execution, config()), (compare_schedules, compare_config([50, 50, 50, 50]))):
            c['requestedAssurance'] = 'proof_required'
            r = fn(c)
            self.assertEqual((r['computationStatus'], r['code']), ('blocked', 'UNSUPPORTED_CAPABILITY'))
            self.assertEqual(r['modelVersion'], 'execution-sim-1.0.0')

    def test_inputs_not_mutated(self):
        c = config(schedule=[-5, 150, 7], eta='0.1', gamma='0.1')
        before = copy.deepcopy(c)
        simulate_execution(c)
        self.assertEqual(c, before)
        c = compare_config([60, 60, 60, 60])
        before = copy.deepcopy(c)
        compare_schedules(c)
        self.assertEqual(c, before)


if __name__ == '__main__':
    unittest.main()
