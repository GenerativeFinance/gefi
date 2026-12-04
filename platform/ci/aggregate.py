"""Required PR check: fail on failed/skipped jobs, missing reports or zero tests."""
import json
import os

from native_profiles import assess_native
from run import POSTGRES_SUITES, RESULTS, identity, valid_counts, write_report

MEASURED = {
    "typescript": {"typescript-schemas", "typescript-db", "typescript-api", "typescript-calc", "typescript-ai-tools",
                   "web-fixture-tests", "postgres-financial-replay-consumer", *POSTGRES_SUITES},
    "python": {"python-ci-tests", "python-service-contract-tests", "python-simulation-boundary-tests", "python-evaluation-tests",
               "python-relative-value-model-tests", "python-project-finance-adapter-tests"},
    "rust": {"secure-aggregation-tests", "zk-verifier-tests", "service-contracts-tests"},
    "contracts": {"live-typescript-rust"},
}
COMMANDS = {
    "typescript": {"typescript-typecheck", "web-lint", "platform-build", "rejected-verifier-transport", "cross-language-wire-contracts"},
    "python": set(),
    "rust": {f"{crate}-{check}" for crate in ("secure-aggregation", "zk-verifier", "service-contracts") for check in ("format", "clippy")},
    "contracts": {"verifier-build"},
}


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
    return (MEASURED[lane] | COMMANDS[lane]) <= by_name.keys() and all(by_name[name] is not None for name in MEASURED[lane])


def assess(reports, jobs, revision, source):
    checks = []
    for lane in MEASURED:
        job = jobs.get(lane)
        okay = isinstance(job, dict) and job.get("result") == "success" and report_passed(reports.get(lane), lane, revision, source)
        checks.append({"name": lane, "status": "passed" if okay else "failed", "counts": None,
                       "reason": "The job and every required check must pass on the checked-out candidate."})
    return checks


def main():
    reports = {}
    for lane in ("typescript", "python", "rust", "contracts"):
        try:
            reports[lane] = json.loads((RESULTS / f"{lane}.json").read_text())
        except (OSError, ValueError):
            reports[lane] = None
    candidate = identity()
    revision = os.environ["GITHUB_SHA"]
    jobs = json.loads(os.environ["CI_JOB_RESULTS"])
    checks = assess(reports, jobs, revision, candidate["source_sha256"])
    checks.extend(assess_native(RESULTS / "native-profiles", jobs, revision, os.environ.get("CI_VALIDATION_TIER", "pr")))
    checks.append({"name": "aggregate-checkout", "status": "passed" if candidate["revision"] == revision and not candidate["dirty"] else "failed", "counts": None})
    code = write_report("required", checks)
    summary = os.environ.get("GITHUB_STEP_SUMMARY")
    if summary:
        with open(summary, "a") as stream:
            stream.write("## Canonical platform CI\n\n")
            for check in checks:
                stream.write(f'- {check["name"]}: {check["status"]}\n')
            stream.write("\nRelease blockers are recorded in platform/ci/gates.json; PR checks do not certify production proof readiness.\n")
    return code


if __name__ == "__main__":
    raise SystemExit(main())
