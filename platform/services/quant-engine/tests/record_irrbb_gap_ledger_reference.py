"""One-shot authored numerical references, exact worker bytes and separate readback."""
import argparse
from copy import deepcopy
from datetime import datetime,timezone
from fractions import Fraction
from hashlib import sha256
import json
import os
from pathlib import Path
import platform
import resource
import subprocess
import sys
import time

QUANT=Path(__file__).resolve().parents[1];PLATFORM=QUANT.parents[1]
sys.path.insert(0,str(QUANT))
from gefi_quant.irrbb_gap_ledger import VERSION,irrbb_gap_ledger
from gefi_quant.irrbb import irrbb
from test_irrbb_gap_ledger import METHODS,config,instrument,reference_cases

ROOT=PLATFORM/'evaluation/results/irrbb-gap-ledger-2026-12-07'

def q(v):
    v=Fraction(v);return {'numerator':str(v.numerator),'denominator':str(v.denominator)}
def at(v,path):
    for key in path.split('.'):v=v[int(key)] if isinstance(v,list) else v[key]
    return v

def write(name,value):
    with (ROOT/name).open('x') as stream:json.dump(value,stream,indent=2,sort_keys=True,allow_nan=False);stream.write('\n')

def record():
    if (ROOT/'references.json').exists():raise ValueError('reference population already retained; use --verify')
    ROOT.mkdir(exist_ok=True);cases=[];count=0
    for case in reference_cases():
        c=case['input'];out=irrbb_gap_ledger(c);checks=[];ec=Fraction(0);pc=0
        def check(path,expected):
            nonlocal count
            value=at(out,path)
            if value!=expected:raise AssertionError((case['id'],path,expected,value))
            checks.append({'path':path,'expected':expected,'observed':value,'tolerance':0,'matched':True});count+=1
        for j in range(len(c['bucketEnds'])+1):
            a,l=case['quotas']['asset'][j],case['quotas']['liability'][j];pa,pl=case['posted']['asset'][j],case['posted']['liability'][j]
            gap=a-l;pg=pa-pl;ec+=gap;pc+=pg
            for key,value in [('assetsMinor',a),('liabilitiesMinor',l),('gapMinor',gap),('cumulativeGapMinor',ec)]:check(f'buckets.{j}.exact.{key}',q(value))
            for key,value in [('assetsMinor',pa),('liabilitiesMinor',pl),('gapMinor',pg),('cumulativeGapMinor',pc)]:check(f'buckets.{j}.posted.{key}',str(value))
            for key,value in [('assetsMinor',pa-a),('liabilitiesMinor',pl-l),('gapMinor',pg-gap),('cumulativeGapMinor',pc-ec)]:check(f'buckets.{j}.roundingDelta.{key}',q(value))
        oa=sum(int(i['notionalMinor']) for i in c['instruments'] if i['side']=='asset');ol=sum(int(i['notionalMinor']) for i in c['instruments'] if i['side']=='liability')
        ta,tl=sum(case['posted']['asset']),sum(case['posted']['liability'])
        for prefix,values in [('opening',(oa,ol,oa-ol)),('postedTotals',(ta,tl,ta-tl))]:
            for key,value in zip(['assetsMinor','liabilitiesMinor','netMinor'],values):check(prefix+'.'+key,str(value))
        for key,value in [('assets',ta-oa),('liabilities',tl-ol),('net',ta-tl-oa+ol)]:check('totalRoundingDeltaMinor.'+key,str(value))
        for side in ('asset','liability'):check('exactPrincipalResidualMinor.'+side,q(0))
        cases.append({'id':case['id'],'input':c,'output':out,'checks':checks})
    write('references.json',{'scope':'Authored synthetic exact numerical grids; no predictive/calibration experiment','seed':194083,
        'oracle':'Closed bucket-interval quotas; exhaustive floor/ceil vectors conserving each side, minimizing squared quota error with earliest-bucket ties. Python Fraction half-even for the separate side-rounding policy.',
        'caseCount':len(cases),'checkCount':count,'cases':cases})
    examples=[]
    def add(id,c):examples.append({'id':id,'input':c,'output':irrbb_gap_ledger(c)})
    add('one-minor-largest',config());c=config();c['postingPolicy']['method']=METHODS[0];add('one-minor-half-even',c)
    c=config();c['instruments']=[instrument('loan',n='5',t=3),instrument('float',n='2',t=3,kind='floating'),instrument('nmd','liability','8',3,'nmd',None,['0','0.25','0.25'])];add('mixed-repricing',c)
    c=config();n=str(2**63-1);c['instruments']=[instrument('a',n=n,t=1),instrument('b',n=n,t=1)];add('wide-aggregate',c)
    c=config();c['instruments']=[];add('empty-supplied-book',c)
    write('interfaces.json',{'scope':'Observed public synthetic consumer interfaces, not the independent oracle or authorized API runs','cases':examples})
    old={'requestedAssurance':'none','currency':'USD','minorDigits':2,'periodsPerYear':12,'niiHorizonPeriods':1,
        'balanceSheetTreatment':'run_off','baseCurvePpm':[0,0],'floorPpm':None,'shocks':[],'gapBucketsPeriods':[1,2],
        'instruments':[{'id':'one-minor','side':'asset','kind':'fixed','notionalMinor':'1','maturityPeriods':2,'amortisation':'linear','couponPpm':0,'spreadPpm':None,'replacementSpreadPpm':None,'nmd':None}]}
    observed=irrbb(old);write('legacy-reproduction.json',{'input':old,'output':observed,
        'observedPostedAssetsSum':sum(int(b['assetsMinor']) for b in observed['repricingGap']),
        'observedPostedGapSum':sum(int(b['gapMinor']) for b in observed['repricingGap']),
        'observedFinalCumulative':observed['repricingGap'][-1]['cumulativeGapMinor'],
        'scope':'Preserved accepted historical producer behavior; no source or receipt rewrite'})
    c=config();c['maximumPeriod']=120;c['bucketEnds']=list(range(1,33));c['instruments']=[instrument(f'i{i}',t=120) for i in range(500)]
    started=time.perf_counter();maximum=irrbb_gap_ledger(c);payload=(json.dumps(maximum,indent=2,sort_keys=True)+'\n').encode();elapsed=time.perf_counter()-started
    expected=[5]*5+[4]*27+[367]
    if [int(b['posted']['assetsMinor']) for b in maximum['buckets']]!=expected:raise AssertionError('maximum book')
    write('maximum-book.json',{'input':c,'output':maximum,'independentExactQuotas':[q(Fraction(25,6))]*32+[q(Fraction(1100,3))],
        'independentPostedAssets':list(map(str,expected)),'elapsedSeconds':elapsed,'serializedOutputBytes':len(payload),
        'peakProcessRssBytes':resource.getrusage(resource.RUSAGE_SELF).ru_maxrss*(1 if sys.platform=='darwin' else 1024),
        'scope':'Actual whole-process observation, not OS isolation or throughput SLA'})
    env=dict(os.environ);env['PYTHONPATH']=str(QUANT)
    worker=subprocess.run([sys.executable,'-m','gefi_quant.irrbb_gap_ledger'],input=json.dumps(config()).encode(),capture_output=True,env=env,check=True)
    expected=(json.dumps(irrbb_gap_ledger(config()),indent=2,sort_keys=True)+'\n').encode()
    if worker.stdout!=expected or worker.stderr:raise AssertionError('worker output')
    with (ROOT/'worker-artifact.json').open('xb') as stream:stream.write(worker.stdout)
    write('execution.json',{'sourceCommit':subprocess.check_output(['git','rev-parse','HEAD'],cwd=QUANT,text=True).strip(),
        'python':sys.version,'os':platform.platform(),'recordedAtUtc':datetime.now(timezone.utc).isoformat(),
        'producerVersion':VERSION,'cases':len(cases),'independentChecks':count,'interfaces':len(examples),
        'workerExit':worker.returncode,'workerBytes':len(worker.stdout),'workerSha256':sha256(worker.stdout).hexdigest(),
        'workerCommand':[sys.executable,'-m','gefi_quant.irrbb_gap_ledger'],
        'declarationSha256':sha256((QUANT/'declarations'/f'{VERSION}.json').read_bytes()).hexdigest(),
        'scope':'Numerical conformance and local worker/consumer readiness only; new supplement experiment not_run'})
    print(json.dumps({'status':'passed','cases':len(cases),'checks':count,'workerBytes':len(worker.stdout)}))


def verify():
    refs=json.loads((ROOT/'references.json').read_bytes());count=0
    for case in refs['cases']:
        out=irrbb_gap_ledger(case['input'])
        if out!=case['output']:raise AssertionError('exact observations differ')
        for check in case['checks']:
            if at(out,check['path'])!=check['expected']:raise AssertionError(check['path'])
            count+=1
    print(json.dumps({'status':'verified_read_only','cases':len(refs['cases']),'checks':count}))


if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__);parser.add_argument('--verify',action='store_true');args=parser.parse_args()
    verify() if args.verify else record()
