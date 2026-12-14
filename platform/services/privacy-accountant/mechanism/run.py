"""Required actual mechanism gate; optional, explicitly reported owner-ledger composition."""
import argparse
import hashlib
import importlib.metadata
import json
from pathlib import Path
import platform
import resource
import subprocess
import sys
import time

HERE = Path(__file__).resolve().parent


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument('--out', type=Path, required=True)
    p.add_argument('--owner', type=Path)
    p.add_argument('--node', type=Path)
    p.add_argument('--tsx', type=Path)
    p.add_argument('--accountant-python', type=Path)
    args = p.parse_args()
    if sys.flags.optimize:
        raise SystemExit('assertions must remain enabled')
    if any((args.owner,args.node,args.tsx,args.accountant_python)) and not all((args.owner,args.node,args.tsx,args.accountant_python)):
        raise SystemExit('all owner composition arguments are required together')
    revision = subprocess.check_output(['git','rev-parse','HEAD'],cwd=HERE,text=True).strip()
    dirty = subprocess.check_output(['git','status','--porcelain','--','mechanism.py','run.py','ledger.mts','ledger-cases.mts','tests','requirements.lock'],cwd=HERE,text=True).strip()
    if dirty:
        raise SystemExit('commit tested component source first')
    args.out.mkdir(parents=True,exist_ok=False)
    started = time.monotonic()
    wrapper = '''import json,sys,unittest
s=unittest.defaultTestLoader.discover(sys.argv[1]); r=unittest.TextTestRunner(verbosity=2).run(s)
print(json.dumps(dict(collected=r.testsRun,passed=r.testsRun-len(r.failures)-len(r.errors)-len(r.skipped),failed=len(r.failures)+len(r.errors),skipped=len(r.skipped))))
sys.exit(0 if r.wasSuccessful() and not r.skipped and r.testsRun>=10 else 1)
'''
    child = subprocess.run([sys.executable,'-I','-c',wrapper,str(HERE/'tests')],text=True,capture_output=True,timeout=120)
    (args.out/'tests.txt').write_text(child.stderr)
    try:
        tests = json.loads(child.stdout.strip().splitlines()[-1])
    except (ValueError,IndexError):
        tests = {'collected':0,'passed':0,'failed':1,'skipped':0}
    passed = child.returncode==0 and tests['collected']>=10 and tests['failed']==tests['skipped']==0
    ledger = {'status':'not_run','reason':'owner composition not requested'}
    if passed and args.owner:
        # Resolving a venv's python symlink selects its base interpreter and
        # silently loses the hash-locked environment. Preserve that executable.
        command=[str(args.node.resolve()),str(args.tsx.resolve()),str(HERE/'ledger.mts'),str(args.owner.resolve()),sys.executable,str(args.accountant_python.absolute()),str(args.out.resolve()/'ledger')]
        actual = subprocess.run(command,text=True,capture_output=True,timeout=180)
        (args.out/'ledger-execution.txt').write_text(actual.stdout+actual.stderr)
        if actual.returncode==0:
            ledger=json.loads((args.out/'ledger/report.json').read_text())
        else:
            ledger={'status':'failed','exitCode':actual.returncode}
        passed=ledger['status']=='passed' and len(ledger.get('cases',[]))==6 and ledger.get('skipped')==0
    backend = None
    try:
        import opendp._lib as native
        library=Path(native.lib._name)
        backend={'version':importlib.metadata.version('opendp'),'librarySha256':hashlib.sha256(library.read_bytes()).hexdigest(),'libraryBytes':library.stat().st_size}
    except Exception:
        passed=False
    rss=resource.getrusage(resource.RUSAGE_CHILDREN).ru_maxrss
    report={'sourceRevision':revision,'status':'passed' if passed else 'failed','tests':tests,'ledgerStatus':ledger['status'],
            'runtime':{'python':platform.python_version(),'platform':platform.platform(),'backend':backend},
            'wallSeconds':time.monotonic()-started,'completedChildMaximumResidentBytes':rss if sys.platform=='darwin' else rss*1024,
            'memoryLimitEnforced':False,'perJobCpuSeconds':None,'costMicros':None,
            'sourceSha256':{name:hashlib.sha256((HERE/name).read_bytes()).hexdigest() for name in ['mechanism.py','run.py','ledger.mts','ledger-cases.mts','requirements.lock','tests/test_mechanism.py']},
            'scope':'public synthetic component conformance; contrib review, protected scope approval and production integration remain required',
            'productionRelease':'blocked_sampler_unavailable'}
    (args.out/'report.json').write_text(json.dumps(report,indent=2)+'\n')
    (args.out/'artifacts.sha256.json').write_text(json.dumps({str(f.relative_to(args.out)):hashlib.sha256(f.read_bytes()).hexdigest() for f in args.out.rglob('*') if f.is_file()},indent=2)+'\n')
    print(json.dumps(report))
    return 0 if passed else 1


if __name__=='__main__':
    raise SystemExit(main())
