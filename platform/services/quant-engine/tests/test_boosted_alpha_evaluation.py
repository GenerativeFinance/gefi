import copy, json, math
from datetime import date, timedelta
from fractions import Fraction
from pathlib import Path
import unittest
from gefi_quant.boosted_alpha_evaluation import boosted_alpha_evaluation, position_path, fold_stability
from gefi_quant.cash import NumericalError
from reference_study import execute

D0 = date(2026, 1, 1)
STUDIES = Path(__file__).parent / 'reference_studies'


def iso(d):
    return (D0 + timedelta(days=d - 1)).isoformat()


def row(asset, d, features, label):
    return dict(assetId=asset, decisionDate=iso(d), features=dict(features), featureAvailableAt={k: iso(d) for k in features},
                label=label, labelStart=iso(d + 1), labelEnd=iso(d + 2))


def config(z=True, lr=('1',), rounds=(1,), ablation='each', top='0.25', bottom='0.25', cost='0.01'):
    # Assets A,B,C,D on days 1..12: x = 0,1,0,1 and label = 2x exactly; optional constant feature z = 1.
    feats = lambda k: {'x': str(k % 2), **({'z': '1'} if z else {})}
    rows = [row(a, d, feats(k), str(2 * (k % 2))) for d in range(1, 13) for k, a in enumerate('ABCD')]
    schema = [dict(name='x', unit='zscore', maxAvailabilityLagDays=5)] + ([dict(name='z', unit='ratio', maxAvailabilityLagDays=5)] if z else [])
    return dict(featureSchema=schema, target=dict(name='fwd_return', unit='return_fraction', horizonDays=1), rows=rows,
                missingValuePolicy='exclude_row', embargoDays=0, baseline='training_mean', requestedAssurance='none',
                folds=[dict(id='f1', trainEnd=iso(8), validationStart=iso(6), validationEnd=iso(6), testStart=iso(10), testEnd=iso(12))],
                hyperparameterGrid=dict(learningRate=list(lr), nRounds=list(rounds)), ablation=ablation,
                positionPolicy=dict(topFraction=top, bottomFraction=bottom, costRate=cost))


def r(num, den=1):
    return {'numerator': str(num), 'denominator': str(den)}


def fake_fold(fid, ic, contrib, lr, n, status='computed_provisional'):
    if status != 'computed_provisional':
        return {'foldId': fid, 'status': status, 'holdout': None, 'search': None}
    return {'foldId': fid, 'status': status, 'search': {'selected': {'learningRate': lr, 'nRounds': n}},
            'holdout': {'rankIc': {'mean': ic}, 'meanAbsContribution': dict(zip('abc', contrib))}}


