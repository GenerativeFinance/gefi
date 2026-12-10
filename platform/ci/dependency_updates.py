"""Dependency update and advisory schedules stay as agreed (#970 scopes 4-5).

`.github/dependabot.yml` must hold exactly one update entry: `github-actions`, weekly, one group matching every
action, with `exclude-paths` equal to the four native workflows in NATIVE_TRACK. Their references are now
pinned too (action_pins.EXEMPT is empty), but their updates stay with the native track, so the exclusion is kept. Both
dependency-security workflows must keep their pull_request, push and dispatch triggers and `contents: read`. Each
must add one weekly `schedule:` cron and a concurrency group that keeps a scheduled run apart from push runs on
the same ref.

These are offline checks of the files. Whether GitHub accepts the Dependabot file and actually fires the schedules
is only shown by the first Dependabot and scheduled runs on main.

Stdlib only, in the same text-reading style as workflow_bounds.py.
"""
import json
from pathlib import Path
import re
import sys


REPOSITORY = Path(__file__).resolve().parents[2]
WORKFLOWS = ("dependency-security.yml", "platform-dependency-security.yml")
NATIVE_TRACK = ("admitted-native-artifact.yml", "durable-native-job.yml", "native-resource-limits.yml",
                "native-service-distribution.yml")
_WEEKLY = re.compile(r"^(?P<minute>[0-5]?\d) (?P<hour>[01]?\d|2[0-3]) \* \* (?P<day>[0-6])$")


def _items(text, key, indent):
    """The `- value` items directly under `<indent>key:`."""
    lines = text.splitlines()
    for index, line in enumerate(lines):
        if line == " " * indent + key + ":":
            items = []
            for following in lines[index + 1:]:
                stripped = following.strip()
                if not stripped or stripped.startswith("#"):
                    continue
                if len(following) - len(following.lstrip()) <= indent and not stripped.startswith("- "):
                    break
                if stripped.startswith("- "):
                    items.append(stripped[2:].strip().strip("'\""))
                elif len(following) - len(following.lstrip()) <= indent:
                    break
            return items
    return None


def dependabot_problems(text, workflows_dir):
    problems = []
    if not re.search(r"(?m)^version: 2\s*$", text):
        problems.append("dependabot.yml: version must be 2")
    ecosystems = re.findall(r"(?m)^  - package-ecosystem: *[\"']?([\w-]+)", text)
    if ecosystems != ["github-actions"]:
        problems.append(f"dependabot.yml: expected exactly one github-actions entry, found {ecosystems}")
    if not re.search(r"(?m)^    directory: *[\"']?/[\"']?\s*$", text):
        problems.append("dependabot.yml: github-actions must scan directory /")
    if not re.search(r"(?m)^      interval: *[\"']?weekly[\"']?\s*$", text):
        problems.append("dependabot.yml: interval must be weekly")
    groups = re.findall(r"(?m)^      ([\w-]+):\s*$", text.split("    groups:", 1)[1]) if "    groups:" in text else []
    patterns = _items(text, "patterns", 8)
    if len(groups) < 1 or patterns != ["*"]:
        problems.append("dependabot.yml: updates must be grouped by one group with patterns ['*']")
    excluded = _items(text, "exclude-paths", 4)
    expected = sorted(f".github/workflows/{name}" for name in NATIVE_TRACK)
    if sorted(excluded or []) != expected:
        problems.append(f"dependabot.yml: exclude-paths {sorted(excluded or [])} must equal the native workflows {expected}")
    for path in excluded or []:
        if not (Path(workflows_dir).parent.parent / path).is_file():
            problems.append(f"dependabot.yml: excluded {path} does not exist")
    return problems


def workflow_problems(name, text):
    problems = []
    on = text.split("\non:\n", 1)[1].split("\npermissions:", 1)[0] if "\non:\n" in text else ""
    for trigger in ("pull_request", "push", "workflow_dispatch"):
        if not re.search(rf"(?m)^  {trigger}:", on):
            problems.append(f"{name}: lost its {trigger} trigger")
    crons = re.findall(r"(?m)^    - cron: *[\"']([^\"']+)[\"']\s*$", on)
    if not re.search(r"(?m)^  schedule:\s*$", on) or len(crons) != 1:
        problems.append(f"{name}: needs exactly one schedule cron, found {crons}")
    elif not _WEEKLY.match(crons[0]):
        problems.append(f"{name}: cron {crons[0]!r} is not one fixed weekly time")
    if not re.search(r"(?m)^permissions:\n  contents: read\s*$", text):
        problems.append(f"{name}: top-level permissions must stay contents: read")
    group = re.search(r"(?m)^concurrency:\n(?:  #.*\n)*  group: (?P<group>.+)$", text)
    if not group or "github.event_name" not in group["group"]:
        problems.append(f"{name}: the concurrency group must separate scheduled runs from push runs (github.event_name)")
    return problems


def check(repository=REPOSITORY):
    repository = Path(repository)
    workflows = repository / ".github" / "workflows"
    config = repository / ".github" / "dependabot.yml"
    problems = dependabot_problems(config.read_text(), workflows) if config.is_file() else [".github/dependabot.yml is missing"]
    crons = {}
    for name in WORKFLOWS:
        path = workflows / name
        if not path.is_file():
            problems.append(f"{name} is missing")
            continue
        text = path.read_text()
        problems += workflow_problems(name, text)
        found = re.findall(r"(?m)^    - cron: *[\"']([^\"']+)[\"']\s*$", text)
        crons[name] = found[0] if found else None
    return {"status": "failed" if problems else "passed", "problems": problems, "schedules": crons,
            "evidence": "offline file check only; the first Dependabot run and scheduled runs on main are the live evidence"}


def main(argv=None):
    result = check()
    print(json.dumps(result, indent=2))
    return 1 if result["problems"] else 0


if __name__ == "__main__":
    sys.exit(main())
