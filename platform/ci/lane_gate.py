"""#966 scopes 2 and 5: which path-filtered lanes a change reaches, and how Platform / Required judges them.

`changes` (the `changes` job) writes `ci-results/changes.json`: the changed paths of the tested event (the range
`change_range.resolve` gives: a pull request's merge against its base, a push's before..after; renames at both ends,
the same diff as the container lane) and, for every lane in `merge_applicability.LANES`, whether it applies, the
matched paths and a reason. An event with no provable range (a manual dispatch, a created or forced ref, a push base
that cannot be fetched) records `full` and applies every lane. If the diff cannot be computed it writes an error and
exits 1, so nothing downstream can read "no paths changed" from a failure.

`assess` (called by `aggregate.main`) turns that report, the caller jobs' results and the lanes' own reports into
Required checks. A lane gates only when the merge contract gives its workflow job the decision `required_lane`;
until then (decision `blocking`, i.e. proposed, or `informational`) it is listed with its applicability and job
result and never fails Required. For a gated lane:

- applicable: its caller job must have succeeded, and its report `lane-<lane>.json` must name this commit and this
  run attempt, pass every check, and count at least one passed test per measured check. A failed, cancelled or
  skipped job, a missing report, a report from another commit or attempt, a failed check or zero tests fails.
- not applicable: it passes with the reason "not applicable (0 matched paths)", whatever its caller did.
- a missing, failed, malformed or stale `changes.json` fails every gated lane (`changes_*`), never passes it.

Reasons follow `aggregate.classify` (#967): `job_failed`, `report_missing`, `report_stale`, `evidence_absent:<check>`
(a check that never ran), `check_failed:<check>` (a failed assertion), `counts_invalid:<check>` (zero tests);
`first_failure` names the lane and check.

`report` (a step in the leaf workflow) writes `lane-<lane>.json` from vitest JSON reports and command exit codes,
bound to GITHUB_SHA and GITHUB_RUN_ATTEMPT (a called workflow sees the caller's).

The caller of a lane is the platform-ci job that runs its leaf workflow through `workflow_call` (the leaf interface,
owned by the leaf's workflow). One caller can serve several lanes: the dependency audits fan out per root, so each
root reports its own lane file and only applicable roots need one.
"""
import argparse
import json
import os
from pathlib import Path
import sys

import failures
import merge_applicability
from run import ABSENT_REASONS, counts as make_counts, producer, valid_counts, vitest_report

SCHEMA = "gefi.lane-changes/v1"
GATED = "required_lane"
# lane -> the platform-ci job id that calls its leaf workflow.
CALLERS = {
    "platform-dependency": "lane_platform_dependency",
    "audit-platform": "lane_dependency_audit",
    "audit-cloudflare": "lane_dependency_audit",
    "audit-playground": "lane_dependency_audit",
    "root-tooling": "lane_dependency_audit",
    "marketing-site": "lane_dependency_audit",
    "archived-advisories": "lane_dependency_audit",
    "cloudflare-verify": "lane_cloudflare_verify",
    "playground": "lane_playground",
    "service-contracts": "lane_service_contracts",
}
BASE_LANES = ("typescript", "python", "rust", "contracts", "financial", "containers")


def contract_job(lane, lanes=None):
    """(workflow, contract job ids) for a lane: `pnpm[platform]` is the `pnpm` job's platform root."""
    workflow, jobs, _, _ = (merge_applicability.LANES if lanes is None else lanes)[lane]
    return workflow, tuple(job.split("[", 1)[0] for job in jobs.split("+"))


def decision(lane, contract, lanes=None):
    """The lane's merge decision from the contract; jobs of one lane must agree, or it is `unclassified`."""
    workflow, jobs = contract_job(lane, lanes)
    found = {contract.get("workflows", {}).get(workflow, {}).get("jobs", {}).get(job, {}).get("decision") for job in jobs}
    return found.pop() if len(found) == 1 and None not in found else "unclassified"


def changes_report(paths, revision, contract=None, lanes=None, full=None):
    """`full` (why no changed-path range is known) applies every lane: an unknown change is never "0 matched paths"."""
    contract = json.loads(merge_applicability.CONTRACT.read_text()) if contract is None else contract
    lanes = merge_applicability.LANES if lanes is None else lanes
    applies = merge_applicability.proposed(paths, lanes, contract)
    if full:
        applies = {lane: {"applies": True, "matched": [], "reason": f"applies: full validation ({full})"} for lane in applies}
    return {"schema": SCHEMA, "revision": revision, "paths": sorted(paths), **({"full": full} if full else {}),
            "lanes": {lane: {**item, "decision": decision(lane, contract, lanes), "caller": CALLERS.get(lane)}
                      for lane, item in applies.items()}}


def callers_to_run(report):
    """{caller job id: "true"/"false"}: a caller runs when any of its lanes applies (job outputs are strings)."""
    run = {caller: "false" for caller in CALLERS.values()}
    for item in report["lanes"].values():
        if item["applies"] and item.get("caller"):
            run[item["caller"]] = "true"
    return run


