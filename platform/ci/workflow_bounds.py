"""Every GitHub Actions job must declare its own time bound (#67).

A job without `timeout-minutes` runs until GitHub's 360-minute default, so a hung install, audit or deploy can
hold a runner and leave a pull request waiting for hours. A job that only calls a reusable workflow (`uses:`)
is bounded by the called workflow's own jobs, which this check reads as separate files.

Stdlib only, in the same indentation-based style as main_protection.py, so it runs in every lane.
"""
from pathlib import Path
import json
import sys

WORKFLOWS = Path(__file__).resolve().parents[2] / ".github" / "workflows"
MAX_MINUTES = 180


def _indent(line):
    return len(line) - len(line.lstrip())


def _meaningful(line):
    return line.strip() and not line.lstrip().startswith("#")


def jobs(text):
    """Yield (job id, direct key -> value) for each job under the top-level `jobs:` mapping."""
    lines = text.splitlines()
    start = next((i for i, line in enumerate(lines) if line.rstrip() == "jobs:"), None)
    if start is None:
        return
    current, keys = None, {}
    for line in lines[start + 1:]:
        if not _meaningful(line):
            continue
        depth = _indent(line)
        if depth == 0:
            break
        if depth == 2:
            if current:
                yield current, keys
            current, keys = line.strip().rstrip(":").strip("'\""), {}
        elif depth == 4 and current and ":" in line:
            key, value = line.strip().split(":", 1)
            keys[key.strip("'\"")] = value.strip()
    if current:
        yield current, keys


def problems(workflows=WORKFLOWS, maximum=MAX_MINUTES):
    found = []
    files = sorted(Path(workflows).glob("*.y*ml"))
    if not files:
        return [f"no workflows found in {workflows}"]
    local_workflows = {f"./.github/workflows/{path.name}" for path in files}
    for path in files:
        listed = list(jobs(path.read_text()))
        if not listed:
            found.append(f"{path.name}: no jobs found")
        for job, keys in listed:
            if "uses" in keys:
                target = keys["uses"].split(" #", 1)[0].strip().strip("'\"")
                if target not in local_workflows:
                    found.append(f"{path.name}: job {job} calls a workflow with unverifiable time bounds: {target}")
                continue
            value = keys.get("timeout-minutes")
            if value is None:
                found.append(f"{path.name}: job {job} has no timeout-minutes")
            elif not value.isdigit() or not 1 <= int(value) <= maximum:
                found.append(f"{path.name}: job {job} timeout-minutes must be a literal 1..{maximum}, got {value!r}")
    return found


if __name__ == "__main__":
    found = problems(Path(sys.argv[1]) if len(sys.argv) > 1 else WORKFLOWS)
    print(json.dumps({"status": "failed" if found else "passed", "problems": found}, indent=2))
    sys.exit(1 if found else 0)
