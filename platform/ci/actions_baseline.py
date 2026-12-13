"""Actions run-time baseline for the platform workflows (#968 scope 2).

GET only. For each workflow and event it takes the latest completed runs (`--runs`, default 300) and their
latest-attempt jobs, and reports, in minutes:

- wall: run `updated_at - created_at`, p50/p95;
- job-min: sum over jobs that got a runner (not skipped, with start and end) of `completed_at - started_at`;
- cancelled: runs that concluded `cancelled`, and the job-min they used;
- queue: job `started_at - run created_at` for jobs that got a runner, excluding `Platform / Required`, p50/p95;
- unallocated: jobs cancelled before a runner was allocated (`runner_id` 0 or null, no runner name, no steps), and
  their wall time, which is reported apart and is not runner time. Saves made before the runner fields were kept
  (before #968's allocation correction) report `allocation_unknown_jobs` and keep the old counting.
- to-Required (canonical workflow only): run `created_at` to `Platform / Required` `completed_at`, p50/p95, over every
  Required completion; also split into success in a run that was not cancelled (`required_success_*`, the rendered
  column), failure in such a run (`required_failure_n`, a failed assertion), and Required in a cancelled run
  (`required_in_cancelled_runs`, which reports failure because of the cancellation, not an assertion).

Jobs are read with `filter=latest`, so a re-run run's job-min, queue and to-Required figures cover only its
latest attempt; earlier attempts' runner time is not counted. `rerun_runs` counts such runs (`run_attempt` > 1) and
the table says so under the row; `attempt_unknown_runs` counts runs saved without `run_attempt`.

Percentiles are nearest-rank. Billing (`/timing`) is not used: it reports 0 ms for these runs.

Each GET is retried, within a hard cap, on transient failures: 5xx, network errors and timeouts get exponential
backoff (a body cut off mid-transfer counts as a network error). GitHub's primary and secondary rate-limit responses (403/429) wait for `retry-after`, then
`x-ratelimit-reset`, then at least a minute. A wait longer than the cap raises instead of sleeping, so the limit is
never bypassed. Every other 4xx is fatal at once.

Runs are listed without the API's `status=completed` filter and kept when `status == "completed"`. The filtered list
has been seen to omit completed runs that the unfiltered list returns (#968).

`--save FILE` keeps the fetched runs and jobs; `--from FILE` recomputes from such a file with no network, so a
posted baseline can be reproduced exactly. Stdlib only.
"""
import argparse
from datetime import datetime, timezone
import http.client
import json
import math
import os
from pathlib import Path
import sys
import time
import urllib.error
import urllib.request

WORKFLOWS = ("platform-ci.yml", "dependency-security.yml", "platform-dependency-security.yml", "platform-docker.yml",
             "service-contracts.yml")
EVENTS = ("pull_request", "push")
REQUIRED = "Platform / Required"
API = "https://api.github.com"
ATTEMPTS = 5            # total tries per GET
MAX_WAIT = 900          # seconds; a single required wait above this raises instead of sleeping
TRANSIENT = {500, 502, 503, 504}


def parse(stamp):
    return datetime.fromisoformat(stamp.replace("Z", "+00:00")) if stamp else None


def minutes(start, end):
    start, end = parse(start), parse(end)
    return None if start is None or end is None else (end - start).total_seconds() / 60


def nearest_rank(values, percent):
    ordered = sorted(values)
    if not ordered:
        return None
    return ordered[max(1, math.ceil(percent / 100 * len(ordered))) - 1]


def allocated(job):
    """Whether a job got a runner: True, False, or None when the record predates the runner fields (#968).

    A job cancelled before allocation has `runner_id` 0 or null, no `runner_name` and no steps; its `started_at` is its
    creation time, so `completed_at - started_at` is time spent waiting to be cancelled, not runner time."""
    if not any(key in job for key in ("runner_id", "runner_name", "steps")):
        return None
    return bool(job.get("runner_id") or job.get("runner_name") or job.get("steps"))


def _timed(job):
    value = minutes(job.get("started_at"), job.get("completed_at"))
    return value if value is not None and value >= 0 else None


def job_minutes(jobs):
    """Runner minutes: non-skipped jobs with both times that got a runner (or whose allocation is not recorded)."""
    total = 0.0
    for job in jobs:
        if job.get("conclusion") == "skipped" or allocated(job) is False:
            continue
        value = _timed(job)
        if value is not None:
            total += value
    return total


