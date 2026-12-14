"""Offline comparison of main-push cancellation alternatives from an `actions_baseline.py --save` file (#968 scope 7).

No network. Reads the canonical workflow's push runs (default `platform-ci.yml`) and reports:

observed (what the saved runs show):
- heads: distinct `head_sha` of push runs, in order of their first run. With `--first-parent FILE` (oldest first,
  e.g. `git rev-list --first-parent --reverse origin/main`), first-parent commits inside the sampled range with no
  run at all are added as uncovered heads and listed as `missing` (heads not on that list are left out);
- covered: heads with at least one run that concluded `success` or `failure` (a rerun or duplicate run of the
  same head counts once; a run id listed twice, as page drift can do, counts once);
- superseded: `cancelled` runs; wait: for an uncovered head with a run, minutes from its first run's creation to
  `Platform / Required` completion of the next covered head's first concluded run; push -> first covering Required:
  the same for every head, covered heads measured to their own first concluded run. A head with no retained run, or
  whose covering run has no Required completion, has no time and is counted under `time_unknown`; heads after the
  last result are `trailing_uncovered`;
- job-min of concluded and cancelled runs, as in actions_baseline.py.

simulated (same push times; each run's duration to Required and its job-min are drawn together from one observed
concluded run, over `--seeds` seeds; the median seed and the 5th-95th percentile range are reported):
- `cancel-in-progress`: a new push cancels the running run (the current policy). Used to check the model
  against the observed numbers;
- `supersede-pending`: the group is kept with `cancel-in-progress: false`. GitHub then keeps one running and one
  pending run per group, and a newer push replaces the pending one;
- `run-all`: no group, every push runs to completion.

`--write-input FILE` writes the sanitized compact input (run id, head, created, conclusion, Required completion,
job-min; plus the first-parent span) that the comparison needs, so a posted result can be committed and reproduced.

A cancelled run is charged job-min in proportion to the share of its duration that elapsed. Runner capacity is
treated as unlimited (no added queue), so `run-all` waits are a lower bound. Percentiles are nearest-rank.
"""
import argparse
import json
from pathlib import Path
import random
import sys

from actions_baseline import REQUIRED, allocated, job_minutes, minutes, nearest_rank, parse

SCHEMA = "gefi-968-cancellation-input/1"
POLICIES = ("cancel-in-progress", "supersede-pending", "run-all")
CONCLUDED = ("success", "failure")


def _required_done(run):
    if "required_completed_at" in run:  # compact input
        return run["required_completed_at"]
    for job in run.get("jobs", []):
        if job.get("name") == REQUIRED and job.get("completed_at") and job.get("conclusion") != "skipped":
            return job["completed_at"]
    return None


def _job_min(run):
    return run["job_min"] if "job_min" in run else job_minutes(run["jobs"])


def compact(data, workflow="platform-ci.yml", event="push", first_parent=None):
    """The fields this comparison reads, per run, with no job names, logs or actors (a sanitized, committable input)."""
    runs = push_runs(data, workflow, event)
    out = {"schema": SCHEMA, "workflow": workflow, "event": event, "repo": data.get("repo"), "fetched_at": data.get("fetched_at"),
           "runs": [{"id": run["id"], "head_sha": run["head_sha"], "created_at": run["created_at"], "conclusion": run.get("conclusion"),
                     "required_completed_at": _required_done(run), "job_min": _job_min(run)} for run in runs]}
    jobs = [job for run in runs for job in run.get("jobs", []) if job.get("conclusion") != "skipped"]
    if jobs and all(allocated(job) is not None for job in jobs):
        out["job_min_basis"] = "allocated"  # runner minutes only (#968); absent: recorded before runner fields were kept
    if first_parent:
        heads = {run["head_sha"] for run in runs}
        position = [i for i, sha in enumerate(first_parent) if sha in heads]
        if position:
            out["first_parent"] = first_parent[min(position):max(position) + 1]
    return out