def _changes_problem(changes, revision, contract, lanes):
    if not isinstance(changes, dict) or changes.get("schema") != SCHEMA:
        return "changes_missing"
    if changes.get("error"):
        return "changes_failed"
    if changes.get("revision") != revision:
        return "changes_stale"
    recorded, paths = changes.get("lanes"), changes.get("paths")
    if not isinstance(recorded, dict) or set(recorded) & set(BASE_LANES):
        return "changes_invalid"
    if not isinstance(paths, list) or any(not isinstance(path, str) or not path for path in paths):
        return "changes_invalid"
    full = changes.get("full")
    if full is not None and not (isinstance(full, str) and full.strip()):
        return "changes_invalid"
    # Required recomputes the decision from the recorded paths, so an edited or hand-written report cannot drop a lane.
    expected = changes_report(paths, revision, contract, lanes, full)["lanes"]
    if recorded.keys() != expected.keys():
        return "changes_invalid"
    for lane, item in expected.items():
        supplied = recorded[lane]
        if (not isinstance(supplied, dict) or supplied.get("applies") is not item["applies"]
                or supplied.get("reason") != item["reason"] or supplied.get("matched") != item["matched"]):
            return "changes_invalid"
    return None


def _report_problem(lane, report, revision, attempt):
    if not isinstance(report, dict) or report.get("lane") != lane or not isinstance(report.get("checks"), list):
        return "report_missing", None
    if report.get("revision") != revision or str(report.get("run_attempt")) != str(attempt):
        return "report_stale", None
    if not report["checks"]:
        return "counts_invalid:<none>", None
    for check in report["checks"]:
        name = check.get("name") if isinstance(check, dict) else None
        if not isinstance(name, str) or not name:
            return "report_missing", None
        if check.get("status") == "blocked" or str(check.get("reason") or "").startswith(ABSENT_REASONS):
            return f"evidence_absent:{name}", check
        if check.get("status") != "passed" and check.get("reason") == "counts_invalid":
            return f"counts_invalid:{name}", check
        if check.get("status") != "passed" or check.get("exit_code", 0) != 0:
            return f"check_failed:{name}", check
        if check.get("counts") is not None and not valid_counts(check["counts"]):
            return f"counts_invalid:{name}", check
    if not any(check.get("counts") is not None for check in report["checks"]):
        return "counts_invalid:<none>", None
    return None, None


def assess(changes, jobs, reports, revision, attempt, contract=None, lanes=None):
    """Required checks for the path-filtered lanes, one per lane, in `LANES` order."""
    contract = json.loads(merge_applicability.CONTRACT.read_text()) if contract is None else contract
    lanes = merge_applicability.LANES if lanes is None else lanes
    problem = _changes_problem(changes, revision, contract, lanes)
    checks = []
    for lane in lanes:
        decided = decision(lane, contract, lanes)
        caller = CALLERS.get(lane)
        job = jobs.get(caller) if caller else None
        result = job.get("result") if isinstance(job, dict) else "missing"
        item = changes["lanes"].get(lane) if problem is None else None
        entry = {"name": f"lane:{lane}", "status": "passed", "counts": None, "decision": decided, "job_result": result,
                 "gated": decided == GATED}
        if problem is not None:
            reason = problem
        elif not item["applies"]:
            reason = item["reason"]
        elif result != "success":
            reason = "job_cancelled" if result == "cancelled" else "job_failed"  # #967
        else:
            reason, _ = _report_problem(lane, reports.get(lane), revision, attempt)
            reason = reason or item["reason"]
        failed = problem is not None or (item["applies"] and (result != "success" or not reason.startswith("applies:")))
        if not entry["gated"]:
            entry["reason"] = f"not gated ({decided}): {reason}"
            checks.append(entry)
            continue
        entry["reason"] = reason
        if failed:
            entry["status"] = "failed"
            report = reports.get(lane) if isinstance(reports.get(lane), dict) else {}
            check = reason.split(":", 1)[1] if reason.startswith(("check_failed:", "counts_invalid:", "evidence_absent:")) else None
            entry["first_failure"] = {"lane": lane, "check": check,
                                      "message": f"{reason} (job {result})" if check is None else
                                      str((report.get("first_failure") or {}).get("message") or reason),
                                      "source_sha": revision}
        checks.append(entry)
    return checks