def summarize(runs):
    """One row of the baseline table from runs that each carry their `jobs`."""
    wall, queue, required, active, cancelled_minutes, cancelled = [], [], [], 0.0, 0.0, 0
    required_success, required_failure_concluded, required_in_cancelled = [], 0, 0
    unallocated, unallocated_wall, unknown, blank = 0, 0.0, 0, 0
    reruns = sum(1 for run in runs if (run.get("run_attempt") or 1) > 1)
    attempt_unknown = sum(1 for run in runs if "run_attempt" not in run)
    first = min((run["created_at"] for run in runs), default=None)
    for run in runs:
        wall.append(minutes(run["created_at"], run["updated_at"]))
        used = job_minutes(run["jobs"])
        active += used
        if run.get("conclusion") == "cancelled":
            cancelled += 1
            cancelled_minutes += used
        for job in run["jobs"]:
            if job.get("conclusion") == "skipped":
                continue
            state = allocated(job)
            if state is None:
                unknown += 1
            if _timed(job) is None:
                blank += 1  # a missing or reversed start/finish: no minutes, no queue sample
            if state is False:
                unallocated += 1
                unallocated_wall += _timed(job) or 0.0
                continue
            if not job.get("started_at"):
                continue
            if job.get("name") == REQUIRED:
                if job.get("completed_at"):
                    required.append(minutes(run["created_at"], job["completed_at"]))
                    if run.get("conclusion") == "cancelled":
                        required_in_cancelled += 1  # Required reports failure because its run was cancelled, not an assertion
                    elif job.get("conclusion") == "success":
                        required_success.append(minutes(run["created_at"], job["completed_at"]))
                    else:
                        required_failure_concluded += 1
                continue
            queue.append(minutes(run["created_at"], job["started_at"]))
    r2 = lambda value: None if value is None else round(value, 2)
    return {"runs": len(runs), "from": first, "wall_p50": r2(nearest_rank(wall, 50)), "wall_p95": r2(nearest_rank(wall, 95)),
            "job_min": round(active, 1), "cancelled_runs": cancelled, "cancelled_job_min": round(cancelled_minutes, 1),
            "queue_p50": r2(nearest_rank(queue, 50)), "queue_p95": r2(nearest_rank(queue, 95)), "queue_n": len(queue),
            "required_p50": r2(nearest_rank(required, 50)), "required_p95": r2(nearest_rank(required, 95)), "required_n": len(required),
            "required_success_p50": r2(nearest_rank(required_success, 50)), "required_success_p95": r2(nearest_rank(required_success, 95)),
            "required_success_n": len(required_success), "required_failure_n": required_failure_concluded,
            "required_in_cancelled_runs": required_in_cancelled,
            "unallocated_jobs": unallocated, "unallocated_wall_min": round(unallocated_wall, 1),
            "allocation_unknown_jobs": unknown, "blank_time_jobs": blank,
            "rerun_runs": reruns, "attempt_unknown_runs": attempt_unknown}


def baseline(data):
    return {workflow: {event: summarize(runs) for event, runs in events.items()} for workflow, events in data["workflows"].items()}


def _rate_limit_wait(error, now):
    """Seconds GitHub asks us to wait for a 403/429 rate-limit response, or None if it is not one."""
    if error.code not in (403, 429):
        return None
    headers = error.headers or {}
    retry_after = headers.get("retry-after")
    if retry_after is not None:
        try:
            return max(0.0, float(retry_after))
        except ValueError:
            pass
    if headers.get("x-ratelimit-remaining") == "0" and headers.get("x-ratelimit-reset"):
        return max(0.0, float(headers["x-ratelimit-reset"]) - now)
    try:
        body = error.read().decode("utf-8", "replace").lower()
    except Exception:  # noqa: BLE001 - an unreadable body is simply not a rate-limit signal
        body = ""
    return 60.0 if "rate limit" in body else None


def _get(path, token, opener=urllib.request.urlopen, sleep=time.sleep, clock=time.time, attempts=ATTEMPTS, max_wait=MAX_WAIT):
    request = urllib.request.Request(API + path, headers={"Accept": "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28",
                                                         **({"Authorization": f"Bearer {token}"} if token else {})})
    for attempt in range(1, attempts + 1):
        try:
            with opener(request, timeout=60) as response:
                return json.load(response)
        except urllib.error.HTTPError as error:
            wait = _rate_limit_wait(error, clock())
            if wait is None:
                if error.code not in TRANSIENT:
                    raise
                wait = 2 ** (attempt - 1)
            elif wait > max_wait:
                raise
            if attempt == attempts:
                raise
        except (urllib.error.URLError, TimeoutError, ConnectionError, http.client.IncompleteRead):
            if attempt == attempts:
                raise
            wait = 2 ** (attempt - 1)
        print(f"retry {attempt}/{attempts - 1} in {wait:.0f}s: {path}", file=sys.stderr)
        sleep(wait)
    raise AssertionError("unreachable")


