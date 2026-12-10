"""Source-bound numerical observations with independent rational financing expectations."""
import copy
from datetime import datetime,timezone
from fractions import Fraction as F
import hashlib
import importlib.metadata
import json
import os
from pathlib import Path
import platform
import subprocess
import sys

QUANT=Path(__file__).resolve().parents[1]
ROOT=QUANT.parents[2]
sys.path[:0]=[str(QUANT),str(QUANT/'tests')]
from gefi_quant.pairs_financing import _finance_schedule,pairs_financing
from test_pairs_financing import config,hand_inputs


def digest(data):return hashlib.sha256(data).hexdigest()
def write(p,value):p.write_text(json.dumps(value,sort_keys=True,indent=2 if p.name=='manifest.json' else None,allow_nan=False)+'\n')


def main():
    dest=QUANT/'tests/reference_studies/pairs-financing-2026-12-07';dest.mkdir(exist_ok=True)
    source=subprocess.check_output(['git','rev-parse','HEAD'],cwd=ROOT,text=True).strip()
    if subprocess.check_output(['git','diff','HEAD','--',str(QUANT/'gefi_quant'),str(QUANT/'tests'),str(ROOT/'platform/evaluation/tests/test_pairs_financing_declaration.py')],cwd=ROOT):
        raise RuntimeError('Commit tested source first')
    env=os.environ.copy();env['PYTHONPATH']=':'.join(map(str,[QUANT,QUANT/'tests',ROOT/'platform/evaluation',ROOT/'platform/evaluation/tests']))
    cmd=[sys.executable,'-m','unittest','test_pairs_financing','test_pairs_financing_declaration','-v']
    test=subprocess.run(cmd,cwd=ROOT,env=env,stdout=subprocess.PIPE,stderr=subprocess.STDOUT,text=True)
    (dest/'tests.log').write_text(test.stdout)
    if test.returncode:raise RuntimeError(test.stdout)
    normal={'entryGrossNotional':F(18),'exitGrossNotional':F(23),'grossPnl':F(1),
        'entryCost':F(9,50),'exitCost':F(23,100),'entrySlippage':F(9,250),'exitSlippage':F(23,500),
        'borrowCost':F(3,10),'fundingCost':F(33,50),'netPnl':F(-113,250)}
    cases=[]
    for kind in ['normal','recall','negative_beta_long','negative_beta_short','refused_borrow','refused_exposure']:
        args=hand_inputs();expected=copy.deepcopy(normal)
        if kind=='recall':
            args['terms']['x']['borrowAvailable'][3]=False
            expected.update(grossPnl=F(-3),borrowCost=F(9,50),fundingCost=F(11,25),netPnl=F(-514,125))
        elif kind.startswith('negative_beta'):
            args['schedule'][0]['hedgeRatio']=-2.
            if kind.endswith('short'):
                args['schedule'][0]['direction']='short_spread'
                expected.update(grossPnl=F(-5),borrowCost=F(63,100),fundingCost=F(0),netPnl=F(-3061,500))
            else:expected.update(grossPnl=F(5),borrowCost=F(0),fundingCost=F(63,50),netPnl=F(406,125))
        elif kind=='refused_borrow':args['terms']['x']['borrowAvailable'][1]=False;expected={}
        elif kind=='refused_exposure':args['max_gross']=17.99;expected={}
        trades,rows=_finance_schedule(**args)
        comparisons=[]
        for field,value in expected.items():
            actual=trades[0][field];delta=actual-float(value)
            comparisons.append({'field':field,'expectedRational':str(value),'observed':actual,'observedMinusExpected':delta,
                'absoluteTolerance':1e-13,'passed':abs(delta)<=1e-13})
        if not expected:
            actual=sum(abs(r['netPnl'])+r['turnover'] for r in rows)
            comparisons=[{'field':'total_absolute_net_and_turnover','expectedRational':'0','observed':actual,
                'observedMinusExpected':actual,'absoluteTolerance':0,'passed':actual==0}]
        cases.append({'id':kind,'input':args,'observed':{'trades':trades,'rows':rows},'comparisons':comparisons})
    if not all(c['passed'] for x in cases for c in x['comparisons']):raise AssertionError('independent ledger mismatch')
    write(dest/'rational-ledger.json',{'scope':'Synthetic rational accounting, not financial utility.','cases':cases})
    # Public entry point, including availability recovery; no new policy or empirical attempt.
    c=config();d=copy.deepcopy(c);t=pairs_financing(c)['trades'][0]
    short=next(k for k,q in t['quantities'].items() if q<0)
    d['terms'][short]['borrowAvailable'][t['entryBar']]=False
    e=copy.deepcopy(c);e['terms'][short]['borrowAvailable'][t['entryBar']+1]=False
    write(dest/'observed-scenarios.json',{'scope':'Observed public synthetic interface scenarios, not an oracle.',
        'cases':[{'id':k,'input':v,'output':pairs_financing(v)} for k,v in [('available',c),('unavailable_at_entry',d),('recalled',e)]]})
    manifest={'scope':'Numerical conformance only; GF-M58 empirical experiment not_run.',
        'sourceCommit':source,'recordedAtUTC':datetime.now(timezone.utc).isoformat(),'python':sys.version,'platform':platform.platform(),
        'pythonBinarySha256':digest(Path(sys.executable).resolve().read_bytes()),
        'packages':{d.metadata['Name']:d.version for d in importlib.metadata.distributions()},
        'commands':[cmd,[sys.executable,str(Path(__file__).relative_to(ROOT))]],'testsExit':test.returncode,
        'rationalComparisons':sum(len(x['comparisons']) for x in cases),
        'maxAbsoluteRationalDifference':max(abs(c['observedMinusExpected']) for x in cases for c in x['comparisons']),
        'sourcePins':json.loads((QUANT/'declarations/pairs-financing-ledger-1.0.0.json').read_bytes())['producer'],
        'files':{p.relative_to(ROOT).as_posix():digest(p.read_bytes()) for p in sorted(dest.iterdir()) if p.is_file() and p.name!='manifest.json'}}
    write(dest/'manifest.json',manifest)
    print(json.dumps({k:manifest[k] for k in ['sourceCommit','testsExit','rationalComparisons','maxAbsoluteRationalDifference']},indent=2))


if __name__=='__main__':main()