def lane_report(lane, revision, attempt, vitest=(), commands=()):
    """The leaf's `lane-<lane>.json` (the interface `assess` reads), from vitest JSON reports and command exit codes.

    `vitest`: (check, path) pairs; a missing or unreadable report is `blocked`/`not_run` (absent evidence, never a
    failed assertion). `commands`: (check, exit code) pairs; a command that did not run is passed as "" -> `not_run`."""
    checks = []
    for name, path in vitest:
        raw, value = vitest_report(Path(path))
        if not raw:
            checks.append({"name": name, "status": "blocked", "reason": "not_run", "counts": None})
            continue
        broken = raw.get("success") is False or value["failed"] > 0
        passed = not broken and valid_counts(value)
        check = {"name": name, "status": "passed" if passed else "failed", "counts": value,
                 **({} if passed else {"reason": "test_failed" if broken else "counts_invalid"})}
        # #967: a refused report (vitest_report_rejected) or a failed assertion is named, not reduced to its reason.
        detail = None if passed else failures.vitest_failure(raw)
        if detail:
            check["failure"] = detail
        checks.append(check)
    for name, code in commands:
        if str(code).strip() == "":
            checks.append({"name": name, "status": "blocked", "reason": "not_run", "counts": None})
        else:
            checks.append({"name": name, "status": "passed" if int(code) == 0 else "failed", "exit_code": int(code), "counts": None})
    report = {"lane": lane, "revision": revision, "run_attempt": str(attempt), "checks": checks,
              "status": "passed" if checks and all(c["status"] == "passed" for c in checks) else "failed"}
    failed = next((c for c in checks if c["status"] != "passed"), None)
    if failed:
        message = (failed.get("failure") or {}).get("message") or failed.get("reason") or f"exit {failed.get('exit_code')}"
        report["first_failure"] = {"lane": lane, "check": failed["name"], "message": message, "source_sha": revision}
    return report


def _pairs(values):
    found = []
    for value in values or ():
        name, sep, rest = value.partition("=")
        if not sep or not name:
            raise SystemExit(f"expected NAME=VALUE, got {value!r}")
        found.append((name, rest))
    return found


def load(results, lanes=None):
    """(changes, {lane: report}) from a results directory; unreadable files are None."""
    def read(path):
        try:
            return json.loads(Path(path).read_text())
        except (OSError, ValueError):
            return None
    lanes = merge_applicability.LANES if lanes is None else lanes
    return read(Path(results) / "changes.json"), {lane: read(Path(results) / f"lane-{lane}.json") for lane in lanes}


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    sub = parser.add_subparsers(dest="action", required=True)
    write = sub.add_parser("changes", help="write changes.json for the tested event's range (or --base and --head)")
    write.add_argument("--out", type=Path, required=True)
    write.add_argument("--revision", default=os.environ.get("GITHUB_SHA"))
    write.add_argument("--base", help="with --head: diff these two commits instead of the tested event's range")
    write.add_argument("--head")
    write.add_argument("--github-output", type=Path, default=os.environ.get("GITHUB_OUTPUT"))
    leaf = sub.add_parser("report", help="write a leaf lane's lane-<lane>.json from vitest reports and command exits")
    leaf.add_argument("--lane", required=True, choices=sorted(merge_applicability.LANES))
    leaf.add_argument("--out", type=Path, required=True)
    leaf.add_argument("--vitest", action="append", metavar="CHECK=PATH")
    leaf.add_argument("--command", action="append", dest="commands", metavar="CHECK=EXIT")
    args = parser.parse_args(argv)
    if args.action == "report":
        revision, attempt = os.environ.get("GITHUB_SHA"), os.environ.get("GITHUB_RUN_ATTEMPT")
        if not revision or not attempt:
            print("report: GITHUB_SHA and GITHUB_RUN_ATTEMPT are required", file=sys.stderr)
            return 2
        report = lane_report(args.lane, revision, attempt, _pairs(args.vitest), _pairs(args.commands))
        report["producer"] = producer()  # #1223 part A: informational; the attempt rule below is unchanged.
        args.out.parent.mkdir(parents=True, exist_ok=True)
        args.out.write_text(json.dumps(report, indent=2) + "\n")
        print(json.dumps({"lane": args.lane, "status": report["status"]}))
        return 0 if report["status"] == "passed" else 1
    import change_range  # deferred: only the `changes` job needs git
    import containers
    if bool(args.base) != bool(args.head):
        parser.error("--base and --head are given together")
    args.out.parent.mkdir(parents=True, exist_ok=True)
    tested, full, root = None, None, containers.REPOSITORY
    try:
        tested = change_range.Range(args.base, args.head, "explicit") if args.base else change_range.resolve(root=root)
    except change_range.Unknown as error:
        full = str(error)  # fail closed: every lane applies, rather than a last-commit diff that under-selects
    try:
        paths = containers.changed_paths(tested.base, tested.head, root) if tested else []
    except containers.MapError as error:
        args.out.write_text(json.dumps({"schema": SCHEMA, "revision": args.revision, "error": str(error)}, indent=2) + "\n")
        print(f"changes: {error}", file=sys.stderr)
        return 1
    report = changes_report(paths, args.revision, full=full)
    if tested:
        report["range"] = tested._asdict()
        print(f"range: {tested}")
    args.out.write_text(json.dumps(report, indent=2) + "\n")
    if args.github_output:
        with open(args.github_output, "a") as stream:
            for caller, value in sorted(callers_to_run(report).items()):
                stream.write(f"{caller}={value}\n")
    for lane, item in report["lanes"].items():
        print(f"{lane}: {item['reason']} [{item['decision']}]")
    return 0


if __name__ == "__main__":
    sys.exit(main())
