import copy
import hashlib
import json
import math
import random
import unittest
from fractions import Fraction as F
from harness import Sample
from backtest import rolling_origin, verify_manifest, point_in_time_prices, execute_trades, compare_forecasts, seed_dispersion, diebold_mariano, cluster_robust_t, \
    cluster_bootstrap, student_t_two_sided, MIN_CLUSTERS


def day(d, h=0):
    return '2024-01-%02dT%02d:00:00Z' % (d, h)


SAMPLES = [Sample('d%d' % d, 'syn', day(d), day(d), day(d + 2), 'v-ok', (float(d),), float(d)) for d in range(1, 11)]
VINTAGES = {'v-ok': '2023-12-31T00:00:00Z', 'v-late': day(7)}


def spec(**change):
    s = dict(id='rolling-synthetic', version='v1', firstOrigin=day(6), endOrigins=day(9), stepSeconds=86400, window='expanding',
             windowSeconds=None, horizonSeconds=2 * 86400, embargoSeconds=86400, minTrain=2)
    s.update(change)
    return s


class RollingOriginTests(unittest.TestCase):
    def test_hand_purged_embargoed_expanding_folds(self):
        m = rolling_origin(SAMPLES, VINTAGES, spec())
        f = m['folds']
        self.assertEqual(len(f), 3)
        # origin Jan 6: label_end + 1d <= Jan 6 -> decisions up to Jan 3; Jan 4/5 purged
        self.assertEqual((f[0]['train'], f[0]['purged'], f[0]['test']), (['d1', 'd2', 'd3'], ['d4', 'd5'], ['d6']))
        self.assertEqual((f[2]['train'], f[2]['test']), (['d1', 'd2', 'd3', 'd4', 'd5'], ['d8']))
        self.assertEqual(m['readyFolds'], 3)
        for fold in f:  # no training label reaches into the test window
            self.assertTrue(set(fold['train']).isdisjoint(fold['test'] + fold['purged']))

    def test_manifest_is_order_independent_and_replayable(self):
        m = rolling_origin(SAMPLES, VINTAGES, spec())
        self.assertEqual(m, rolling_origin(list(reversed(SAMPLES)), VINTAGES, spec()))
        self.assertTrue(verify_manifest(SAMPLES, VINTAGES, spec(), m))
        forged = copy.deepcopy(m); forged['folds'][0]['train'].append('d6')
        with self.assertRaisesRegex(ValueError, 'forged'):
            verify_manifest(SAMPLES, VINTAGES, spec(), forged)
        self.assertNotEqual(m['manifestDigest'], rolling_origin(SAMPLES, VINTAGES, spec(embargoSeconds=0))['manifestDigest'])

    def test_sliding_window_insufficient_training_stays_visible(self):
        f = rolling_origin(SAMPLES, VINTAGES, spec(window='sliding', windowSeconds=2 * 86400))['folds']
        self.assertEqual((f[0]['train'], f[0]['status']), ([], 'insufficient_training'))

    def test_leakage_fixtures_rejected(self):
        late = SAMPLES[:5] + [Sample('rev', 'syn', day(6), day(6), day(8), 'v-late', (1.,), 1.)]
        cases = [(late, 'revised-vintage'),
                 (SAMPLES + [Sample('fut', 'syn', day(6), day(7), day(8), 'v-ok', (1.,), 1.)], 'future feature'),
                 (SAMPLES + [Sample('long', 'syn', day(6), day(6), day(9), 'v-ok', (1.,), 1.)], 'horizon'),
                 (SAMPLES + [Sample('gone', 'syn', day(6), day(6), day(7), 'v-ok', (1.,), 1., day(5))], 'delisting'),
                 (SAMPLES + [Sample('x', 'syn', day(6), day(6), day(7), 'v-none', (1.,), 1.)], 'undeclared vintage')]
        for rows, message in cases:
            with self.assertRaisesRegex(ValueError, message):
                rolling_origin(rows, VINTAGES, spec())
        with self.assertRaisesRegex(ValueError, 'windowSeconds'):
            rolling_origin(SAMPLES, VINTAGES, spec(windowSeconds=86400))


