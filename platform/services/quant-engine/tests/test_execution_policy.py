import copy
import json
import unittest
from decimal import Decimal, localcontext, ROUND_DOWN
from fractions import Fraction as F
from pathlib import Path
from gefi_quant.execution_policy import train_and_evaluate_policy, _Env
from gefi_quant.execution_sim import simulate_execution, _order, _buckets
from gefi_quant.cash import NumericalError
from reference_study import execute

STUDIES = Path(__file__).parent / 'reference_studies'


def fr(r):
    return F(int(r['numerator']), int(r['denominator']))


def scenario(sid, mids, volumes=(100, 100), eta='0', gamma='0', family='linear'):
    return {'id': sid, 'buckets': [{'bucket': i, 'marketVolume': v, 'midPriceMinor': m}
                                   for i, (v, m) in enumerate(zip(volumes, mids))],
            'temporaryImpact': eta, 'permanentImpact': gamma, 'impactFamily': family}


def config(train=None, held=None, **learning):
    l = {'seed': 7, 'episodes': 30, 'learningRate': '1', 'epsilon': '1', 'remainingBins': 4,
         'actionGrid': ['0', '0.5', '1'], 'curveChunk': 10}
    l.update(learning)
    return {'order': {'side': 'buy', 'quantity': 100, 'arrivalPriceMinor': '1000', 'currency': 'USD', 'minorDigits': 2},
            'forecastVolumes': [100, 100], 'participationCap': '1',
            'trainScenarios': train or [scenario('rise', ['1000', '1100'])],
            'heldOutScenarios': held or [scenario('rise2', ['1000', '1200'])],
            'learning': l, 'requestedAssurance': 'none'}


def wide_config(seed=11):
    """12 buckets, 3 training and 4 held-out scenarios (two square-root, one with missing liquidity)."""
    h = 12

    def sc(sid, k, family='linear', gap=False):
        vols = [None if gap and i == 5 else 800 + (i * 37 + k * 11) % 400 for i in range(h)]
        return scenario(sid, [str(1000 + (i * (k + 3)) % 30) for i in range(h)], vols, '0.3', '0.1', family)
    c = config([sc('t0', 0), sc('t1', 1), sc('t2', 2)],
               [sc('h0', 4), sc('h1', 5, 'square_root'), sc('h2', 6, gap=True), sc('h3', 7, 'square_root', True)],
               seed=seed, episodes=300, learningRate='0.2', epsilon='0.3', remainingBins=5,
               actionGrid=['0', '0.25', '0.5', '1'], curveChunk=100)
    c['order']['quantity'] = 700
    c['forecastVolumes'] = [1000] * h
    c['participationCap'] = '0.1'
    return c


