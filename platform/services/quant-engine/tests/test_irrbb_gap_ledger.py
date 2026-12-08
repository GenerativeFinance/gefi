"""GF-M82 gap quotas/postings: exact independent and exhaustive small references."""
from copy import deepcopy
from fractions import Fraction as F
from itertools import product
import json
from pathlib import Path
import random
import subprocess
import sys
import tempfile
import unittest

from gefi_quant.cash import NumericalError
from gefi_quant.irrbb_gap_ledger import irrbb_gap_ledger, METHODS

QUANT_ROOT = Path(__file__).resolve().parents[1]


def instrument(id="a", side="asset", n="1", t=2, kind="fixed", amort="linear", profile=None):
    return {"id":id,"sourceId":"synthetic-"+id,"side":side,"kind":kind,"notionalMinor":n,
            "maturityPeriods":t,"amortisation":amort,"runOffProfile":profile}


def config():
    return {"currency":"USD","minorDigits":2,"reportingDate":"2026-12-07","periodsPerYear":12,
        "maximumPeriod":3,"bucketEnds":[1,2],"postingPolicy":{"id":"synthetic-gap-posting","version":"1",
            "method":METHODS[1],"ownerId":"synthetic-owner","sourceId":"synthetic-policy",
            "jurisdiction":"research-only","effectiveFrom":"2026-01-01","effectiveUntil":None},
        "instruments":[instrument()]}


def f(value):return F(int(value['numerator']),int(value['denominator']))


def independent_quotas(c):
    """Closed bucket-interval formula, no producer/schedule helpers."""
    ends=[*c['bucketEnds'],c['maximumPeriod']];lo=0
    out={s:[] for s in ('asset','liability')}
    for hi in ends:
        for side in out:
            total=F(0)
            for i in c['instruments']:
                if i['side']!=side:continue
                n,t=int(i['notionalMinor']),i['maturityPeriods']
                if i['kind']=='floating':weight=int(lo<1<=hi)
                elif i['kind']=='fixed':
                    weight=int(lo<t<=hi) if i['amortisation']=='bullet' else F(max(0,min(t,hi)-lo),t)
                else:
                    # Before terminal period only supplied runoff applies; all
                    # remaining principal goes to terminal regardless of final q.
                    before=sum(F(x) for period,x in enumerate(i['runOffProfile'][:-1],1) if lo<period<=hi)
                    terminal=1-sum(map(F,i['runOffProfile'][:-1])) if lo<t<=hi else 0
                    weight=before+terminal
                total+=n*weight
            out[side].append(total)
        lo=hi
    return out


def independent_post(quotas,method):
    if method==METHODS[0]:return [round(q) for q in quotas] # exact Python Fraction half-even
    choices=[]
    for q in quotas:
        lo=q.numerator//q.denominator
        choices.append([lo] if q==lo else [lo,lo+1])
    candidates=[p for p in product(*choices) if sum(p)==sum(quotas)]
    # Exhaustive least-squares apportionment. Equal error prefers earlier awards.
    return list(min(candidates,key=lambda p:(sum((F(a)-q)**2 for a,q in zip(p,quotas)),tuple(-a for a in p))))


def reference_cases():
    rng=random.Random(194083);cases=[]
    for index in range(80):
        c=config();c['maximumPeriod']=rng.randint(1,4)
        c['bucketEnds']=sorted(rng.sample(range(1,c['maximumPeriod']+1),rng.randint(1,c['maximumPeriod'])))
        c['postingPolicy']['method']=METHODS[index%2];c['instruments']=[]
        for j in range(rng.randint(0,8)):
            kind=rng.choice(['fixed','floating','nmd']);t=rng.randint(1,c['maximumPeriod']);profile=None
            if kind=='nmd':
                shares=[0]*t
                for _ in range(rng.randrange(5)):shares[rng.randrange(t)]+=1
                profile=[['0','0.25','0.5','0.75','1'][v] for v in shares]
            c['instruments'].append(instrument(f'i{j}',rng.choice(['asset','liability']),str(rng.randint(1,21)),t,
                kind,None if kind=='nmd' else rng.choice(['bullet','linear']),profile))
        quotas=independent_quotas(c);posted={s:independent_post(q,c['postingPolicy']['method']) for s,q in quotas.items()}
        cases.append({'id':f'grid-{index:02d}','input':c,'quotas':quotas,'posted':posted})
    return cases


