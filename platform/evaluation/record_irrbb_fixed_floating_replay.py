"""Append source-bound IRRBB fixed/floating arithmetic replay evidence.

From platform: PYTHONPATH=evaluation python evaluation/record_irrbb_fixed_floating_replay.py
  --output /tmp/irrbb-fixed-floating-new.json
"""
import argparse
from decimal import Decimal as D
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

from irrbb_fixed_floating_replay import replay_fixture,oracle,compare_result

ROOT=Path(__file__).resolve().parents[2]
PLATFORM=ROOT/'platform';QUANT=PLATFORM/'services/quant-engine'
sys.path.insert(0,str(PLATFORM/'evaluation/tests'))
from test_irrbb_fixed_floating_replay import corruptions
FIXTURE=PLATFORM/'evaluation/fixtures/irrbb-fixed-floating-replay-v1.json'
PLAN=PLATFORM/'evaluation/protocols/gfm82-irrbb-fixed-floating-replay-v1.json'


def sha(path):return hashlib.sha256(path.read_bytes()).hexdigest()


def record(output):
    if output.exists():raise ValueError('Refusing to overwrite a retained attempt')
    if subprocess.check_output(['git','status','--porcelain'],cwd=ROOT,text=True).strip():
        raise ValueError('Source-bound evidence requires clean committed source')
    start=time.monotonic();source=subprocess.check_output(['git','rev-parse','HEAD'],cwd=ROOT,text=True).strip()
    tests=[]
    for cwd,args,pythonpath in [(PLATFORM,['-m','unittest','discover','-s','evaluation/tests','-p','test_irrbb_fixed_floating_replay.py','-v'],'evaluation'),
                                (QUANT,['-m','unittest','-v','test_irrbb','test_irrbb_nmd_stress'],'.:tests'),
                                (PLATFORM,['-m','unittest','discover','-s','evaluation/tests','-p','test_irrbb_declaration.py','-v'],'evaluation:services/quant-engine')]:
        cmd=[sys.executable,*args]
        r=subprocess.run(cmd,cwd=cwd,env={**os.environ,'PYTHONPATH':pythonpath},capture_output=True,text=True,timeout=120)
        log=r.stdout+r.stderr;count=re.search(r'Ran (\d+) tests?',log)
        tests.append({'cwd':str(cwd.relative_to(ROOT)),'command':cmd,'PYTHONPATH':pythonpath,'exitCode':r.returncode,
                      'collected':int(count[1]) if count else 0,'skipped':int('skipped=' in log),'log':log})
    fixture=json.loads(FIXTURE.read_bytes());plan=json.loads(PLAN.read_bytes());replay=replay_fixture(fixture)
    all_checks=[c for r in replay['executions'] for c in r['validation']['checks']]
    residual=max(D(c['absoluteResidualMinor']) for c in all_checks if c['kind']=='valuation_or_earnings')
    posted_bad=sum(not c['matches'] for c in all_checks if c['kind']=='posted')
    lookup={(r['caseId'],r['configurationRole']):r for r in replay['executions']}
    hand=[]
    for case in fixture['cases']:
        parent={r['shockId']:r for r in lookup[(case['id'],'parent')]['observed']['results']}
        child={r['shockId']:r for r in lookup[(case['id'],'reset-basis')]['observed']['results']}
        actual={'baseNiiMinor':parent['base']['niiMinor'],'curveUp100NiiMinor':parent['curve-up100']['niiMinor'],
                'basisOnlyNiiMinor':child['base']['niiMinor'],'combinedNiiMinor':child['curve-up100']['niiMinor'],
                'curveNiiDeltaMinor':parent['curve-up100']['deltaNiiMinor'],
                'basisNiiDeltaMinor':next(r for r in replay['pairedResetBasis'] if r['caseId']==case['id'])['rows'][0]['resetBasisDeltaNiiMinor']}
        hand.extend({'caseId':case['id'],'field':key,'expected':expected,'observed':actual[key],'matches':expected==actual[key]} for key,expected in case['expected'].items())
    chosen=replay['executions'][0];reference=oracle(chosen['input'])
    negative=[{'id':name,'validation':compare_result(chosen['input'],out,reference)} for name,out in corruptions(chosen['observed'])]
    changed=[p for p,h in plan['sourcePins'].items() if sha(ROOT/p)!=h]
    measured={'valuationAndEarningsResidualMax':str(residual),'postedMismatchCount':posted_bad,'handAnchorMismatchCount':sum(not c['matches'] for c in hand),
              'acceptedCorruptions':sum(c['validation']['status']=='passed' for c in negative),'changedPinnedFiles':len(changed)}
    criteria={}
    for key,definition in plan['metrics'].items():
        actual,threshold=D(str(measured[key])),D(str(definition['threshold']))
        passed=actual<=threshold if definition['operator']=='lte' else actual==threshold
        criteria[key]={**definition,'actual':measured[key],'outcome':'passed' if passed else 'failed'}
    import gfm_experiments
    primary=gfm_experiments.run_experiment('GF-M82')
    nmd_path=QUANT/'tests/reference_studies/irrbb-nmd-stress-2026-12-05-differences.json'
    nmd=json.loads(nmd_path.read_bytes())
    fail=any(c['outcome']!='passed' for c in criteria.values()) or any(not c['matches'] for c in all_checks) or any(t['exitCode'] or not t['collected'] or t['skipped'] for t in tests) or primary['status']!='passed'
    files=[FIXTURE,PLAN,Path(__file__),PLATFORM/'evaluation/irrbb_fixed_floating_replay.py',PLATFORM/'evaluation/tests/test_irrbb_fixed_floating_replay.py']
    report={'scope':'synthetic_independent_fixed_floating_conformance_not_new_gfm_admission','sourceRevision':source,
            'planCommit':subprocess.check_output(['git','log','-1','--format=%H','--',str(PLAN)],cwd=ROOT,text=True).strip(),
            'status':'failed' if fail else 'passed','criteria':criteria,'handChecks':hand,'replay':replay,'negativeControls':negative,'tests':tests,
            'retainedEvidence':{'primaryGFM82':primary,'nmdSupplement':{k:nmd[k] for k in ('profile','status','caseCount','numericComparisons','structuralComparisons','maximumAbsoluteDifference')},
                                'nmdSupplementOwnExperiment':'not_run','gapLedger750':{'head':'0424b905189479d31e8118e1ab27a3a034557879','executionInThisSlice':'not_run'}},
            'sourcePins':plan['sourcePins'],'changedPinnedFiles':changed,'artifacts':{str(p.relative_to(ROOT)):sha(p) for p in files},
            'environment':{'python':sys.version,'platform':platform.platform(),'reference':'Python standard-library80-digit Decimal; original rational producer unchanged'},
            'limitations':plan['limitations']}
    rss=resource.getrusage(resource.RUSAGE_SELF).ru_maxrss
    report['compute']={'wallSeconds':time.monotonic()-start,'parentMaxRssBytes':int(rss if sys.platform=='darwin' else rss*1024),
                       'childRssBytes':None,'monetaryCost':None,'scope':'Parent observations only, not OS resource bounds or aggregate child RSS'}
    with output.open('x') as f:json.dump(report,f,sort_keys=True,indent=2,allow_nan=False);f.write('\n')
    print(json.dumps({'path':str(output),'sha256':sha(output),'sourceRevision':source,'status':report['status'],'criteria':criteria,
                      'tests':[{'collected':t['collected'],'exitCode':t['exitCode']} for t in tests],
                      'retainedPrimary':primary['status'],'retainedNmd':report['retainedEvidence']['nmdSupplement'],'compute':report['compute']},indent=2))
    return int(bool(fail))


if __name__=='__main__':
    p=argparse.ArgumentParser(description=__doc__);p.add_argument('--output',type=Path,required=True)
    raise SystemExit(record(p.parse_args().output))
