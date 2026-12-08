"""Independent rational money and Decimal60 log references; no statistical experiment."""
import copy
from datetime import date,datetime,timezone
from decimal import Decimal,localcontext
from fractions import Fraction as F
import hashlib
import importlib.metadata
import json
import os
from pathlib import Path
import platform
import subprocess
import sys

QUANT=Path(__file__).resolve().parents[1];ROOT=QUANT.parents[2]
sys.path[:0]=[str(QUANT),str(QUANT/'tests'),str(ROOT/'platform/evaluation')]
from gefi_quant.futures_calendar_marks import VERSION,COSTS,futures_calendar_marks
from test_m63_futures_calendar_marks import config
from s06_model_references import run_s06_model_reference


def sha(x):return hashlib.sha256(x).hexdigest()
def exact(x):return F(int(x['numerator']),int(x['denominator']))
def write(p,x):p.write_text(json.dumps(x,sort_keys=True,indent=2 if p.name=='manifest.json' else None,allow_nan=False)+'\n')


def main():
    dest=QUANT/'tests/reference_studies/futures-calendar-marks-2026-12-07';dest.mkdir(exist_ok=True)
    source=subprocess.check_output(['git','rev-parse','HEAD'],cwd=ROOT,text=True).strip()
    if subprocess.check_output(['git','diff','HEAD','--',str(QUANT),str(ROOT/'platform/evaluation/tests/test_futures_calendar_marks_declaration.py')],cwd=ROOT):
        raise ValueError('commit source/declaration/tests first')
    env=os.environ.copy();env['PYTHONPATH']=':'.join(map(str,[QUANT,QUANT/'tests',ROOT/'platform/evaluation',ROOT/'platform/evaluation/tests']))
    command=[sys.executable,'-m','unittest','test_m63_futures_calendar_marks','test_futures_calendar_marks_declaration',
        'test_m63_calendar_spread','test_m63_calendar_roll_attribution','-v']
    test=subprocess.run(command,cwd=ROOT,env=env,stdout=subprocess.PIPE,stderr=subprocess.STDOUT,text=True)
    (dest/'tests.log').write_text(test.stdout)
    if test.returncode:raise RuntimeError(test.stdout)
    references=[]
    # These hand amounts are declared independently of the producer, in major currency units.
    for kind,gross,cost,net,rounded,residual in [('positive',F(800),F(88),F(712),71200,F(0)),
        ('negative',F(-6630),F(88),F(-6718),-671800,F(0)),
        ('zero_near',F(1000),F(88),F(912),91200,F(0)),
        ('half_even',F(1,100),F(0),F(1,100),2,F(1))]:
        c=config()
        if kind=='negative':c['near'].update(entryPrice='-37.63',exitPrice='-30');c['far'].update(entryPrice='20',exitPrice='21')
        elif kind=='zero_near':c['near'].update(entryPrice='0',exitPrice='0');c['far'].update(entryPrice='2',exitPrice='3')
        elif kind=='half_even':
            c['near'].update(multiplier='1',entryPrice='0',exitPrice='0.005');c['far'].update(multiplier='1',entryPrice='1',exitPrice='1.015')
            c['costs']={k:'0' for k in COSTS}
        out=futures_calendar_marks(c);s=out['summary'];comparisons=[]
        for field,value in [('exactGrossMajor',gross),('exactCostsMajor',cost),('exactNetMajor',net),
            ('roundingResidualMinor',residual),('unitResidual',F(0)),('grossIdentityResidualMajor',F(0))]:
            observed=exact(s[field]);comparisons.append({'field':field,'expectedRational':str(value),'observedRational':str(observed),'passed':observed==value,'tolerance':'0'})
        comparisons.append({'field':'roundedNetMinor','expected':str(rounded),'observed':s['roundedNetMinor'],'passed':str(rounded)==s['roundedNetMinor'],'tolerance':'0 minor units'})
        gap=(date.fromisoformat(c['far']['expiryDate'])-date.fromisoformat(c['near']['expiryDate'])).days
        for phase,field in [('entry','entryPrice'),('exit','exitPrice')]:
            n,f=Decimal(c['near'][field]),Decimal(c['far'][field]);curve=out[phase+'Curve']
            if n>0 and f>0:
                with localcontext() as ctx:
                    ctx.prec=60;oracle=(f/n).ln()*Decimal(365)/Decimal(gap)
                delta=curve['logCarry']['value']-float(oracle)
                comparisons.append({'field':phase+'Curve.logCarry','expectedDecimal60':str(oracle),'observed':curve['logCarry']['value'],
                    'observedMinusExpected':delta,'absoluteTolerance':1e-12,'passed':abs(delta)<=1e-12})
            else:
                comparisons.append({'field':phase+'Curve.logCarry','expected':{'status':'unavailable','value':None,'reason':'NONPOSITIVE_FUTURES_PRICE'},
                    'observed':curve['logCarry'],'passed':curve['logCarry']=={'status':'unavailable','value':None,'reason':'NONPOSITIVE_FUTURES_PRICE'}})
        references.append({'id':kind,'input':c,'output':out,'comparisons':comparisons})
    if not all(c['passed'] for r in references for c in r['comparisons']):raise AssertionError('independent monetary/log comparison failed')
    write(dest/'independent-observations.json',{'scope':'Authored synthetic algebraic references, not historical outcomes or a GF-M63 experiment.','cases':references})
    owner=run_s06_model_reference('calendar-spread');write(dest/'legacy-owner-replay.json',owner)
    declaration=json.loads((QUANT/'declarations'/f'{VERSION}.json').read_bytes())
    manifest={'scope':'Numerical signed-mark/PnL conformance only; full GF-M63 empirical experiment not_run.',
        'sourceCommit':source,'recordedAtUTC':datetime.now(timezone.utc).isoformat(),'python':sys.version,'platform':platform.platform(),
        'pythonBinarySha256':sha(Path(sys.executable).resolve().read_bytes()),'packages':{d.metadata['Name']:d.version for d in importlib.metadata.distributions()},
        'commands':[command,[sys.executable,str(Path(__file__).relative_to(ROOT))]],'testsExit':test.returncode,
        'comparisons':sum(len(r['comparisons']) for r in references),'moneyTolerance':'exact0 rational/0 minor units',
        'logOracle':'CPython decimal.Decimal.ln at60 decimal digits, independent of binary64 math.log producer, absolute tolerance1e-12.',
        'legacyOwnerReference':{'status':owner['status'],'observations':len(owner['observations']),'independentChecks':sum(len(r['checks']) for r in owner['observations']),
            'experimentStatus':owner['experiment_status']},'sourcePins':declaration['producer'],
        'files':{p.relative_to(ROOT).as_posix():sha(p.read_bytes()) for p in sorted(dest.iterdir()) if p.is_file() and p.name!='manifest.json'}}
    write(dest/'manifest.json',manifest)
    print(json.dumps({k:manifest[k] for k in ['sourceCommit','testsExit','comparisons','legacyOwnerReference']},indent=2))


if __name__=='__main__':main()