PRICES = [('2024-01-01', '100'), ('2024-01-02', '102'), ('2024-01-03', '51'), ('2024-01-04', '52')]
ACTIONS = [dict(id='split', type='split', exDate='2024-01-03', announcedAt='2024-01-01T00:00:00Z', value='2'),
           dict(id='div', type='cash_dividend', exDate='2024-01-04', announcedAt='2024-01-02T00:00:00Z', value='1.02')]


class CorporateActionTests(unittest.TestCase):
    def test_hand_split_then_dividend_back_adjustment(self):
        r = point_in_time_prices(PRICES, ACTIONS, '2024-01-04T21:00:00Z')
        # split halves pre-ex closes; dividend factor 1 - 1.02/51 = 0.98 on closes before Jan 4
        self.assertEqual([v for _, v in r['adjusted']], [F(49), F(4998, 100), F(4998, 100), F(52)])
        self.assertEqual([a['factor'] for a in r['applied']], ['1/2', '49/50'])

    def test_future_actions_never_applied(self):
        r = point_in_time_prices(PRICES, ACTIONS, '2024-01-03T12:00:00Z')
        self.assertEqual([v for _, v in r['adjusted']], [F(50), F(51), F(51), F(52)])
        self.assertEqual(r['ignored'], [{'id': 'div', 'reason': 'not known at decision time'}])
        late = [dict(ACTIONS[0], announcedAt='2024-01-03T00:00:00Z')]
        with self.assertRaisesRegex(ValueError, 'announced after ex-date'):
            point_in_time_prices(PRICES, [dict(ACTIONS[0], announcedAt='2024-01-04T00:00:00Z')], '2024-01-05T00:00:00Z')
        self.assertEqual(point_in_time_prices(PRICES, late, '2024-01-02T23:00:00Z')['applied'], [])


BARS = {'X': [dict(date='2024-01-0%d' % (i + 1), mid=m, volume='1000') for i, m in enumerate(['100', '101', '103', '104', '110'])]}
MODEL = dict(id='declared-costs-v1', feeBps='1', halfSpreadBps='5', impactBpsPerParticipation='100', latencyBars=1,
             fundingBpsAnnual='360', borrowBpsAnnual='720')


class ExecutionTests(unittest.TestCase):
    def test_hand_long_trade_costs(self):
        r = execute_trades([dict(id='L', asset='X', direction='long', quantity='10', entrySignal=0, exitSignal=2)], BARS, MODEL)
        t = r['trades'][0]
        # fills at bars 1 and 3: notional 1010 + 1040 = 2050
        self.assertEqual((t['fillBars'], t['grossAtSignal'], t['latency']), ([1, 3], '30', '0'))
        self.assertEqual((F(t['fees']), F(t['spread_slippage']), F(t['funding_borrow'])), (F('0.205'), F('1.23'), F('0.202')))
        self.assertEqual(F(t['net']), F('28.363'))
        self.assertEqual(r['harnessReconciliation']['net'], '28.363')

    def test_short_trade_latency_borrow_and_unfilled(self):
        trades = [dict(id='S', asset='X', direction='short', quantity='10', entrySignal=1, exitSignal=3),
                  dict(id='late', asset='X', direction='long', quantity='1', entrySignal=1, exitSignal=4)]
        r = execute_trades(trades, BARS, MODEL)
        t = r['trades'][0]
        # ideal -10*(104-101) = -30; filled -10*(110-103) = -70; borrow 1030*.072*2/360
        self.assertEqual((t['grossAtSignal'], t['latency'], F(t['funding_borrow'])), ('-30', '40', F('0.412')))
        self.assertEqual(r['unfilled'], [{'id': 'late', 'reason': 'fill bar beyond available data'}])
        total = r['totals']
        self.assertEqual(F(total['net']), F(total['grossAtSignal']) - sum(F(total[k]) for k in ('fees', 'spread_slippage', 'funding_borrow', 'latency')))

    def test_invalid_cost_model_rejected(self):
        with self.assertRaisesRegex(ValueError, 'non-negative'):
            execute_trades([], BARS, dict(MODEL, feeBps='-1'))
        with self.assertRaisesRegex(ValueError, 'exit must follow'):
            execute_trades([dict(id='z', asset='X', direction='long', quantity='1', entrySignal=2, exitSignal=2)], BARS, MODEL)


