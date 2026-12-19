"""Which browser checks run, for a pull request and for the nightly run (#1230; S02-T19). Informational only.

`pr`: from the changed paths of the tested event (the `changes` job's `ci-results/changes.json`, see `lane_gate.py`),
decide whether the browser job applies. When it applies it runs the built-preview smoke and the five journeys once,
plus each edited url browser check (up to `MAX_CHANGED_CHECKS`). An edited check that cannot run here is named with
its reason, never dropped. A missing, failed or unreadable changes report, or a range that is not known (`full`),
applies everything: an unknown change is never "no browser check needed".

`nightly`: the informational coverage inventory. It lists the batches the nightly run would run (`matrix`), what is
skipped and why, browser checks with no inventory row (`unlisted`, never counted as covered), rows whose script is
gone, rows due for review, and how old the previous nightly report is. Freshness is read from that previous report,
not from the schedule (scheduled runs here are irregular, #1230 step 3).

Neither command dispatches a run, writes `last_true_pass`, or fails: both exit 0 and only write JSON (and
`applies=true|false` to `$GITHUB_OUTPUT` for `pr`). Nothing here is part of `Platform / Required`.

    python3 platform/ci/browser/selection.py pr --changes ci-results/changes.json --output browser-selection.json
    python3 platform/ci/browser/selection.py nightly --previous last-nightly.json --output browser-nightly.json
"""
import argparse
from datetime import date, datetime, timezone
import json
import os
from pathlib import Path
import sys

sys.path.insert(0, str(Path(__file__).resolve().parent))
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import inventory  # noqa: E402
from merge_applicability import matches  # noqa: E402

SCHEMA = "gefi.browser-selection/v1"
NIGHTLY_SCHEMA = "gefi.browser-nightly-inventory/v1"
JOURNEYS = inventory.JOURNEYS
WEB_SCRIPTS = "platform/apps/web/scripts/"
MAX_CHANGED_CHECKS = 6
STALE_AFTER_HOURS = 36
# GitHub filter rules (merge_applicability.matches): the last matching pattern decides, `!` excludes.
PR_PATHS = (
    "platform/apps/web/**",
    "platform/packages/schemas/**",  # the web app's API contracts
    "platform/contracts/**",
    "platform/ci/browser/**",
    "platform/infra/pages/**",
    "platform/package.json",
    "platform/pnpm-lock.yaml",
    "platform/pnpm-workspace.yaml",
    ".github/workflows/browser-ci.yml",
    "!platform/apps/web/docs/**",
    "!platform/apps/web/**/*.md",
)


def affected(paths, rows=None, full=None):
    rows = inventory.load()["scripts"] if rows is None else rows
    matched = sorted(path for path in paths if matches(path, PR_PATHS))
    applies = bool(full) or bool(matched)
    if full:
        reason = f"applies: full validation ({full})"
    elif matched:
        reason = f"applies: {len(matched)} of {len(paths)} changed paths reach the web app"
    else:
        reason = f"not applicable (0 of {len(paths)} changed paths reach the web app)"
    by_name = {row["script"]: row for row in rows}
    run, not_run = [], []
    edited = sorted({p[len(WEB_SCRIPTS):] for p in matched if p.startswith(WEB_SCRIPTS) and p.endswith(inventory.SUFFIX)
                     and "/" not in p[len(WEB_SCRIPTS):]})
    for name in edited:
        row = by_name.get(name)
        if row is None:
            not_run.append({"script": name, "reason": "no inventory row"})
        elif row.get("batch") == "pr-journeys":
            continue  # runs as a journey anyway
        elif not row.get("batch"):
            not_run.append({"script": name, "reason": f"skipped: {row.get('skip_reason')}"})
        elif row.get("runner") != "url":
            not_run.append({"script": name, "reason": f"runner {row.get('runner')}: nightly batch {row['batch']}"})
        elif len(run) >= MAX_CHANGED_CHECKS:
            not_run.append({"script": name, "reason": f"over the cap of {MAX_CHANGED_CHECKS} edited checks per run"})
        else:
            run.append(name)
    return {"schema": SCHEMA, "informational": True, "applies": applies, "reason": reason, "matched": matched,
            **({"full": full} if full else {}), "preview_smoke": applies, "journeys": list(JOURNEYS) if applies else [],
            "changed_checks": run, "changed_checks_not_run": not_run}


