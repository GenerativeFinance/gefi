"""Record observed derivatives against a frozen independent oracle, without regenerating it."""
from datetime import datetime,timezone
import hashlib
import importlib.metadata
import json
import math
import os
from pathlib import Path
import platform
import subprocess
import sys

QUANT=Path(__file__).resolve().parents[1];ROOT=QUANT.parents[2]
sys.path[:0]=[str(QUANT),str(QUANT/'tests')]
from gefi_quant.black76_greeks import black76_greeks
from gefi_quant.vol_arb import greeks as legacy_greeks
from gefi_quant.quote_iv import black_forward_price
from test_m64_black76_greeks import config,REFERENCE


def sha(b):return hashlib.sha256(b).hexdigest()
def write(p,v):p.write_text(json.dumps(v,indent=2 if p.name=='manifest.json' else None,sort_keys=True,allow_nan=False)+'\n')


def main():
    dest=QUANT/'tests/reference_studies/black76-greeks-2026-12-07';dest.mkdir(exist_ok=True)
    source=subprocess.check_output(['git','rev-parse','HEAD'],cwd=ROOT,text=True).strip()
    if subprocess.check_output(['git','diff','HEAD','--',str(QUANT/'gefi_quant'),str(QUANT/'tests'),str(ROOT/'platform/evaluation/tests/test_black76_greeks_declaration.py')],cwd=ROOT):
        raise RuntimeError('Commit tested source first')
    env=os.environ.copy();env['PYTHONPATH']=':'.join(map(str,[QUANT,QUANT/'tests',ROOT/'platform/evaluation',ROOT/'platform/evaluation/tests']))
    cmd=[sys.executable,'-m','unittest','test_m64_black76_greeks','test_black76_greeks_declaration','-v']
    test=subprocess.run(cmd,cwd=ROOT,env=env,stdout=subprocess.PIPE,stderr=subprocess.STDOUT,text=True)
    (dest/'tests.log').write_text(test.stdout)
    if test.returncode:raise RuntimeError(test.stdout)
    oracle=json.loads(REFERENCE.read_bytes());rows=[]
    for case in oracle['cases']:
        c=config(**case['input']);out=black76_greeks(c);comparisons=[]
        for field,text in case['expected80Digits'].items():
            actual=out['pricePerUnit'] if field=='pricePerUnit' else out['greeksPerUnit'][field]
            expected=float(text);rel=oracle['tolerances']['priceRelative' if field=='pricePerUnit' else 'greekRelative']
            comparisons.append({'field':field,'expected80Digits':text,'observed':actual,'observedMinusExpectedBinary64':actual-expected,
                'relativeDifference':abs((actual-expected)/expected) if expected else None,'relativeTolerance':rel,'absoluteTolerance':1e-300,
                'passed':math.isclose(actual,expected,rel_tol=rel,abs_tol=1e-300)})
        rows.append({'id':case['id'],'input':c,'output':out,'comparisons':comparisons})
    if not all(c['passed'] for row in rows for c in row['comparisons']):raise AssertionError('oracle mismatch')
    write(dest/'observed.json',{'scope':'Independent numerical derivatives only; no statistical or empirical GF-M64 experiment.','cases':rows})
    tail=next(r for r in rows if r['id']=='put_tail_legacy_rounds_zero')
    small=next(r for r in rows if r['id']=='small_volatility')
    write(dest/'legacy-reproduction.json',{
        'putTail':{'input':tail['input'],'legacyDelta':legacy_greeks(600,100,.95,1,.2,'put')['deltaForward'],
            'newDelta':tail['output']['greeksPerUnit']['deltaForward'],'expected80Digits':next(c['expected80Digits'] for c in tail['comparisons'] if c['field']=='deltaForward')},
        'atmSmallVolatility':{'input':small['input'],'legacyPrice':black_forward_price(100,100,.95,1,.000001,'call'),
            'newPrice':small['output']['pricePerUnit'],'expected80Digits':next(c['expected80Digits'] for c in small['comparisons'] if c['field']=='pricePerUnit')}})
    manifest={'scope':'Numerical conformance; full GF-M64 empirical experiment not_run.',
        'sourceCommit':source,'recordedAtUTC':datetime.now(timezone.utc).isoformat(),'python':sys.version,'platform':platform.platform(),
        'pythonBinarySha256':sha(Path(sys.executable).resolve().read_bytes()),'packages':{d.metadata['Name']:d.version for d in importlib.metadata.distributions()},
        'commands':[cmd,[sys.executable,str(Path(__file__).relative_to(ROOT))]],'testsExit':test.returncode,
        'oracleSha256':sha(REFERENCE.read_bytes()),'comparisons':sum(len(r['comparisons']) for r in rows),
        'maxRelativeGreekDifference':max(c['relativeDifference'] or 0 for r in rows for c in r['comparisons'] if c['field']!='pricePerUnit'),
        'maxRelativePriceDifference':max(c['relativeDifference'] or 0 for r in rows for c in r['comparisons'] if c['field']=='pricePerUnit'),
        'sourcePins':json.loads((QUANT/'declarations/black76-forward-greeks-1.0.0.json').read_bytes())['producer'],
        'files':{p.relative_to(ROOT).as_posix():sha(p.read_bytes()) for p in sorted(dest.iterdir()) if p.is_file() and p.name!='manifest.json'}}
    write(dest/'manifest.json',manifest)
    print(json.dumps({k:manifest[k] for k in ['sourceCommit','testsExit','comparisons','maxRelativeGreekDifference','maxRelativePriceDifference']},indent=2))


if __name__=='__main__':main()