def fetch(repo, count, token, get=_get):
    """Latest `count` completed runs per workflow and event, each with its latest-attempt jobs."""
    data = {"repo": repo, "fetched_at": datetime.now(timezone.utc).replace(microsecond=0).isoformat().replace("+00:00", "Z"), "runs_per_event": count, "workflows": {}}
    for workflow in WORKFLOWS:
        data["workflows"][workflow] = {}
        for event in EVENTS:
            runs, seen, page = [], set(), 1
            while len(runs) < count:
                batch = get(f"/repos/{repo}/actions/workflows/{workflow}/runs?event={event}&per_page=100&page={page}", token)
                items = batch.get("workflow_runs", [])
                if not items:
                    break
                for item in items:  # completed only; page drift can repeat a run on the next page
                    if item.get("status") == "completed" and item["id"] not in seen:
                        seen.add(item["id"])
                        runs.append(item)
                page += 1
            kept = []
            for run in runs[:count]:
                jobs, page = [], 1
                while True:
                    batch = get(f"/repos/{repo}/actions/runs/{run['id']}/jobs?filter=latest&per_page=100&page={page}", token)
                    jobs.extend(batch.get("jobs", []))
                    if len(jobs) >= batch.get("total_count", 0) or not batch.get("jobs"):
                        break
                    page += 1
                kept.append({key: run.get(key) for key in ("id", "event", "head_sha", "created_at", "updated_at", "conclusion", "run_attempt")}
                            | {"jobs": [{key: job.get(key) for key in ("id", "name", "conclusion", "created_at", "started_at", "completed_at",
                                                                       "runner_id", "runner_name")}
                                      | {"steps": len(job.get("steps") or [])} for job in jobs]})
            data["workflows"][workflow][event] = kept
    return data


def render(table):
    out = ["| Workflow | Event | Runs | Wall p50/p95 | Job-min | Cancelled runs (job-min) | Queue p50/p95 "
           "| Run → successful Required p50/p95 (n; failed; in cancelled runs) | Unallocated jobs (wall-min) |",
           "|---|---|---|---|---|---|---|---|---|"]
    for workflow, events in table.items():
        for event, row in events.items():
            dash = lambda value: "-" if value is None else value
            required = (f"{dash(row['required_success_p50'])}/{dash(row['required_success_p95'])} ({row['required_success_n']}; "
                        f"{row['required_failure_n']}; {row['required_in_cancelled_runs']})" if row["required_n"] else "-")
            unallocated = (f"unknown ({row['allocation_unknown_jobs']} jobs)" if row["allocation_unknown_jobs"]
                           else f"{row['unallocated_jobs']} ({row['unallocated_wall_min']})")
            out.append(f"| {workflow} | {event} | {row['runs']} | {row['wall_p50']}/{row['wall_p95']} | {row['job_min']} | "
                       f"{row['cancelled_runs']} ({row['cancelled_job_min']}) | {row['queue_p50']}/{row['queue_p95']} | {required} | "
                       f"{unallocated} |")
    notes = [f"- {workflow} {event}: {row['rerun_runs']} re-run runs; their figures cover the latest attempt only."
             for workflow, events in table.items() for event, row in events.items() if row.get("rerun_runs")]
    return "\n".join(out + ([""] + notes if notes else []))


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--repo", default="GenerativeFinance/gefi")
    parser.add_argument("--runs", type=int, default=300)
    parser.add_argument("--from", dest="source", help="recompute from a file written by --save (no network)")
    parser.add_argument("--save", help="write the fetched runs and jobs here")
    parser.add_argument("--json", action="store_true")
    args = parser.parse_args(argv)
    if args.source:
        data = json.loads(Path(args.source).read_text())
    else:
        data = fetch(args.repo, args.runs, os.environ.get("GITHUB_TOKEN") or os.environ.get("GH_TOKEN"))
        if args.save:
            Path(args.save).write_text(json.dumps(data) + "\n")
    table = baseline(data)
    print(json.dumps(table, indent=2) if args.json else render(table))
    return 0


if __name__ == "__main__":
    sys.exit(main())