def _parse_time(value):
    try:
        return datetime.strptime(value, "%Y-%m-%dT%H:%M:%SZ").replace(tzinfo=timezone.utc)
    except (TypeError, ValueError):
        return None


def nightly(rows, on_disk, now, previous=None):
    on_disk, listed = set(on_disk), {row["script"] for row in rows}
    batches, skipped, review_due = {}, [], []
    for row in sorted(rows, key=lambda r: r["script"]):
        if row["script"] not in on_disk:
            continue
        if row.get("batch") and row["batch"] != "pr-journeys":
            batches.setdefault(row["batch"], []).append(row["script"])
        elif not row.get("batch"):
            skipped.append({"script": row["script"], "reason": row.get("skip_reason") or "no batch and no skip reason"})
        review = row.get("next_review")
        if review and str(review) <= now.date().isoformat():
            review_due.append(row["script"])
    present = [row for row in rows if row["script"] in on_disk]
    coverage = {"scripts_on_disk": len(on_disk),
                "pr": sum(1 for row in present if row.get("batch") == "pr-journeys"),
                "nightly": sum(len(scripts) for scripts in batches.values()),
                "skipped": len(skipped), "unlisted": len(on_disk - listed),
                "with_ci_pass": sum(1 for row in present if row.get("last_true_pass")),
                "owner_unassigned": sum(1 for row in present if str(row.get("owner", "")).startswith("unassigned"))}
    age, freshness = None, "unknown: no previous report"
    if previous is not None:
        then = _parse_time(previous.get("generated_at")) if isinstance(previous, dict) else None
        if then is None:
            freshness = "unknown: previous report unreadable"
        else:
            age = int((now - then).total_seconds())
            hours = age // 3600
            freshness = "fresh" if hours <= STALE_AFTER_HOURS else \
                f"stale: previous report is {hours} h old (limit {STALE_AFTER_HOURS} h)"
    return {"schema": NIGHTLY_SCHEMA, "informational": True, "generated_at": now.strftime("%Y-%m-%dT%H:%M:%SZ"),
            "matrix": [{"batch": batch, "scripts": scripts} for batch, scripts in sorted(batches.items())],
            "skipped": skipped, "unlisted": sorted(on_disk - listed), "rows_without_script": sorted(listed - on_disk),
            "review_due": review_due, "coverage": coverage, "previous_run_age_seconds": age, "freshness": freshness}


def _read(path):
    try:
        return json.loads(Path(path).read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return None


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    sub = parser.add_subparsers(dest="command", required=True)
    pr = sub.add_parser("pr")
    pr.add_argument("--changes", required=True, help="the changes job's changes.json")
    pr.add_argument("--output")
    night = sub.add_parser("nightly")
    night.add_argument("--previous", help="the previous nightly report, for its age")
    night.add_argument("--output")
    args = parser.parse_args(argv)
    rows = inventory.load()["scripts"]
    if args.command == "pr":
        changes = _read(args.changes)
        if not isinstance(changes, dict) or not isinstance(changes.get("paths", []), list):
            report = affected([], rows, full="changes report unreadable")
        elif changes.get("error"):
            report = affected([], rows, full="changes report failed")
        else:
            report = affected(changes.get("paths", []), rows, full=changes.get("full"))
        if os.environ.get("GITHUB_OUTPUT"):
            with open(os.environ["GITHUB_OUTPUT"], "a", encoding="utf-8") as handle:
                handle.write(f"applies={'true' if report['applies'] else 'false'}\n")
    else:
        previous = _read(args.previous) if args.previous else None
        if args.previous and previous is None:
            previous = {}
        report = nightly(rows, inventory.scripts(), datetime.now(timezone.utc), previous)
    text = json.dumps(report, indent=2) + "\n"
    if args.output:
        Path(args.output).write_text(text, encoding="utf-8")
    else:
        sys.stdout.write(text)
    return 0


if __name__ == "__main__":
    sys.exit(main())