def dump(source):
    """Compact input as JSON with one run (and one first-parent SHA) per line, for small reviewable diffs."""
    head = {key: value for key, value in source.items() if key not in ("runs", "first_parent")}
    lines = ["{" + json.dumps(head)[1:-1] + ","]
    lines.append('"runs": [\n' + ",\n".join(json.dumps(run) for run in source["runs"]) + "\n]" + ("," if "first_parent" in source else ""))
    if "first_parent" in source:
        lines.append('"first_parent": [\n' + ",\n".join(json.dumps(sha) for sha in source["first_parent"]) + "\n]")
    return "\n".join(lines) + "\n}\n"


def expand(source):
    """A compact input as the `--save` shape (runs carry `required_completed_at` and `job_min` instead of jobs)."""
    if source.get("schema") != SCHEMA:
        raise ValueError(f"not a {SCHEMA} file")
    runs = [dict(run, jobs=[]) for run in source["runs"]]
    return {"repo": source.get("repo"), "fetched_at": source.get("fetched_at"), "workflows": {source["workflow"]: {source["event"]: runs}}}


def push_runs(data, workflow="platform-ci.yml", event="push", since=None, until=None):
    """Runs of one workflow and event created in [since, until), each id once, oldest first."""
    seen, runs = set(), []
    for run in data["workflows"][workflow][event]:
        if (since and run["created_at"] < since) or (until and run["created_at"] >= until):
            continue
        if run["id"] not in seen:
            seen.add(run["id"])
            runs.append(run)
    return sorted(runs, key=lambda run: (run["created_at"], run["id"]))


def observed(runs, first_parent=None):
    by_head = {}
    for run in runs:
        by_head.setdefault(run["head_sha"], []).append(run)
    heads = list(by_head)  # insertion order = order of first run
    missing = []
    if first_parent:
        position = {sha: i for i, sha in enumerate(first_parent)}
        known = [h for h in heads if h in position]
        if known:
            lo, hi = min(position[h] for h in known), max(position[h] for h in known)
            span = first_parent[lo:hi + 1]
            missing = [sha for sha in span if sha not in by_head]
            heads = span
    covered, waits, to_required, pending = 0, [], [], []
    unknown = {"no_retained_run": 0, "no_required_completion": 0}  # heads whose time to a result cannot be measured
    first_created = {head: min(run["created_at"] for run in head_runs) for head, head_runs in by_head.items()}
    for head in heads:
        concluded = [run for run in by_head.get(head, []) if run.get("conclusion") in CONCLUDED]
        if not concluded:
            pending.append(head)
            continue
        covered += 1
        done = _required_done(min(concluded, key=lambda run: run["created_at"]))
        for waiting in pending + [head]:
            if waiting not in by_head:
                unknown["no_retained_run"] += 1
            elif not done:
                unknown["no_required_completion"] += 1
            else:
                value = minutes(first_created[waiting], done)
                to_required.append(value)
                if waiting != head:
                    waits.append(value)
        pending = []
    unknown["no_retained_run"] += sum(head not in by_head for head in pending)
    concluded_runs = [run for run in runs if run.get("conclusion") in CONCLUDED]
    cancelled_runs = [run for run in runs if run.get("conclusion") == "cancelled"]
    return {"runs": len(runs), "heads": len(heads), "covered": covered, "missing": missing,
            "superseded": len(cancelled_runs), "waits": waits, "to_required": to_required, "unknown": unknown,
            "trailing_uncovered": len(pending),
            "concluded_job_min": sum(_job_min(run) for run in concluded_runs),
            "cancelled_job_min": sum(_job_min(run) for run in cancelled_runs)}


def samples(runs):
    """(minutes to Required, job-min) of each observed concluded run that has a Required completion."""
    out = []
    for run in runs:
        done = _required_done(run)
        if run.get("conclusion") in CONCLUDED and done:
            out.append((minutes(run["created_at"], done), _job_min(run)))
    return out


