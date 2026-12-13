"""Append committed-source synthetic Credit Oracle explanation evidence.

From quant-engine: PYTHONPATH=.:tests python tests/record_credit_decision_review.py
  --output /tmp/credit-review-new.json
Never fits coefficients or scores the archived study population.
"""
from copy import deepcopy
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
import time

from gefi_quant.credit_oracle import score_borrower
from gefi_quant.credit_decision_review import build_credit_review
from test_credit_decision_review import ROOT, PLAN, INPUTS, CASES, controls

QUANT=ROOT/'platform/services/quant-engine'
PLATFORM=ROOT/'platform'


def sha(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def record(output):
    if output.exists():
        raise ValueError('Refusing to overwrite a retained record')
    if subprocess.check_output(['git','status','--porcelain'],cwd=ROOT,text=True).strip():
        raise ValueError('Qualifying evidence requires a clean committed checkout')
    start=time.monotonic()
    source=subprocess.check_output(['git','rev-parse','HEAD'],cwd=ROOT,text=True).strip()
    plan=json.loads(PLAN.read_bytes())
    commands=[(QUANT,['-m','unittest','-v','test_credit_decision_review','test_credit_oracle'],'.:tests'),
              (PLATFORM,['-m','unittest','discover','-s','evaluation/tests','-p','test_gfm06_credit_cohorts.py','-v'],'evaluation:services/quant-engine'),
              (PLATFORM,['-m','unittest','discover','-s','evaluation/tests','-p','test_credit_mortgage_retained_acceptance.py','-v'],'evaluation:services/quant-engine')]
    tests=[]
    for cwd,args,pythonpath in commands:
        cmd=[sys.executable,*args]
        result=subprocess.run(cmd,cwd=cwd,env={**os.environ,'PYTHONPATH':pythonpath},capture_output=True,text=True,timeout=120)
        log=result.stdout+result.stderr;count=re.search(r'Ran (\d+) tests?',log)
        tests.append({'cwd':str(cwd.relative_to(ROOT)),'command':cmd,'PYTHONPATH':pythonpath,'exitCode':result.returncode,
                      'collected':int(count[1]) if count else 0,'log':log})
    scores={c['id']:score_borrower(deepcopy(c['input'])) for c in CASES}
    cases=[{'id':c['id'],'input':c['input'],'handExpected':c['expected'],'reference':c['reference'],'score':scores[c['id']],
            'validation':build_credit_review(c['input'],scores[c['id']])} for c in CASES]
    by_id={c['id']:c['input'] for c in CASES}
    substitutions=[{'id':name,'baseCase':key,'validation':build_credit_review(by_id[key],out)} for name,key,out in controls(scores)]
    mismatches=[]
    for c in CASES:
        for key,expected in c['expected'].items():
            actual=[x['feature'] for x in scores[c['id']]['reasonCodes']] if key=='reasonFeatures' else scores[c['id']][key]
            if actual!=expected:mismatches.append({'case':c['id'],'field':key,'expected':expected,'actual':actual})
    false_observations=0
    for c in cases:
        review=c['validation']['review']
        if review:
            for e in review['featureEvidence']:
                if e['evidenceState']!='supplied_observation':
                    false_observations+=any(e[k] is not None for k in ('observedValue','observedAt','sourceId')) or not e['message'].startswith('No observation was supplied.')
    changed=[p for p,h in plan['sourcePins'].items() if sha(ROOT/p)!=h]
    metrics={'acceptedReviews':sum(c['validation']['validationStatus']=='passed' for c in cases),'handMismatches':len(mismatches),
             'acceptedSubstitutions':sum(c['validation']['validationStatus']=='passed' for c in substitutions),
             'falseObservationClaims':false_observations,'changedRetainedArtifacts':len(changed)}
    criteria={key:{**value,'actual':metrics[key],'outcome':'passed' if metrics[key]==value['threshold'] else 'failed'} for key,value in plan['metrics'].items()}
    final=PLATFORM/'evaluation/results/gfm06-credit-calibration/final-attempt-1.json'
    archived=json.loads(final.read_bytes())
    failed=any(c['outcome']!='passed' for c in criteria.values()) or any(t['exitCode'] or not t['collected'] or 'skipped=' in t['log'] for t in tests)
    files=[PLAN,INPUTS,Path(__file__),QUANT/'gefi_quant/credit_decision_review.py',QUANT/'tests/test_credit_decision_review.py']
    report={'kind':'synthetic_reason_fidelity_conformance_not_shared_authorized_attempt','sourceRevision':source,
            'planCommit':subprocess.check_output(['git','log','-1','--format=%H','--',str(PLAN)],cwd=ROOT,text=True).strip(),
            'status':'failed' if failed else 'passed','criteria':criteria,'handMismatches':mismatches,'changedPinnedFiles':changed,
            'tests':tests,'cases':cases,'substitutions':substitutions,'sourcePins':plan['sourcePins'],
            'artifacts':{str(p.relative_to(ROOT)):sha(p) for p in files},'ownerBoundaries':plan['ownerBoundaries'],
            'retainedCredit':{'path':str(final.relative_to(ROOT)),'sha256':sha(final),'decision':archived['decision'],
                              'newFinalScoring':'not_run','strictProjectionExecutionInThisSlice':'not_run'},
            'environment':{'python':sys.version,'platform':platform.platform(),'scope':'Standard-library review plus unchanged existing score/cohort/read-only audit helpers'},
            'limitations':plan['limitations']}
    rss=resource.getrusage(resource.RUSAGE_SELF).ru_maxrss
    report['compute']={'wallSeconds':time.monotonic()-start,'parentMaxRssBytes':int(rss if sys.platform=='darwin' else rss*1024),
                       'childRssBytes':None,'monetaryCost':None,'scope':'Parent observations, not enforced resource bounds or aggregate child RSS'}
    with output.open('x') as f:json.dump(report,f,indent=2,sort_keys=True,allow_nan=False);f.write('\n')
    print(json.dumps({'path':str(output),'sha256':sha(output),'sourceRevision':source,'status':report['status'],
                      'criteria':criteria,'tests':[{'collected':t['collected'],'exitCode':t['exitCode']} for t in tests],
                      'retainedCreditDecision':archived['decision'],'compute':report['compute']},indent=2))
    return int(bool(failed))


if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--output',type=Path,required=True)
    raise SystemExit(record(parser.parse_args().output))
