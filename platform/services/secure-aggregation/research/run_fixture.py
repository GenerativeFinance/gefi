#!/usr/bin/env python3
"""Run only the pinned upstream synthetic research fixture, not a network pilot."""
import argparse
from fractions import Fraction
import hashlib
import json
from pathlib import Path
import platform
import resource
import subprocess
import sys
import time

PIN = "1a8192fb1552ae4e124ef305841e81f540079d43"

def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--upstream", type=Path, required=True)
    parser.add_argument("--output", type=Path, required=True)
    args = parser.parse_args()
    upstream=args.upstream.resolve()
    revision=subprocess.check_output(["git","-C",str(upstream),"rev-parse","HEAD"],text=True).strip()
    dirty=subprocess.check_output(["git","-C",str(upstream),"status","--porcelain","--untracked-files=no"],text=True)
    if revision != PIN or dirty:
        parser.error("exact clean upstream revision required")
    binary=upstream/"target/release/fzkml-aggregate-demo"
    if not binary.is_file():
        parser.error("build the pinned locked release binary first")
    # A new caller-private directory prevents accidental reuse of ledger or evidence.
    args.output.mkdir(mode=0o700,parents=False,exist_ok=False)
    output=args.output.resolve()
    t0=time.perf_counter()
    result=subprocess.run([str(binary),str(output/"authority.sqlite")],capture_output=True,timeout=300)
    wall=time.perf_counter()-t0
    (output/"stdout.json").write_bytes(result.stdout)
    (output/"stderr.txt").write_bytes(result.stderr)
    if result.returncode:
        raise RuntimeError(f"native fixture failed: {result.returncode}")
    report=json.loads(result.stdout)
    # Independent exact integer reference; no upstream evaluate/local_update call.
    w=8
    updates=[]
    for x,y in [(16,16),(-8,-16),(24,8)]:
        prediction=round(Fraction(w*x,16))
        gradient=round(Fraction((prediction-y)*x,16))
        updates.append(w-round(Fraction(gradient,4)))
    weighted=sum(a*b for a,b in zip(updates,[1,2,1]))
    expected={"model":round(Fraction(weighted,4)),"weighted_sum":weighted,"denominator":4,
              "accepted_clients":3,"recipients":3,"threshold":2,"reference_match":True}
    for key,value in expected.items():
        if report.get(key) != value:
            raise ValueError(f"independent reference mismatch: {key}")
    # Measures this fresh runner's waited children, including tiny git validation
    # subprocesses. Excludes the earlier compiler and all network/TLS traffic.
    peak=resource.getrusage(resource.RUSAGE_CHILDREN).ru_maxrss
    measurements={
        "scope":"upstream protected scalar fixture; all roles in one native process",
        "upstreamRevision":revision,
        "binarySha256":hashlib.sha256(binary.read_bytes()).hexdigest(),
        "reportSha256":hashlib.sha256(result.stdout).hexdigest(),
        "runtime":{"python":platform.python_version(),"platform":platform.platform()},
        "nativeExitCode":result.returncode,"wallSeconds":wall,
        "maxWaitedChildRssBytes":peak if sys.platform == "darwin" else peak*1024,
        "independentLocalUpdates":updates,"expected":expected,
        "phaseSeconds":report["seconds"],"logicalApplicationBytes":report["application_bytes"],
        "networkBytes":None,"transport":"not exercised",
        "productionAcceptance":"unavailable",
        "limitations":report["limitations"],
    }
    (output/"measurements.json").write_text(json.dumps(measurements,indent=2)+"\n")
    print(json.dumps(measurements,indent=2))

if __name__ == "__main__":
    main()
