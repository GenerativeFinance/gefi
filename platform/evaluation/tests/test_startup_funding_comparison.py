"""Fixed independent synthetic expectations, separate from #807 mapping tests."""
from copy import deepcopy
import json
import unittest
from startup_funding_comparison import build,execute,SPEC,PLATFORM,source_config
from gefi_quant.startup import startup_model
from gefi_quant.cash import NumericalError


class FundingComparisonTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.spec=json.loads(SPEC.read_bytes());cls.report=build()

    def test_every_scenario_matches_precommitted_independent_cash_and_dates(self):
        for pair in self.report['pairs']:
            for case in pair['cases']:
                expected=self.spec['expected'][pair['id']][case['id']];out=json.loads(case['output']['json'])
                self.assertEqual(out['modelVersion'],'startup-1.0.0');self.assertEqual(out['experimentStatus'],'not_run')
                self.assertEqual([p['closingCashMinor'] for p in out['periods']],expected['periodClosingMinor'])
                points=out['projection']['points'];minimum=min(points,key=lambda p:int(p['closingMinor']))
                self.assertEqual((minimum['closingMinor'],minimum['date']),(expected['minimumMinor'],expected['minimumDate']))
                self.assertEqual(next((p['date'] for p in points if int(p['closingMinor'])<100),None),expected['firstBufferShortfallDate'])
                self.assertEqual(next((p['date'] for p in points if int(p['closingMinor'])<0),None),expected['firstCashDeficitDate'])
                self.assertEqual(out['additionalFundingToThresholdMinor'],expected['fundingToBufferMinor'])
                self.assertEqual(out['forecastError'],{'status':'unavailable','reason':'no_actual_observations'})

    def test_pending_and_outside_funding_never_become_committed_cash(self):
        for pair in self.report['pairs']:
            funds=pair['fundingTreatment']
            self.assertFalse(funds[2]['included']);self.assertEqual(funds[2]['treatment'],'outside_modeled_horizon')
            self.assertEqual(funds[1]['status'],'uncommitted')
            self.assertEqual(funds[1]['included'],pair['id']=='pending-closes')
            for case in pair['cases']:
                raw=json.loads(case['input']['json']);self.assertNotIn('later-round',[f['id'] for f in raw['funding']])
                self.assertEqual(raw['funding'],[{k:f[k] for k in ('id','date','amountMinor')}for f in funds if f['included']])
            a,b=[json.loads(c['input']['json']) for c in pair['cases']]
            a['scenarioId']=b['scenarioId'];a['periods']=deepcopy(b['periods']);self.assertEqual(a,b)

    def test_exact_zero_is_not_a_strict_deficit_or_infinite_no_need_claim(self):
        spec=deepcopy(self.spec);spec['openingCashMinor']='1300'
        _,out,_=execute(spec,spec['assumptions'][0],spec['scenarios'][1])
        self.assertEqual(min(int(p['closingMinor']) for p in out['projection']['points']),0)
        self.assertEqual(out['projection']['zeroCashCrossing']['date'],'2026-03-31')
        self.assertFalse(any(int(p['closingMinor'])<0 for p in out['projection']['points']))
        self.assertEqual(out['additionalFundingToThresholdMinor'],'100')

    def test_moved_pending_close_after_horizon_does_not_erase_funding_need(self):
        spec=deepcopy(self.spec);spec['fundraising'][1]['date']='2026-04-15'
        _,out,rows=execute(spec,spec['assumptions'][1],spec['scenarios'][1])
        self.assertFalse(rows[1]['included'])
        self.assertEqual(out['additionalFundingToThresholdMinor'],'400')
        bad=source_config(spec);bad['funding']=[{'id':'late','date':'2026-04-15','amountMinor':'600'}]
        with self.assertRaises(NumericalError) as caught:startup_model(bad)
        self.assertEqual(caught.exception.code,'EVENT_OUTSIDE_HORIZON')

    def test_source_date_refusal_is_preserved(self):
        for when,code in [('2026-01-02','FUTURE_OBSERVATION'),('2025-12-31','STALE_INPUT')]:
            spec=deepcopy(self.spec);spec['sourceObservedOn']=when
            with self.assertRaises(NumericalError) as caught:execute(spec,spec['assumptions'][0],spec['scenarios'][0])
            self.assertEqual(caught.exception.code,code)

    def test_retained_artifact_replays_without_changing_original_evidence(self):
        p=PLATFORM/'apps/web/src/lib/m8/startup-funding-observed.json'
        stored=json.loads(p.read_bytes());current=build()
        self.assertTrue(stored.pop('python'));current.pop('python');self.assertEqual(stored,current)
