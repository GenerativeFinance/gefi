"""Check the same-run native evidence required by the genuine and release tiers."""

import json
import re

from native_gate import RUNNER_ROOT, owner_gate_counts, sha
from run import counts, valid_counts


ARTIFACTS = {
    "genuine": "native-proof",
    "native_resources": "native-resource",
    "native_artifact": "admitted-native",
    "native_job": "durable-native",
    "native_distribution": "service-distribution",
}
PACKAGE_REQUIRED_TESTS = {
    "test_changed_normal_binary", "test_crates_missing_license_text_ship_the_recovered_upstream_text",
    "test_exact_built_normal_service_and_worker_integrity", "test_first_party_components_do_not_adopt_recovered_third_party_text",
    "test_mismatched_build_identity", "test_missing_recovered_notice_in_archive_and_inventory",
    "test_missing_required_notice", "test_private_key_disguised_as_notice", "test_prohibited_dataset_fixture_even_when_declared",
    "test_prohibited_model_checkpoint_fixture", "test_recovered_notice_must_match_pinned_crate_commit_and_text",
    "test_required_release_gate_fails_unresolved_real_distribution", "test_restricted_input_inclusion",
    "test_unknown_packaged_file", "test_unlisted_locked_component", "test_witness_inclusion",
}


def read_report(path):
    data = json.loads(path.read_text())
    if not isinstance(data, dict):
        raise ValueError("invalid evidence report")
    return data


def digest(value):
    return isinstance(value, str) and re.fullmatch("[0-9a-f]{64}", value) is not None


def case_count(report):
    cases = report["cases"]
    if not isinstance(cases, list):
        raise ValueError("invalid case list")
    names = [case["name"] for case in cases]
    if not all(isinstance(name, str) and name for name in names) or len(names) != len(set(names)):
        raise ValueError("missing or duplicate case identities")
    return len(names)


def native_checks(path, revision):
    report = read_report(path / "native.json")
    if (report["status"] != "passed" or report["revision"] != revision or report["runnerRevision"] != revision
            or report["sameCandidateCheckout"] is not True or report["runnerDirty"] is not False
            or report["runnerSourceSha256"] != sha(RUNNER_ROOT / "ci/native_gate.py")
            or not digest(report["evidence"]["wheelSha256"])):
        return None
    checks = {check["name"]: check for check in report["checks"]}
    if (len(checks) != len(report["checks"]) or any(check["status"] != "passed" for check in checks.values())
            or checks["genuine-public-fixture"]["exit_code"] != 0):
        return None
    return checks["required-native-adapter-tests"]["counts"]


def linux_cases(path, revision, receipt):
    native_path, executable_path = path / "native/report.json", path / "executable/report.json"
    native, executable = read_report(native_path), read_report(executable_path)
    if (native["sourceRevision"] != revision or executable["sourceRevision"] != revision
            or native["skipped"] != 0 or executable["skipped"] != 0 or executable["status"] != "passed"
            or not digest(receipt["productionWorkerSha256"])
            or native["actualProofSha256"] != sha(path / "native/proof.bin")
            or receipt["artifacts"]["native/report.json"] != sha(native_path)
            or receipt["artifacts"]["executable/report.json"] != sha(executable_path)):
        return None
    native_count, executable_count = case_count(native), case_count(executable)
    if (native_count != receipt["actualLinuxCases"] or native_count < 39
            or executable_count != receipt["actualRootExecutableCases"] or executable_count < 10):
        return None
    return native_count + executable_count


def postgres_cases(path, revision, receipt, lane):
    report_path = path / "report.json"
    report = read_report(report_path)
    observed = case_count(report)
    if (report["sourceRevision"] != revision or report["status"] != "passed" or report["skipped"] != 0
            or not digest(report["normalBinarySha256"]) or observed != receipt["cases"]):
        return None
    if lane == "native_artifact":
        if observed < 8 or report["artifactSha256"] != sha(path / "public-proof.bin"):
            return None
    elif observed < 9 or len(report["executions"]) != 5 or receipt["artifacts"]["report.json"] != sha(report_path):
        return None
    return observed


def package_checks(path, revision):
    build = read_report(path / "report.json")
    inventory = read_report(path / "inventory.json")
    assessment = read_report(path / "release-gate.json")
    candidate = inventory["candidate"]
    if (any(report["sourceRevision"] != revision for report in (build, inventory, assessment))
            or build["integrity"] != "passed" or build["releaseEligibility"] != "blocked"
            or assessment["status"] != "blocked" or assessment["requiredGateSatisfied"] is not False
            or not digest(candidate["sha256"]) or not digest(build["normalBinarySha256"])
            or not (build["artifactSha256"] == assessment["candidateDigest"] == candidate["sha256"])
            or type(candidate["bytes"]) is not int or candidate["bytes"] <= 0
            or candidate["bytes"] != build["artifactBytes"]):
        return None
    transcript = (path / "package-tests.txt").read_text()
    methods = re.findall(r"^(test_[\w]+) \([^\r\n]+\) \.\.\. ", transcript, re.MULTILINE)
    totals = re.findall(r"^Ran (\d+) tests? in ", transcript, re.MULTILINE)
    if totals != [str(len(methods))] or len(set(methods)) != len(methods) or not PACKAGE_REQUIRED_TESTS <= set(methods):
        return None
    return owner_gate_counts(transcript, len(methods))


def measured_counts(path, revision, lane):
    if lane == "genuine":
        return native_checks(path, revision)
    if lane == "native_distribution":
        return package_checks(path, revision)
    receipt = read_report(path / "receipt.json")
    if (receipt["sourceRevision"] != revision or receipt["status"] != "passed"
            or receipt["requiredGateSatisfied"] is not True or receipt["skipped"] != 0):
        return None
    if lane == "native_resources":
        observed = linux_cases(path, revision, receipt)
    else:
        observed = postgres_cases(path, revision, receipt, lane)
    return counts(observed, observed) if observed is not None else None


def assess_native(root, jobs, revision, tier):
    if tier not in ("genuine", "release"):
        return []
    checks = []
    for lane, artifact in ARTIFACTS.items():
        if lane == "native_distribution" and tier != "release":
            continue
        job = jobs.get(lane)
        observed = None
        if isinstance(job, dict) and job.get("result") == "success":
            try:
                observed = measured_counts(root / f"{artifact}-{revision}", revision, lane)
            except (OSError, ValueError, KeyError, TypeError):
                pass
        checks.append({"name": lane, "status": "passed" if valid_counts(observed) else "failed", "counts": observed,
                       "reason": "Requires a successful job and complete same-candidate evidence."})
    return checks
