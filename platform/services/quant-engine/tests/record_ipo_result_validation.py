"""Append a reproducible, public synthetic IPO result-conformance receipt.

From quant-engine: PYTHONPATH=.:tests python tests/record_ipo_result_validation.py
  --output /tmp/ipo-result-validation.json
Never overwrites a receipt or reroutes the original registered GF-M30 attempt.
"""
import argparse
from copy import deepcopy
import hashlib
import json
import platform
from pathlib import Path
import resource
import subprocess
import sys
import time

ENGINE = Path(__file__).resolve().parents[1]
ROOT = ENGINE.parents[2]
sys.path[:0] = [str(ENGINE), str(ROOT/"platform/evaluation")]
from gefi_quant.ipo import ipo
from gefi_quant.ipo_result_validation import validate_ipo_result
from gfm_experiments import run_experiment
from reference_study import replay
from test_ipo_result_validation import CASES, PLAN, POPULATION, mutation_cases


def sha(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", type=Path, required=True)
    args = parser.parse_args()
    if args.output.exists():
        raise SystemExit("Refusing to overwrite a retained receipt; choose a new output path")
    dirty = subprocess.check_output(["git", "status", "--porcelain"], cwd=ROOT, text=True).strip()
    if dirty:
        raise SystemExit("A reviewable receipt requires a clean committed checkout; uncommitted executions cannot establish a source revision")
    started = time.monotonic()
    source = subprocess.check_output(["git", "rev-parse", "HEAD"], cwd=ROOT, text=True).strip()
    command = [sys.executable, "-m", "unittest", "-v", "test_ipo_result_validation", "test_ipo"]
    tests = subprocess.run(command, cwd=ENGINE, capture_output=True, text=True, timeout=60)
    outputs = {c["id"]: ipo(deepcopy(c["input"])) for c in CASES}
    cases = [{"id": c["id"], "input": c["input"], "independentExpected": c["expected"], "reference": c["reference"],
              "observed": outputs[c["id"]], "validation": validate_ipo_result(c["input"], outputs[c["id"]])} for c in CASES]
    by_id = {c["id"]: c["input"] for c in CASES}
    mutations = [{"id": name, "baseCase": key, "validation": validate_ipo_result(by_id[key], altered)}
                 for name, key, altered in mutation_cases(outputs)]
    old = replay("ipo-2026-12-04")
    experiment = run_experiment("GF-M30")
    plan = json.loads(PLAN.read_bytes())
    changed = [p for p, expected in plan["sourcePins"].items() if sha(ROOT/p) != expected]
    report = {"scope": "public_synthetic_deterministic_result_conformance", "sourceRevision": source,
              "planCommit": subprocess.check_output(["git", "log", "-1", "--format=%H", "--", str(PLAN)], cwd=ROOT, text=True).strip(),
              "environment": {"python": sys.version, "platform": platform.platform(), "dependencies": "Python standard library; existing retained experiment helpers"},
              "command": command, "testExitCode": tests.returncode, "testLog": tests.stdout+tests.stderr,
              "cases": cases, "mutations": mutations,
              "metrics": {"genuineCasesAccepted": sum(c["validation"]["status"] == "passed" for c in cases),
                          "forgedResultsAccepted": sum(m["validation"]["status"] == "passed" for m in mutations),
                          "oldReceiptCases": len(old), "oldReceiptChecks": sum(len(c["checks"]) for c in old),
                          "oldSourceChanges": len(changed)},
              "originalExperimentReplay": {k: experiment[k] for k in ("experimentId", "status", "protocolSha256", "population", "metrics", "criterionOutcomes")},
              "artifacts": {"planSha256": sha(PLAN), "inputsSha256": sha(POPULATION),
                            "validatorSha256": sha(ENGINE/"gefi_quant/ipo_result_validation.py"),
                            "recorderSha256": sha(Path(__file__)),
                            "testsSha256": sha(ENGINE/"tests/test_ipo_result_validation.py"), "sourcePins": plan["sourcePins"]}}
    failed = tests.returncode != 0 or report["metrics"]["genuineCasesAccepted"] != 7 or report["metrics"]["forgedResultsAccepted"] != 0 or changed or experiment["status"] != "passed"
    report["status"] = "failed" if failed else "passed"
    rss = resource.getrusage(resource.RUSAGE_SELF).ru_maxrss
    report["compute"] = {"wallSeconds": time.monotonic()-started, "maxRssBytesObserved": int(rss if sys.platform == "darwin" else rss*1024), "monetaryCost": None,
                         "note": "Parent-process observations only; subprocess test RSS is not aggregated or claimed enforced"}
    report["limitations"] = plan["limitations"] + ["Deterministic conformance only; no new statistical holdout, market pricing or shared ExperimentResult admission."]
    with args.output.open("x") as stream:
        json.dump(report, stream, indent=2, sort_keys=True, allow_nan=False); stream.write("\n")
    print(json.dumps({"path": str(args.output), "sha256": sha(args.output), "sourceRevision": source, "status": report["status"], "metrics": report["metrics"],
                      "retainedExperiment": experiment["status"], "compute": report["compute"]}, indent=2))
    return 1 if failed else 0


if __name__ == "__main__":
    raise SystemExit(main())
