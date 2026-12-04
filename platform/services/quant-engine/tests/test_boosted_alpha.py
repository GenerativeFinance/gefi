import copy, json
from datetime import date, timedelta
import unittest
from gefi_quant.boosted_alpha import boosted_alpha, fit, explain, spearman, assert_separated
from gefi_quant.cash import NumericalError

D0 = date(2026, 1, 1)


def iso(d):
    return (D0 + timedelta(days=d - 1)).isoformat()


def row(asset, d, features, label, horizon=1):
    return dict(assetId=asset, decisionDate=iso(d), features={k: v for k, v in features.items()},
                featureAvailableAt={k: iso(d) for k in features}, label=label,
                labelStart=iso(d + 1), labelEnd=iso(d + 1 + horizon))


def config(days=12, assets=('A', 'B', 'C', 'D'), lr=('1',), rounds=(1,)):
    # One feature x alternating 0/1 across assets; label = 2*x exactly.
    rows = [row(a, d, {'x': str(k % 2)}, str(2 * (k % 2))) for d in range(1, days + 1) for k, a in enumerate(assets)]
    return dict(featureSchema=[dict(name='x', unit='zscore', maxAvailabilityLagDays=5)],
                target=dict(name='fwd_return', unit='return_fraction', horizonDays=1), rows=rows,
                missingValuePolicy='exclude_row', embargoDays=0, baseline='training_mean', requestedAssurance='none',
                folds=[dict(id='f1', trainEnd=iso(8), validationStart=iso(6), validationEnd=iso(6),
                            testStart=iso(10), testEnd=iso(12))],
                hyperparameterGrid=dict(learningRate=list(lr), nRounds=list(rounds)))


