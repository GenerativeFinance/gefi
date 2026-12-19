"""How long ago each fork-preview sweep last succeeded on its schedule, read without relying on that schedule (#964, #965).

`pages-verify.yml` (the pending-status sweep) and `pages-fork-cleanup.yml` (the closed-PR mirror cleanup) both run on
an hourly cron, but GitHub has started them only every 14-18 hours here. A stale `pending` or an orphaned mirror can
therefore outlive any deadline by however long the schedule is late, and the sweep cannot report its own absence.
This report reads the newest successful `schedule` run of each workflow and gives its age.

The overdue threshold is the owner's decision. It comes from `--max-age-hours` or `PAGES_SWEEP_MAX_AGE_HOURS` (the
repository variable of that name in the publisher). Without one, ages are reported as `unjudged`, never as fresh.

    python3 platform/infra/pages/sweep_age.py [--max-age-hours 24] [--report-only]

Read-only: GitHub REST GETs through `gh api`. Exit 1 when a threshold is set and a sweep is overdue, has never
succeeded, or could not be read; exit 0 otherwise. `--report-only` always exits 0 (the publisher uses it so the
diagnostic cannot fail a preview).
"""
import argparse
import json
import os
import subprocess
import sys
from datetime import datetime, timezone

WORKFLOWS = ("pages-verify.yml", "pages-fork-cleanup.yml")


def gh(path):
    return json.loads(subprocess.run(["gh", "api", path], check=True, capture_output=True, text=True).stdout)


def last_success(repo, workflow, api):
    runs = api(f"repos/{repo}/actions/workflows/{workflow}/runs?event=schedule&status=success&per_page=1")
    runs = (runs or {}).get("workflow_runs") or []
    if not runs:
        return None
    run = runs[0]
    stamp = run.get("updated_at") or run.get("created_at")
    return {"id": run.get("id"), "at": stamp, "head_sha": run.get("head_sha")}


def judge(found, now, max_age_hours):
    """(verdict, age in hours or None) for one workflow's newest successful scheduled run."""
    if found is None:
        return ("never" if max_age_hours is not None else "unjudged"), None
    at = datetime.fromisoformat(found["at"].replace("Z", "+00:00"))
    age = (now - at).total_seconds() / 3600
    if age < 0:
        raise ValueError("successful run timestamp is in the future")
    if max_age_hours is None:
        return "unjudged", round(age, 2)
    return ("overdue" if age > max_age_hours else "fresh"), round(age, 2)


def report(repo, now, max_age_hours, api=gh):
    rows = []
    for workflow in WORKFLOWS:
        try:
            found = last_success(repo, workflow, api)
            verdict, age = judge(found, now, max_age_hours)
        except (subprocess.CalledProcessError, ValueError, KeyError, TypeError, AttributeError) as error:
            rows.append({"workflow": workflow, "verdict": "unreadable", "age_hours": None,
                         "detail": type(error).__name__})
            continue
        rows.append({"workflow": workflow, "verdict": verdict, "age_hours": age,
                     "last_success": found and found["at"], "run_id": found and found["id"]})
    late = [row for row in rows if row["verdict"] in ("overdue", "never")
            or (row["verdict"] == "unreadable" and max_age_hours is not None)]
    return {"max_age_hours": max_age_hours, "checked_at": now.isoformat(timespec="seconds"), "sweeps": rows,
            "late": [row["workflow"] for row in late]}


def threshold(value):
    if value in (None, ""):
        return None
    hours = float(value)
    if not 0 < hours <= 24 * 30:
        raise ValueError("the threshold must be between 0 and 720 hours")
    return hours


def main(argv=None, environ=None, now=None, api=gh):
    environ = os.environ if environ is None else environ
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--max-age-hours")
    parser.add_argument("--report-only", action="store_true")
    args = parser.parse_args(argv)
    try:
        hours = threshold(args.max_age_hours if args.max_age_hours is not None else environ.get("PAGES_SWEEP_MAX_AGE_HOURS"))
    except ValueError as error:
        if args.report_only:
            print(json.dumps({"error": f"threshold ignored: {error}"}))
            hours = None
        else:
            parser.error(str(error))
    result = report(environ["GITHUB_REPOSITORY"], now or datetime.now(timezone.utc), hours, api)
    print(json.dumps(result, indent=2))
    return 0 if args.report_only or not result["late"] else 1


def entry(argv=None):
    """`--report-only` must not fail the step it runs in, whatever goes wrong."""
    argv = sys.argv[1:] if argv is None else argv
    try:
        return main(argv)
    except Exception as error:  # noqa: BLE001 - a diagnostic, reported and swallowed only in report-only mode
        if "--report-only" not in argv:
            raise
        print(json.dumps({"error": f"sweep age not reported: {type(error).__name__}"}))
        return 0


if __name__ == "__main__":
    sys.exit(entry())
