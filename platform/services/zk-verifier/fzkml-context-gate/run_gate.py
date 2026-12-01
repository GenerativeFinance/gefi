#!/usr/bin/env python3
"""Measure a freshly built pinned research gate; no application acceptance."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import platform
import resource
import subprocess
import sys
import time

HERE=Path(__file__).resolve().parent
sys.path.insert(0,str(HERE.parents[1]/"contracts"))
from gefi_contracts import VERSION, validate


def limits():
    resource.setrlimit(resource.RLIMIT_CPU,(300,300))
    resource.setrlimit(resource.RLIMIT_FSIZE,(16*1024*1024,16*1024*1024))


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--binary",type=Path,required=True)
    parser.add_argument("--output",type=Path,required=True)
    args=parser.parse_args()
    binary=args.binary.resolve(strict=True)
    revision=subprocess.check_output(["git","rev-parse","HEAD"],cwd=HERE,text=True).strip()
    dirty=subprocess.check_output(["git","status","--porcelain"],cwd=HERE,text=True).strip()
    if dirty:
        parser.error("commit the implementation before retaining evidence")
    args.output.mkdir(mode=0o700,parents=False,exist_ok=False)
    output=args.output.resolve()
    command=[str(binary),str(output/"artifacts")]
    start=time.perf_counter()
    with (output/"stdout.txt").open("wb") as stdout,(output/"stderr.txt").open("wb") as stderr:
        process=subprocess.Popen(command,stdout=stdout,stderr=stderr,preexec_fn=limits)
        while True:
            pid,status,usage=os.wait4(process.pid,os.WNOHANG)
            if pid:
                process.returncode=os.waitstatus_to_exitcode(status)
                break
            if time.perf_counter()-start >= 300:
                process.kill()
                _,status,usage=os.wait4(process.pid,0)
                process.returncode=os.waitstatus_to_exitcode(status)
                raise TimeoutError("native gate exceeded 300-second wall deadline")
            time.sleep(0.05)
    wall=time.perf_counter()-start
    if process.returncode:
        raise RuntimeError(f"native gate failed: {process.returncode}; inspect retained stderr")
    report=json.loads((output/"artifacts/report.json").read_text())
    if report["status"] != "passed" or report["caseCount"] != 32 or len(report["cases"]) != 32:
        raise ValueError("incomplete native case report")
    proof=(output/"artifacts/proof.bin").read_bytes()
    if len(proof) != 128 or hashlib.sha256(proof).hexdigest() != report["proofSha256"]:
        raise ValueError("proof artifact mismatch")
    rogue=(output/"artifacts/rogue-proof.bin").read_bytes()
    rogue_case=next(c for c in report["cases"] if c["name"] == "fresh_rogue_key_proof_with_approved_id_metadata")
    if len(rogue) != 128 or hashlib.sha256(rogue).hexdigest() != rogue_case["rogueProofSha256"]:
        raise ValueError("rogue-key proof artifact mismatch")
    evidence=validate("Evidence",{"schemaVersion":VERSION,"runId":"s04-private-context-gate",
        "sourceRevision":revision,"status":"passed",
        "reason":"32 pinned native research checks ran: genuine private proof, context rebinds, malformed evidence and authenticated-contribution boundaries. No GeFi accepted-state, tenant authorization, DP or network pilot claim."})
    (output/"evidence.json").write_text(json.dumps(evidence,indent=2)+"\n")
    measurements={"gefiRevision":revision,"upstreamRevision":report["upstreamRevision"],
        "binarySha256":hashlib.sha256(binary.read_bytes()).hexdigest(),
        "cargoLockSha256":hashlib.sha256((HERE/"Cargo.lock").read_bytes()).hexdigest(),
        "runtime":{"python":platform.python_version(),"platform":platform.platform(),"architecture":platform.machine()},
        "command":command,"nativeExitCode":process.returncode,"wallSeconds":wall,
        "nativeCpuSeconds":usage.ru_utime+usage.ru_stime,
        "nativePeakRssBytes":usage.ru_maxrss if sys.platform == "darwin" else usage.ru_maxrss*1024,
        "phaseSeconds":report["timingsSeconds"],"artifactSizes":report["artifactSizes"],"caseCount":report["caseCount"],
        "repetitions":1,"networkBytes":None,"keyDistributionBytes":None,
        "scope":"two synthetic contributions (trusted and rogue key) plus adversarial checks and two fresh local setups; all roles one process; compiler excluded",
        "limits":{"wallSeconds":300,"cpuSeconds":300,"perLogFileBytes":16*1024*1024},
        "productionIntegration":"blocked","acceptedStatePublication":"not_run"}
    (output/"measurements.json").write_text(json.dumps(measurements,indent=2)+"\n")
    print(json.dumps(measurements,indent=2))

if __name__ == "__main__":
    main()