class BoostedAlphaTests(unittest.TestCase):
    def test_single_stump_exact_with_unit_learning_rate(self):
        # Base = mean(0,2,0,2) = 1; residuals -1/+1 split at x=0.5 -> leaves -1/+1; lr=1 gives 0 and 2 exactly.
        r = boosted_alpha(config())
        f = r['folds'][0]
        self.assertEqual(r['computationStatus'], 'computed_provisional')
        self.assertEqual(f['model']['base'], 1.0)
        self.assertEqual(f['model']['stumps'][0]['threshold'], 0.5)
        self.assertEqual((f['model']['stumps'][0]['leftLeaf'], f['model']['stumps'][0]['rightLeaf']), (-1.0, 1.0))
        self.assertEqual(f['trainingFit']['mse'], 0.0)
        self.assertEqual(f['holdout']['mse'], 0.0)
        # Training-mean baseline predicts 1 for labels 0/2 -> squared error 1 everywhere.
        self.assertEqual(f['holdout']['baseline']['mse'], 1.0)
        self.assertEqual([p['score'] for p in f['holdout']['predictions'][:4]], [0.0, 2.0, 0.0, 2.0])
        self.assertNotIn('holdout', f['trainingFit'])
        self.assertEqual(f['trainingFit']['observation'], 'trainingFit')
        self.assertEqual(f['holdout']['observation'], 'holdout')

    def test_half_learning_rate_halves_residual(self):
        # lr=.5: predictions 0.5/1.5 -> residual +-.5, MSE .25; second round halves again -> MSE .0625.
        f = boosted_alpha(config(lr=('0.5',)))['folds'][0]
        self.assertEqual(f['trainingFit']['mse'], 0.25)
        self.assertEqual(f['holdout']['mse'], 0.25)
        f = boosted_alpha(config(lr=('0.5',), rounds=(2,)))['folds'][0]
        self.assertEqual(f['holdout']['mse'], 0.0625)

    def test_two_round_hand_computed_fit_and_ties(self):
        # x=1..4, y=1,1,5,7: base 3.5, residuals -2.5,-2.5,1.5,3.5. Split 2.5 has SSE 2 (vs 18.67, 10.67)
        # -> leaves -2.5/2.5, preds 1,1,6,6. Round 2 residuals 0,0,-1,1: split 3.5 SSE 2/3 -> leaves -1/3, 1.
        m = fit([[1.0], [2.0], [3.0], [4.0]], [1.0, 1.0, 5.0, 7.0], 1.0, 2)
        self.assertEqual(m['base'], 3.5)
        self.assertEqual([(s['threshold'], s['leftLeaf'], s['rightLeaf']) for s in m['stumps']][0], (2.5, -2.5, 2.5))
        self.assertEqual(m['stumps'][1]['threshold'], 3.5)
        self.assertAlmostEqual(m['stumps'][1]['leftLeaf'], -1 / 3, places=15)
        self.assertAlmostEqual(m['stumps'][1]['rightLeaf'], 1.0, places=15)
        preds = [explain(m, [v])[0] for v in (1.0, 2.0, 3.0, 4.0)]
        for p, e in zip(preds, (2 / 3, 2 / 3, 17 / 3, 7.0)):
            self.assertAlmostEqual(p, e, places=12)
        # Tie: residuals -.5,.5,.5,-.5 give SSE 2/3 at thresholds .5 and 2.5 -> lowest threshold .5.
        self.assertEqual(fit([[0.0], [1.0], [2.0], [3.0]], [0.0, 1.0, 1.0, 0.0], 1.0, 1)['stumps'][0]['threshold'], 0.5)
        # Identical features tie -> lowest feature index.
        self.assertEqual(fit([[0.0, 0.0], [1.0, 1.0]], [0.0, 2.0], 1.0, 1)['stumps'][0]['feature'], 0)

    def test_grid_search_trial_count_and_selection(self):
        # Inner validation MSE: lr=1 -> 0 for 1 and 2 rounds; lr=.5 -> .25 and .0625. Tie -> fewer rounds.
        f = boosted_alpha(config(lr=('0.5', '1'), rounds=(2, 1)))['folds'][0]
        self.assertEqual(f['search']['searchTrialCount'], 4)
        self.assertEqual(f['search']['selected'], {'learningRate': '1', 'nRounds': 1, 'validationMse': 0.0})
        mses = {(t['learningRate'], t['nRounds']): t['validationMse'] for t in f['search']['trials']}
        self.assertEqual(mses[('0.5', 1)], 0.25)
        self.assertEqual(mses[('0.5', 2)], 0.0625)

    def test_purge_and_embargo_counts(self):
        # Two assets/day, label span [d+1,d+2]. Outer: train d<=10, test 11..15 -> labelEnd>=11 purges d=9,10 (4 rows).
        # Inner validation d=5, span [5,7]: label overlap purges d=3,4,6 (6 rows); embargo 2 -> zone [5,9]
        # removes decisions d=7,8 (4 rows); inner training d=1,2 (4 rows).
        c = config(days=15, assets=('A', 'B'))
        c['embargoDays'] = 2
        c['folds'] = [dict(id='f1', trainEnd=iso(10), validationStart=iso(5), validationEnd=iso(5),
                           testStart=iso(11), testEnd=iso(15))]
        f = boosted_alpha(c)['folds'][0]
        o, i = f['outerSplit'], f['innerSplit']
        self.assertEqual((o['candidates'], o['labelOverlapPurged'], o['embargoed'], o['retained'], o['test']), (20, 4, 0, 16, 10))
        self.assertEqual((i['candidates'], i['labelOverlapPurged'], i['embargoed'], i['retained'], i['validation']), (14, 6, 4, 4, 2))
        # Embargo 0: zone [5,7] still removes decision d=7 (inside the validation label span); d=8 retained.
        c['embargoDays'] = 0
        i = boosted_alpha(c)['folds'][0]['innerSplit']
        self.assertEqual((i['labelOverlapPurged'], i['embargoed'], i['retained']), (6, 2, 6))
        # Two assets per date -> every holdout IC date skipped and counted.
        ic = boosted_alpha(c)['folds'][0]['holdout']['rankIc']
        self.assertEqual((ic['count'], ic['skippedFewerThan3Assets'], ic['mean']), (0, 5, None))

    def test_overlap_after_purge_is_hard_failure(self):
        leak = dict(i=0, t=date(2026, 1, 1), start=date(2026, 1, 2), end=date(2026, 1, 5))
        ev = dict(i=1, t=date(2026, 1, 4), start=date(2026, 1, 5), end=date(2026, 1, 6))
        with self.assertRaises(NumericalError) as e:
            assert_separated([leak], [ev], date(2026, 1, 4), date(2026, 1, 6), date(2026, 1, 6))
        self.assertEqual(e.exception.code, 'SPLIT_OVERLAP')

    def test_future_stale_schema_and_horizon_rejections(self):
        cases = []
        c = config(); c['rows'][5]['featureAvailableAt']['x'] = iso(4)  # filing published after decision d=2
        cases.append((c, 'FUTURE_FEATURE'))
        c = config(); c['rows'][5]['featureAvailableAt']['x'] = '2025-12-01'
        cases.append((c, 'STALE_FEATURE'))
        c = config(); c['rows'][0]['features']['y'] = '1'
        cases.append((c, 'FEATURE_SCHEMA'))
        c = config(); del c['rows'][0]['featureAvailableAt']['x']
        cases.append((c, 'FEATURE_SCHEMA'))
        c = config(); c['rows'][0]['labelEnd'] = iso(5)
        cases.append((c, 'LABEL_HORIZON'))
        c = config(); c['rows'][0]['labelStart'] = c['rows'][0]['decisionDate']
        cases.append((c, 'LABEL_TIMING'))
        c = config(); c['folds'][0]['testStart'] = iso(8)
        cases.append((c, 'FOLD_BOUNDARY'))
        c = config(); c['missingValuePolicy'] = 'impute_mean'
        cases.append((c, 'MISSING_VALUE_POLICY'))
        c = config(); c['hyperparameterGrid']['learningRate'] = ['1.5']
        cases.append((c, 'HYPERPARAMETER_GRID'))
        c = config(); c['rows'].append(copy.deepcopy(c['rows'][0]))
        cases.append((c, 'DUPLICATE_ROW'))
        for c, code in cases:
            with self.subTest(code=code), self.assertRaises(NumericalError) as e:
                boosted_alpha(c)
            self.assertEqual(e.exception.code, code)

    def test_missing_values_excluded_with_reasons(self):
        c = config()
        c['rows'][0]['features']['x'] = None
        c['rows'][0]['featureAvailableAt']['x'] = None
        c['rows'][1]['label'] = None
        r = boosted_alpha(c)
        q = r['dataQuality']
        self.assertEqual((q['rowsDeclared'], q['rowsEligible'], q['rowsExcluded']), (48, 46, 2))
        self.assertEqual(q['excludedReasonCounts'], {'missing_feature:x': 1, 'missing_label': 1})
        self.assertEqual(q['excludedRows'][0]['reasons'], ['missing_feature:x'])
        # Day 1 lost both rows: outer candidates 8 days*4 - 2 = 30.
        self.assertEqual(r['folds'][0]['outerSplit']['candidates'], 30)

    def test_spearman_reference_values(self):
        # Ranks 1,2,3,4 vs 1,3,2,4: sum d^2 = 2 -> 1 - 6*2/(4*15) = .8.
        self.assertAlmostEqual(spearman([1, 2, 3, 4], [1, 3, 2, 4]), 0.8, places=15)
        # Tied scores ranks 1.5,1.5,3 vs 1,2,3: cov 1.5, var 1.5 and 2 -> 1.5/sqrt(3).
        self.assertAlmostEqual(spearman([1, 1, 2], [1, 2, 3]), 1.5 / 3 ** 0.5, places=15)
        self.assertIsNone(spearman([1, 1, 1], [1, 2, 3]))
        ic = boosted_alpha(config())['folds'][0]['holdout']['rankIc']
        # Scores 0,2,0,2 against labels 0,2,0,2 on 3 test dates -> IC 1 each, sample std 0.
        self.assertEqual((ic['count'], ic['mean'], ic['std']), (3, 1.0, 0.0))

    def test_contribution_identity_two_features(self):
        # Non-separable labels over two features, several rounds; base + sum(contributions) == score to 1e-12.
        c = config(lr=('0.3',), rounds=(7,))
        c['featureSchema'].append(dict(name='z', unit='ratio', maxAvailabilityLagDays=0))
        for k, rw in enumerate(c['rows']):
            rw['features']['z'] = str((k * 7) % 5)
            rw['featureAvailableAt']['z'] = rw['decisionDate']
            rw['label'] = str(((k * 3) % 11) - 5) + '.25'
        f = boosted_alpha(c)['folds'][0]
        self.assertEqual(f['model']['roundsFitted'], 7)
        self.assertLessEqual(f['holdout']['contributionIdentityMaxAbsResidual'], 1e-12)
        for p in f['holdout']['predictions']:
            self.assertLessEqual(abs(p['score'] - f['model']['base'] - sum(p['contributions'].values())), 1e-12)

    def test_deterministic_immutable_and_proof_blocked(self):
        c = config(lr=('0.5', '1'), rounds=(1, 3))
        before = copy.deepcopy(c)
        a, b = boosted_alpha(c), boosted_alpha(c)
        self.assertEqual(c, before)
        self.assertEqual(json.dumps(a, sort_keys=True), json.dumps(b, sort_keys=True))
        self.assertEqual((a['modelVersion'], a['experimentStatus']), ('boosted-alpha-1.0.0', 'not_run'))
        self.assertEqual(a['classificationCalibration'], 'out_of_scope_regression_target_only')
        c['requestedAssurance'] = 'proof_required'
        r = boosted_alpha(c)
        self.assertEqual((r['computationStatus'], r['code']), ('blocked', 'UNSUPPORTED_CAPABILITY'))

    def test_insufficient_rows_reported_not_fabricated(self):
        c = config()
        c['folds'][0].update(testStart=iso(20), testEnd=iso(25))  # no test rows in window
        r = boosted_alpha(c)
        self.assertEqual(r['computationStatus'], 'unavailable_insufficient_rows')
        self.assertIsNone(r['folds'][0]['holdout'])
        self.assertEqual(r['searchTrialsTotal'], 0)


if __name__ == '__main__':
    unittest.main()
