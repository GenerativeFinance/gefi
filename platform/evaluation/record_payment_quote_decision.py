"""Append clean-source synthetic payment decision evidence; never transmit funds."""
import argparse
from datetime import datetime, timezone
from hashlib import sha256
import json
import platform
from pathlib import Path
import subprocess
import sys
import time

import payment_quote_decision_study as study

ROOT=study.HERE.parents[1]
SOURCES=[study.HERE/n for n in ('payment_quote_decision_study.py','record_payment_quote_decision.py',
         'tests/test_payment_quote_decision_study.py','protocols/gfm14-quote-decision-v1.json','fixtures/gfm14-quote-decision-v1.json',
         'gfm14_payment_routing_experiment.py','synthetic_payment_corridor_dgp.py','cashflow_generator_experiment.py')]
SOURCES += [study.QUANT/'gefi_quant'/n for n in ('payment_quote_decision.py','payment_router.py','payment_calendar.py',
                                              'payment_route_eval.py','latency_probe.py','reference_common.py','cash.py')]
SOURCES += [study.QUANT/'tests'/n for n in ('test_payment_quote_decision.py','test_payment_router.py','test_payment_calendar.py','test_payment_route_eval.py')]
SOURCES += [study.HERE/'tests/test_gfm14_payment_routing_experiment.py',study.HERE.parent/'ci/run.py',study.HERE.parent/'ci/requirements.lock']


def git(*args):return subprocess.check_output(['git',*args],cwd=ROOT,text=True).strip()


def record(out):
    if out.exists():raise ValueError('attempt exists; choose a fresh output directory')
    if git('status','--porcelain'):raise ValueError('clean committed source required')
    source=git('rev-parse','HEAD');registered=git('log','-1','--format=%H','--',str(study.PLAN),str(study.FIXTURE))
    if registered==source or subprocess.run(['git','merge-base','--is-ancestor',registered,source],cwd=ROOT).returncode:
        raise ValueError('implementation must follow committed registration')
    start=datetime.now(timezone.utc).isoformat();wall=time.perf_counter();result=study.run();suites=[]
    for folder,pattern,count in [('evaluation/tests','test_payment_quote_decision_study.py',9),
                                 ('services/quant-engine/tests','test_payment_quote_decision.py',13),
                                 ('services/quant-engine/tests','test_payment_router.py',12),
                                 ('services/quant-engine/tests','test_payment_calendar.py',12),
                                 ('services/quant-engine/tests','test_payment_route_eval.py',11),
                                 ('evaluation/tests','test_gfm14_payment_routing_experiment.py',11)]:
        worker=("import sys,json; sys.path.insert(0,'platform/ci'); import run; "
                f"code,counts=run.run_python_suite(run.ROOT/{folder!r},{pattern!r},"
                "extra_paths=(run.ROOT/'services/quant-engine',)); "
                "print('PAY_COUNTS:'+json.dumps({'exitCode':code,**counts})); sys.exit(code)")
        command=[sys.executable,'-c',worker];call=subprocess.run(command,cwd=ROOT,capture_output=True,text=True)
        lines=[l for l in call.stdout.splitlines() if l.startswith('PAY_COUNTS:')]
        counts=json.loads(lines[-1].split(':',1)[1]) if lines else None
        expected={'exitCode':0,'collected':count,'passed':count,'failed':0,'skipped':0}
        suites.append({'pattern':pattern,'command':command,'exitCode':call.returncode,'counts':counts,'expectedCounts':expected,
                       'passed':call.returncode==0 and counts==expected,'stdout':call.stdout,'stderr':call.stderr})
    if git('rev-parse','HEAD')!=source or git('status','--porcelain'):raise ValueError('source changed during record')
    receipt={'sourceCommit':source,'protocolCommit':registered,'sourceTreeCleanAtStart':True,
             'sourceFilesSha256':{str(p.relative_to(ROOT)):sha256(p.read_bytes()).hexdigest() for p in SOURCES},
             'startedAt':start,'finishedAt':datetime.now(timezone.utc).isoformat(),
             'runtime':{'python':sys.version,'platform':platform.platform(),'wallSecondsObserved':time.perf_counter()-wall,
                        'peakProcessRssBytes':None,'cost':None,'resourceEnforcement':'not_measured'},
             'resultCanonicalSha256':study.digest(result),'contract':result['contract'],'suites':suites,
             'status':'passed' if result['contract']['states']['computation']=='passed' and all(s['passed'] for s in suites) else 'failed',
             'scope':'Fixed synthetic quote-decision conformance; no funds, credentials, new final population, real savings or settlement validation.'}
    out.mkdir(parents=True,exist_ok=False)
    for name,value in [('result.json',result),('receipt.json',receipt)]:
        with (out/name).open('x') as f:json.dump(value,f,indent=2,allow_nan=False);f.write('\n')
    print(json.dumps({'sourceCommit':source,'protocolCommit':registered,'status':receipt['status'],'counts':result['counts'],
                      'suites':[{'pattern':s['pattern'],'counts':s['counts']} for s in suites],
                      'artifactFileSha256':{p.name:sha256(p.read_bytes()).hexdigest() for p in out.iterdir()}}))
    return 0 if receipt['status']=='passed' else 1


def main():
    p=argparse.ArgumentParser(description=__doc__);p.add_argument('--out',type=Path,required=True);args=p.parse_args()
    raise SystemExit(record(args.out.resolve()))


if __name__=='__main__':main()