class ExecutionPolicyTests(unittest.TestCase):
    def test_rising_prices_two_bucket_optimal_is_trade_all_in_bucket_zero(self):
        # Zero impact, cap 1, forecast slice 100. Buy 100 vs arrival 1000, mids 1000 -> 1100 (training).
        # a=0: 100 @1100 -> 100*100/(1000*100)*10000 = 1000 bps -> reward -1000; a=.5: 50 @1100 -> -500; a=1: 0.
        # alpha 1 => Q equals the (deterministic) reward once visited; greedy action '1'.
        r = train_and_evaluate_policy(config())
        top = r['training']['qTable'][3]  # bucket 0, remaining bin 3 (= min(3, floor(4*100/100)))
        self.assertEqual((top['bucket'], top['remainingBin']), (0, 3))
        self.assertEqual(top['actionValues'], [-1000.0, -500.0, 0.0])
        self.assertEqual(sum(top['visits']), 30)
        self.assertTrue(all(v >= 1 for v in top['visits']))
        self.assertEqual(top['greedyAction'], '1')
        # Held-out mids 1000 -> 1200: learned [100,0] costs 0; TWAP [50,50] costs 50*200/100000*10000 = 1000 bps.
        res = r['heldOut']['results'][0]
        self.assertEqual(res['learnedSchedule'], [100, 0])
        self.assertEqual(fr(res['schedules']['learned']['totalShortfallBps']), 0)
        self.assertEqual(fr(res['schedules']['twap']['totalShortfallBps']), 1000)
        self.assertEqual(fr(r['heldOut']['byFamily']['linear']['learnedMinusBaseline']['twap']['meanTotalShortfallBps']), -1000)
        self.assertEqual(r['rankingClaim'][:4], 'none')
        self.assertEqual((r['experimentStatus'], r['routing']), ('not_run', 'not_supported_simulation_only'))

    def test_falling_prices_wait_and_missing_liquidity_is_incomplete(self):
        # Mids 1000 -> 900: a=0 buys 100 @900 -> -1000 bps (reward +1000); a=.5 -> +500; a=1 -> 0. Greedy '0'.
        # Held-out 1000 -> 950 with bucket 1 missing liquidity: learned proposes [0,100], fills nothing;
        # opportunity 100*(950-1000) = -5000 minor -> -500 bps, executionStatus incomplete_unfilled.
        held = [scenario('fall_gap', ['1000', '950'], (100, None))]
        r = train_and_evaluate_policy(config([scenario('fall', ['1000', '900'])], held))
        self.assertEqual(r['training']['qTable'][3]['actionValues'], [1000.0, 500.0, 0.0])
        run = r['heldOut']['results'][0]['schedules']['learned']
        self.assertEqual(r['heldOut']['results'][0]['learnedSchedule'], [0, 100])
        self.assertEqual((run['executionStatus'], run['filledShares'], run['unfilledShares']), ('incomplete_unfilled', 0, 100))
        self.assertIsNone(run['executionShortfallBps'])
        self.assertEqual(fr(run['opportunityCostMinor']), -5000)
        self.assertEqual(fr(run['totalShortfallBps']), -500)
        self.assertEqual(run['missingLiquidityBuckets'], 1)
        self.assertEqual(fr(r['heldOut']['summary']['schedules']['learned']['completionRate']), 0)

    def test_greedy_training_curve_hand_derived(self):
        # epsilon 0, alpha 1, Q starts at 0 with lowest-index ties: episode 0 picks '0' (-1000), episode 1 '0.5'
        # (-500, now best), episode 2 '1' (0), episode 3 '1' again. Chunks of 2: means -750 and 0.
        r = train_and_evaluate_policy(config(epsilon='0', episodes=4, curveChunk=2))
        curve = r['training']['curve']
        self.assertEqual([(c['startEpisode'], c['episodes'], fr(c['meanEpisodeReturnBps'])) for c in curve],
                         [(0, 2, -750), (2, 2, 0)])
        self.assertEqual(r['training']['qTable'][3]['visits'], [1, 1, 2])
        self.assertEqual(r['training']['decisionSteps'], 4)
        self.assertNotIn('curve', r['heldOut'])

    def test_square_root_family_hand_computed(self):
        # Volumes 400, eta .1, flat 1000. Learned [100,0]: participation .25, sqrt .5 -> 1000*1.05 = 1050 -> 500 bps.
        # TWAP [50,50]: participation .125, sqrt truncated to 12 dp = .353553390593 -> fill 1035.3553390593,
        # cost 2 * 50 * 35.3553390593 = 3535.53390593 minor -> 353.553390593 bps.
        held = [scenario('lin', ['1000', '1200']), scenario('sq', ['1000', '1000'], (400, 400), '0.1', family='square_root')]
        r = train_and_evaluate_policy(config(held=held))
        sq = r['heldOut']['results'][1]
        self.assertEqual(sq['learnedSchedule'], [100, 0])
        self.assertEqual(fr(sq['schedules']['learned']['totalShortfallBps']), 500)
        with localcontext() as ctx:
            ctx.prec = 40
            root = Decimal('0.125').sqrt().quantize(Decimal('1e-12'), rounding=ROUND_DOWN)
        self.assertEqual(root, Decimal('0.353553390593'))
        twap = F(str(root)) * F(1, 10) * 1000 * 100 * 10000 / (1000 * 100)
        self.assertEqual(fr(sq['schedules']['twap']['totalShortfallBps']), twap)
        fam = r['heldOut']['byFamily']
        self.assertEqual((fam['linear']['trainedOnFamily'], fam['square_root']['trainedOnFamily']), (True, False))
        self.assertEqual(fr(fam['square_root']['learnedMinusBaseline']['twap']['meanTotalShortfallBps']), 500 - twap)
        self.assertEqual(fam['square_root']['scenarioIds'], ['sq'])

    def test_stepper_matches_slice1_simulator(self):
        # The step-by-step environment must reproduce slice-1 simulate_execution exactly (linear family),
        # including negative, over-cap, excess and missing-liquidity buckets; square-root with eta 0 equals linear.
        seed = 99
        for case in range(60):
            vols, sched = [], []
            for i in range(8):
                seed = (seed * 1103515245 + 12345) % 2 ** 31
                vols.append(None if seed % 9 == 0 else 200 + seed % 900)
                sched.append(seed % 160 - 20)
            mids = [str(990 + (i * 7 + case) % 25) for i in range(8)]
            side = 'buy' if case % 2 else 'sell'
            sim = simulate_execution({'order': {'side': side, 'quantity': 400, 'arrivalPriceMinor': '1000', 'currency': 'USD',
                                                'minorDigits': 2}, 'schedule': sched, 'requestedAssurance': 'none',
                                      'market': {'buckets': scenario('x', mids, vols)['buckets'], 'participationCap': '0.15',
                                                 'temporaryImpact': '0.3', 'permanentImpact': '0.2'}})
            order = _order({'side': side, 'quantity': 400, 'arrivalPriceMinor': '1000', 'currency': 'USD', 'minorDigits': 2})
            costs = {}
            for family, eta in (('linear', F(3, 10)), ('linear', F(0)), ('square_root', F(0))):
                sc = {'id': 'x', 'buckets': _buckets(scenario('x', mids, vols)['buckets']), 'family': family,
                      'eta': eta, 'gamma': F(1, 5)}
                env = _Env(order, sc, F(15, 100), 'evaluation', {'evaluation': {}})
                costs[family, eta] = (sum((env.step(p) for p in sched), F(0)), env.executed)
                if eta:
                    self.assertEqual(10000 * costs[family, eta][0] / (1000 * 400), fr(sim['totalShortfallBps']))
                    self.assertEqual(env.counts, sim['violations'])
                    self.assertEqual(env.executed, [b['executedShares'] for b in sim['buckets']])
            self.assertEqual(costs['linear', 0], costs['square_root', 0])

    def test_same_seed_identical_and_different_seed_may_differ(self):
        a = train_and_evaluate_policy(wide_config())
        b = train_and_evaluate_policy(wide_config())
        self.assertEqual(json.dumps(a, sort_keys=True), json.dumps(b, sort_keys=True))
        c = train_and_evaluate_policy(wide_config(seed=12))
        self.assertNotEqual(a['configurationSha256'], c['configurationSha256'])
        self.assertNotEqual([q['visits'] for q in a['training']['qTable']], [q['visits'] for q in c['training']['qTable']])

    def test_compute_bounds_and_invalid_inputs(self):
        def many(n):
            return [scenario('s', ['1000'] * n, [100] * n)]
        cases = [(lambda c: c['learning'].update(episodes=0), 'EPISODE_BOUND'),
                 (lambda c: c['learning'].update(episodes=5001), 'EPISODE_BOUND'),
                 (lambda c: c['learning'].update(remainingBins=21), 'BIN_BOUND'),
                 (lambda c: c['learning'].update(actionGrid=[str(i) for i in range(12)]), 'ACTION_BOUND'),
                 (lambda c: c['learning'].update(actionGrid=[]), 'ACTION_BOUND'),
                 (lambda c: c['learning'].update(actionGrid=['0', '1.5']), 'ACTION_RANGE'),
                 (lambda c: c['learning'].update(actionGrid=['1', '0']), 'ACTION_GRID_ORDER'),
                 (lambda c: c['learning'].update(seed=-1), 'INVALID_SEED'),
                 (lambda c: c['learning'].update(learningRate='0'), 'LEARNING_RATE_RANGE'),
                 (lambda c: c['learning'].update(epsilon='1.1'), 'EPSILON_RANGE'),
                 (lambda c: c['learning'].update(curveChunk=31), 'CURVE_CHUNK_RANGE'),
                 (lambda c: c.update(forecastVolumes=[100] * 51, trainScenarios=many(51)), 'BUCKET_BOUND'),
                 (lambda c: c.update(forecastVolumes=[100]), 'BUCKET_BOUND'),
                 (lambda c: c.update(forecastVolumes=[0, 0]), 'FORECAST_PROFILE_ZERO'),
                 (lambda c: c['trainScenarios'][0].update(impactFamily='square_root'), 'TRAINING_FAMILY_NOT_LINEAR'),
                 (lambda c: c['heldOutScenarios'][0].update(impactFamily='cubic'), 'INVALID_IMPACT_FAMILY'),
                 (lambda c: c['heldOutScenarios'][0].update(id='rise'), 'DUPLICATE_SCENARIO_ID'),
                 (lambda c: c.update(heldOutScenarios=[scenario('copy', ['1000', '1100'])]), 'HELD_OUT_CONTENT_OVERLAP'),
                 (lambda c: c.update(trainScenarios=many(3)), 'SCENARIO_HORIZON_MISMATCH'),
                 (lambda c: c.update(heldOutScenarios=[]), 'SCENARIO_COUNT'),
                 (lambda c: c['learning'].update(extra=1), 'INPUT_FIELDS')]
        for mutate, code in cases:
            c = config()
            mutate(c)
            with self.assertRaises(NumericalError, msg=code) as e:
                train_and_evaluate_policy(c)
            self.assertEqual(e.exception.code, code)
        r = train_and_evaluate_policy(config())
        self.assertEqual(r['computeBounds']['episodes'], [1, 5000])
        self.assertEqual(r['computeBounds']['buckets'][1], 50)

    def test_held_out_isolation_via_access_counters(self):
        c = wide_config()
        r = train_and_evaluate_policy(c)
        acc = r['scenarioAccess']
        # 300 round-robin episodes over 3 training scenarios -> 100 each; held-out never touched in training.
        self.assertEqual(acc['training'], {'t0': 100, 't1': 100, 't2': 100})
        # Evaluation: one greedy rollout + three baselines per held-out scenario; no training scenario evaluated.
        self.assertEqual(acc['evaluation'], {'h0': 4, 'h1': 4, 'h2': 4, 'h3': 4})
        # Changing held-out scenarios must leave the whole training object unchanged.
        c2 = copy.deepcopy(c)
        c2['heldOutScenarios'] = [scenario('other', ['1000'] * 12, [50] * 12, '0.9', '0.9', 'square_root')]
        r2 = train_and_evaluate_policy(c2)
        self.assertEqual(r['training'], r2['training'])
        self.assertEqual(r2['scenarioAccess']['evaluation'], {'other': 4})

    def test_quantity_conservation_across_held_out_runs(self):
        r = train_and_evaluate_policy(wide_config())
        q = r['orderQuantity']
        self.assertEqual(set(r['heldOut']['byFamily']), {'linear', 'square_root'})
        for res in r['heldOut']['results']:
            self.assertLessEqual(sum(res['learnedSchedule']), q)
            for name, run in res['schedules'].items():
                self.assertEqual(run['filledShares'] + run['unfilledShares'], q)
                self.assertEqual(run['quantityResidual'], 0)
                self.assertEqual(sum(run['executedSchedule']), run['filledShares'])
                self.assertTrue(all(0 <= e <= max(p, 0) for e, p in zip(run['executedSchedule'], run['proposedSchedule'])))
                self.assertEqual(fr(run['completion']), F(run['filledShares'], q))
            self.assertEqual(res['schedules']['learned']['proposedSchedule'], res['learnedSchedule'])
            # The learned policy only proposes within the forecast cap slice floor(.1*1000) = 100 and remaining.
            self.assertTrue(all(0 <= p <= 100 for p in res['learnedSchedule']))

    def test_proof_required_blocked(self):
        c = config()
        c['requestedAssurance'] = 'proof_required'
        r = train_and_evaluate_policy(c)
        self.assertEqual((r['computationStatus'], r['code']), ('blocked', 'UNSUPPORTED_CAPABILITY'))
        self.assertEqual(r['modelVersion'], 'execution-policy-1.0.0')

    def test_inputs_not_mutated(self):
        c = wide_config()
        before = copy.deepcopy(c)
        train_and_evaluate_policy(c)
        self.assertEqual(c, before)

    def test_reference_study_specs(self):
        for name, n in (('execution-sim-2026-12-04', 7), ('execution-policy-2026-12-04', 8)):
            spec = json.loads((STUDIES / (name + '-inputs.json')).read_text())
            self.assertEqual(spec['profile'], name)
            self.assertEqual(len(execute(spec)), n)


if __name__ == '__main__':
    unittest.main()
