"""Record a committed-source development trace and actual synthetic image payloads."""
import argparse
from datetime import datetime, timezone
from hashlib import sha256
import json
from pathlib import Path
import platform
import subprocess
import sys
import time

import claim_image_development_trace as study

ROOT=study.HERE.parents[1]
SOURCES=[study.HERE/n for n in ('synthetic_claim_image_development.py','claim_image_development_trace.py',
         'record_claim_image_development_trace.py','tests/test_claim_image_development_trace.py',
         'protocols/gfm12-development-trace-v1.json','fixtures/gfm12-development-trace-v1.json',
         'gfm12_claim_image_experiment.py','synthetic_claim_image_dgp.py','cashflow_generator_experiment.py')]
SOURCES += [study.QUANT/'gefi_quant'/n for n in ('claim_anomaly.py','claim_score_eval.py','claim_image_eval.py','reference_common.py','cash.py')]
SOURCES += [study.QUANT/'tests'/n for n in ('test_claim_anomaly.py','test_claim_score_eval.py','test_claim_image_eval.py')]
SOURCES += [study.HERE/'tests/test_gfm12_claim_image_experiment.py',study.HERE.parent/'ci/run.py',study.HERE.parent/'ci/requirements.lock']


def git(*args):return subprocess.check_output(['git',*args],cwd=ROOT,text=True).strip()


def record(out):
    if out.exists():raise ValueError('attempt exists; choose a fresh output directory')
    if git('status','--porcelain'):raise ValueError('clean committed source required')
    source=git('rev-parse','HEAD');registered=git('log','-1','--format=%H','--',str(study.PLAN),str(study.development.FIXTURE))
    if source==registered or subprocess.run(['git','merge-base','--is-ancestor',registered,source],cwd=ROOT).returncode:
        raise ValueError('commit source after registration before recording')
    start=datetime.now(timezone.utc).isoformat();wall=time.perf_counter();pop=study.development.population();result=study.run(pop);suites=[]
    for folder,pattern,count in [('evaluation/tests','test_claim_image_development_trace.py',14),
                                 ('services/quant-engine/tests','test_claim_anomaly.py',13),
                                 ('services/quant-engine/tests','test_claim_score_eval.py',12),
                                 ('services/quant-engine/tests','test_claim_image_eval.py',12),
                                 ('evaluation/tests','test_gfm12_claim_image_experiment.py',12)]:
        worker=("import sys,json;sys.path.insert(0,'platform/ci');import run; "
                f"code,counts=run.run_python_suite(run.ROOT/{folder!r},{pattern!r},"
                "extra_paths=(run.ROOT/'services/quant-engine',)); "
                "print('IMAGE_COUNTS:'+json.dumps({'exitCode':code,**counts}));sys.exit(code)")
        command=[sys.executable,'-c',worker];call=subprocess.run(command,cwd=ROOT,capture_output=True,text=True)
        lines=[l for l in call.stdout.splitlines() if l.startswith('IMAGE_COUNTS:')]
        counts=json.loads(lines[-1].split(':',1)[1]) if lines else None
        expected={'exitCode':0,'collected':count,'passed':count,'failed':0,'skipped':0}
        suites.append({'pattern':pattern,'command':command,'exitCode':call.returncode,'counts':counts,'expectedCounts':expected,
                       'passed':call.returncode==0 and counts==expected,'stdout':call.stdout,'stderr':call.stderr})
    if git('rev-parse','HEAD')!=source or git('status','--porcelain'):raise ValueError('source changed during recording')
    receipt={'sourceCommit':source,'protocolCommit':registered,'sourceTreeCleanAtStart':True,
             'sourceFilesSha256':{str(p.relative_to(ROOT)):sha256(p.read_bytes()).hexdigest() for p in SOURCES},
             'startedAt':start,'finishedAt':datetime.now(timezone.utc).isoformat(),
             'runtime':{'python':sys.version,'platform':platform.platform(),'wallSecondsObserved':time.perf_counter()-wall,
                        'peakProcessRssBytes':None,'cost':None,'resourceEnforcement':'not_measured'},
             'libraries':result['libraries'],'resultCanonicalSha256':study.digest(result),'contract':result['contract'],'suites':suites,
             'status':'passed' if result['contract']['states']['computation']=='passed' and all(s['passed'] for s in suites) else 'failed',
             'scope':'Development diagnostic only. Original final125/development12501 archived outcomes remain failed. Existing tests exercise bounded development fixtures; no full original study or final holdout is generated or rescored.'}
    out.mkdir(parents=True,exist_ok=False);(out/'images').mkdir()
    for iid,data in pop['payloads'].items():(out/'images'/(iid+'.jpg')).write_bytes(data)
    for name,value in [('result.json',result),('receipt.json',receipt)]:
        with (out/name).open('x') as f:json.dump(value,f,indent=2,allow_nan=False);f.write('\n')
    print(json.dumps({'status':receipt['status'],'sourceCommit':source,'protocolCommit':registered,'population':result['population'],
                      'workload':[{'threshold':r['threshold'],'pairCounts':r['pairCounts'],'referral':r['referral']} for r in result['thresholdDiagnostics']],
                      'suites':[{'pattern':s['pattern'],'counts':s['counts']} for s in suites],
                      'artifactFileSha256':{p.name:sha256(p.read_bytes()).hexdigest() for p in out.iterdir() if p.is_file()},
                      'payloadCount':len(pop['payloads'])}))
    return 0 if receipt['status']=='passed' else 1


def main():
    p=argparse.ArgumentParser(description=__doc__);p.add_argument('--out',type=Path,required=True);args=p.parse_args();raise SystemExit(record(args.out.resolve()))


if __name__=='__main__':main()
