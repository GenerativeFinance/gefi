"""Check the same-run native evidence required by the genuine and release tiers."""

import ast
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
REQUIREMENT = "Requires a successful job and complete same-candidate evidence."
# Expected case IDs are read from the candidate's own suites. A second list kept here drifted: it required 16 of
# test_package.py's 19 cases, so a transcript without the scanner-binding class still counted as complete.
DISTRIBUTION = RUNNER_ROOT / "services/zk-verifier/distribution"
ADMITTED_CONSUMER = RUNNER_ROOT / "services/zk-verifier/artifact-conformance/consume.mts"
# #1222: the durable-job and resource producers assert a `required` set of case names; the reader holds reports to it.
JOB_PRODUCER = RUNNER_ROOT / "services/zk-verifier/job-conformance/run.py"
RESOURCE_PRODUCER = RUNNER_ROOT / "services/zk-verifier/resource-conformance/run.py"
# Every check native_gate.py writes on a passing run; a report without one of them is incomplete, not passed.
GENUINE_CHECKS = {"actual-wheel-notice-check", "required-native-adapter-tests", "genuine-public-fixture"}
# What resource-conformance/run.py asserts of the root-executable report before it writes a receipt.
ROOT_EXECUTABLE_CASES = 10
# What job-conformance/run.py asserts of its measurement mapping before it writes `measurementMapping` into the
# receipt (`records` is the normalised record count, checked only as a positive integer).
JOB_MEASUREMENT_MAPPING = {"tests": 10, "attempts": 5, "duplicateReplay": "passed", "outOfOrderReplay": "passed",
                           "authority": "evidence_only"}
DRIZZLE = RUNNER_ROOT / "packages/db/drizzle"
# The owner checkouts the frozen compatibility jobs pin (admitted-native-artifact.yml and durable-native-job.yml),
# with the length of each owner's migration journal. Both journals are, byte for byte, the first 15 entries of the
# candidate's journal (checked against git on 14 Dec), so their expected lists are read from the candidate's own files.
FROZEN_OWNERS = {"6384fe24bcead7743e69bc7a9af88fa0be56ca39": 15, "45a1bc39396675f400ac6063d3a1e5701a42f55c": 15}
# Retained hosted admitted receipts written before the receipt carried the digest of report.json. They are accepted
# without it as history; any other receipt must carry the digest, so a report edited after its receipt is refused.
HISTORICAL_ADMITTED_RECEIPTS = {"90d8e4a20ba614fc294f1ba47597d93a6ecace53", "f30412c978281d772d50a8c78ed10823fa520e03"}


class Rejected(ValueError):
    """Evidence that contradicts itself or its candidate. The message names the refused fact and is the check's reason."""


def declared(path, pattern=None):
    """Case IDs a suite declares: unittest methods of its classes, or the first group of `pattern` in its source."""
    source = path.read_text(encoding="utf-8")
    try:
        names = re.findall(pattern, source, re.MULTILINE) if pattern else [
            item.name for node in ast.parse(source).body if isinstance(node, ast.ClassDef)
            for item in node.body if isinstance(item, ast.FunctionDef) and item.name.startswith("test_")]
    except SyntaxError:
        names = []
    if not names or len(set(names)) != len(names):
        raise Rejected(f"case_inventory_unreadable:{path.name}")
    return set(names)


def required_set(path):
    """The `required = {...}` set of string case names a producer asserts on its own report."""
    try:
        sets = [node.value for node in ast.walk(ast.parse(path.read_text(encoding="utf-8")))
                if isinstance(node, ast.Assign) and isinstance(node.value, ast.Set)
                and any(isinstance(target, ast.Name) and target.id == "required" for target in node.targets)]
    except SyntaxError:
        sets = []
    names = [element.value for element in sets[0].elts if isinstance(element, ast.Constant)] if len(sets) == 1 else []
    if not names or len(names) != len(sets[0].elts) or not all(isinstance(name, str) for name in names) or len(set(names)) != len(names):
        raise Rejected(f"case_inventory_unreadable:{path.parent.name}/{path.name}")
    return set(names)


def job_inventory():
    """Cases the durable-job producer requires of its report."""
    return required_set(JOB_PRODUCER)


def resource_inventory():
    """Linux cases the resource producer requires of its native report."""
    return required_set(RESOURCE_PRODUCER)


def package_inventory():
    """(Python tamper cases, Node stale-candidate cases) the distribution inspection runs on this candidate."""
    return (declared(DISTRIBUTION / "test_package.py"),
            declared(DISTRIBUTION / "candidate.test.mts", r"^test\(['\"`](.+?)['\"`]\s*,"))


