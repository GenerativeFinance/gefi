from copy import deepcopy
from fractions import Fraction as F
import unittest

from gfm54_purged_replay import (canonical, feature_projection, independent_features,
    independent_labels, independent_metrics, independent_purge, known_labels,
    load_registered, make_config, produce, rehash, rule)


class PurgedReversalReplayTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.spec, cls.data = load_registered()
        cls.panel = cls.data['panels'][0]

    def test_manual_labels_first_confirmation_and_maturity_are_independent(self):
        hand = self.data['manualControls']
        labels = independent_labels(list(map(F, hand['prices'])), hand)
        self.assertEqual(labels, hand['labels'])
        self.assertEqual(known_labels(labels,8), [])
        self.assertEqual(known_labels(labels,9), [hand['labels'][0]])
        self.assertEqual(known_labels(labels,12), [hand['labels'][0]])
        self.assertEqual(known_labels(labels,13), hand['labels'])

    def test_purge_closed_intervals_catches_touching_boundary(self):
        manual = self.data['manualControls']['purge']
        kept, removed, test = independent_purge(manual,3,6)
        self.assertEqual(kept,list(range(31)))
        self.assertEqual(removed,list(range(31,40)))
        self.assertEqual(test,list(range(40,50)))
        self.assertEqual(30+6,36)
        self.assertEqual(31+6,40-3)  # touching is overlap
        from gefi_quant.reversal_detector import purge
        parts = purge([{'id':'train','role':'train','start':0,'end':40},
                       {'id':'test','role':'test','start':40,'end':50}],72,3,6,2)
        self.assertEqual(parts[0]['bars'],kept)
        self.assertEqual(parts[0]['purgedBars'],9)

    def test_outer_origins_do_not_share_target_windows(self):
        a,b = self.data['folds']
        prior,horizon = 3,6
        self.assertLess(a['test'][1]-1+horizon,b['test'][0]-prior)
        for fold in (a,b):
            kept,removed,test = independent_purge(fold,prior,horizon)
            self.assertEqual(len(removed),9)
            self.assertLess(max(kept)+horizon,min(test)-prior)
            self.assertLess(max(kept)+horizon,fold['train'][1])

    def test_feature_allowlist_excludes_future_only_labels_and_hash(self):
        point = feature_projection(self.panel,30,4)
        changed = deepcopy(self.panel)
        for row in changed['rows']:
            row['futureOnly']={'nextClose':'9999','confirmationHint':'top','availableBar':0}
            row['futureTarget']='perfect_label'
            if row['bar']>30:
                row['price']='9999'
            rehash(row)
        self.assertEqual(feature_projection(changed,30,4),point)
        for row in point['sources']:
            self.assertNotIn('futureOnly',row)
            self.assertNotIn('sha256',row)
            self.assertNotIn('futureTarget',row)
        self.assertTrue(all(row['sourceBar']<=30 and row['availableBar']<=30 for row in point['sources']))

    def test_delayed_source_abstains_then_recovers_without_forward_fill(self):
        self.assertIsNone(feature_projection(self.panel,84,4)['features'])
        self.assertEqual(feature_projection(self.panel,85,4)['reason'],'source_not_available')
        recovered = feature_projection(self.panel,86,4)
        self.assertIsNotNone(recovered['features'])
        self.assertIn(84,[row['sourceBar'] for row in recovered['sources']])
        self.assertIsNone(rule(None,'slowdown'))

    def test_shifted_source_with_fresh_digest_is_refused(self):
        shifted=deepcopy(self.panel)
        source=shifted['rows'][84]
        shifted['rows'][83].update(price=source['price'],sourceBar=84,availableBar=source['availableBar'])
        rehash(shifted['rows'][83])
        with self.assertRaisesRegex(ValueError,'shifted_source'):
            feature_projection(shifted,83,4)

    def test_tamper_invalid_clock_and_unknown_method_are_refused(self):
        bad=deepcopy(self.panel);bad['rows'][30]['price']='999'
        with self.assertRaisesRegex(ValueError,'source_digest'):
            feature_projection(bad,30,4)
        bad=deepcopy(self.panel);bad['rows'][30]['availableBar']=29;rehash(bad['rows'][30])
        with self.assertRaisesRegex(ValueError,'invalid_source_clock'):
            feature_projection(bad,30,4)
        with self.assertRaisesRegex(ValueError,'unknown_supplied_rule'):
            rule(None,'unknown')

    def test_manual_features_and_fixed_warning_scores(self):
        f=independent_features(list(map(F,['100','101','102','103','104'])))
        self.assertEqual(f['lookbackReturn'],F(1,25))
        self.assertEqual(f['distanceFromHigh'],0)
        self.assertEqual(f['distanceFromLow'],F(1,25))
        self.assertEqual(f['momentumChange'],F(104,102)-F(102,100))
        self.assertEqual(rule(f,'slowdown'),{'direction':'top','probability':'0.15'})
        self.assertEqual(rule(f,'simpleExtreme'),{'direction':'top','probability':'0.65'})
        self.assertEqual(rule({'lookbackReturn':F('.02'),'momentumChange':F('-.02')},'slowdown')['probability'],'0.8')
        self.assertEqual(rule({'lookbackReturn':F('-.02'),'momentumChange':F('.002')},'slowdown'),{'direction':'bottom','probability':'0.65'})

    def test_manual_precision_recall_calibration_timing_and_cost_bridge(self):
        hand=self.data['manualControls'];prices=list(map(F,hand['prices']))
        signals=[None]*len(prices)
        signals[4]={'direction':'top','probability':'0.8'}
        signals[9]={'direction':'bottom','probability':'0.65'}
        labels=hand['labels'];test=list(range(4,14))
        r=independent_metrics(prices,['calm']*len(prices),labels,test,signals,F('.6'),1,6,F('.001'),5,1)
        self.assertEqual(r['overall']['precision'],1)
        self.assertEqual(r['overall']['recall'],1)
        self.assertEqual(r['overall']['missedReversals'],0)
        self.assertEqual(r['brierScore'],F(17,32))  # exact-bar calibration differs from ±1 event match
        self.assertEqual(r['leadLag']['values'],[-1,-1])
        d=r['details']['overall']
        self.assertEqual(d['confirmationWarningLead'],[4,5])
        self.assertEqual(d['grossSum'],F(4,105)+F(6,100))
        self.assertEqual(d['costSum'],F(4,1000))
        self.assertEqual(d['cumulativeNetReturn'],F(4,105)+F(56,1000))
        panel={'rows':[{'price':p,'regime':'calm'} for p in hand['prices']]}
        config=make_config(self.data,panel,{'train':[0,4],'test':[4,14]},signals,'0.001')
        config['event']={k:hand[k] for k in ('minimumMove','priorBars','horizonBars')}
        before=canonical(config);raw=produce(config)
        self.assertEqual(canonical(config),before)
        self.assertAlmostEqual(raw['evaluation']['brierScore'],float(F(17,32)),delta=1e-12)
        self.assertAlmostEqual(raw['evaluation']['overall']['cumulativeNetReturn'],float(d['cumulativeNetReturn']),delta=1e-12)
        self.assertEqual(raw['evaluation']['leadLag']['values'],[-1,-1])

    def test_no_signal_has_explicit_undefined_precision_and_misses(self):
        h=self.data['manualControls'];signals=[None]*len(h['prices'])
        signals[4]={'direction':'top','probability':'0'}
        signals[9]={'direction':'bottom','probability':'0'}
        r=independent_metrics(list(map(F,h['prices'])),['calm']*len(signals),h['labels'],list(range(4,14)),signals,F('.6'),1,6,F('.001'),5,1)
        self.assertIsNone(r['overall']['precision'])
        self.assertEqual(r['overall']['recall'],0)
        self.assertEqual(r['overall']['missedReversals'],2)
        self.assertEqual(r['details']['overall']['costSum'],0)
        self.assertEqual(r['details']['overall']['grossSum'],0)


if __name__=='__main__':
    unittest.main()