def simulate(push_minutes, draws, policy):
    """One run of a policy. `push_minutes` ascending; `draws[i]` = (duration, job-min) for a run of push i."""
    n = len(push_minutes)
    finished = {}  # push index -> Required completion minute
    cost = 0.0
    if policy == "run-all":
        for i, t in enumerate(push_minutes):
            finished[i] = t + draws[i][0]
            cost += draws[i][1]
    elif policy == "cancel-in-progress":
        for i, t in enumerate(push_minutes):
            duration, job_min = draws[i]
            if i + 1 < n and push_minutes[i + 1] < t + duration:
                cost += job_min * (push_minutes[i + 1] - t) / duration if duration else 0.0
            else:
                finished[i] = t + duration
                cost += job_min
    elif policy == "supersede-pending":
        running_end, pending = None, None  # pending = index of the one queued push, if any
        for i, t in enumerate(push_minutes + [float("inf")]):
            while running_end is not None and running_end <= t:
                if pending is None:
                    running_end = None
                else:  # the pending run starts when the running one ends
                    running_end += draws[pending][0]
                    finished[pending] = running_end
                    cost += draws[pending][1]
                    pending = None
            if i == n:
                break
            if running_end is None:
                running_end = t + draws[i][0]
                finished[i] = running_end
                cost += draws[i][1]
            else:
                pending = i  # a newer push replaces the pending run
    else:
        raise ValueError(policy)
    waits, carry = [], []
    for i in range(n):
        if i in finished:
            waits.extend(finished[i] - push_minutes[j] for j in carry)
            carry = []
        else:
            carry.append(i)
    return {"covered": len(finished), "job_min": cost, "waits": waits, "own_waits": [finished[i] - push_minutes[i] for i in finished],
            "trailing_uncovered": len(carry)}


def compare(data, seeds=100, first_parent=None, workflow="platform-ci.yml", since=None, until=None):
    runs = push_runs(data, workflow, since=since, until=until)
    seen = observed(runs, first_parent)
    pool = samples(runs)
    if not pool:
        raise ValueError("no concluded run with a Required completion to draw durations from")
    by_head = {}
    for run in runs:
        by_head.setdefault(run["head_sha"], run["created_at"])
    origin = parse(min(by_head.values()))
    push_minutes = sorted((parse(stamp) - origin).total_seconds() / 60 for stamp in by_head.values())
    r2 = lambda value: None if value is None else round(value, 2)
    result = {"window": [runs[0]["created_at"], runs[-1]["created_at"]], "run_ids": [runs[0]["id"], runs[-1]["id"]],
              "observed": {"runs": seen["runs"], "heads": seen["heads"], "covered": seen["covered"],
                           "coverage": r2(seen["covered"] / seen["heads"]) if seen["heads"] else None,
                           "missing_heads": seen["missing"], "superseded_runs": seen["superseded"],
                           "wait_p50": r2(nearest_rank(seen["waits"], 50)), "wait_p95": r2(nearest_rank(seen["waits"], 95)),
                           "wait_n": len(seen["waits"]), "job_min": round(seen["concluded_job_min"] + seen["cancelled_job_min"], 1),
                           "cancelled_job_min": round(seen["cancelled_job_min"], 1),
                           "result_p50": r2(nearest_rank(seen["to_required"], 50)), "result_p95": r2(nearest_rank(seen["to_required"], 95)),
                           "result_n": len(seen["to_required"]), "time_unknown": seen["unknown"],
                           "trailing_uncovered": seen["trailing_uncovered"]},
              "draw_pool": {"runs": len(pool), "duration_p50": r2(nearest_rank([d for d, _ in pool], 50)),
                            "job_min_p50": r2(nearest_rank([j for _, j in pool], 50))},
              "simulated": {}}
    for policy in POLICIES:
        rows = []
        for seed in range(seeds):
            rng = random.Random(seed)
            draws = [rng.choice(pool) for _ in push_minutes]
            out = simulate(push_minutes, draws, policy)
            every = out["waits"] + out["own_waits"]  # push -> first Required result covering it
            rows.append({"covered": out["covered"], "job_min": out["job_min"],
                         "result_p50": nearest_rank(every, 50), "result_p95": nearest_rank(every, 95),
                         "uncovered_wait_p50": nearest_rank(out["waits"], 50), "uncovered_wait_p95": nearest_rank(out["waits"], 95)})
        summary = {"heads": len(push_minutes)}
        for key in ("covered", "job_min", "result_p50", "result_p95", "uncovered_wait_p50", "uncovered_wait_p95"):
            values = [row[key] for row in rows if row[key] is not None]
            summary[key] = [r2(nearest_rank(values, 5)), r2(nearest_rank(values, 50)), r2(nearest_rank(values, 95))]
        result["simulated"][policy] = summary
    return result