class IrrbbGapLedgerTests(unittest.TestCase):
    def test_one_minor_linear_tie_and_visible_half_even_difference(self):
        c=config();r=irrbb_gap_ledger(c)
        self.assertEqual([b['posted']['assetsMinor'] for b in r['buckets']],['1','0','0'])
        self.assertEqual([f(b['exact']['assetsMinor']) for b in r['buckets']],[F(1,2),F(1,2),0])
        self.assertEqual(r['postedTotals']['netMinor'],'1');self.assertEqual(r['totalRoundingDeltaMinor']['net'],'0')
        c['postingPolicy']['method']=METHODS[0];r=irrbb_gap_ledger(c)
        self.assertEqual(r['postedTotals']['assetsMinor'],'0');self.assertEqual(r['totalRoundingDeltaMinor']['assets'],'-1')
        self.assertEqual(r['buckets'][-1]['posted']['cumulativeGapMinor'],'0')
        self.assertEqual(f(r['buckets'][-1]['exact']['cumulativeGapMinor']),1)

    def test_gap_and_cumulative_always_derive_from_posted_sides(self):
        c=config();c['instruments']+=[instrument('l','liability','3')]
        for method in METHODS:
            c['postingPolicy']['method']=method;r=irrbb_gap_ledger(c);cumulative=0
            for row in r['buckets']:
                p=row['posted'];gap=int(p['assetsMinor'])-int(p['liabilitiesMinor']);cumulative+=gap
                self.assertEqual(int(p['gapMinor']),gap);self.assertEqual(int(p['cumulativeGapMinor']),cumulative)
            self.assertEqual(int(r['postedTotals']['netMinor']),cumulative)
        self.assertEqual(r['totalRoundingDeltaMinor']['net'],'0')

    def test_rounding_is_after_side_aggregation_not_per_instrument(self):
        c=config();c['instruments']=[instrument('a'),instrument('b')]
        rows=irrbb_gap_ledger(c)['buckets']
        self.assertEqual([b['posted']['assetsMinor'] for b in rows],['1','1','0'])
        c['instruments']=[instrument('combined',n='2')]
        self.assertEqual(irrbb_gap_ledger(c)['buckets'],rows)

    def test_declared_bucket_grouping_changes_apportionment_not_exact_totals(self):
        c=config();c['instruments']=[instrument(t=3)]
        fine=irrbb_gap_ledger(c);self.assertEqual([b['posted']['assetsMinor'] for b in fine['buckets']],['1','0','0'])
        c['bucketEnds']=[1];coarse=irrbb_gap_ledger(c)
        self.assertEqual([b['posted']['assetsMinor'] for b in coarse['buckets']],['0','1'])
        self.assertEqual(sum(f(b['exact']['assetsMinor']) for b in fine['buckets']),sum(f(b['exact']['assetsMinor']) for b in coarse['buckets']))

    def test_floating_next_period_fixed_runoff_and_overflow(self):
        c=config();c['bucketEnds']=[1];c['instruments']=[instrument('f',n='7',t=3,kind='floating')]
        self.assertEqual([b['posted']['assetsMinor'] for b in irrbb_gap_ledger(c)['buckets']],['7','0'])
        c['instruments']=[instrument('fixed',n='8',t=3,amort='bullet')]
        self.assertEqual([b['posted']['assetsMinor'] for b in irrbb_gap_ledger(c)['buckets']],['0','8'])

    def test_nmd_terminal_residual_and_supplied_schedule_identity(self):
        c=config();c['instruments']=[instrument('nmd','liability','8',3,'nmd',None,['0','0.25','0.25'])]
        r=irrbb_gap_ledger(c)
        self.assertEqual([b['posted']['liabilitiesMinor'] for b in r['buckets']],['0','2','6'])
        self.assertEqual(r['instruments'][0]['sourceId'],'synthetic-nmd')
        c['instruments'][0]['runOffProfile']=['0','0','0']
        self.assertEqual(irrbb_gap_ledger(c)['buckets'][-1]['posted']['liabilitiesMinor'],'8')

    def test_empty_book_and_exact_aggregates_beyond_safe_and_signed_integer_limits(self):
        c=config();c['instruments']=[];self.assertEqual(irrbb_gap_ledger(c)['opening']['netMinor'],'0')
        n=2**63-1;c['instruments']=[instrument('a',n=str(n),t=1),instrument('b',n=str(n),t=1)]
        r=irrbb_gap_ledger(c);self.assertEqual(r['postedTotals']['assetsMinor'],str(2*n))
        self.assertIsInstance(r['buckets'][0]['posted']['assetsMinor'],str)

    def test_independent_eighty_grids_exact_quotas_and_exhaustive_allocation(self):
        for case in reference_cases():
            r=irrbb_gap_ledger(case['input']);pc=0;ec=F(0)
            for j,row in enumerate(r['buckets']):
                for side,key in [('asset','assetsMinor'),('liability','liabilitiesMinor')]:
                    exact=case['quotas'][side][j];posted=case['posted'][side][j]
                    self.assertEqual(f(row['exact'][key]),exact,case['id']);self.assertEqual(int(row['posted'][key]),posted)
                    self.assertEqual(f(row['roundingDelta'][key]),posted-exact)
                gap=case['quotas']['asset'][j]-case['quotas']['liability'][j];ec+=gap
                pg=case['posted']['asset'][j]-case['posted']['liability'][j];pc+=pg
                self.assertEqual(f(row['exact']['gapMinor']),gap);self.assertEqual(f(row['exact']['cumulativeGapMinor']),ec)
                self.assertEqual(int(row['posted']['gapMinor']),pg);self.assertEqual(int(row['posted']['cumulativeGapMinor']),pc)
            if case['input']['postingPolicy']['method']==METHODS[1]:self.assertEqual(r['totalRoundingDeltaMinor'],dict(assets='0',liabilities='0',net='0'))

    def test_input_order_preserves_bucket_result_and_immutability(self):
        c=config();c['instruments'].append(instrument('z','liability','3'));before=deepcopy(c)
        r=irrbb_gap_ledger(c);self.assertEqual(c,before);self.assertEqual(r,irrbb_gap_ledger(c))
        c['instruments'].reverse();self.assertEqual(r['buckets'],irrbb_gap_ledger(c)['buckets'])
        c=deepcopy(before);c['postingPolicy']['sourceId']='another-source'
        self.assertNotEqual(r['configurationSha256'],irrbb_gap_ledger(c)['configurationSha256'])

    def test_maximum_book_and_period_domain_with_closed_form_quota(self):
        c=config();c['maximumPeriod']=120;c['bucketEnds']=list(range(1,33))
        c['instruments']=[instrument(f'i{i}',t=120) for i in range(500)]
        r=irrbb_gap_ledger(c)
        # 500/120=25/6 in each first bucket; tail500*88/120=1100/3.
        # Floor totals494, tail gets first award, then earliest5 tied buckets.
        self.assertEqual([f(b['exact']['assetsMinor']) for b in r['buckets']],[F(25,6)]*32+[F(1100,3)])
        self.assertEqual([int(b['posted']['assetsMinor']) for b in r['buckets']],[5]*5+[4]*27+[367])
        self.assertEqual(r['postedTotals']['assetsMinor'],'500')

    def test_policy_identity_dates_are_explicit_and_not_approval(self):
        c=config();c['postingPolicy']['effectiveFrom']='2026-12-07';c['postingPolicy']['effectiveUntil']='2026-12-07'
        r=irrbb_gap_ledger(c);self.assertEqual(r['policyStatus'],'caller_supplied_not_approved')
        self.assertEqual(r['experimentStatus'],'not_run')
        for change in ({'effectiveFrom':'2026-12-08'},{'effectiveUntil':'2026-12-06'},{'effectiveFrom':'2027-01-01','effectiveUntil':'2026-01-01'},{'method':'invented'},{'ownerId':None}):
            x=deepcopy(c);x['postingPolicy'].update(change)
            with self.assertRaises(NumericalError):irrbb_gap_ledger(x)
        c=config();c['reportingDate']='2028-02-29';c['postingPolicy']['effectiveFrom']='2028-02-29'
        c['postingPolicy']['effectiveUntil']='2028-02-29';irrbb_gap_ledger(c)
        c['reportingDate']='2026-02-29'
        with self.assertRaises(NumericalError):irrbb_gap_ledger(c)

    def test_missing_null_bool_negative_contradictory_and_resource_limits(self):
        mutations=[lambda c:c.pop('postingPolicy'),lambda c:c.update(extra=1),lambda c:c.update(periodsPerYear=True),
            lambda c:c.update(bucketEnds=[2,1]),lambda c:c.update(bucketEnds=[True]),lambda c:c.update(bucketEnds=[1,1]),
            lambda c:c.update(maximumPeriod=0),lambda c:c['instruments'][0].update(notionalMinor='-1'),
            lambda c:c['instruments'][0].update(notionalMinor='0'),lambda c:c['instruments'][0].update(side=[]),
            lambda c:c['instruments'][0].update(maturityPeriods=4),lambda c:c['instruments'][0].update(runOffProfile=['1']),
            lambda c:c['instruments'].append(deepcopy(c['instruments'][0])),lambda c:c.update(instruments=c['instruments']*501)]
        for change in mutations:
            c=config();change(c)
            with self.assertRaises(NumericalError):irrbb_gap_ledger(c)
        for profile in (['1','0.5'],['-0.1','0'],[None,'0'],['0'],None):
            c=config();c['instruments']=[instrument(kind='nmd',amort=None,profile=profile)]
            with self.assertRaises(NumericalError):irrbb_gap_ledger(c)

    def test_bounded_json_worker_success_exact_bytes_and_no_artifact_overwrite(self):
        c=config();expected=(json.dumps(irrbb_gap_ledger(c),indent=2,sort_keys=True)+'\n').encode()
        command=[sys.executable,'-m','gefi_quant.irrbb_gap_ledger']
        result=subprocess.run(command,input=json.dumps(c).encode(),capture_output=True,check=True,cwd=QUANT_ROOT)
        self.assertEqual(result.stdout,expected);self.assertEqual(result.stderr,b'')
        with tempfile.TemporaryDirectory() as directory:
            artifact=Path(directory)/'result.json'
            first=subprocess.run([*command,'--output',str(artifact)],input=json.dumps(c).encode(),capture_output=True,check=True,cwd=QUANT_ROOT)
            self.assertEqual(first.stdout,b'');self.assertEqual(artifact.read_bytes(),expected)
            second=subprocess.run([*command,'--output',str(artifact)],input=json.dumps(c).encode(),capture_output=True,cwd=QUANT_ROOT)
            self.assertEqual(second.returncode,2);self.assertEqual(second.stdout,b'')
            self.assertEqual(json.loads(second.stderr)['code'],'OUTPUT_EXISTS');self.assertEqual(artifact.read_bytes(),expected)

    def test_json_worker_refuses_duplicate_nonfinite_oversized_and_invalid_inputs(self):
        for raw,code in [(b'{"currency":"USD","currency":"JPY"}','DUPLICATE_JSON_KEY'),
            (b'{"x":NaN}','NONFINITE_JSON'),(b'['*2000001,'INPUT_BYTES_LIMIT'),(b'not JSON','INVALID_JSON'),
            (b'[]','INPUT_FIELDS')]:
            result=subprocess.run([sys.executable,'-m','gefi_quant.irrbb_gap_ledger'],input=raw,capture_output=True,cwd=QUANT_ROOT)
            self.assertEqual(result.returncode,2);self.assertEqual(result.stdout,b'')
            self.assertEqual(json.loads(result.stderr)['code'],code)
        # Inject a small output bound only in this isolated test process; a
        # refusal must precede stdout bytes or creation of an output artifact.
        script='from gefi_quant import irrbb_gap_ledger as m; m.MAX_OUTPUT_BYTES=1; raise SystemExit(m.main())'
        with tempfile.TemporaryDirectory() as directory:
            path=Path(directory)/'must-not-exist.json'
            r=subprocess.run([sys.executable,'-c',script,'--output',str(path)],input=json.dumps(config()).encode(),capture_output=True,cwd=QUANT_ROOT)
            self.assertEqual(r.returncode,2);self.assertEqual(r.stdout,b'');self.assertFalse(path.exists())
            self.assertEqual(json.loads(r.stderr)['code'],'OUTPUT_BYTES_LIMIT')


if __name__=='__main__':unittest.main()
