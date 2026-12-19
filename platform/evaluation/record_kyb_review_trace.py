"""Append clean-source KYB review evidence with normal counted test commands."""
import argparse
from datetime import datetime, timezone
from hashlib import sha256
import json
import platform
from pathlib import Path
import subprocess
import sys
import time

import kyb_review_trace_study as study

ROOT = study.HERE.parents[1]
SOURCES = [study.HERE/name for name in ('kyb_review_trace_study.py','record_kyb_review_trace.py',
           'tests/test_kyb_review_trace_study.py','protocols/gfm15-review-trace-v1.json','fixtures/gfm15-review-trace-v1.json',
           'gfm15_kyb_experiment.py','synthetic_kyb_graph_dgp.py','cashflow_generator_experiment.py')]
SOURCES += [study.QUANT/'gefi_quant'/name for name in ('kyb_review_trace.py','kyb_graph.py','kyb_source_freshness.py',
                                                    'kyb_review_metrics.py','reference_common.py','cash.py')]
SOURCES += [study.QUANT/'tests'/name for name in ('test_kyb_review_trace.py','test_kyb_graph.py',
                                               'test_kyb_source_freshness.py','test_kyb_review_metrics.py')]
SOURCES += [study.HERE/'tests/test_gfm15_kyb_experiment.py',study.HERE.parent/'ci/run.py',
            study.HERE.parent/'ci/requirements.lock']


def git(*args):
    return subprocess.check_output(['git',*args],cwd=ROOT,text=True).strip()


def record(out):
    if out.exists():raise ValueError('attempt exists; use a new output directory')
    if git('status','--porcelain'):raise ValueError('committed clean source required')
    source=git('rev-parse','HEAD')
    plan_commit=git('log','-1','--format=%H','--',str(study.PLAN),str(study.FIXTURE))
    if source==plan_commit or subprocess.run(['git','merge-base','--is-ancestor',plan_commit,source],cwd=ROOT).returncode:
        raise ValueError('implementation must follow the committed registration')
    start=datetime.now(timezone.utc).isoformat();wall=time.perf_counter()
    result=study.run(); suites=[]
    for folder,pattern,count in [('evaluation/tests','test_kyb_review_trace_study.py',8),
                                 ('services/quant-engine/tests','test_kyb_review_trace.py',14),
                                 ('services/quant-engine/tests','test_kyb_graph.py',13),
                                 ('services/quant-engine/tests','test_kyb_review_metrics.py',11),
                                 ('services/quant-engine/tests','test_kyb_source_freshness.py',11),
                                 ('evaluation/tests','test_gfm15_kyb_experiment.py',11)]:
        worker=("import sys,json; sys.path.insert(0,'platform/ci'); import run; "
                f"code,counts=run.run_python_suite(run.ROOT/{folder!r},{pattern!r},"
                "extra_paths=(run.ROOT/'services/quant-engine',)); "
                "print('KYB_COUNTS:'+json.dumps({'exitCode':code,**counts})); sys.exit(code)")
        command=[sys.executable,'-c',worker]
        call=subprocess.run(command,cwd=ROOT,capture_output=True,text=True)
        lines=[l for l in call.stdout.splitlines() if l.startswith('KYB_COUNTS:')]
        counts=json.loads(lines[-1].split(':',1)[1]) if lines else None
        expected={'exitCode':0,'collected':count,'passed':count,'failed':0,'skipped':0}
        suites.append({'pattern':pattern,'command':command,'exitCode':call.returncode,'counts':counts,
                       'expectedCounts':expected,'passed':call.returncode==0 and counts==expected,
                       'stdout':call.stdout,'stderr':call.stderr})
    if git('rev-parse','HEAD')!=source or git('status','--porcelain'):raise ValueError('source changed while recording')
    receipt={'sourceCommit':source,'protocolCommit':plan_commit,'sourceTreeCleanAtStart':True,
             'sourceFilesSha256':{str(p.relative_to(ROOT)):sha256(p.read_bytes()).hexdigest() for p in SOURCES},
             'startedAt':start,'finishedAt':datetime.now(timezone.utc).isoformat(),
             'runtime':{'python':sys.version,'platform':platform.platform(),'wallSecondsObserved':time.perf_counter()-wall,
                        'peakProcessRssBytes':None,'cost':None,'resourceEnforcement':'not_measured'},
             'resultCanonicalSha256':sha256(study.canonical(result)).hexdigest(),
             'contract':result['contract'],'suites':suites,
             'status':'passed' if result['contract']['states']['computation']=='passed' and all(s['passed'] for s in suites) else 'failed',
             'scope':'Synthetic reviewer-trace conformance only; original #640 states retained; no legal registry validation, human review, authorized API/UI execution or new holdout scoring.'}
    out.mkdir(parents=True,exist_ok=False)
    for name,value in [('result.json',result),('receipt.json',receipt)]:
        with (out/name).open('x') as f:json.dump(value,f,indent=2,allow_nan=False);f.write('\n')
    print(json.dumps({'sourceCommit':source,'protocolCommit':plan_commit,'status':receipt['status'],
                      'counts':result['counts'],'tests':[{'pattern':s['pattern'],'counts':s['counts']} for s in suites],
                      'artifactFileSha256':{p.name:sha256(p.read_bytes()).hexdigest() for p in out.iterdir()}}))
    return 0 if receipt['status']=='passed' else 1


def main():
    parser=argparse.ArgumentParser(description=__doc__);parser.add_argument('--out',type=Path,required=True)
    args=parser.parse_args();raise SystemExit(record(args.out.resolve()))


if __name__=='__main__':main()
