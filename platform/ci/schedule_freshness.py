"""Did each scheduled workflow run at its last tick? (#970, report only.)

A schedule that never fires looks exactly like one that fires and passes, unless someone asks for the run. This
reads each workflow's `schedule: - cron:` lines, works out the most recent tick at or before `--now` minus a grace
period (GitHub starts scheduled runs late, sometimes by hours), and looks for a `schedule` run created at or after
that tick in a saved runs listing. It does not depend on the schedule itself: it is run on demand, from any event.

Per cron line: `fresh` (a run exists for the last tick; its conclusion is reported as is), `missed` (none),
`not_due` (no tick yet inside the window) or `unsupported_cron` (a field form this reader does not evaluate; never
read as fresh). Exit 0 unless `--fail-on-missed` is given and something is missed or unsupported.

Runs input: a JSON object {workflow file name: GitHub's `/actions/workflows/<file>/runs?event=schedule` response},
saved with GET requests only, e.g.
  gh api "repos/OWNER/REPO/actions/workflows/codeql.yml/runs?event=schedule&per_page=20"
Stdlib only.
"""
import argparse
from datetime import datetime, timedelta, timezone
import json
from pathlib import Path
import re
import sys

WORKFLOWS = Path(__file__).resolve().parents[2] / ".github" / "workflows"
_CRON = re.compile(r"""^\s*-\s*cron:\s*["']?(?P<expr>[^"'#]+?)["']?\s*(?:#.*)?$""")
_NUMBER = re.compile(r"^\d+$")


def crons(text):
    """Cron expressions under a workflow's `schedule:` key, in order."""
    found, inside = [], False
    for line in text.splitlines():
        stripped = line.strip()
        if stripped.startswith("schedule:"):
            inside = True
            continue
        if inside:
            match = _CRON.match(line)
            if match:
                found.append(match["expr"].strip())
            elif stripped and not stripped.startswith("#"):
                inside = False
    return found


def _field(value, low, high):
    """The set a cron field names, for `*`, a number or a comma list of numbers; None for other forms."""
    if value == "*":
        return set(range(low, high + 1))
    parts = value.split(",")
    if not all(_NUMBER.match(part) and low <= int(part) <= high for part in parts):
        return None
    return {int(part) for part in parts}


def parse(expr):
    """(minutes, hours, days, months, weekdays, either) for a supported cron expression, else None."""
    fields = expr.split()
    if len(fields) != 5:
        return None
    sets = (_field(fields[0], 0, 59), _field(fields[1], 0, 23), _field(fields[2], 1, 31), _field(fields[3], 1, 12),
            _field(fields[4], 0, 7))
    if None in sets:
        return None
    # cron: when both day-of-month and day-of-week are restricted, either may match.
    return (*sets[:4], {d % 7 for d in sets[4]}, fields[2] != "*" and fields[4] != "*")


def last_tick(expr, before):
    """The latest minute <= `before` (UTC) that `expr` fires at, within 8 days; None if none or unsupported."""
    parsed = parse(expr)
    if parsed is None:
        return None
    minute, hour, day, month, weekday, either = parsed
    moment = before.replace(second=0, microsecond=0)
    for _ in range(8 * 24 * 60):
        cron_weekday = (moment.weekday() + 1) % 7  # Monday is 1, Sunday 0
        days = (moment.day in day or cron_weekday in weekday) if either else (moment.day in day and cron_weekday in weekday)
        if moment.minute in minute and moment.hour in hour and moment.month in month and days:
            return moment
        moment -= timedelta(minutes=1)
    return None


def _time(value):
    return datetime.fromisoformat(value.replace("Z", "+00:00"))


def assess(workflows, runs, now, grace=timedelta(hours=6)):
    rows = []
    for path in sorted(Path(workflows).glob("*.y*ml")):
        for expr in crons(path.read_text()):
            row = {"workflow": path.name, "cron": expr}
            tick = last_tick(expr, now - grace)
            if tick is None:
                row["status"] = "unsupported_cron" if parse(expr) is None else "not_due"
                rows.append(row)
                continue
            row["tick"] = tick.strftime("%Y-%m-%dT%H:%MZ")
            listed = (runs.get(path.name) or {}).get("workflow_runs") or []
            after = sorted((r for r in listed if r.get("event") == "schedule" and _time(r["created_at"]) >= tick),
                           key=lambda r: r["created_at"])
            if after:
                first = after[0]
                row.update(status="fresh", run_id=first.get("id"), created_at=first["created_at"],
                           run_status=first.get("status"), conclusion=first.get("conclusion"),
                           delay_minutes=round((_time(first["created_at"]) - tick).total_seconds() / 60, 1))
            else:
                row["status"] = "missed"
                earlier = sorted((r for r in listed if r.get("event") == "schedule"), key=lambda r: r["created_at"])
                if earlier:
                    row["last_run"] = {"id": earlier[-1].get("id"), "created_at": earlier[-1]["created_at"],
                                       "conclusion": earlier[-1].get("conclusion")}
                if path.name not in runs:
                    row["note"] = "no runs listing was given for this workflow"
            rows.append(row)
    return rows


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("runs", type=Path, help="saved runs listings (see the module docstring)")
    parser.add_argument("--workflows", type=Path, default=WORKFLOWS)
    parser.add_argument("--now", help="ISO time, default the current UTC time")
    parser.add_argument("--grace-hours", type=float, default=6.0)
    parser.add_argument("--fail-on-missed", action="store_true")
    args = parser.parse_args(argv)
    now = _time(args.now) if args.now else datetime.now(timezone.utc)
    rows = assess(args.workflows, json.loads(args.runs.read_text()), now, timedelta(hours=args.grace_hours))
    print(json.dumps({"now": now.strftime("%Y-%m-%dT%H:%MZ"), "grace_hours": args.grace_hours, "schedules": rows}, indent=2))
    bad = [row for row in rows if row["status"] in ("missed", "unsupported_cron")]
    return 1 if args.fail_on_missed and bad else 0


if __name__ == "__main__":
    sys.exit(main())