def admitted_inventory():
    """(cases that reach native verification, cases rejected before any dispatch) of the admitted-artifact consumer."""
    return (declared(ADMITTED_CONSUMER, r"cases\.push\(\{name:'(\w+)',stage:'native_verification'"),
            declared(ADMITTED_CONSUMER, r"\brejected\('(\w+)'"))


def require_cases(label, observed, expected):
    """Hold a record to exactly the declared cases, naming what is repeated, missing or unknown."""
    if len(set(observed)) != len(observed):
        raise Rejected(f"{label}_cases_repeated")
    for kind, names in (("missing", expected - set(observed)), ("unknown", set(observed) - expected)):
        if names:
            raise Rejected(f"{label}_cases_{kind}:" + ",".join(sorted(names)))


def require_included(label, observed, expected):
    """Hold a record to every case its producer requires. Producers may add cases beyond the required set."""
    if len(set(observed)) != len(observed):
        raise Rejected(f"{label}_cases_repeated")
    if expected - set(observed):
        raise Rejected(f"{label}_cases_missing:" + ",".join(sorted(expected - set(observed))))


def require_outcomes(label, cases):
    """Every case states that its expected outcome was observed; a false or absent flag is refused by name."""
    unsatisfied = sorted(case.get("name", "?") for case in cases if case.get("expectedOutcomeSatisfied") is not True)
    if unsatisfied:
        raise Rejected(f"{label}_outcome_not_satisfied:" + ",".join(unsatisfied))


def owner_migrations(label, report, revision):
    """The migrations a compatibility report applied must be exactly its named owner's journal.

    A frozen owner's journal is the candidate's first FROZEN_OWNERS[owner] entries; a current-owner run (owner ==
    candidate) applies the candidate's whole journal. drizzle records each migration as its 1-based id and the SHA-256
    of its SQL file. Any other owner is refused: its journal cannot be read from this checkout.
    """
    owner = report["ownerSourceRevision"]
    journal = DRIZZLE / "meta/_journal.json"
    entries = json.loads(journal.read_text(encoding="utf-8"))["entries"]
    if owner == revision:
        length = len(entries)
    elif owner in FROZEN_OWNERS:
        length = FROZEN_OWNERS[owner]
    else:
        raise Rejected(f"{label}_owner_journal_unknown:{owner}")
    expected = [{"id": index, "hash": sha(DRIZZLE / f"{entry['tag']}.sql")} for index, entry in enumerate(entries[:length], 1)]
    if len(expected) != length or report["migrations"] != expected:
        raise Rejected(f"{label}_migrations_mismatch:{owner}")
    if owner == revision:
        if report.get("migrationJournal") != {"entries": length, "sha256": sha(journal)}:
            raise Rejected(f"{label}_journal_identity_mismatch:{owner}")


def receipt_binding(label, receipt, report, required, *counted):
    """The fields a producer copies from its report into its receipt must agree with the report they describe.

    A receipt names the owner checkout whose journal the report applied (and, for the admitted lane, how many
    migrations). A receipt that names another owner or count contradicts its own report and is refused by name.
    """
    for field, expected in (("ownerSourceRevision", report["ownerSourceRevision"]), *counted):
        if field not in receipt:
            if required:
                raise Rejected(f"{label}_receipt_{field}_missing")
        elif receipt[field] != expected:
            raise Rejected(f"{label}_receipt_{field}_mismatch")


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
    names = [check["name"] for check in report["checks"]]
    require_cases("genuine_checks", names, GENUINE_CHECKS)
    checks = {check["name"]: check for check in report["checks"]}
    failed = sorted(name for name, check in checks.items() if check["status"] != "passed")
    if failed:
        raise Rejected("genuine_checks_failed:" + ",".join(failed))
    if checks["genuine-public-fixture"]["exit_code"] != 0:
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
    require_included("native_resources", [case["name"] for case in native["cases"]], resource_inventory())
    require_outcomes("native_resources", native["cases"])
    native_count, executable_count = case_count(native), case_count(executable)
    if native_count != receipt["actualLinuxCases"] or native_count < 39 or executable_count != receipt["actualRootExecutableCases"]:
        return None
    # resource-conformance/run.py refuses any executable report without exactly ROOT_EXECUTABLE_CASES cases.
    if executable_count != ROOT_EXECUTABLE_CASES:
        raise Rejected(f"native_resources_executable_cases_mismatch:{executable_count}")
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
        if "artifacts" in receipt:
            if receipt["artifacts"].get("report.json") != sha(report_path):
                raise Rejected("native_artifact_report_digest_mismatch")
        elif revision not in HISTORICAL_ADMITTED_RECEIPTS:
            raise Rejected("native_artifact_report_digest_missing")
        admitted_consumption(report)
        # artifact-conformance/run.py writes the owner and the applied migration count into the receipt; the retained
        # historical receipts predate both fields and are accepted without them.
        receipt_binding("native_artifact", receipt, report, revision not in HISTORICAL_ADMITTED_RECEIPTS,
                        ("migrations", len(report["migrations"])))
    else:
        if receipt["artifacts"]["report.json"] != sha(report_path):
            return None
        require_included("native_job", [case["name"] for case in report["cases"]], job_inventory())
        require_outcomes("native_job", report["cases"])
        if observed < 9 or len(report["executions"]) != 5 or receipt.get("executions", 5) != 5:
            raise Rejected("native_job_executions_mismatch")
        # job-conformance/run.py has always written the owner into the receipt, so no durable-job receipt lacks it.
        receipt_binding("native_job", receipt, report, True)
        mapping = receipt.get("measurementMapping")
        records = mapping.get("records") if isinstance(mapping, dict) else None
        if (type(records) is not int or records <= 0
                or {key: value for key, value in mapping.items() if key != "records"} != JOB_MEASUREMENT_MAPPING):
            raise Rejected("native_job_measurement_mapping_mismatch")
    owner_migrations(lane, report, revision)
    return observed


