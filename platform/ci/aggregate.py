"""Required PR check: fail on failed/skipped jobs, missing reports or zero tests."""
import hashlib
import json
import os

from native_profiles import assess_native
from recovery_profile import assess_recovery
from run import (CONTRIBUTION_ASSURANCE, FINANCIAL_HELPER_SUITES, FINANCIAL_LANGUAGES, POSTGRES_SUITES, RESULTS,
                 contribution_study_identity, identity, valid_counts, write_report)

BASE_LANES = ("typescript", "python", "rust", "contracts")
# Lanes a tier adds to BASE_LANES. Financial conformance runs on every pull request and push to main (the
# "pr" tier), so a change that breaks it cannot merge green; it used to run only on a manual dispatch.
# The container lane (#963) runs there too: it smoke-tests the stack when a change reaches a Docker context and
# otherwise passes with a stated "not affected" reason, so it never leaves Required pending.
TIER_LANES = {"pr": ("financial", "containers"), "financial": ("financial",), "research": ("research",)}
MEASURED = {
    "typescript": {"typescript-schemas", "typescript-db", "typescript-api", "typescript-calc", "typescript-ai-tools",
                   "web-tests", "postgres-financial-replay-consumer", "contribution-review-tests", *POSTGRES_SUITES},
    "python": {"python-ci-tests", "python-service-contract-tests", "python-simulation-boundary-tests", "python-evaluation-tests",
               "python-relative-value-model-tests", "python-project-finance-adapter-tests", "python-quant-engine-tests", "python-fl-mechanism-tests", "python-contribution-evaluation-tests",
                "python-secure-aggregation-transport-tests", "python-secure-aggregation-packet-tests",
                "python-zk-verifier-conformance-tests", "python-privacy-accountant-tests", "python-privacy-mechanism-tests",
                "python-valuation-model-tests", "python-study-execution-declaration-tests"},
    "rust": {"secure-aggregation-tests", "zk-verifier-tests", "service-contracts-tests"},
    "contracts": {"live-typescript-rust"},
    "financial": {"financial-owner-evidence-tests", *(f"{name}-tests" for name in FINANCIAL_HELPER_SUITES),
                  *(f"financial-{name}" for name in FINANCIAL_LANGUAGES)},
    "research": {"synthetic-fedavg-seeds", "public-contribution-sensitivity"},
    "containers": set(),
}
COMMANDS = {
    "typescript": {"typescript-typecheck", "web-lint", "platform-build", "rejected-verifier-transport", "cross-language-wire-contracts"},
    "python": set(),
    "rust": {f"{crate}-{check}" for crate in ("secure-aggregation", "zk-verifier", "service-contracts") for check in ("format", "clippy")},
    "contracts": {"verifier-build"},
    "financial": {"eng28-handoff-regenerate"},
    "containers": {"container-applicability"},
}
GENERIC_REASON = "The job and every required check must pass on the checked-out candidate."


def required_lanes(tier):
    return (*BASE_LANES, *TIER_LANES.get(tier, ()))


def report_passed(report, lane, revision, source):
    if not isinstance(report, dict) or not (
        report.get("lane") == lane and report.get("revision") == revision and report.get("status") == "passed"
        and report.get("dirty") is False and report.get("source_sha256") == source
        and isinstance(report.get("runtimes"), dict) and report["runtimes"]
        and isinstance(report.get("checks"), list)
    ):
        return False
    by_name = {}
    for check in report["checks"]:
        if not isinstance(check, dict) or not isinstance(check.get("name"), str) or not check["name"] or check["name"] in by_name:
            return False
        if check.get("status") != "passed" or ("exit_code" in check and (type(check["exit_code"]) is not int or check["exit_code"] != 0)):
            return False
        value = check.get("counts")
        if value is not None and not valid_counts(value):
            return False
        by_name[check["name"]] = value
    return (MEASURED[lane] | COMMANDS.get(lane, set())) <= by_name.keys() and all(by_name[name] is not None for name in MEASURED[lane])


