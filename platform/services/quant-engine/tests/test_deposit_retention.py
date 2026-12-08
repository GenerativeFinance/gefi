"""Independent scan reference for grouped retention, censor ties and exact variance."""
from copy import deepcopy
from datetime import date,timedelta
from fractions import Fraction as F
import random
import unittest
from unittest.mock import patch
from gefi_quant.cash import NumericalError
from gefi_quant.deposit_behavior import deposit_behavior
from gefi_quant.deposit_retention import deposit_retention,_ExactBudget
from test_deposit_behavior import PANEL


def account(id,age=0,event=None):
    cutoff=date(2026,12,7);opened=cutoff-timedelta(days=30)
    return {'id':id,'segment':'retail','openDate':opened.isoformat(),
        'exit':None if event is None else {'date':(opened+timedelta(days=age)).isoformat(),'kind':event}}


def config():
    return {'cohortId':'synthetic-cohort','sourceId':'authored-fixture','informationCutoff':'2026-12-07',
        'retentionHorizonsDays':[1,10,20,30,31],'segments':['retail'],
        'accounts':[account('a',10,'customer_closure'),account('b',10,'internal_migration'),
            account('c',20,'customer_closure'),account('d')]}


def q(value):return {'numerator':str(value.numerator),'denominator':str(value.denominator)}


def scan_reference(rows,horizons):
    # Direct definition: rescan raw observations for EACH failure age. Does not
    # import the grouped producer, its grouping, risk-table or ratio helpers.
    steps=[];s=F(1);g=F(0)
    for age in sorted(set(d for d,event in rows if event)):
        n=sum(d>=age for d,_ in rows);events=sum(d==age and event for d,event in rows)
        s*=F(n-events,n);g=None if events==n else g+F(events,n*(n-events))
        steps.append({'day':age,'atRisk':n,'events':events,'survival':q(s),'greenwoodSum':None if g is None else q(g),
            'variance':None if g is None else q(s*s*g)})
    out=[]
    for age in horizons:
        previous=[r for r in steps if r['day']<=age];last=previous[-1] if previous else {'survival':q(F(1)),'greenwoodSum':q(F(0)),'variance':q(F(0))}
        risk=sum(d>=age for d,_ in rows)
        out.append({'day':age,'atRisk':risk,'status':'estimated' if risk else 'beyond_follow_up',**{k:last[k] for k in ('survival','greenwoodSum','variance')}})
    return {'steps':steps,'atHorizons':out}


def seeded_cases():
    rng=random.Random(1952026);out=[]
    for i in range(40):
        c=config();c['accounts']=[];rows=[]
        for j in range(1+i%17):
            age=rng.randrange(0,31);kind=rng.choice(['customer_closure','internal_migration',None])
            c['accounts'].append(account(f'a{j}',age,kind));rows.append((30 if kind is None else age,kind))
        expected={name:scan_reference([(d,k=='customer_closure' or (include and k=='internal_migration')) for d,k in rows],c['retentionHorizonsDays'])
            for name,include in [('customerRetention',False),('migrationAsExitSensitivity',True)]}
        out.append({'id':f'seeded-{i:02}','input':c,'expected':expected})
    return out