def admitted_consumption(report):
    """Bind an admitted-artifact report to the consumer's own cases and to the verifier calls it made.

    Eight unique names and a matching proof digest were enough before, so placeholder names with no verifier call
    counted. Each case that reaches native verification dispatches once; every other case rejects before a dispatch.
    """
    verified, refused = admitted_inventory()
    require_cases("native_artifact", [case["name"] for case in report["cases"]], verified | refused)
    began = {case["name"] for case in report["cases"] if case.get("nativeVerificationBegan") is True}
    dispatches = report["verificationDispatches"]
    if type(dispatches) is not int or dispatches <= 0 or dispatches != len(verified) or began != verified:
        raise Rejected("native_artifact_verification_dispatches_mismatch")


def node_cases(transcript):
    """Passed top-level tests of one `node --test` run, as TAP (piped, Node 22) or spec (Node 24) output."""
    # \u2139 and \u2714 are the spec reporter's summary and pass marks; TAP writes "# " and "ok N - ".
    totals = re.findall(r"^(?:# |\u2139 )(tests|pass|fail|cancelled|skipped|todo) (\d+)$", transcript, re.MULTILINE)
    passed = re.findall(r"^(?:ok \d+ - |\u2714 )(.+?)(?: \(\d+(?:\.\d+)?ms\))?$", transcript, re.MULTILINE)
    clean = {"tests": str(len(passed)), "pass": str(len(passed)), "fail": "0", "cancelled": "0", "skipped": "0", "todo": "0"}
    if len(totals) != len(clean) or dict(totals) != clean:
        raise Rejected("package_node_transcript_inconsistent")
    return passed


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
    transcript = (path / "package-tests.txt").read_text(encoding="utf-8")
    methods = re.findall(r"^(test_[\w]+) \([^\r\n]+\) \.\.\. ", transcript, re.MULTILINE)
    totals = re.findall(r"^Ran (\d+) tests? in ", transcript, re.MULTILINE)
    if totals != [str(len(methods))]:
        raise Rejected("package_python_transcript_inconsistent")
    python, stale = package_inventory()
    require_cases("package_python", methods, python)
    # The stale-candidate refusals run under Node in the same job and are retained beside the Python transcript.
    node = node_cases((path / "candidate-tests.txt").read_text(encoding="utf-8"))
    require_cases("package_node", node, stale)
    observed = owner_gate_counts(transcript, len(methods))
    return observed and {**observed, "collected": observed["collected"] + len(node), "passed": observed["passed"] + len(node)}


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
        observed, refusal = None, "job_not_successful"
        if isinstance(job, dict) and job.get("result") == "success":
            try:
                observed, refusal = measured_counts(root / f"{artifact}-{revision}", revision, lane), REQUIREMENT
            except Rejected as error:
                refusal = str(error)
            except (OSError, ValueError, KeyError, TypeError) as error:
                refusal = f"evidence_unreadable:{type(error).__name__}"
        passed = valid_counts(observed)
        checks.append({"name": lane, "status": "passed" if passed else "failed", "counts": observed,
                       "reason": REQUIREMENT if passed else refusal})
    return checks