def containers_decision(report):
    """(passed, reason) for the container lane's applicability decision and the smoke it requires.

    Affected: a passed `container-smoke` with exit code 0 must be present. Not affected: the decision must say
    so in its reason. Anything else, including a missing or malformed decision, fails.
    """
    by_name = {check.get("name"): check for check in report.get("checks", []) if isinstance(check, dict)} if isinstance(report, dict) else {}
    decision = by_name.get("container-applicability")
    if not isinstance(decision, dict) or type(decision.get("affected")) is not bool:
        return False, "container applicability decision missing or malformed"
    reason = decision.get("reason")
    if not isinstance(reason, str) or not reason.strip():
        return False, "container applicability decision has no reason"
    if not decision["affected"]:
        return reason.startswith("not affected:"), reason
    smoke = by_name.get("container-smoke")
    smoked = isinstance(smoke, dict) and smoke.get("status") == "passed" and type(smoke.get("exit_code")) is int and smoke["exit_code"] == 0
    return smoked and reason.startswith("affected:"), reason if smoked else f"{reason}; container-smoke missing or failed"


def assess(reports, jobs, revision, source, tier="pr"):
    checks = []
    for lane in required_lanes(tier):
        job = jobs.get(lane)
        okay = isinstance(job, dict) and job.get("result") == "success" and report_passed(reports.get(lane), lane, revision, source)
        reason = GENERIC_REASON
        if lane == "containers":
            decided, detail = containers_decision(reports.get(lane))
            okay = okay and decided
            result = job.get("result") if isinstance(job, dict) else "missing"
            reason = detail if okay else f"job {result}; {detail}"
        checks.append({"name": lane, "status": "passed" if okay else "failed", "counts": None, "reason": reason})
    return checks


def contribution_artifact_passed(path, research):
    try:
        check = next(item for item in research["checks"] if item["name"] == "public-contribution-sensitivity")
        raw = path.read_bytes()
        if len(raw) != check["artifact_bytes"] or hashlib.sha256(raw).hexdigest() != check["artifact_sha256"]:
            return False
        report = json.loads(raw)
        study = contribution_study_identity(report)
        return (study is not None and study == check["study"] and report["source_revision"] == research["revision"]
                and check["assurance"] == CONTRIBUTION_ASSURANCE)
    except (OSError, ValueError, KeyError, TypeError, StopIteration):
        return False


def main():
    tier = os.environ.get("CI_VALIDATION_TIER", "pr")
    reports = {}
    for lane in required_lanes(tier):
        try:
            reports[lane] = json.loads((RESULTS / f"{lane}.json").read_text())
        except (OSError, ValueError):
            reports[lane] = None
    candidate = identity()
    revision = os.environ["GITHUB_SHA"]
    jobs = json.loads(os.environ["CI_JOB_RESULTS"])
    checks = assess(reports, jobs, revision, candidate["source_sha256"], tier)
    checks.extend(assess_native(RESULTS / "native-profiles", jobs, revision, tier))
    if tier in {"recovery", "release"}:
        checks.append(assess_recovery(RESULTS / "release-recovery-drill", jobs.get("release_drill"), revision))
    if tier == "research":
        bound = contribution_artifact_passed(RESULTS / "research-contribution.json", reports["research"])
        checks.append({"name": "research-contribution-evidence", "status": "passed" if bound else "failed", "counts": None})
    checks.append({"name": "aggregate-checkout", "status": "passed" if candidate["revision"] == revision and not candidate["dirty"] else "failed", "counts": None})
    code = write_report("required", checks)
    summary = os.environ.get("GITHUB_STEP_SUMMARY")
    if summary:
        with open(summary, "a") as stream:
            stream.write("## Canonical platform CI\n\n")
            for check in checks:
                detail = f' ({check["reason"]})' if check.get("reason") not in (None, GENERIC_REASON) else ""
                stream.write(f'- {check["name"]}: {check["status"]}{detail}\n')
            stream.write("\nRelease blockers are recorded in platform/ci/gates.json; PR checks do not certify production proof readiness.\n")
    return code


if __name__ == "__main__":
    raise SystemExit(main())
