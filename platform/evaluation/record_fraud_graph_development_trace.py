"""Record committed paired development evidence without rescoring the original holdout."""
import argparse
from datetime import datetime, timezone
from hashlib import sha256
import json
from pathlib import Path
import platform
import subprocess
import sys
import time

import fraud_graph_development_trace as study

ROOT=study.HERE.parents[1]
SOURCES=[study.HERE/n for n in ('fraud_graph_development_trace.py','record_fraud_graph_development_trace.py',
         'tests/test_fraud_graph_development_trace.py','protocols/gfm10-development-trace-v1.json',
         'fixtures/gfm10-development-trace-v1.json','gfm10_fraud_graph_experiment.py','synthetic_fraud_graph_dgp.py','cashflow_generator_experiment.py')]
SOURCES += [study.QUANT/'gefi_quant'/n for n in ('fraud_graph.py','fraud_graph_eval.py','fraud_graph_latency.py','latency_probe.py','reference_common.py','cash.py')]
SOURCES += [study.QUANT/'tests'/n for n in ('test_fraud_graph.py','test_fraud_graph_eval.py','test_fraud_graph_latency.py')]
SOURCES += [study.HERE/'tests/test_gfm10_fraud_graph_experiment.py',study.HERE.parent/'ci/run.py',study.HERE.parent/'ci/requirements.lock']


def git(*args):return subprocess.check_output(['git',*args],cwd=ROOT,text=True).strip()


def record(out):
    if out.exists():raise ValueError('attempt exists; use a fresh output directory')
    if git('status','--porcelain'):raise ValueError('clean committed source required')
    source=git('rev-parse','HEAD');registered=git('log','-1','--format=%H','--',str(study.PLAN),str(study.FIXTURE))
    if source==registered or subprocess.run(['git','merge-base','--is-ancestor',registered,source],cwd=ROOT).returncode:
        raise ValueError('commit implementation after registration before recording')
    start=datetime.now(timezone.utc).isoformat();wall=time.perf_counter();result=study.run();suites=[]
    for folder,pattern,count in [('evaluation/tests','test_fraud_graph_development_trace.py',14),
                                 ('services/quant-engine/tests','test_fraud_graph.py',11),
                                 ('services/quant-engine/tests','test_fraud_graph_eval.py',11),
                                 ('services/quant-engine/tests','test_fraud_graph_latency.py',11),
                                 ('evaluation/tests','test_gfm10_fraud_graph_experiment.py',9)]:
        worker=("import sys,json;sys.path.insert(0,'platform/ci');import run; "
                f"code,counts=run.run_python_suite(run.ROOT/{folder!r},{pattern!r},"
                "extra_paths=(run.ROOT/'services/quant-engine',)); "
                "print('GRAPH_COUNTS:'+json.dumps({'exitCode':code,**counts}));sys.exit(code)")
        command=[sys.executable,'-c',worker];call=subprocess.run(command,cwd=ROOT,capture_output=True,text=True)
        lines=[l for l in call.stdout.splitlines() if l.startswith('GRAPH_COUNTS:')]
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
             'scope':'Synthetic paired development conformance, not fraud causality or a new holdout comparison. Original failed AP, seeds and outputs preserved. Original unit tests use bounded development fixtures only.'}
    out.mkdir(parents=True,exist_ok=False)
    for name,value in [('result.json',result),('receipt.json',receipt)]:
        with (out/name).open('x') as f:json.dump(value,f,indent=2,allow_nan=False);f.write('\n')
    print(json.dumps({'status':receipt['status'],'sourceCommit':source,'protocolCommit':registered,'counts':result['counts'],
                      'issues':{r['caseId']:r['issues'] for r in result['rows'] if r['issues']},
                      'suites':[{'pattern':s['pattern'],'counts':s['counts']} for s in suites],
                      'artifactFileSha256':{p.name:sha256(p.read_bytes()).hexdigest() for p in out.iterdir()}}))
    return 0 if receipt['status']=='passed' else 1


def main():
    p=argparse.ArgumentParser(description=__doc__);p.add_argument('--out',type=Path,required=True);args=p.parse_args();raise SystemExit(record(args.out.resolve()))


if __name__=='__main__':main()