def render(result):
    seen = result["observed"]
    out = [f"Window {result['window'][0]} .. {result['window'][1]} (run ids {result['run_ids'][0]}..{result['run_ids'][1]})",
           f"Observed: {seen['covered']}/{seen['heads']} heads covered ({seen['coverage']}), {seen['superseded_runs']} superseded runs, "
           f"{len(seen['missing_heads'])} first-parent heads without a run; uncovered wait p50/p95 {seen['wait_p50']}/{seen['wait_p95']} "
           f"(n={seen['wait_n']}); push → first covering Required p50/p95 {seen['result_p50']}/{seen['result_p95']} (n={seen['result_n']}; "
           f"time unknown: {seen['time_unknown']['no_retained_run']} without a retained run, {seen['time_unknown']['no_required_completion']} "
           f"without a Required completion; {seen['trailing_uncovered']} uncovered after the last result); "
           f"{seen['job_min']} job-min ({seen['cancelled_job_min']} cancelled)",
           f"Draw pool: {result['draw_pool']['runs']} concluded runs, duration p50 {result['draw_pool']['duration_p50']} min, "
           f"job-min p50 {result['draw_pool']['job_min_p50']}",
           "",
           "| Policy | Heads covered (p5/p50/p95 over seeds) | Job-min | Push → first covering Required p50 | p95 | Uncovered wait p50 | p95 |",
           "|---|---|---|---|---|---|---|"]
    for policy, row in result["simulated"].items():
        fmt = lambda values: "/".join(str(value) for value in values) if values[0] is not None else "-"
        out.append(f"| {policy} | {fmt(row['covered'])} of {row['heads']} | {fmt(row['job_min'])} | {fmt(row['result_p50'])} | "
                   f"{fmt(row['result_p95'])} | {fmt(row['uncovered_wait_p50'])} | {fmt(row['uncovered_wait_p95'])} |")
    return "\n".join(out)


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("source", help=f"file written by actions_baseline.py --save, or a {SCHEMA} file")
    parser.add_argument("--first-parent", help="file of first-parent commit SHAs, oldest first (default: the compact input's own)")
    parser.add_argument("--seeds", type=int, default=100)
    parser.add_argument("--since", help="only runs created at or after this ISO time")
    parser.add_argument("--until", help="only runs created before this ISO time")
    parser.add_argument("--json", action="store_true")
    parser.add_argument("--write-input", help=f"write the {SCHEMA} form of the source here and stop")
    args = parser.parse_args(argv)
    data = json.loads(Path(args.source).read_text())
    first_parent = Path(args.first_parent).read_text().split() if args.first_parent else None
    if args.write_input:
        Path(args.write_input).write_text(dump(compact(data, first_parent=first_parent)))
        return 0
    if data.get("schema") == SCHEMA:
        first_parent = first_parent or data.get("first_parent")
        data = expand(data)
    result = compare(data, args.seeds, first_parent, since=args.since, until=args.until)
    print(json.dumps(result, indent=2) if args.json else render(result))
    return 0

if __name__ == "__main__":
    sys.exit(main())
