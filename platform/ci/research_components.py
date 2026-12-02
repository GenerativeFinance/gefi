"""Run the approved public contribution and artifact transport components."""

import argparse
import hashlib
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest

from run import ROOT, counts, execute, test_status, write_report


def revision():
    return subprocess.check_output(["git", "rev-parse", "HEAD"], cwd=ROOT, text=True).strip()


def load(path):
    return json.loads(path.read_text())


def contributions(output):
    adapter = ROOT / "services/fl-coordinator/contribution-evaluation/evidence.mts"
    if not adapter.is_file():
        return [{"name": "contribution-adapter", "status": "blocked", "counts": counts(0, 0)}]
    command = ["pnpm", "--filter", "@gefi/api", "exec", "tsx", str(adapter), str(output)]
    code, _ = execute(command, timeout=360, env={**os.environ, "CONTRIBUTION_PYTHON": sys.executable})
    summary, evidence = output / "test-summary.json", output / "domain-evidence.json"
    value = load(summary) if summary.is_file() else counts(0, 0)
    result = load(evidence) if evidence.is_file() else {}
    states = result.get("states", {})
    verified = (result.get("sourceRevision") == revision() and result.get("status") == "passed"
                and states.get("proof") == states.get("privacy") == "not_run")
    return [{"name": "public-heldout-contributions", "status": test_status(code or int(not verified), value),
             "counts": value, "exit_code": code, "scope": "public synthetic fixed predictors"}]


def transport(output, fixture, native_report):
    component = ROOT / "services/secure-aggregation/isolated-transport"
    if not (component / "pilot.py").is_file():
        return [{"name": "public-transport-component", "status": "blocked", "counts": counts(0, 0)}]

    tests = unittest.defaultTestLoader.discover(str(component / "tests"))
    result = unittest.TextTestRunner(verbosity=2).run(tests)
    failed = len(result.errors) + len(result.failures) + len(result.unexpectedSuccesses)
    skipped = len(result.skipped) + len(result.expectedFailures)
    value = counts(result.testsRun, result.testsRun - failed - skipped, failed, skipped)
    checks = [{"name": "transport-policy-tests", "status": test_status(0, value), "counts": value}]
    if checks[0]["status"] != "passed":
        return checks

    report = load(native_report) if native_report.is_file() else {}
    candidate = revision()
    public_proof = fixture / "proof.bin"
    observed = report.get("evidence", {}).get("observations", {})
    digest = (hashlib.sha256(public_proof.read_bytes()).hexdigest()
              if public_proof.is_file() and public_proof.stat().st_size == 128 else None)
    if not (digest and report.get("status") == "passed" and report.get("sameCandidateCheckout") is True
            and report.get("runnerDirty") is False and report.get("revision") == report.get("runnerRevision") == candidate
            and observed.get("proofSha256") == digest):
        return checks + [{"name": "public-native-input", "status": "blocked", "counts": None,
                          "reason": "A passing native report and matching public proof from this candidate are required."}]

    destination = output / "transport.json"
    code, _ = execute([sys.executable, str(component / "pilot.py"), "--component", "--artifact",
                       str(public_proof), "--out", str(destination)], timeout=180)
    observed = load(destination) if destination.is_file() else {}
    cases = observed.get("cases", [])
    valid = (observed.get("source_revision") == candidate and observed.get("artifact_sha256") == digest
             and observed.get("artifact_bytes") == 128 and observed.get("profile") == "public-artifact-transport-component-v1"
             and observed.get("application_acceptance") == observed.get("privacy")
             == observed.get("proof_verification_in_this_harness") == "not_run"
             and observed.get("private_aggregation") == "blocked_native_packet_and_key_codec_unavailable"
             and len({case["name"] for case in cases}) == len(cases)
             and any(case["name"] == "actual_public_delivery" and case["status"] == "passed" for case in cases))
    checks.append({"name": "public-mtls-transport-cases", "status": "passed" if code == 0 and valid else "failed",
                   "counts": None, "cases_exercised": len(cases), "artifact_sha256": digest,
                   "protected_pilot": "blocked", "exit_code": code})
    return checks


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    profiles = parser.add_subparsers(dest="profile", required=True)
    profiles.add_parser("contributions")
    transport_parser = profiles.add_parser("transport")
    transport_parser.add_argument("--fixture", type=Path, required=True)
    transport_parser.add_argument("--native-report", type=Path, required=True)
    args = parser.parse_args()
    with tempfile.TemporaryDirectory(prefix="gefi-public-research-") as temporary:
        try:
            output = Path(temporary)
            checks = contributions(output) if args.profile == "contributions" else transport(output, args.fixture, args.native_report)
        except (OSError, ValueError, KeyError, TypeError, subprocess.SubprocessError) as error:
            checks = [{"name": args.profile, "status": "failed", "counts": None, "reason": type(error).__name__}]
    return write_report(args.profile, checks)


if __name__ == "__main__":
    raise SystemExit(main())
