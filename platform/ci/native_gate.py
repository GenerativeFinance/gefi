"""Required genuine native gate; consumes Session 04's builder/tests unchanged.

Missing candidate implementation, native wheel or required checks returns failure.
Different-checkout diagnostics are identified explicitly and cannot be reused as
release evidence for this runner's candidate.
"""
import argparse
import hashlib
import json
import os
from pathlib import Path
import platform
import re
import subprocess
import sys
import tempfile

RUNNER_ROOT = Path(__file__).resolve().parents[1]
PUBLIC_OUTCOMES = {
    "genuine_positive", "flipped_proof", "forged_zero_proof", "malformed_points",
    "truncated_proof", "oversized_proof", "wrong_output", "wrong_key_policy",
    "wrong_parameters_policy", "wrong_statement_with_recomputed_hash",
}


def complete_public_outcomes(outcomes):
    return (isinstance(outcomes, dict) and outcomes.keys() == PUBLIC_OUTCOMES
            and all(value is True for value in outcomes.values()))


def command(argv, cwd, timeout=600):
    result = subprocess.run(argv, cwd=cwd, text=True, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, timeout=timeout)
    print(result.stdout, end="", flush=True)
    return result.returncode


def sha(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def owner_gate_counts(transcript, methods):
    outcomes = re.findall(r"^test_[^\r\n]+ \.\.\. (ok|FAIL|ERROR|skipped[^\r\n]*|expected failure|unexpected success)$",
                          transcript, re.MULTILINE)
    if type(methods) is not int or methods < 0 or len(outcomes) != methods:
        return None
    passed = outcomes.count("ok")
    skipped = sum(outcome.startswith("skipped") or outcome == "expected failure" for outcome in outcomes)
    return {"collected": methods, "passed": passed, "failed": methods - passed - skipped, "skipped": skipped}


def run(candidate, upstream, wheels, fixture_output):
    native = candidate / "services/zk-prover/fzkml"
    cli = native.parent / "prove.py"
    checks = []
    required = ("build.py", "test_adapter.py", "test_context_boundaries.py", "test_cli_boundary.py", "run_fixture.py",
                "required_native_gate.py", "upstream.lock.json")
    if not cli.is_file() or not all((native / name).is_file() for name in required):
        return [{"name": "required-native-implementation", "status": "blocked", "counts": {"collected": 0, "passed": 0, "failed": 0, "skipped": 0}, "reason": "Session 04 adapter, context regressions and prover CLI are required on this candidate."}], {}
    pin = json.loads((native / "upstream.lock.json").read_text())
    receipt_file = wheels / "build-provenance.json"
    if not receipt_file.is_file():
        return [{"name": "required-native-wheel", "status": "blocked", "counts": None, "reason": "Build the actual wheel with the pinned Session 04 builder first."}], {}
    receipt = json.loads(receipt_file.read_text())
    wheel = wheels / Path(receipt["wheel"]).name
    if tuple(sys.version_info[:3]) != (3, 11, 14) or not wheel.is_file() or sha(wheel) != receipt["wheelSha256"] or receipt["source"] != pin:
        return [{"name": "native-wheel-identity", "status": "failed", "counts": None}], {}
    actual_revision = subprocess.check_output(["git", "rev-parse", "HEAD"], cwd=upstream, text=True).strip()
    if actual_revision != pin["revision"] or any(sha(upstream / path) != expected for path, expected in pin["sha256"].items()):
        return [{"name": "native-upstream-identity", "status": "failed", "counts": None}], {}
    rust = subprocess.check_output(["rustc", "--version"], text=True).strip()
    if not rust.startswith("rustc 1.85.1"):
        return [{"name": "native-toolchain-profile", "status": "blocked", "counts": None, "reason": "Use upstream Rust 1.85.1 separately from GeFi's newer toolchain."}], {}
    license_code = command([sys.executable, str(upstream / "scripts/check_wheel.py"), str(wheel)], upstream, 60)
    checks.append({"name": "actual-wheel-notice-check", "status": "passed" if license_code == 0 else "failed", "counts": None})
    if license_code:
        return checks, {}
    uv = os.environ.get("GEFI_NATIVE_UV", "uv")
    installed = command([uv, "pip", "install", "--python", sys.executable, "--no-deps", str(wheel)], candidate)
    if installed:
        checks.append({"name": "native-wheel-install", "status": "failed", "counts": None})
        return checks, {}
    with tempfile.TemporaryDirectory(prefix="gefi-native-counts-") as temporary:
        output = Path(temporary) / "required-gate"
        exit_code = command([sys.executable, str(native / "required_native_gate.py"), "--output", str(output)], candidate, 330)
        result_path, log_path = output / "gate.json", output / "tests.txt"
        result = json.loads(result_path.read_text()) if result_path.is_file() else {}
        transcript = log_path.read_text() if log_path.is_file() else ""
        print(transcript, end="", flush=True)
        methods = result.get("testMethods")
        counts = owner_gate_counts(transcript, methods)
        passed = (exit_code == result.get("exitCode") == 0 and result.get("researchGate") == "passed"
                  and result.get("productionIntegration") == "blocked" and counts is not None
                  and counts["collected"] > 0 and counts["passed"] == counts["collected"])
        checks.append({"name": "required-native-adapter-tests", "status": "passed" if passed else "failed", "counts": counts,
                       "exit_code": exit_code, "ownerTestMethods": methods, "ownerLimits": result.get("limits")})
        if not passed:
            return checks, {"wheelSha256": receipt["wheelSha256"]}
    if fixture_output.exists():
        checks.append({"name": "genuine-public-fixture", "status": "failed", "counts": None, "reason": "fixture output must be fresh; previous attempts are retained"})
        return checks, {"wheelSha256": receipt["wheelSha256"]}
    try:
        fixture_code = command([sys.executable, str(cli), "fzknum-fixture", "--out", str(fixture_output)], candidate, 360)
    except subprocess.TimeoutExpired:
        checks.append({"name": "genuine-public-fixture", "status": "failed", "counts": None, "reason": "native fixture wall deadline exceeded"})
        return checks, {"wheelSha256": receipt["wheelSha256"]}
    observations = {}
    if fixture_code == 0:
        observations = json.loads((fixture_output / "measurements.json").read_text())
        proof, statement = fixture_output / "proof.bin", fixture_output / "statement.bin"
        revision = subprocess.check_output(["git", "rev-parse", "HEAD"], cwd=candidate, text=True).strip()
        outcomes = observations.get("outcomes", {})
        successful = (observations.get("gefiRevision") == revision and observations.get("dirty") is False
                      and observations.get("upstreamRevision") == pin["revision"]
                      and observations.get("relation") == "fzknum-1.0.0" and observations.get("output") == "9"
                      and complete_public_outcomes(outcomes)
                      and proof.is_file() and proof.stat().st_size == 128 and sha(proof) == observations.get("proofSha256")
                      and statement.is_file() and statement.stat().st_size == 92 and sha(statement) == observations.get("statementBytesSha256"))
    else:
        successful = False
    checks.append({"name": "genuine-public-fixture", "status": "passed" if successful else "failed", "counts": None, "exit_code": fixture_code,
                   "scope": "public fzknum relation only; no application/private/DP acceptance"})
    return checks, {"wheelSha256": receipt["wheelSha256"], "upstreamRevision": pin["revision"], "observations": observations}


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--candidate", type=Path, default=RUNNER_ROOT)
    parser.add_argument("--upstream", type=Path, required=True)
    parser.add_argument("--wheels", type=Path, required=True)
    parser.add_argument("--fixture-output", type=Path, required=True)
    parser.add_argument("--require-same-candidate", action="store_true")
    parser.add_argument("--report", type=Path, default=RUNNER_ROOT / "ci-results/native.json")
    args = parser.parse_args()
    candidate = args.candidate.resolve()
    revision = subprocess.check_output(["git", "rev-parse", "HEAD"], cwd=candidate, text=True).strip()
    runner_dirty = bool(subprocess.check_output(["git", "status", "--porcelain"], cwd=RUNNER_ROOT))
    same_candidate = candidate == RUNNER_ROOT.resolve()
    try:
        if args.require_same_candidate and (runner_dirty or not same_candidate):
            raise ValueError("required native gate needs the same clean candidate")
        checks, evidence = run(candidate, args.upstream.resolve(), args.wheels.resolve(), args.fixture_output.resolve())
    except (OSError, ValueError, KeyError, subprocess.SubprocessError) as error:
        checks, evidence = [{"name": "required-native-gate", "status": "failed", "counts": None, "reason": type(error).__name__}], {}
    report = {"lane": "genuine-native", "revision": revision, "runnerRevision": subprocess.check_output(["git", "rev-parse", "HEAD"], cwd=RUNNER_ROOT, text=True).strip(),
              "runnerSourceSha256": sha(Path(__file__)), "runnerDirty": runner_dirty,
              "sameCandidateCheckout": same_candidate, "python": platform.python_version(), "checks": checks, "evidence": evidence,
              "status": "passed" if checks and all(c["status"] == "passed" for c in checks) else "failed"}
    args.report.parent.mkdir(parents=True, exist_ok=True)
    args.report.write_text(json.dumps(report, indent=2) + "\n")
    print(json.dumps({k: report[k] for k in ("revision", "sameCandidateCheckout", "status", "checks")}, indent=2))
    return 0 if report["status"] == "passed" else 1


if __name__ == "__main__":
    raise SystemExit(main())
