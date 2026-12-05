"""Required composed Linux/PostgreSQL/authenticated-worker/native gate."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import platform
import subprocess
import sys
import io
import unittest
from measurements import normalize, reconcile
HERE=Path(__file__).resolve().parent


def main():
    p=argparse.ArgumentParser(description=__doc__)
    for name in ['owner','driver','normal','fixture','node','tsx','out']:p.add_argument('--'+name,type=Path,required=True)
    args=p.parse_args();args.out.mkdir(parents=True,exist_ok=False)
    if platform.system()!='Linux' or sys.maxsize<=2**32:
        (args.out/'capability.json').write_text(json.dumps({'status':'blocked','requiredGateSatisfied':False,'reason':'64-bit Linux native enforcement unavailable'})+'\n');return 2
    root=Path(subprocess.check_output(['git','rev-parse','--show-toplevel'],cwd=HERE,text=True).strip())
    source=subprocess.check_output(['git','rev-parse','HEAD'],cwd=root,text=True).strip()
    if subprocess.check_output(['git','status','--porcelain','--','platform/services/zk-verifier'],cwd=root,text=True).strip():raise RuntimeError('commit service source before retaining evidence')
    stream=io.StringIO()
    tests=unittest.TextTestRunner(stream=stream,verbosity=2).run(unittest.defaultTestLoader.discover(str(HERE),pattern='test_measurements.py'))
    (args.out/'measurement-tests.txt').write_text(stream.getvalue())
    if not tests.wasSuccessful() or tests.skipped or tests.testsRun!=10:raise RuntimeError('required measurement mapping cases failed')
    command=[str(args.node.resolve()),'--import',str(args.tsx.resolve()),str(HERE/'compose.mts'),str(args.owner.resolve()),str(args.driver.resolve()),str(args.normal.resolve()),str(args.fixture.resolve()),str(args.out.resolve()),source]
    result=subprocess.run(command,cwd=root,env=os.environ.copy(),capture_output=True,text=True,timeout=180)
    (args.out/'execution.stdout.txt').write_text(result.stdout);(args.out/'execution.stderr.txt').write_text(result.stderr)
    if result.returncode:print(result.stderr[-10000:],file=sys.stderr);return 1
    report=json.loads((args.out/'report.json').read_text())
    assert report['sourceRevision']==source and report['status']=='passed' and report['skipped']==0 and len(report['executions'])==5
    required={'genuine_cancellation_capacity_and_trusted_reap','genuine_lease_authority_loss','actual_native_child_sigkill','old_admission_proof_and_key_rejected_before_verification','newly_authorized_genuine_recovery_and_receipt_completion'}
    assert required.issubset({case['name'] for case in report['cases']}) and all(case['expectedOutcomeSatisfied'] for case in report['cases'])
    records=normalize(report); mapped=reconcile(records)
    replay=reconcile(list(reversed(records))+records)
    assert mapped['records']==replay['records'] and mapped['attempts']==replay['attempts']
    assert len(mapped['attempts'])==5 and replay['duplicatesIgnored']==len(records)
    (args.out/'measurement-records.json').write_text(json.dumps(mapped,indent=2,allow_nan=False)+'\n')
    hashes={f.name:hashlib.sha256(f.read_bytes()).hexdigest() for f in args.out.iterdir() if f.is_file()}
    receipt={'status':'passed','requiredGateSatisfied':True,'sourceRevision':source,'ownerSourceRevision':report['ownerSourceRevision'],'cases':len(report['cases']),'executions':5,'skipped':0,'runtime':platform.platform(),'python':platform.python_version(),'command':command,'artifacts':hashes}
    receipt['measurementMapping']={'tests':tests.testsRun,'records':len(records),'attempts':len(mapped['attempts']),'duplicateReplay':'passed','outOfOrderReplay':'passed','authority':'evidence_only'}
    (args.out/'receipt.json').write_text(json.dumps(receipt,indent=2)+'\n');print(result.stdout);print(json.dumps(receipt['measurementMapping']));return 0


if __name__=='__main__':raise SystemExit(main())
