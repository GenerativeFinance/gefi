#!/usr/bin/env python3
"""Required local research gate. Missing native backend is failure, never a skip."""
import argparse
import json
from pathlib import Path
import platform
import resource
import re
import subprocess
import sys
import time

HERE=Path(__file__).resolve().parent

def limits():
    resource.setrlimit(resource.RLIMIT_CPU,(300,300))
    resource.setrlimit(resource.RLIMIT_FSIZE,(16*1024*1024,16*1024*1024))

def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output",type=Path,required=True)
    args=parser.parse_args()
    args.output.mkdir(mode=0o700,parents=False,exist_ok=False)
    command=[sys.executable,"-m","unittest","discover","-s",str(HERE),"-p","test_*.py","-v"]
    started=time.perf_counter()
    with (args.output/"tests.txt").open("wb") as log:
        try:
            child=subprocess.run(command,stdout=log,stderr=subprocess.STDOUT,timeout=300,preexec_fn=limits)
            code=child.returncode
        except subprocess.TimeoutExpired:
            code=124
    transcript=(args.output/"tests.txt").read_text()
    # unittest skip/expected-failure is not genuine required-backend evidence.
    count=re.search(r"Ran (\d+) tests? in",transcript)
    positive=re.search(r"^test_real_positive_proof .* \.\.\. ok$",transcript,re.MULTILINE)
    if not count or int(count.group(1)) < 16 or not positive or "skipped=" in transcript or "expected failures=" in transcript:
        code=1
    report={"researchGate":"passed" if code == 0 else "failed","exitCode":code,
            "productionIntegration":"blocked","testMethods":int(count.group(1)) if count else 0,
            "python":platform.python_version(),
            "platform":platform.platform(),"wallSeconds":time.perf_counter()-started,
            "limits":{"wallSeconds":300,"cpuSeconds":300,"logFileBytes":16*1024*1024},
            "command":command,"blockedCases":["approved production key/context",
            "private application-round proof and acceptance","protected private Packet transport","financial utility"],
            "separateServiceGate":"packages/db/tests/genuine-verifier-live.test.ts exercises broker admission, tenant/context policy and durable numeric receipts; it does not promote the local fixture to application acceptance"}
    (args.output/"gate.json").write_text(json.dumps(report,indent=2)+"\n")
    print(json.dumps(report,indent=2))
    return 0 if code == 0 else 1

if __name__ == "__main__":
    raise SystemExit(main())
