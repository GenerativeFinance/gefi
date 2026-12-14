"""Retain actual legacy FX interface scenarios and its unchanged numerical admission."""
import copy
from datetime import datetime,timezone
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
from gefi_quant.fx_triangular import VERSION,fx_triangular
from gefi_quant.cash import NumericalError
from s06_model_references import run_s06_model_reference


def sha(b):return hashlib.sha256(b).hexdigest()
def write(p,x):p.write_text(json.dumps(x,sort_keys=True,indent=2 if p.name=='manifest.json' else None,allow_nan=False)+'\n')


def main():
    dest=QUANT/'tests/reference_studies/fx-declaration-2026-12-07';dest.mkdir(exist_ok=True)
    source=subprocess.check_output(['git','rev-parse','HEAD'],cwd=ROOT,text=True).strip()
    if subprocess.check_output(['git','diff','HEAD','--',str(QUANT),str(ROOT/'platform/evaluation/tests/test_fx_triangular_declaration.py')],cwd=ROOT):
        raise ValueError('commit source/tests/declaration first')
    env=os.environ.copy();env['PYTHONPATH']=':'.join(map(str,[QUANT,QUANT/'tests',ROOT/'platform/evaluation',ROOT/'platform/evaluation/tests']))
    command=[sys.executable,'-m','unittest','test_fx_triangular_declaration','test_m62_fx_triangular','test_m62_fx_depth_ladder','-v']
    test=subprocess.run(command,cwd=ROOT,env=env,stdout=subprocess.PIPE,stderr=subprocess.STDOUT,text=True)
    (dest/'tests.log').write_text(test.stdout)
    if test.returncode:raise RuntimeError(test.stdout)
    example=json.loads((QUANT/'declarations'/f'{VERSION}-example.json').read_bytes());cases=[]
    for kind in ['fresh','stale_at_base_latency','ask_before_output_fee','zero_ask_size','zero_first_fill','negative_threshold','proof_required','invalid_fee','future_quote']:
        c=copy.deepcopy(example['input'])
        if kind=='stale_at_base_latency':c['latencyMs']=450
        elif kind=='ask_before_output_fee':
            c['startAmount']='2000';c['quotes'][0].update(askSize='500',feeBps='50');c['quotes'][2]['bidSize']='10000'
        elif kind=='zero_ask_size':c['quotes'][0]['askSize']='0'
        elif kind=='zero_first_fill':c['partialFillScenarios']=[{'id':'zero-first','legFillFractions':['0','1','1']}]
        elif kind=='negative_threshold':
            c['minNetBps']='-10';c['quotes'][2].update(bid='0.75',ask='0.75')
            for q in c['quotes']:q['feeBps']='1'
        elif kind=='proof_required':c['requestedAssurance']='proof_required'
        elif kind=='invalid_fee':c['quotes'][0]['feeBps']='10000'
        elif kind=='future_quote':c['quotes'][0]['timestampMs']=2000
        try:observed={'output':fx_triangular(c)}
        except NumericalError as error:observed={'observedException':{'code':error.code,'message':str(error)}}
        cases.append({'id':kind,'input':c,**observed})
    write(dest/'observed-scenarios.json',{'scope':'Observed synthetic interface examples, not independent oracles or authorized execution.', 'cases':cases})
    owner=run_s06_model_reference('fx-triangular');write(dest/'owner-reference.json',owner)
    declaration=json.loads((QUANT/'declarations'/f'{VERSION}.json').read_bytes())
    manifest={'scope':'Existing producer contract/numerical conformance only; GF-M62 empirical experiment not_run.',
        'sourceCommit':source,'recordedAtUTC':datetime.now(timezone.utc).isoformat(),'python':sys.version,'platform':platform.platform(),
        'pythonBinarySha256':sha(Path(sys.executable).resolve().read_bytes()),
        'packages':{d.metadata['Name']:d.version for d in importlib.metadata.distributions()},
        'commands':[command,[sys.executable,str(Path(__file__).relative_to(ROOT))]],'testsExit':test.returncode,
        'ownerReference':{'status':owner['status'],'observations':len(owner['observations']),'independentChecks':sum(len(r['checks']) for r in owner['observations']),
            'experimentStatus':owner['experiment_status']},'producerPins':declaration['producer'],'independentEvidencePins':declaration['evidence'],
        'declarationSha256':sha((QUANT/'declarations'/f'{VERSION}.json').read_bytes()),
        'files':{p.relative_to(ROOT).as_posix():sha(p.read_bytes()) for p in sorted(dest.iterdir()) if p.is_file() and p.name!='manifest.json'}}
    write(dest/'manifest.json',manifest)
    print(json.dumps({k:manifest[k] for k in ['sourceCommit','testsExit','ownerReference','declarationSha256']},indent=2))


if __name__=='__main__':main()