def rows(forecasts=(1, 2, 3, 5), baseline=(2, 3, 4, 5)):
    out = []
    for i, (a, f, b) in enumerate(zip((1, 2, 3, 4), forecasts, baseline)):
        out.append(dict(id='r%d' % i, at=day(i + 1), fold=i // 2, regime='calm' if i < 2 else 'stressed', actual=float(a),
                        forecast=None if f is None else float(f), baseline=float(b), interval=None, quantiles=None))
    out[0]['interval'] = (0.5, 1.5); out[3]['interval'] = (4.5, 6.0)
    out[3]['quantiles'] = {'0.9': 3.0}; out[0]['quantiles'] = {'0.9': 2.0}
    return out


COMPARE = dict(protocolDigest='p' * 64, loss='squared', unit='USD', horizon='one day', baselineId='naive', intervalLevel=0.9,
               blockLength=1, bootstrapReps=1000, seed=7, dmLags=0, tailLevel=0.5, worstK=2, proofStatus='verified')


class ComparisonTests(unittest.TestCase):
    def test_hand_losses_dm_tails_and_calibration(self):
        r = compare_forecasts(rows(), COMPARE)
        self.assertEqual((r['pooled']['modelLoss'], r['pooled']['baselineLoss']), (0.25, 1.0))
        # d = [-1,-1,-1,0]; mean -.75; gamma0 = .1875; stat = -.75/sqrt(.1875/4) = -2*sqrt(3)
        self.assertAlmostEqual(r['dieboldMariano']['statistic'], -2 * math.sqrt(3), places=12)
        self.assertEqual(r['status'], 'passed')
        self.assertLess(r['bootstrap']['upper'], 0)
        self.assertEqual(r['tails']['expectedShortfall'], {'level': 0.5, 'count': 2, 'modelLoss': 0.5})
        self.assertEqual(r['tails']['worst'][0]['id'], 'r3')
        self.assertEqual((r['calibration']['intervalCoverage'], r['calibration']['intervalRows']), (0.5, 2))
        self.assertAlmostEqual(r['calibration']['pinballLoss']['0.9'], 0.5)  # (.9*1 + .1*1)/2
        self.assertEqual(r['byRegime']['stressed']['modelLoss'], 0.5)
        self.assertEqual(r['unit'], 'USD^2')
        self.assertEqual(r['failureCases'], [])

    def test_fixed_forecasts_reverse_rank_when_only_the_target_vintage_changes(self):
        # Synthetic forecasts are frozen as of six consecutive origins. Both vintages are published afterward.
        rows = [
            dict(id=f'p{i}', at=day(i), fold=(i - 1) // 2, regime='calm' if i < 4 else 'stressed',
                 forecast=95 if i % 2 else 105, baseline=100,
                 interval=[93, 97] if i % 2 else [103, 107], quantiles=None)
            for i in range(1, 7)
        ]
        original = copy.deepcopy(rows)
        baseline = dict(COMPARE, baselineId='fixed-100-bps', unit='bps', horizon='one period',
                        proofStatus='not_run')

        def score(version, lag, values):
            labels = [
                {'id': row['id'], 'publishedAt': day(i + lag), 'value': value}
                for i, (row, value) in enumerate(zip(rows, values, strict=True), 1)
            ]
            for row, label in zip(rows, labels, strict=True):
                self.assertGreater(label['publishedAt'], row['at'])
            frozen = json.dumps({'version': version, 'spec': baseline, 'labels': labels, 'rows': rows},
                                sort_keys=True, separators=(',', ':')).encode()
            identity = hashlib.sha256(frozen).hexdigest()
            result = compare_forecasts([{**row, 'actual': label['value']} for row, label in zip(rows, labels, strict=True)],
                                       {**baseline, 'protocolDigest': identity})
            self.assertEqual(result['protocolDigest'], identity)
            self.assertEqual(result['population'], {'evaluated': 6, 'missingForecasts': [], 'denominator': 6})
            self.assertEqual(result['unit'], 'bps^2')
            return result

        # First-release absolute errors: model 1 and baseline 6 on every row.
        # Revised absolute errors: model 4 and baseline 1. Squared-loss differences are -35 and +15.
        first = score('first-release-v1', 1, (94, 106, 94, 106, 94, 106))
        revised = score('revised-release-v2', 4, (99, 101, 99, 101, 99, 101))
        self.assertEqual(rows, original)
        self.assertEqual(score('first-release-v1', 1, (94, 106, 94, 106, 94, 106)), first)
        self.assertNotEqual(first['protocolDigest'], revised['protocolDigest'])
        for result, losses, status, difference, coverage in (
            (first, (1, 36), 'passed', -35, 1.0),
            (revised, (16, 1), 'failed', 15, 0.0),
        ):
            self.assertEqual(result['pooled'], dict(zip(('modelLoss', 'baselineLoss'), losses, strict=True)))
            self.assertEqual(result['status'], status)
            self.assertEqual((result['bootstrap']['lower'], result['bootstrap']['upper']), (difference, difference))
            self.assertEqual(result['calibration']['intervalCoverage'], coverage)
            self.assertEqual(result['calibration']['intervalRows'], 6)
            for regime in ('calm', 'stressed'):
                self.assertEqual(result['byRegime'][regime]['meanDifference'], difference)

        # The revised labels may be used for a separate scoring view, never as features available at the old origin.
        samples = [Sample(row['id'], 'syn', row['at'], row['at'], day(i + 2), 'revised-release',
                          (float(row['forecast']),), 100.) for i, row in enumerate(rows, 1)]
        with self.assertRaisesRegex(ValueError, '^p1: revised-vintage leakage'):
            rolling_origin(samples, {'revised-release': day(5)}, spec())

    def test_bootstrap_is_seeded_and_replayable(self):
        self.assertEqual(compare_forecasts(rows(), COMPARE)['bootstrap'], compare_forecasts(rows(), COMPARE)['bootstrap'])

    def test_poor_inconclusive_and_incomplete_are_not_overridden_by_proof(self):
        failed = compare_forecasts(rows(forecasts=(2, 3, 4, 5), baseline=(1, 2, 3, 5)), COMPARE)
        self.assertEqual(failed['status'], 'failed')
        self.assertEqual([c['id'] for c in failed['failureCases']], ['r0', 'r1'])
        mixed = compare_forecasts(rows(forecasts=(1, 3, 3, 6), baseline=(2, 2, 4, 4)), COMPARE)
        self.assertEqual(mixed['status'], 'inconclusive')
        missing = compare_forecasts(rows(forecasts=(1, None, 3, 5)), COMPARE)
        self.assertEqual((missing['status'], missing['population']['missingForecasts'], missing['population']['denominator']), ('incomplete', ['r1'], 4))
        for r in (failed, mixed, missing):
            self.assertEqual((r['proofStatus'], r['proofOverridesStatus']), ('verified', False))

    def test_validation(self):
        bad = rows(); bad[1]['id'] = 'r0'
        with self.assertRaisesRegex(ValueError, 'duplicate'):
            compare_forecasts(bad, COMPARE)
        bad = rows(); bad[0]['actual'] = float('nan')
        with self.assertRaisesRegex(ValueError, 'finite'):
            compare_forecasts(bad, COMPARE)
        with self.assertRaisesRegex(ValueError, 'bootstrapReps'):
            compare_forecasts(rows(), dict(COMPARE, bootstrapReps=10))
        self.assertEqual(diebold_mariano([1.0, 1.0], 0)['reason'], 'zero_variance')

    def test_seed_dispersion(self):
        r = seed_dispersion({2: 3.0, 1: 1.0}, 'mse')
        self.assertEqual((r['seeds'], r['mean'], r['min'], r['max']), ([1, 2], 2.0, 1.0, 3.0))
        self.assertAlmostEqual(r['sampleStdev'], math.sqrt(2))
        with self.assertRaisesRegex(ValueError, 'two distinct'):
            seed_dispersion({1: 1.0}, 'mse')


