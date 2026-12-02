"""Count the approved public accountant handoff on the current checkout."""

import argparse
import hashlib
import json
import os
from pathlib import Path
import platform
import subprocess
import sys
import tempfile
import unittest

from run import ROOT, counts, execute, test_status, write_report

SERVICE = ROOT / "services/privacy-accountant"
OWNER_REVISION = "0905e70a05bffb2b48ae082969ad913f659a4374"
OWNER_SHA256 = "7155a082acbe48ec601c9ada6bee10a2b85dfd48fdfda02259202158a53618e1"
MISSING_BACKEND = "real_backend_absent_even_for_empty_history"


def sha256(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def accountant_tests():
    sys.path.insert(0, str(SERVICE))
    try:
        suite = unittest.defaultTestLoader.discover(str(SERVICE / "tests"))
        result = unittest.TextTestRunner(verbosity=2).run(suite)
    finally:
        sys.path.remove(str(SERVICE))
    failed = len(result.errors) + len(result.failures) + len(result.unexpectedSuccesses)
    skipped = len(result.skipped) + len(result.expectedFailures)
    return counts(result.testsRun, result.testsRun - failed - skipped, failed, skipped)


def check_report(report, evidence, revision, corpus):
    expected_names = [case["name"] for case in json.loads(corpus.read_text())] + [MISSING_BACKEND]
    actual = report["cases"]
    passed = sum(case.get("expectedOutcomeSatisfied") is True for case in actual)
    value = counts(len(actual), passed, len(actual) - passed)
    blocked = actual[-1] if actual else {}
    verified = (
        report["sourceRevision"] == evidence["sourceRevision"] == revision
        and report["ownerAdapterSource"] == OWNER_REVISION and report["ownerAdapterSha256"] == OWNER_SHA256
        and report["python"] == platform.python_version() and report["corpusSha256"] == sha256(corpus)
        and len(expected_names) > 1 and len(set(expected_names)) == len(expected_names)
        and [case["case"] for case in actual] == expected_names and evidence["status"] == "passed"
        and blocked.get("processExitCode") not in (None, 0)
        and blocked.get("response") == {"status": "blocked", "reason": "accountant_unavailable_or_invalid_history"}
        and report["mechanismExecution"] == "not_run" and report["productionRelease"] == "blocked_sampler_unavailable"
    )
    return value, verified


def run(adapter):
    lock = SERVICE / "requirements.lock"
    corpus = SERVICE / "conformance/service-handoff.json"
    if sys.version_info[:3] != (3, 11, 14) or not lock.is_file() or not corpus.is_file():
        return [{"name": "accountant-profile", "status": "blocked", "counts": None,
                 "reason": "The accountant lock, corpus and CPython 3.11.14 profile are required."}]
    if not adapter.is_file() or sha256(adapter) != OWNER_SHA256:
        return [{"name": "owner-accountant-adapter", "status": "blocked", "counts": None,
                 "reason": "The approved Session 01 adapter is absent or has a different digest."}]
    code, _ = execute([sys.executable, "-m", "pip", "check"], timeout=60)
    checks = [{"name": "accountant-dependencies", "status": "passed" if code == 0 else "failed", "counts": None,
               "requirementsLockSha256": sha256(lock), "exit_code": code}]
    if code != 0:
        return checks
    value = accountant_tests()
    status = test_status(0, value)
    checks.append({"name": "accountant-unit-tests", "status": status, "counts": value})
    if status != "passed":
        return checks
    with tempfile.TemporaryDirectory(prefix="gefi-accountant-") as temporary:
        output = Path(temporary) / "handoff"
        env = {**os.environ, "PYTHONDONTWRITEBYTECODE": "1", "PYTHONNOUSERSITE": "1"}
        code, _ = execute([sys.executable, "-m", "gefi_privacy_accountant.handoff", "--adapter", str(adapter),
                           "--out", str(output)], cwd=SERVICE, timeout=360, env=env)
        report = output / "report.json"
        value, verified = counts(0, 0), False
        if code == 0:
            revision = subprocess.check_output(["git", "rev-parse", "HEAD"], cwd=ROOT, text=True).strip()
            try:
                value, verified = check_report(json.loads(report.read_text()),
                    json.loads((output / "evidence.json").read_text()), revision, corpus)
            except (OSError, ValueError, KeyError, TypeError):
                verified = False
        checks.append({"name": "actual-owner-accountant-processes", "status": test_status(code or int(not verified), value),
                       "counts": value, "exit_code": code, "ownerRevision": OWNER_REVISION, "ownerAdapterSha256": OWNER_SHA256,
                       "mechanismExecution": "not_run", "productionRelease": "blocked_sampler_unavailable",
                       "reportSha256": sha256(report) if report.is_file() else None,
                       "scope": "conditional accounting against public synthetic histories"})
    return checks


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--adapter", type=Path, required=True)
    args = parser.parse_args()
    return write_report("privacy-accounting", run(args.adapter.resolve()))


if __name__ == "__main__":
    raise SystemExit(main())
