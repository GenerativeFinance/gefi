"""Required PR check: fail on failed/skipped jobs, missing reports or zero tests."""
import json
import os
from pathlib import Path

from run import RESULTS, valid_counts, write_report


def assess(reports, jobs, revision):
    checks = []
    hashes = set()
    for lane in ("typescript", "python", "rust", "contracts"):
        report = reports.get(lane)
        okay = jobs.get(lane, {}).get("result") == "success"
        okay = okay and isinstance(report, dict) and report.get("lane") == lane
        if okay:
            okay = (report.get("revision") == revision and report.get("status") == "passed"
                    and bool(report.get("source_sha256")) and bool(report.get("runtimes"))
                    and bool(report.get("checks"))
                    and any(c.get("counts") is not None for c in report.get("checks", [])))
            for check in report.get("checks", []):
                okay = okay and check.get("status") == "passed"
                if check.get("counts") is not None:
                    okay = okay and valid_counts(check["counts"])
            hashes.add(report.get("source_sha256"))
        checks.append({"name": lane, "status": "passed" if okay else "failed", "counts": None,
                       "reason": "Job and nonempty report must both pass for the exact revision."})
    checks.append({"name": "same-source-across-lanes", "status": "passed" if len(hashes) == 1 and None not in hashes else "failed", "counts": None})
    return checks


def main():
    reports = {}
    for lane in ("typescript", "python", "rust", "contracts"):
        try:
            reports[lane] = json.loads((RESULTS / f"{lane}.json").read_text())
        except (OSError, ValueError):
            reports[lane] = None
    checks = assess(reports, json.loads(os.environ["CI_JOB_RESULTS"]), os.environ["GITHUB_SHA"])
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
