"""Required PR check: fail on failed/skipped jobs, missing reports or zero tests."""
import hashlib
import html
import json
import os

import lane_gate
from native_profiles import assess_native
from recovery_profile import assess_recovery
from run import (CONTRIBUTION_ASSURANCE, FINANCIAL_HELPER_SUITES, FINANCIAL_LANGUAGES, POSTGRES_SUITES, RESEARCH_REFERENCE_SUITES, RESULTS,
                 contribution_study_identity, identity, valid_counts, write_report)

PRODUCER_FIELDS = ("run_id", "run_attempt", "job", "created_at")

BASE_LANES = ("typescript", "python", "rust", "contracts")
# Lanes a tier adds to BASE_LANES. Financial conformance runs on every pull request and push to main (the
# "pr" tier), so a change that breaks it cannot merge green; it used to run only on a manual dispatch.
# The container lane (#963) runs there too: it smoke-tests the stack when a change reaches a Docker context and
# otherwise passes with a stated "not affected" reason, so it never leaves Required pending.
TIER_LANES = {"pr": ("financial", "containers"), "financial": ("financial",), "research": ("research",)}
MEASURED = {
    "typescript": {"typescript-schemas", "typescript-db", "typescript-api", "typescript-calc", "typescript-ai-tools",
                   "typescript-audit-events",
                   "web-tests", "postgres-financial-replay-consumer", "contribution-review-tests",
                   "contribution-allocation-stability-tests", *(f"research-{name}-tests" for name in RESEARCH_REFERENCE_SUITES), *POSTGRES_SUITES},
    "python": {"python-ci-tests", "python-service-contract-tests", "python-simulation-boundary-tests", "python-evaluation-tests",
               "python-relative-value-model-tests", "python-project-finance-adapter-tests", "python-quant-engine-tests", "python-fl-mechanism-tests", "python-contribution-evaluation-tests",
                "python-secure-aggregation-transport-tests", "python-secure-aggregation-packet-tests",
                "python-zk-verifier-conformance-tests", "python-privacy-accountant-tests", "python-privacy-mechanism-tests",
                "python-valuation-model-tests", "python-study-execution-declaration-tests",
                "python-fund-cash-dispersion-declaration-tests", "python-lp-treasury-declaration-tests", "python-owner-decision-declaration-tests",
                "python-s11-version-declaration-tests",
                "python-tax-residency-110-declaration-tests",
                "python-gfm12-decision-authority-declaration-tests", "python-vol-arb-width-declaration-tests"},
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


def required_lanes(tier):
    return (*BASE_LANES, *TIER_LANES.get(tier, ()))


def missing_financial_exit(lane, check):
    """Every required financial row carries the producing command's exit code, including shared commands."""
    return lane == "financial" and check["name"] in (MEASURED[lane] | COMMANDS[lane]) and "exit_code" not in check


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
        if missing_financial_exit(lane, check):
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


# Check reasons (run.ABSENT_REASONS) that mean the evidence was never produced; any other failed check ran and failed.
ABSENT_PREFIXES = ("not_run", "not_run_after:", "preflight_failed:", "tool_missing")
FAILURE_REASONS_SHOWN = 10


def job_reason(result):
    """#967: a cancelled or skipped job is named apart from a failed one; a successful job with no usable report is
    report_missing."""
    if result in ("cancelled", "skipped"):
        return f"job_{result}"
    return "job_failed" if result != "success" else "report_missing"


def report_presence(report, lane):
    """#967, diagnostic: whether the lane uploaded a readable report of its own, whatever its content."""
    return "present" if isinstance(report, dict) and report.get("lane") == lane and isinstance(report.get("checks"), list) else "missing"


def classify(lane, report, result, revision, source):
    """Why a lane did not pass (#967): one of job_failed, job_cancelled, report_missing, report_stale, check_failed:<name>,
    evidence_absent:<name> or counts_invalid:<name>. Diagnostic only; assess() decides pass or fail as before."""
    if not isinstance(report, dict) or report.get("lane") != lane or not isinstance(report.get("checks"), list):
        return job_reason(result)
    if report.get("revision") != revision or report.get("source_sha256") != source or report.get("dirty") is not False:
        return "report_stale"
    seen = {}
    for check in report["checks"]:
        if not isinstance(check, dict) or not isinstance(check.get("name"), str):
            return "report_missing"
        name = check["name"]
        if check.get("status") != "passed":
            reason = str(check.get("reason") or "")
            if reason.startswith(ABSENT_PREFIXES) or check.get("status") == "blocked":
                return f"evidence_absent:{name}"
            if reason == "counts_invalid":
                return f"counts_invalid:{name}"
            return f"check_failed:{name}"
        if missing_financial_exit(lane, check):
            return f"evidence_absent:{name}"
        if "exit_code" in check and (type(check["exit_code"]) is not int or check["exit_code"] != 0):
            return f"check_failed:{name}"
        if check.get("counts") is not None and not valid_counts(check["counts"]):
            return f"counts_invalid:{name}"
        seen[name] = check.get("counts")
    for name in sorted(MEASURED[lane] | COMMANDS.get(lane, set())):
        if name not in seen:
            return f"evidence_absent:{name}"
        if name in MEASURED[lane] and seen[name] is None:
            return f"counts_invalid:{name}"
    if lane == "containers":
        decided, _ = containers_decision(report)
        if not decided:
            by_name = {check["name"]: check for check in report["checks"]}
            smoke = by_name.get("container-smoke")
            decision = by_name.get("container-applicability", {})
            if decision.get("affected") is True and smoke is None:
                return "evidence_absent:container-smoke"
            return "evidence_absent:container-applicability"
    return job_reason(result)


def producer_of(report, attempt, run_id=None):
    """#1223: (producer, reused_from_attempt, producer_status) for a lane report.

    Incomplete producer metadata is unknown. An attempt is reusable only within the same workflow run.
    assess() refuses a report of another or an unknown run. Whether an earlier attempt of this run may be reused is
    the part B owner decision, and it still is accepted.
    """
    value = report.get("producer") if isinstance(report, dict) else None
    if not isinstance(value, dict) or any(not isinstance(value.get(field), str) or not value[field] for field in PRODUCER_FIELDS):
        return None, None, "producer_unknown"
    if run_id is not None and value["run_id"] != str(run_id):
        return value, None, "foreign_run"
    reused = attempt is not None and str(value["run_attempt"]) != str(attempt)
    return value, reused, "reused" if reused else "current_attempt"


def assess(reports, jobs, revision, source, tier="pr", attempt=None, run_id=None):
    """One entry per required lane. With `run_id`, which every hosted run has, a report must come from that run."""
    checks = []
    for lane in required_lanes(tier):
        job = jobs.get(lane)
        result = job.get("result") if isinstance(job, dict) else "missing"
        report = reports.get(lane)
        okay = result == "success" and report_passed(report, lane, revision, source)
        detail = None
        if lane == "containers":
            decided, detail = containers_decision(report)
            okay = okay and decided
        producer, reused, producer_status = producer_of(report, attempt, run_id)
        # Otherwise good evidence that this run did not produce.
        unproduced = okay and run_id is not None and producer_status in ("foreign_run", "producer_unknown")
        okay = okay and not unproduced
        entry = {"name": lane, "status": "passed" if okay else "failed", "counts": None, "job_result": result,
                 "report": report_presence(report, lane)}
        entry["producer"], entry["reused_from_attempt"], entry["producer_status"] = producer, reused, producer_status
        if okay:
            entry["reason"] = detail if lane == "containers" else "passed"
        else:
            entry["reason"] = producer_status if unproduced else classify(lane, report, result, revision, source)
            reported = report.get("checks") if isinstance(report, dict) and isinstance(report.get("checks"), list) else []
            reasons = list(dict.fromkeys(str(c.get("reason")) for c in reported
                                         if isinstance(c, dict) and c.get("status") != "passed" and c.get("reason")))
            if reasons:
                entry["failure_reasons"] = reasons[:FAILURE_REASONS_SHOWN]
            if detail:
                entry["detail"] = detail
            first = report.get("first_failure") if isinstance(report, dict) else None
            if isinstance(first, dict) and entry["reason"] not in ("report_stale", "report_missing", "job_failed", "job_cancelled", "job_skipped"):
                entry["first_failure"] = first
            else:
                entry["first_failure"] = {"lane": lane, "check": None, "message": f"{entry['reason']} (job {result})",
                                          "source_sha": revision, "source_sha256": source}
        checks.append(entry)
    return checks


def shown(value):
    """#967: escape a message for the Markdown job summary, so `<file>` or `a & b` is shown, not read as HTML."""
    return html.escape(str(value), quote=False).replace("\n", " ")


def produced(check):
    """Summary suffix naming the attempt that produced a lane's report (#1223 part A)."""
    status = check.get("producer_status")
    if status is None:
        return ""
    if status == "producer_unknown":
        return " [producer unknown]"
    attempt = shown(check["producer"]["run_attempt"])
    if status == "foreign_run":
        return f' [run {shown(check["producer"]["run_id"])}, attempt {attempt}, foreign]'
    return f" [attempt {attempt}, reused]" if status == "reused" else f" [attempt {attempt}]"


def summary_lines(checks, first):
    lines = ""
    if first:
        where = f' at {shown(first["file"])}:{shown(first["line"])}' if first.get("file") else ""
        lines += f'**First failure:** {shown(first.get("lane"))} / {shown(first.get("check"))}{where}: {shown(first.get("message"))}\n\n'
    for check in checks:
        detail = f' ({shown(check["reason"])})' if check.get("reason") not in (None, "passed") else ""
        lines += f'- {shown(check["name"])}: {shown(check["status"])}{detail}{produced(check)}\n'
    return lines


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
    reports, digests = {}, {}
    for lane in required_lanes(tier):
        reports[lane] = digests[lane] = None
        try:
            raw = (RESULTS / f"{lane}.json").read_bytes()
            digests[lane] = hashlib.sha256(raw).hexdigest()
            reports[lane] = json.loads(raw)
        except (OSError, ValueError):
            pass
    candidate = identity()
    revision = os.environ["GITHUB_SHA"]
    jobs = json.loads(os.environ["CI_JOB_RESULTS"])
    checks = assess(reports, jobs, revision, candidate["source_sha256"], tier, os.environ.get("GITHUB_RUN_ATTEMPT"),
                    run_id=os.environ.get("GITHUB_RUN_ID"))
    for check in checks:  # #1220: which bytes each verdict is about; `assess-release.mts` repeats them. Diagnostic only.
        check["report_sha256"] = digests[check["name"]]
    if tier == "pr":
        # #966: path-filtered lanes; a lane gates only once the merge contract makes it a required_lane.
        changes, lane_reports = lane_gate.load(RESULTS)
        checks.extend(lane_gate.assess(changes, jobs, lane_reports, revision, os.environ.get("GITHUB_RUN_ATTEMPT"),
                                       run_id=os.environ.get("GITHUB_RUN_ID")))
    checks.extend(assess_native(RESULTS / "native-profiles", jobs, revision, tier))
    if tier in {"recovery", "release"}:
        checks.append(assess_recovery(RESULTS / "release-recovery-drill", jobs.get("release_drill"), revision))
    if tier == "research":
        bound = contribution_artifact_passed(RESULTS / "research-contribution.json", reports["research"])
        checks.append({"name": "research-contribution-evidence", "status": "passed" if bound else "failed", "counts": None})
    checks.append({"name": "aggregate-checkout", "status": "passed" if candidate["revision"] == revision and not candidate["dirty"] else "failed", "counts": None})
    code = write_report("required", checks)
    first = next((check["first_failure"] for check in checks if check["status"] != "passed" and check.get("first_failure")), None)
    summary = os.environ.get("GITHUB_STEP_SUMMARY")
    if summary:
        with open(summary, "a") as stream:
            stream.write("## Canonical platform CI\n\n")
            stream.write(summary_lines(checks, first))
            stream.write("\nRelease blockers are recorded in platform/ci/gates.json; PR checks do not certify production proof readiness.\n")
    return code


if __name__ == "__main__":
    raise SystemExit(main())