class BoostedAlphaEvaluationTests(unittest.TestCase):
    def test_ablation_deltas_hand_computed(self):
        # Full model: one stump on x, scores 0/2 = labels -> holdout MSE 0, IC 1 on 3 dates.
        # Drop x: z is constant, no split, score = outer training mean. Outer training is days 1..7
        # (day 8's label [9,10] overlaps the test span [10,14]) -> 28 balanced labels, mean 1 -> MSE 1.
        # Constant scores give no IC date -> IC delta undefined. Drop z: model unchanged -> deltas 0.
        out = boosted_alpha_evaluation(config(lr=('0.5', '1'), rounds=(1, 2)))
        a = out['featureAblation']
        x, z = a['folds'][0]['features']
        self.assertEqual((x['feature'], x['status'], x['roundsFitted']), ('x', 'computed_provisional', 0))
        self.assertEqual(x['fixedHyperparameters'], {'learningRate': '1', 'nRounds': 1})
        self.assertEqual((x['holdout']['fullMse'], x['holdout']['ablatedMse'], x['holdout']['mseDelta']), (0.0, 1.0, 1.0))
        self.assertEqual((x['trainingFit']['rows'], x['trainingFit']['mseDelta']), (28, 1.0))
        self.assertIsNone(x['holdout']['meanIcDelta'])
        self.assertEqual(x['holdout']['meanIcDeltaStatus'], 'undefined_mean_ic_unavailable')
        self.assertEqual(x['holdout']['icDateCounts'], {'full': 3, 'ablated': 0})
        self.assertEqual((z['holdout']['mseDelta'], z['holdout']['meanIcDelta'], z['trainingFit']['mseDelta']), (0.0, 0.0, 0.0))
        # Grid 2x2 = 4 search trials; ablation is a fixed 1-point grid: 2 features x 1 fold = 2 trials, counted apart.
        self.assertEqual((a['searchTrialsTotal'], a['ablationTrialsTotal'], x['ablationTrialCount']), (4, 2, 1))
        self.assertNotIn('holdout', x['trainingFit'])
        self.assertEqual((x['trainingFit']['observation'], x['holdout']['observation']), ('trainingFit', 'holdout'))

    def test_ablation_keeps_base_eligible_rows(self):
        # Row A/day 10 lacks x: excluded in the full run (12 - 1 = 11 test rows). Dropping x must not re-admit it.
        c = config(ablation=['x'])
        k = 9 * 4  # day 10, asset A
        c['rows'][k]['features']['x'] = None
        c['rows'][k]['featureAvailableAt']['x'] = None
        out = boosted_alpha_evaluation(c)
        (x,) = out['featureAblation']['folds'][0]['features']
        self.assertEqual(out['boostedAlpha']['folds'][0]['holdout']['rows'], 11)
        self.assertEqual(x['holdout']['rows'], 11)
        self.assertEqual(out['featureAblation']['features'], ['x'])

    def test_single_feature_and_unavailable_fold_statuses(self):
        c = config(z=False)
        c['folds'].append(dict(id='f2', trainEnd=iso(8), validationStart=iso(6), validationEnd=iso(6), testStart=iso(20), testEnd=iso(25)))
        out = boosted_alpha_evaluation(c)
        self.assertEqual(out['computationStatus'], 'partially_unavailable')
        f1, f2 = out['featureAblation']['folds']
        self.assertEqual(f1['features'][0]['status'], 'not_computable_no_remaining_features')
        self.assertEqual(f2['features'][0]['status'], 'not_computed_fold_unavailable')
        self.assertIsNone(f2['features'][0]['holdout'])
        self.assertEqual(out['featureAblation']['ablationTrialsTotal'], 0)
        p2 = out['positionPolicy']['folds'][1]
        self.assertEqual((p2['status'], p2['summary']), ('not_computed_fold_unavailable', None))
        pair = out['foldStability']['contributionRankStability']['values'][0]
        self.assertEqual((pair['status'], pair['spearman']), ('unavailable_fold_not_computed', None))

    def test_position_path_hand_computed(self):
        q = Fraction
        e = lambda t, a, s, y: {'decisionDate': t, 'assetId': a, 'score': s, 'label': q(y)}
        entries = [e('d1', 'A', .5, '0.02'), e('d1', 'B', .1, '-0.01'), e('d1', 'C', .9, '0.03'), e('d1', 'D', .3, '0'),
                   e('d1', 'E', .7, '0.01'), e('d2', 'A', .4, '0.05'),
                   e('d3', 'A', .4, '0.01'), e('d3', 'B', .8, '0.02'), e('d3', 'C', .2, '-0.02'), e('d3', 'D', .6, '0')]
        p = position_path(entries, q(1, 4), q(1, 4), q(1, 1000))
        d1, d2, d3 = p['dates']
        # d1: n=5, ceil(1.25)=2 per side. Long E,C at +1/2; short B,D at -1/2.
        # gross = .5(.01+.03) - .5(-.01+0) = .025; traded from flat 2 (one-way 1); cost .002; net .023.
        self.assertEqual((d1['long'], d1['short']), (['E', 'C'], ['B', 'D']))
        self.assertEqual(d1['weights'], {'B': r(-1, 2), 'C': r(1, 2), 'D': r(-1, 2), 'E': r(1, 2)})
        self.assertEqual((d1['grossReturn'], d1['tradedFraction'], d1['oneWayTurnover']), (r(1, 40), r(2), r(1)))
        self.assertEqual((d1['cost'], d1['netReturn'], d1['turnoverFrom'], d1['boundaryScoreTie']), (r(1, 500), r(23, 1000), 'flat', False))
        self.assertEqual(d2['status'], 'skipped_fewer_than_2_assets')
        # d3: n=4, 1 per side: long B +1, short C -1; gross .02 + .02 = .04.
        # |dw| vs d1: B 1.5, C 1.5, D .5, E .5 -> traded 4, one-way 2, cost .004, net .036.
        self.assertEqual((d3['long'], d3['short'], d3['turnoverFrom']), (['B'], ['C'], 'd1'))
        self.assertEqual((d3['grossReturn'], d3['tradedFraction'], d3['oneWayTurnover'], d3['cost'], d3['netReturn']),
                         (r(1, 25), r(4), r(2), r(1, 250), r(9, 250)))
        s = p['summary']
        # Totals: gross .065, traded 6, cost .006, net .059; mean net .0295; mean one-way turnover (1+2)/2.
        self.assertEqual((p['status'], s['positionedDates'], s['skippedFewerThan2Assets']), ('computed_provisional', 2, 1))
        self.assertEqual((s['totalGrossReturn'], s['totalTradedFraction'], s['totalCost'], s['totalNetReturn']),
                         (r(13, 200), r(6), r(3, 500), r(59, 1000)))
        self.assertEqual((s['meanNetReturn'], s['meanOneWayTurnover']), (r(59, 2000), r(3, 2)))

    def test_position_overlap_tie_and_no_positions(self):
        q = Fraction
        e = lambda t, a, s, y: {'decisionDate': t, 'assetId': a, 'score': s, 'label': q(y)}
        # n=3 with 1/2 per side: ceil(1.5)+ceil(1.5)=4 > 3 -> skipped. n=2 tied scores: order by assetId,
        # short P, long Q; gross .03 - .01 = .02; tie flagged.
        p = position_path([e('a', 'X', 1., '0'), e('a', 'Y', 2., '0'), e('a', 'Z', 3., '0'),
                           e('b', 'Q', .1, '0.03'), e('b', 'P', .1, '0.01')], q(1, 2), q(1, 2), q(0))
        a, b = p['dates']
        self.assertEqual((a['status'], p['summary']['skippedSidesOverlap']), ('skipped_sides_overlap', 1))
        self.assertEqual((b['long'], b['short'], b['boundaryScoreTie'], b['grossReturn'], b['cost']), (['Q'], ['P'], True, r(1, 50), r(0)))
        p = position_path([e('a', 'X', 1., '0')], q(1, 2), q(1, 2), q(0))
        self.assertEqual((p['status'], p['summary']['meanNetReturn']), ('unavailable_no_positioned_dates', None))

    def test_end_to_end_positions_on_holdout_labels(self):
        # Quartile: 4 assets -> 1 per side. Scores A0 B2 C0 D2 ordered (score, id): A,C,B,D -> short A, long D,
        # boundary ties (A=C, B=D). Return = 2 - 0 = 2 per date; cost .01*2 on entry only -> net 1.98, 2, 2 = 299/50.
        p = boosted_alpha_evaluation(config(ablation=[]))['positionPolicy']['folds'][0]
        d = p['dates']
        self.assertEqual((d[0]['long'], d[0]['short'], d[0]['boundaryScoreTie']), (['D'], ['A'], True))
        self.assertEqual([x['netReturn'] for x in d], [r(99, 50), r(2), r(2)])
        self.assertEqual((p['summary']['totalNetReturn'], p['summary']['meanNetReturn']), (r(299, 50), r(299, 150)))
        # Half: long B,D at 1/2, short A,C at -1/2; gross .5(2+2) = 2. A one-asset test date (A, day 13) is skipped.
        c = config(z=False, top='0.5', bottom='0.5', cost='0.002')
        c['rows'].append(row('A', 13, {'x': '0'}, '0'))
        c['folds'][0]['testEnd'] = iso(13)
        p = boosted_alpha_evaluation(c)['positionPolicy']['folds'][0]
        self.assertEqual(p['dates'][0]['weights'], {'A': r(-1, 2), 'B': r(1, 2), 'C': r(-1, 2), 'D': r(1, 2)})
        self.assertFalse(p['dates'][0]['boundaryScoreTie'])
        self.assertEqual(p['dates'][3]['status'], 'skipped_fewer_than_2_assets')
        # Entry traded 2 -> cost .004; total net 6 - .004 = 1499/250.
        self.assertEqual((p['summary']['positionedDates'], p['summary']['skippedFewerThan2Assets'], p['summary']['totalNetReturn']),
                         (3, 1, r(1499, 250)))

    def test_fold_stability_hand_computed(self):
        folds = [fake_fold('f1', .2, (.3, .1, .2), '0.1', 2), fake_fold('f2', .4, (.1, .3, .2), '0.1', 2),
                 fake_fold('f3', .9, (.1, .3, .2), '0.5', 1), fake_fold('f4', None, None, None, None, 'unavailable_insufficient_rows'),
                 fake_fold('f5', None, (.1, .1, .1), '0.5', 1), fake_fold('f6', None, (.2, .1, .3), '1', 1)]
        s = fold_stability(folds, ['a', 'b', 'c'])
        ic = s['holdoutMeanIc']
        # ICs .2,.4,.9: mean .5; deviations -.3,-.1,.4 -> sample var .26/2 = .13.
        self.assertAlmostEqual(ic['mean'], .5, places=12)
        self.assertAlmostEqual(ic['std'], math.sqrt(.13), places=12)
        self.assertEqual((ic['foldsWithIc'], ic['foldsWithoutIc'], s['computedFolds']), (3, 2, 5))
        # 5 computed folds: (0.1,2) x2, (0.5,1) x2, (1,1) x1; equal counts ordered by learning rate.
        self.assertEqual([(f['learningRate'], f['nRounds'], f['fraction']) for f in s['selectedHyperparameterFrequency']],
                         [('0.1', 2, r(2, 5)), ('0.5', 1, r(2, 5)), ('1', 1, r(1, 5))])
        v = s['contributionRankStability']['values']
        # f1 ranks 3,1,2 vs f2 1,3,2: sum d^2 = 8 -> 1 - 6*8/(3*8) = -1. f2 -> f3 identical -> 1.
        self.assertAlmostEqual(v[0]['spearman'], -1.0, places=12)
        self.assertAlmostEqual(v[1]['spearman'], 1.0, places=12)
        self.assertEqual([x['status'] for x in v[2:]], ['unavailable_fold_not_computed'] * 2 + ['undefined_constant_ranks'])

    def test_fold_stability_end_to_end(self):
        # Two computed folds, each with holdout IC 1 -> mean 1, std 0; both select lr 1 / 1 round (2/2 = 1).
        # Mean |contribution|: x = 1 (|lr * leaf| = 1), z = 0 in both folds -> rank Spearman 1. Third fold empty.
        c = config()
        c['folds'] += [dict(id='f2', trainEnd=iso(7), validationStart=iso(5), validationEnd=iso(5), testStart=iso(9), testEnd=iso(10)),
                       dict(id='f3', trainEnd=iso(8), validationStart=iso(6), validationEnd=iso(6), testStart=iso(20), testEnd=iso(25))]
        s = boosted_alpha_evaluation(c)['foldStability']
        self.assertEqual((s['holdoutMeanIc']['mean'], s['holdoutMeanIc']['std']), (1.0, 0.0))
        self.assertEqual(s['selectedHyperparameterFrequency'], [{'learningRate': '1', 'nRounds': 1, 'folds': 2, 'fraction': r(1)}])
        v = s['contributionRankStability']['values']
        self.assertEqual((v[0]['spearman'], v[1]['status']), (1.0, 'unavailable_fold_not_computed'))

    def test_invalid_inputs(self):
        cases = []
        c = config(ablation=['w']); cases.append((c, 'ABLATION'))
        c = config(ablation='all'); cases.append((c, 'ABLATION'))
        c = config(ablation=['x', 'x']); cases.append((c, 'ABLATION'))
        c = config(top='0'); cases.append((c, 'POSITION_POLICY'))
        c = config(bottom='0.6'); cases.append((c, 'POSITION_POLICY'))
        c = config(cost='-0.01'); cases.append((c, 'POSITION_POLICY'))
        c = config(top='abc'); cases.append((c, 'INVALID_DECIMAL'))
        c = config(); del c['positionPolicy']['costRate']; cases.append((c, 'INPUT_FIELDS'))
        c = config(); del c['ablation']; cases.append((c, 'INPUT_FIELDS'))
        c = config(); c['rows'][0]['labelEnd'] = iso(5); cases.append((c, 'LABEL_HORIZON'))  # slice-1 validation
        for c, code in cases:
            with self.subTest(code=code), self.assertRaises(NumericalError) as e:
                boosted_alpha_evaluation(c)
            self.assertEqual(e.exception.code, code)

    def test_deterministic_immutable_and_proof_blocked(self):
        c = config(lr=('0.5', '1'), rounds=(1, 3))
        before = copy.deepcopy(c)
        a, b = boosted_alpha_evaluation(c), boosted_alpha_evaluation(c)
        self.assertEqual(c, before)
        self.assertEqual(json.dumps(a, sort_keys=True), json.dumps(b, sort_keys=True))
        self.assertEqual((a['modelVersion'], a['baseModelVersion'], a['experimentStatus']),
                         ('boosted-alpha-evaluation-1.0.0', 'boosted-alpha-1.0.0', 'not_run'))
        self.assertEqual(a['boostedAlpha']['modelVersion'], 'boosted-alpha-1.0.0')
        c['requestedAssurance'] = 'proof_required'
        out = boosted_alpha_evaluation(c)
        self.assertEqual((out['computationStatus'], out['code']), ('blocked', 'UNSUPPORTED_CAPABILITY'))

    def test_reference_study_inputs(self):
        for name, n in (('boosted-alpha-2026-12-04', 7), ('boosted-alpha-evaluation-2026-12-04', 7)):
            with self.subTest(name=name):
                spec = json.loads((STUDIES / (name + '-inputs.json')).read_text())
                self.assertEqual(spec['profile'], name)
                self.assertEqual(len(execute(spec)), n)


if __name__ == '__main__':
    unittest.main()
