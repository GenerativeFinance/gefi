"""Required actual Linux/PostgreSQL/admitted-proof consumption gate."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import platform
import subprocess
import sys
HERE=Path(__file__).resolve().parent


def main():
    p=argparse.ArgumentParser(description=__doc__);p.add_argument('--owner',type=Path,required=True)
    p.add_argument('--binary',type=Path,required=True);p.add_argument('--out',type=Path,required=True)
    p.add_argument('--node',type=Path,required=True);p.add_argument('--tsx',type=Path,required=True)
    args=p.parse_args();args.out.mkdir(parents=True,exist_ok=False)
    if platform.system()!='Linux' or sys.maxsize<=2**32:
        (args.out/'capability.json').write_text(json.dumps({'status':'blocked','requiredGateSatisfied':False,'reason':'Actual 64-bit Linux native enforcement unavailable'})+'\n');return 2
    root=Path(subprocess.check_output(['git','rev-parse','--show-toplevel'],cwd=HERE,text=True).strip())
    source=subprocess.check_output(['git','rev-parse','HEAD'],cwd=root,text=True).strip()
    if subprocess.check_output(['git','status','--porcelain','--','platform/services/zk-verifier'],cwd=root,text=True).strip():raise RuntimeError('commit service source before evidence')
    command=[str(args.node.resolve()),'--import',str(args.tsx.resolve()),str(HERE/'consume.mts'),str(args.owner.resolve()),str(args.binary.resolve()),str(args.out.resolve()),source]
    result=subprocess.run(command,cwd=root,capture_output=True,text=True,timeout=120,env=os.environ.copy())
    (args.out/'execution.stdout.txt').write_text(result.stdout);(args.out/'execution.stderr.txt').write_text(result.stderr)
    if result.returncode:print(result.stderr[-8000:],file=sys.stderr);return 1
    report=json.loads((args.out/'report.json').read_text())
    # #1222: the owner's own journal decides how many migrations it applies (15 for the frozen 6384fe24 owner).
    journal=json.loads((args.owner/'platform/packages/db/drizzle/meta/_journal.json').read_text())['entries']
    assert report['sourceRevision']==source and report['status']=='passed' and len(report['cases'])==8 and report['skipped']==0 and report['verificationDispatches']==2 and len(report['migrations'])==len(journal)==report['migrationJournal']['entries']
    report_sha=hashlib.sha256((args.out/'report.json').read_bytes()).hexdigest()
    (args.out/'receipt.json').write_text(json.dumps({'status':'passed','requiredGateSatisfied':True,'sourceRevision':source,'ownerSourceRevision':report['ownerSourceRevision'],'cases':8,'migrations':len(journal),'skipped':0,'python':platform.python_version(),'runtime':platform.platform(),'command':command,'artifacts':{'report.json':report_sha}},indent=2)+'\n')
    print(result.stdout);return 0


if __name__=='__main__':raise SystemExit(main())