class DepositRetentionTests(unittest.TestCase):
    def test_hand_ties_at_risk_and_greenwood_variance(self):
        c=config();r=deposit_retention(c)['segments'][0]
        a,b=r['customerRetention']['steps']
        self.assertEqual((a['atRisk'],a['events'],a['survival'],a['greenwoodSum'],a['variance']),(4,1,q(F(3,4)),q(F(1,12)),q(F(3,64))))
        self.assertEqual((b['atRisk'],b['events'],b['survival'],b['variance']),(2,1,q(F(3,8)),q(F(21,256))))
        self.assertEqual(r['migrationAsExitSensitivity']['steps'][0]['survival'],q(F(1,2)))
        self.assertEqual(r['customerRetention']['atHorizons'][-1]['status'],'beyond_follow_up')
        self.assertEqual([x['atRisk'] for x in r['removalTable']],[4,2,1])

    def test_forty_seeded_grids_against_independent_exact_scan(self):
        for row in seeded_cases():
            before=deepcopy(row['input']);out=deposit_retention(row['input'])['segments'][0]
            self.assertEqual(before,row['input'])
            for key,expected in row['expected'].items():
                for listkey in ('steps','atHorizons'):
                    self.assertEqual([{k:r[k] for k in e} for r,e in zip(out[key][listkey],expected[listkey])],expected[listkey])
                    self.assertEqual(len(out[key][listkey]),len(expected[listkey]))

    def test_original_retention_projection_and_migration_sensitivity_preserved(self):
        old=deposit_behavior(PANEL)
        c={k:deepcopy(PANEL[k]) for k in ('informationCutoff','retentionHorizonsDays','segments')}
        c.update(cohortId='old-fixture-projection',sourceId='authored-fixture',accounts=[{k:deepcopy(a[k]) for k in ('id','segment','openDate','exit')} for a in PANEL['accounts']])
        new=deposit_retention(c)
        for left,right in zip(new['segments'],old['segments']):
            for fresh,prior in [(left['customerRetention'],right['retention']),
                ({'atHorizons':left['migrationAsExitSensitivity']['atHorizons']},{'atHorizons':right['retentionMigrationAsExit']})]:
                for key in ('steps','atHorizons'):
                    if key in prior:self.assertEqual([{k:r[k] for k in oldrow} for r,oldrow in zip(fresh[key],prior[key])],prior[key])
        self.assertEqual(new['excludedAfterCutoff']['accountEvents'],old['excludedAfterCutoff']['accountEvents'])

    def test_cutoff_future_open_and_event_do_not_leak(self):
        c=config();before=deposit_retention(c)['segments'];future=deepcopy(c)
        future['accounts'][-1]['exit']={'date':'2027-01-01','kind':'customer_closure'}
        a=account('future');a.update(openDate='2027-01-01');future['accounts'].append(a)
        r=deposit_retention(future);self.assertEqual(r['segments'],before)
        self.assertEqual(r['excludedAfterCutoff'],{'accountsOpenedAfterCutoff':1,'accountEvents':1})

    def test_day_zero_all_events_no_events_and_empty_cohort(self):
        c=config();c['accounts']=[account('a',0,'customer_closure')];r=deposit_retention(c)['segments'][0]
        step=r['customerRetention']['steps'][0];self.assertEqual(step['survival'],q(F(0)));self.assertIsNone(step['variance'])
        self.assertEqual(step['uncertaintyStatus'],'unavailable_all_at_risk_events')
        c['accounts']=[account('a')];r=deposit_retention(c)['segments'][0]
        self.assertEqual(r['customerRetention']['steps'],[])
        self.assertEqual(r['customerRetention']['atHorizons'][0]['uncertaintyStatus'],'no_events_plugin_zero_not_certainty')
        c['accounts']=[];r=deposit_retention(c)['segments'][0];self.assertEqual(r['cohortStatus'],'no_cohort')
        self.assertEqual(r['customerRetention'],{'steps':[],'atHorizons':[]})

    def test_invalid_dates_missing_zero_negative_duplicate_and_immutability(self):
        changes=[lambda c:c.pop('sourceId'),lambda c:c.update(retentionHorizonsDays=[0]),lambda c:c.update(retentionHorizonsDays=[-1]),
            lambda c:c.update(retentionHorizonsDays=[True]),lambda c:c.update(retentionHorizonsDays=[1,1]),
            lambda c:c.update(segments=['retail','retail']),lambda c:c.update(segments=[[]]),lambda c:c.update(accounts=None),
            lambda c:c['accounts'].append(deepcopy(c['accounts'][0])),lambda c:c['accounts'][0].update(segment='unknown'),
            lambda c:c['accounts'][0]['exit'].update(date='2026-01-01'),lambda c:c['accounts'][0]['exit'].update(kind='unknown'),
            lambda c:c['accounts'][0].update(openDate='1800-01-01'),lambda c:c.update(accounts=[account('a')]*50001)]
        for change in changes:
            c=config();change(c);before=deepcopy(c)
            with self.assertRaises(NumericalError):deposit_retention(c)
            self.assertEqual(c,before)

    def test_input_order_and_segment_isolation(self):
        c=config();expected=deposit_retention(c)['segments'];c['accounts'].reverse()
        self.assertEqual(deposit_retention(c)['segments'],expected)
        c['segments'].append('other');a=account('other',1,'customer_closure');a['segment']='other';c['accounts'].append(a)
        self.assertEqual(deposit_retention(c)['segments'][0],expected[0])

    def test_exact_budget_refuses_before_string_conversion_or_partial_result(self):
        b=_ExactBudget()
        with self.assertRaises(NumericalError):b.ratio(F(1,2**4096))
        with patch('gefi_quant.deposit_retention.MAX_RATIO_CHARS',1):
            with self.assertRaises(NumericalError) as error:deposit_retention(config())
        self.assertEqual(error.exception.code,'EXACT_OUTPUT_LIMIT')

    def test_censor_heavy_exact_fraction_growth_refuses_without_truncation(self):
        c=config();cutoff=date.fromisoformat(c['informationCutoff']);opened=cutoff-timedelta(days=6000)
        c['accounts']=[{'id':f'a{i}','segment':'retail','openDate':opened.isoformat(),
            'exit':{'date':(opened+timedelta(days=i)).isoformat(),
                'kind':'customer_closure' if i%2 else 'internal_migration'}} for i in range(6000)]
        before=deepcopy(c)
        with self.assertRaises(NumericalError) as error:deposit_retention(c)
        self.assertEqual(error.exception.code,'EXACT_FRACTION_LIMIT');self.assertEqual(c,before)

    def test_maximum_account_book_closed_form(self):
        c=config();cutoff=date.fromisoformat(c['informationCutoff']);opened=cutoff-timedelta(days=36500)
        c['retentionHorizonsDays']=[1,36500];c['accounts']=[]
        for i in range(50000):
            age=i%36501
            c['accounts'].append({'id':f'a{i}','segment':'retail','openDate':opened.isoformat(),
                'exit':{'date':(opened+timedelta(days=age)).isoformat(),'kind':'customer_closure'}})
        out=deposit_retention(c)['segments'][0];self.assertEqual(out['accounts']['inCohort'],50000)
        self.assertEqual(len(out['removalTable']),36501)
        remaining=50000
        for row in out['customerRetention']['steps']:
            remaining-=row['events'];p=F(remaining,50000)
            self.assertEqual(row['survival'],q(p))
            if remaining:self.assertEqual(row['variance'],q(p*(1-p)/50000))
        self.assertEqual(remaining,0)

if __name__=='__main__':unittest.main()