def panel(entities, origins, seed, effect_sd=1.0, noise_sd=0.3, cluster=True):
    """Null panel: loss difference = entity effect + noise, expected difference 0 over the entity population."""
    rng, out = random.Random(seed), []
    for e in range(entities):
        a = rng.gauss(0, effect_sd)
        for t in range(origins):
            row = dict(id='e%03d@%d' % (e, t), at=day(t + 1), fold=t, regime='n', actual=0.0,
                       forecast=10.0 + a + rng.gauss(0, noise_sd), baseline=10.0, interval=None, quantiles=None)
            if cluster:
                row['cluster'] = 'e%03d' % e
            out.append(row)
    return out


PANEL = dict(COMPARE, loss='absolute', blockLength=4, bootstrapReps=200, dmLags=4)


class PanelComparisonTests(unittest.TestCase):
    """#86 follow-up from ENG-28 (#87): panel rows must be resampled by cluster, not as one time series."""

    def test_cluster_known_answers(self):
        r = rows()
        for row, c in zip(r, ('a', 'a', 'b', 'b')):
            row['cluster'] = c
        out = compare_forecasts(r, COMPARE)
        # d = [-1,-1,-1,0]: cluster sums a = -2 (2 rows), b = -1 (2 rows). Replicates are aa -> -1, bb -> -0.5,
        # ab -> -0.75, so every replicate mean is below zero; with 2 < MIN_CLUSTERS clusters it is still not decisive.
        self.assertEqual((out['status'], out['resampling'], out['dieboldMariano']), ('inconclusive', 'cluster', None))
        self.assertIn('fewer than 20 clusters', out['statusReason'])
        self.assertEqual((out['bootstrap']['lower'], out['bootstrap']['upper'], out['bootstrap']['clusters']), (-1.0, -0.5, 2))
        # m = -3/4; residual sums a = -2 + 3/2 = -1/2, b = -1 + 3/2 = 1/2; V = 2/1 * (1/4 + 1/4) / 16 = 1/16; t = -3.
        self.assertAlmostEqual(out['clusterRobustT']['statistic'], -3.0, places=12)
        # Student t with G - 1 = 1 degree of freedom (Cauchy): p = 1 - 2 atan(3) / pi, not the normal 0.0027.
        self.assertEqual(out['clusterRobustT']['degreesOfFreedom'], 1)
        self.assertAlmostEqual(out['clusterRobustT']['pValue'], 1 - 2 * math.atan(3) / math.pi, places=12)
        # d = [-1,-1,-3] in clusters a, a, b: m = -5/3, residual sums 4/3 and -4/3, V = 2 * (32/9) / 9, t = -15/8.
        self.assertAlmostEqual(cluster_robust_t([-1.0, -1.0, -3.0], ['a', 'a', 'b'])['statistic'], -15 / 8, places=12)
        self.assertEqual(cluster_robust_t([1.0, 2.0], ['a', 'a'])['reason'], 'fewer_than_two_clusters')

    def test_student_t_closed_forms(self):
        for t in (0.0, 0.5, 3.0, -7.0):
            self.assertAlmostEqual(student_t_two_sided(t, 1), 1 - 2 * math.atan(abs(t)) / math.pi, places=12)
            self.assertAlmostEqual(student_t_two_sided(t, 2), 1 - abs(t) / math.sqrt(t * t + 2), places=12)
        # df = 3: p = 1 - (2/pi) (atan(u) + u / (1 + u^2)), u = |t| / sqrt(3).
        u = 2.5 / math.sqrt(3)
        self.assertAlmostEqual(student_t_two_sided(2.5, 3), 1 - 2 / math.pi * (math.atan(u) + u / (1 + u * u)), places=12)
        self.assertAlmostEqual(student_t_two_sided(1.959963984540054, 10 ** 7), 0.05, places=6)  # normal limit

    def test_decisions_need_enough_clusters(self):
        self.assertEqual(MIN_CLUSTERS, 20)
        rng = random.Random(3)
        # A strong effect in 19 clusters is reported but never decisive; with 20 it passes.
        for g, status in ((19, 'inconclusive'), (20, 'passed')):
            rows_ = [dict(id='r%d' % k, at=day(1 + k % 5), fold=0, regime='n', actual=0.0, forecast=1.0 + rng.random() / 10,
                          baseline=3.0, interval=None, quantiles=None, cluster='c%02d' % (k % g)) for k in range(3 * g)]
            out = compare_forecasts(rows_, COMPARE)
            self.assertEqual((out['status'], out['bootstrap']['clusters']), (status, g))
            self.assertLess(out['bootstrap']['upper'], 0)
        self.assertIsNone(cluster_bootstrap([1.0, 2.0], ['a', 'a'], 200, 1, 0.95))

    def test_one_cluster_is_inconclusive_and_rows_must_agree(self):
        r = rows()
        for row in r:
            row['cluster'] = 'only'
        out = compare_forecasts(r, COMPARE)
        self.assertEqual((out['status'], out['bootstrap']), ('inconclusive', None))
        mixed = rows()
        mixed[0]['cluster'] = 'a'
        with self.assertRaisesRegex(ValueError, 'every row or on none'):
            compare_forecasts(mixed, COMPARE)
        r[1]['cluster'] = ''
        with self.assertRaisesRegex(ValueError, 'non-empty'):
            compare_forecasts(r, COMPARE)
        for bad in ([None], [3], [rows()[0], None]):
            with self.assertRaisesRegex(ValueError, 'exact fields'):
                compare_forecasts(bad, COMPARE)

    def test_without_cluster_the_output_is_unchanged_except_a_shared_timestamp_note(self):
        out = compare_forecasts(rows(), COMPARE)
        self.assertNotIn('resampling', out)
        self.assertEqual(out['limitations'], ['bootstrap and DM assume a stationary loss differential',
                                              'synthetic fixtures; no model experiment advanced'])
        shared = compare_forecasts(panel(3, 2, 0, cluster=False), PANEL)
        self.assertIn('share a timestamp', shared['limitations'][-1])
        same_instant = rows()
        same_instant[1]['at'] = '2024-01-01T00:00:00.000Z'  # row 0's instant, written differently
        self.assertIn('share a timestamp', compare_forecasts(same_instant, COMPARE)['limitations'][-1])

    def test_null_panel_decision_rates(self):
        # Expected difference 0 by construction; a 95% interval should be decisive about 5% of the time.
        sims, block, cluster = 60, 0, 0
        for seed in range(sims):
            block += compare_forecasts(panel(30, 6, seed, cluster=False), dict(PANEL, seed=seed))['status'] in ('passed', 'failed')
            cluster += compare_forecasts(panel(30, 6, seed), dict(PANEL, seed=seed))['status'] in ('passed', 'failed')
        # Seeded, so deterministic: 7/60 cluster and 35/60 moving-block decisions. Over 400 seeds the rates are
        # 0.0675 and 0.4875: the percentile cluster interval is somewhat liberal (0.0875 at 20 clusters, 0.065 at
        # 25), while the moving-block interval on panel rows is far too narrow.
        self.assertLessEqual(cluster / sims, 0.15)
        self.assertGreaterEqual(block / sims, 0.25)
        # Below MIN_CLUSTERS nothing is decisive (the bare percentile interval was decisive 15-48% of the time).
        small = [compare_forecasts(panel(5, 6, seed), dict(PANEL, seed=seed))['status'] for seed in range(40)]
        self.assertEqual(set(small), {'inconclusive'})


if __name__ == '__main__':
    unittest.main()
