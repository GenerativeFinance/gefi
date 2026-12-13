from copy import deepcopy
from fractions import Fraction as F
import unittest

from gfm52_nested_replay import (accepted_references, audit, borrow_audit, canonical,
    config, formation, half_reference, load_registered, produce, project,
    rank_ic, ranks, reference, rehash, sources)


class NestedReversionTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.spec,cls.data=load_registered()
        cls.manual=cls.data['manualOriginal']['input']

    def test_manual_exact_weights_ranks_and_factor_scope(self):
        d,w,r,flags,groups,factors,missing=formation(self.manual,1)
        self.assertEqual(w,{'A':-F(5,11),'B':F(5,11),'C':-F(1,22),'D':F(1,22)})
        self.assertEqual(r,{'A':4,'B':1,'C':3,'D':2})
        self.assertTrue(all(v==0 for v in groups.values()))
        self.assertEqual(sum(w.values()),0)
        self.assertEqual(factors['size'],-1)  # group neutral is not factor neutral
        self.assertEqual(flags,[]);self.assertEqual(missing,[])

    def test_independent_cash_bridge_and_lag_match_hand_fixture(self):
        c=deepcopy(self.manual);before=canonical(c);raw=produce(c)
        checks=[];ref,maturity=audit(c,raw,'hand',checks)
        self.assertTrue(all(c['matches'] for c in checks),[c for c in checks if not c['matches']])
        self.assertEqual(ref['strategy']['netReturn'],F(101,2200))
        self.assertEqual(ref['strategy']['turnover'],1)
        self.assertEqual(canonical(c),before)
        self.assertEqual(raw['rebalances'][0]['tradeDate'],'2027-03-03')
        for row in ref['cash']:
            self.assertEqual(row['after']-row['before'],row['grossCash']-row['transactionCash']-row['borrowCash'])

    def test_exact_tied_ranks_and_undefined_ic(self):
        self.assertEqual(ranks({'a':F(1),'b':F(1),'c':F(3)}),{'a':F(3,2),'b':F(3,2),'c':3})
        self.assertAlmostEqual(rank_ic({'a':1,'b':2,'c':3},{'a':3,'b':2,'c':1}),-1)
        self.assertIsNone(rank_ic({'a':1,'b':1,'c':1},{'a':1,'b':2,'c':3}))
        self.assertIsNone(rank_ic({'a':1,'b':2},{'a':1,'b':2}))

    def test_fresh_episode_begins_after_selection_with_warmup_only(self):
        panel=self.data['panels'][0];window=self.data['windows'][0];candidate=self.data['candidates'][0]
        c,refs=config(self.data,panel,candidate,window['innerStart'],window['outerStart'])
        self.assertEqual(refs['startIndex'],30)
        self.assertEqual(c['panel'][candidate['lookbackDates']]['date'],panel['rows'][32]['snapshot']['date'])
        # Only the declared inner episode is inspected here; no outer scoring.
        raw=produce(c)
        self.assertEqual(raw['rebalances'][0]['formationDate'],panel['rows'][32]['snapshot']['date'])
        self.assertEqual(raw['rebalances'][0]['tradeDate'],panel['rows'][33]['snapshot']['date'])
        first_date=raw['rebalances'][0]['tradeDate']
        self.assertTrue(all(F(r['researchEquity'])==1 for r in raw['dated'] if r['date']<=first_date))

    def test_future_source_mutation_cannot_enter_inner_requests(self):
        panel=self.data['panels'][0];changed=deepcopy(panel)
        for row in changed['rows'][48:]:
            for a in row['snapshot']['assets']:
                a['returnSincePrior']='0.9';a['borrowAvailability']='unknown';a['factorLoadings']={'market':'99'}
            rehash(row)
        for candidate in self.data['candidates']:
            a,_=config(self.data,panel,candidate,32,48)
            b,_=config(self.data,changed,candidate,32,48)
            self.assertEqual(a,b)
            self.assertEqual(produce(a),produce(b))

    def test_dated_universe_ipo_and_delisting_are_not_survivor_filtered(self):
        panel=self.data['panels'][0]
        def get(t):return next((a for a in panel['rows'][t]['snapshot']['assets'] if a['id']=='C4'),None)
        self.assertIsNone(get(11))
        self.assertIsNone(get(12)['returnSincePrior'])
        self.assertEqual(get(74)['status'],'delisted')
        self.assertEqual(get(74)['returnSincePrior'],'-0.600000')
        self.assertIsNone(get(75))
        self.assertEqual(get(73)['status'],'active')

    def test_unknown_borrow_projects_to_false_with_source_identity(self):
        panel=next(p for p in self.data['panels'] if p['id']=='borrow-stress')
        native,refs=project(panel,50,54)
        at52=next(p for p in native if p['date']==panel['rows'][52]['snapshot']['date'])
        self.assertTrue(all(not a['borrowable'] for a in at52['assets'] if a['group']=='A'))
        self.assertEqual({r['asset'] for r in refs['unknownBorrowMappings']},{'A1','A2','A3','A4'})
        self.assertTrue(all(r['sourceId']=='borrow-stress-52' for r in refs['unknownBorrowMappings']))

    def test_trade_borrow_loss_is_unavailable_without_changing_formation(self):
        manual=deepcopy(self.manual)
        panel={'rows':[]}
        for snap in manual['panel']:
            assets=[{**a,'borrowAvailability':'available'} for a in snap['assets']]
            for a in assets:a.pop('borrowable')
            panel['rows'].append({'snapshot':{'date':snap['date'],'assets':assets}})
        raw=produce(manual);ref=reference(manual)
        self.assertEqual(borrow_audit(panel,raw,ref)['status'],'passed_supplied_boolean_checks')
        # A is short at formation; only trade-date borrow changes.
        next(a for a in panel['rows'][2]['snapshot']['assets'] if a['id']=='A')['borrowAvailability']='unknown'
        gate=borrow_audit(panel,raw,ref)
        self.assertEqual(gate['status'],'unavailable')
        self.assertTrue(any(v['kind']=='trade' and v['asset']=='A' for v in gate['failures']))
        self.assertEqual(raw['rebalances'][0]['weights']['A'],'-0.454545454545')

    def test_source_tamper_clock_and_range_are_refused(self):
        panel=deepcopy(self.data['panels'][0]);panel['rows'][8]['snapshot']['assets'][0]['returnSincePrior']='0.5'
        with self.assertRaisesRegex(ValueError,'digest'):sources(panel)
        panel=deepcopy(self.data['panels'][0]);panel['rows'][8]['availableAt']=panel['rows'][7]['availableAt'];rehash(panel['rows'][8])
        with self.assertRaisesRegex(ValueError,'source_clock'):sources(panel)
        with self.assertRaisesRegex(ValueError,'source_range'):project(self.data['panels'][0],-1,10)

    def test_insufficient_half_life_is_null_and_not_requested_is_distinct(self):
        self.assertEqual(half_reference(self.manual),{'status':'not_requested'})
        c=deepcopy(self.manual);c['halfLife']={'minimumObservations':60,'tStatisticThreshold':'-2'}
        ref=half_reference(c);actual=produce(c)['halfLife']
        self.assertEqual(ref['status'],'flagged_insufficient_observations')
        self.assertIsNone(ref['halfLifeDates'])
        self.assertEqual(ref['observations'],actual['observations'])
        self.assertEqual(actual['status'],ref['status'])

    def test_original_cost_borrow_sensitivity_and_archives_still_match(self):
        cases=accepted_references()
        self.assertEqual(len(cases),3)
        self.assertTrue(all(c['status']=='passed' for c in cases))

    def test_retained_attempt_binds_nested_sources_and_unavailable_readback(self):
        import json
        from pathlib import Path
        from gfm52_nested_replay import FIXTURE, PROTOCOL, describe, sha
        path=Path(__file__).resolve().parents[1]/'results/gfm52-nested-replay/attempt-1.json'
        report=json.loads(path.read_bytes())
        self.assertEqual(sha(path.read_bytes()),'6f8529f2a7ee15ed2d4e5bdf8fd97a70569e5efd12128e793fa47fefa55a0714')
        self.assertEqual(report['sourceRevision'],'314306c1d064416831d4ac47bbbddfe991f699c9')
        self.assertEqual(report['protocolSha256'],sha(PROTOCOL.read_bytes()))
        self.assertEqual(report['fixtureSha256'],sha(FIXTURE.read_bytes()))
        self.assertEqual(report['status'],'passed')
        self.assertEqual(report['admission'],'not_admitted')
        self.assertEqual(report['fullModelExperimentStatus'],'not_run')
        self.assertEqual(len(report['checks']),49996)
        self.assertTrue(all(c['matches'] for c in report['checks']))
        self.assertEqual(report['publicProducerCalls'],121)
        for row in report['windows']:
            panel=next(p for p in self.data['panels'] if p['id']==row['panel']);w=row['window']
            for trial in row['innerTrials']:
                c,refs=config(self.data,panel,trial['candidate'],w['innerStart'],w['outerStart'])
                self.assertEqual(c,trial['input']);self.assertEqual(refs,trial['provenance'])
                self.assertEqual(sha(canonical(c)),trial['output']['configurationSha256'])
                self.assertLess(c['panel'][-1]['date'],row['input']['panel'][row['selected']['lookbackDates']]['date'])
        view=json.loads((path.parent/'window-readback.json').read_bytes())
        self.assertEqual(describe(path),view)
        unavailable=[r for r in view['windows'] if r['borrowExecutionStatus']=='unavailable']
        self.assertEqual(len(unavailable),2)
        self.assertTrue(all(r['borrowCheckedPaperReturn'] is None for r in unavailable))
        self.assertTrue(all(r['rawDiagnosticNetReturn'] is not None for r in unavailable))


if __name__=='__main__':unittest.main()
