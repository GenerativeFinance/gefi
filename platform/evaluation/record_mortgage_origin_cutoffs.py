"""Append synthetic origin-audit and actual shared-contract evidence.

From platform: PYTHONPATH=evaluation python evaluation/record_mortgage_origin_cutoffs.py
  --tsx-loader /installed/tsx/dist/loader.mjs --output /tmp/mortgage-origins-new.json
"""
import argparse
import hashlib
import json
import os
from pathlib import Path
import platform
import re
import resource
import subprocess
import sys
import tempfile
import time

from mortgage_origin_cutoffs import audit_origins,fixture_input

ROOT=Path(__file__).resolve().parents[2]
PLATFORM=ROOT/'platform'
FIXTURE=PLATFORM/'evaluation/fixtures/mortgage-origin-cutoffs-v1.json'
PLAN=PLATFORM/'evaluation/protocols/mortgage-origin-cutoffs-v2.json'
V1_PLAN=PLATFORM/'evaluation/results/mortgage-origin-cutoffs/v1-protocol.json'
SHARED=PLATFORM/'evaluation/fixtures/mortgage-origin-admission-v1.json'


def sha(path):return hashlib.sha256(path.read_bytes()).hexdigest()


def record(output,loader):
    if output.exists():raise ValueError('Refusing to overwrite a retained attempt')
    if subprocess.check_output(['git','status','--porcelain'],cwd=ROOT,text=True).strip():
        raise ValueError('Committed-source evidence requires a clean checkout')
    started=time.monotonic()
    source=subprocess.check_output(['git','rev-parse','HEAD'],cwd=ROOT,text=True).strip()
    commands=[([sys.executable,'-m','unittest','discover','-s','evaluation/tests','-p','test_mortgage_origin_cutoffs.py','-v'],'python'),
              ([sys.executable,'-m','unittest','discover','-s','evaluation/tests','-p','test_credit_mortgage_retained_acceptance.py','-v'],'python'),
              (['node','--import',loader,'--test','--test-reporter=tap','evaluation/tests/mortgage-origin-admission.test.mts'],'node'),
              (['node','--import',loader,'--test','--test-reporter=tap','ci/tests/gfm-research-admission.test.mts'],'node')]
    tests=[]
    with tempfile.TemporaryDirectory(prefix='gefi-mortgage-origin-') as folder:
        observations=Path(folder)/'shared-observations.json'
        for command,kind in commands:
            env={**os.environ,'PYTHONPATH':'evaluation:services/quant-engine'}
            if 'evaluation/tests/mortgage-origin-admission.test.mts' in command:
                env['GEFI_MORTGAGE_CONTRACT_EVIDENCE']=str(observations)
            else:env.pop('GEFI_MORTGAGE_CONTRACT_EVIDENCE',None)
            r=subprocess.run(command,cwd=PLATFORM,env=env,capture_output=True,text=True,timeout=120)
            log=r.stdout+r.stderr
            count=re.search(r'Ran (\d+) tests?' if kind=='python' else r'# tests (\d+)',log)
            skips=re.search(r'# skipped (\d+)',log)
            tests.append({'command':command,'kind':kind,'exitCode':r.returncode,'collected':int(count[1]) if count else 0,
                          'skipped':int(skips[1]) if skips else (1 if 'skipped=' in log else 0),'log':log})
        contracts=json.loads(observations.read_bytes()) if observations.exists() else None
    raw=json.loads(FIXTURE.read_bytes());plan=json.loads(PLAN.read_bytes());result=audit_origins(fixture_input(raw))
    by_id={r['originId']:r for r in result['origins']}
    matched=sum({k:by_id[o['id']][k] for k in o['expected']}==o['expected'] for o in raw['origins'])
    false_known=sum(r['label'] is not None or r['observedTerminalEvent'] is not None for r in result['origins'] if r['state']!='included')
    changed=[p for p,h in plan['sourcePins'].items() if sha(ROOT/p)!=h]
    actual={'matchedOrigins':matched,'included':result['counts']['included'],'falseKnownOutcomes':false_known,'changedPinnedFiles':len(changed)}
    criteria={k:{**v,'actual':actual[k],'outcome':'passed' if actual[k]==v['threshold'] else 'failed'} for k,v in plan['metrics'].items()}
    archive=PLATFORM/'evaluation/results/gfm08-mortgage-competing-risk/final-attempt-1.json'
    archived=json.loads(archive.read_bytes())
    files=[FIXTURE,PLAN,V1_PLAN,SHARED,Path(__file__),PLATFORM/'evaluation/mortgage_origin_cutoffs.py',
           PLATFORM/'evaluation/tests/test_mortgage_origin_cutoffs.py',PLATFORM/'evaluation/tests/mortgage-origin-admission.test.mts']
    failed=any(c['outcome']!='passed' for c in criteria.values()) or any(t['exitCode'] or not t['collected'] or t['skipped'] for t in tests) or contracts is None
    if sha(V1_PLAN)!=plan['supersedes']['sha256']:raise ValueError('Archived v1 protocol bytes changed')
    report={'experimentId':plan['experimentId'],'protocolSha256':sha(PLAN),'supersedes':plan['supersedes'],'scope':'synthetic_mortgage_cutoff_and_shared_contract_conformance_not_forecast_study','sourceRevision':source,
            'planCommit':subprocess.check_output(['git','log','-1','--format=%H','--',str(PLAN)],cwd=ROOT,text=True).strip(),
            'sharedFixtureCommit':subprocess.check_output(['git','log','-1','--format=%H','--',str(SHARED)],cwd=ROOT,text=True).strip(),
            'status':'failed' if failed else 'passed','criteria':criteria,'input':raw,'audit':result,
            'sharedContractObservations':contracts,'tests':tests,'sourcePins':plan['sourcePins'],'changedPinnedFiles':changed,
            'artifacts':{str(p.relative_to(ROOT)):sha(p) for p in files},
            'retainedMortgage':{'sha256':sha(archive),'decision':archived['decision'],'newFitOrProjection':'not_run'},
            'environment':{'python':sys.version,'node':subprocess.check_output(['node','--version'],text=True).strip(),
                           'platform':platform.platform(),'tsxLoader':loader},'limitations':plan['limitations']}
    rss=resource.getrusage(resource.RUSAGE_SELF).ru_maxrss
    report['compute']={'wallSeconds':time.monotonic()-started,'parentMaxRssBytes':int(rss if sys.platform=='darwin' else rss*1024),
                       'childRssBytes':None,'monetaryCost':None,'scope':'Parent observations, no OS enforcement or aggregate subprocess RSS'}
    with output.open('x') as f:json.dump(report,f,sort_keys=True,indent=2,allow_nan=False);f.write('\n')
    print(json.dumps({'path':str(output),'sha256':sha(output),'sourceRevision':source,'status':report['status'],'criteria':criteria,
                      'tests':[{'kind':t['kind'],'collected':t['collected'],'exitCode':t['exitCode'],'skipped':t['skipped']} for t in tests],
                      'retainedMortgageStatus':archived['decision']['status'],'compute':report['compute']},indent=2))
    return int(bool(failed))


if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--output',type=Path,required=True)
    parser.add_argument('--tsx-loader',required=True)
    args=parser.parse_args()
    raise SystemExit(record(args.output,args.tsx_loader))
