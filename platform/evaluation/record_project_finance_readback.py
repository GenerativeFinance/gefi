"""Append committed-source GF-M42 synthetic readback evidence.

From platform: PYTHONPATH=evaluation python evaluation/record_project_finance_readback.py
  --output /tmp/project-finance-readback-new.json
"""
import argparse
from copy import deepcopy
import hashlib
import json
import os
from pathlib import Path
import platform
import re
import resource
import subprocess
import sys
import time

import gfm_experiments as gfm
from project_finance_result_readback import readback

ROOT = Path(__file__).resolve().parents[2]
PLATFORM = ROOT/'platform'
QUANT = PLATFORM/'services/quant-engine'
sys.path[:0] = [str(QUANT/'tests'), str(PLATFORM/'evaluation/tests')]
from reference_study import replay
from test_project_finance_result_readback import CASES, PLAN, INPUTS, executions, controls


def sha(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def record(output):
    if output.exists():
        raise ValueError('Refusing to overwrite a retained attempt')
    if subprocess.check_output(['git','status','--porcelain'],cwd=ROOT,text=True).strip():
        raise ValueError('Committed-source evidence requires a clean checkout')
    started=time.monotonic()
    revision=subprocess.check_output(['git','rev-parse','HEAD'],cwd=ROOT,text=True).strip()
    plan=json.loads(PLAN.read_bytes())
    commands=[(PLATFORM,['-m','unittest','discover','-s','evaluation/tests','-p','test_project_finance_result_readback.py','-v'],'evaluation'),
              (PLATFORM,['-m','unittest','discover','-s','evaluation/tests','-p','test_gfm_s03_project.py','-v'],'evaluation'),
              (QUANT,['-m','unittest','-v','test_project_finance','test_m42_project_finance_sensitivity'],'.:tests')]
    tests=[]
    for cwd,args,pythonpath in commands:
        command=[sys.executable,*args]
        p=subprocess.run(command,cwd=cwd,env={**os.environ,'PYTHONPATH':pythonpath},capture_output=True,text=True,timeout=120)
        log=p.stdout+p.stderr; count=re.search(r'Ran (\d+) tests?',log)
        tests.append({'cwd':str(cwd.relative_to(ROOT)),'command':command,'PYTHONPATH':pythonpath,
                      'exitCode':p.returncode,'collected':int(count[1]) if count else 0,'log':log})
    outputs=executions()
    paths=[{'id':c['id'],'input':c['input'],'reference':c['reference'],'observed':outputs[c['id']],
            'readback':readback(c['input'],outputs[c['id']]) if 'periods' in outputs[c['id']] else None} for c in CASES]
    mutation_reports=[{'id':name,'baseCase':key,'readback':readback(next(c['input'] for c in CASES if c['id']==key),out)}
                      for name,key,out in controls(outputs)]
    mismatches=[]
    for c in CASES:
        for check in c.get('checks',[]):
            actual=outputs[c['id']]
            for key in check['path'].split('.'):
                actual=actual[int(key)] if isinstance(actual,list) else actual[key]
            if actual!=check['expected']:mismatches.append({'id':c['id'],'check':check,'actual':actual})
    old=replay('project-finance-2026-12-04')  # Strict complete observation equality, never overwrites.
    experiment=gfm.run_experiment('GF-M42')
    actual={'acceptedPaths':sum(p['readback'] is not None and p['readback']['validationStatus']=='passed' for p in paths),
            'inputRejections':sum('errorCode' in p['observed'] for p in paths),'handMismatches':len(mismatches),
            'acceptedMutations':sum(m['readback']['validationStatus']=='passed' for m in mutation_reports),
            'oldReceiptDifferences':0}
    criteria={k:{**v,'actual':actual[k],'outcome':'passed' if actual[k]==v['threshold'] else 'failed'} for k,v in plan['metrics'].items()}
    changed=[p for p,expected in plan['sourcePins'].items() if sha(ROOT/p)!=expected]
    failed=any(c['outcome']!='passed' for c in criteria.values()) or any(t['exitCode'] or not t['collected'] or 'skipped=' in t['log'] for t in tests) or changed or experiment['status']!='passed'
    files=[PLAN,INPUTS,Path(__file__),PLATFORM/'evaluation/project_finance_result_readback.py',PLATFORM/'evaluation/tests/test_project_finance_result_readback.py']
    report={'kind':'public_synthetic_deterministic_readback_not_shared_application_attempt','sourceRevision':revision,
            'planCommit':subprocess.check_output(['git','log','-1','--format=%H','--',str(PLAN)],cwd=ROOT,text=True).strip(),
            'status':'failed' if failed else 'passed','criteria':criteria,'handMismatches':mismatches,
            'tests':tests,'cases':paths,'mutations':mutation_reports,'originalExperimentReplay':experiment,
            'oldReceipt':{'cases':len(old),'checks':sum(len(c['checks']) for c in old),'completeObservationsIdentical':True},
            'changedPinnedSources':changed,'sourcePins':plan['sourcePins'],
            'artifacts':{str(p.relative_to(ROOT)):sha(p) for p in files},
            'environment':{'python':sys.version,'platform':platform.platform(),'dependencies':'Python standard library; repository-pinned arithmetic helpers'},
            'policyReviewRequired':[{'case':p['id'],'warnings':p['readback']['policyWarnings']} for p in paths if p['readback'] and p['readback']['policyWarnings']],
            'limitations':plan['limitations']+['Original grace-period aggregate compliance is preserved, with a blocked-policy-review readback; no covenant or distribution contract is silently revised.']}
    rss=resource.getrusage(resource.RUSAGE_SELF).ru_maxrss
    report['compute']={'wallSeconds':time.monotonic()-started,'parentMaxRssBytes':int(rss if sys.platform=='darwin' else rss*1024),
                       'subprocessRssBytes':None,'monetaryCost':None,'scope':'Parent observation only, no OS limit enforcement or aggregate child RSS claim'}
    with output.open('x') as f:json.dump(report,f,sort_keys=True,indent=2,allow_nan=False);f.write('\n')
    print(json.dumps({'path':str(output),'sha256':sha(output),'sourceRevision':revision,'status':report['status'],
                      'criteria':criteria,'tests':[{'collected':t['collected'],'exitCode':t['exitCode']} for t in tests],
                      'compute':report['compute'],'policyReviewRequired':report['policyReviewRequired']},indent=2))
    return int(bool(failed))


if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--output',type=Path,required=True)
    raise SystemExit(record(parser.parse_args().output))
