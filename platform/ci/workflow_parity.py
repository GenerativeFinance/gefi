"""Duplicate-work parity matrix for platform CI (#968 scope 1).

Reads `workflow-parity.json` and the workflows it names, then prints one row per classified run step: what it
runs, whether it is still there, which canonical lane checks cover it and whether it could be removed. It exits 1
when the matrix and the workflows disagree in a way that could hide lost coverage:

- a run step in a scanned job that no row classifies (the matrix is incomplete);
- a `unique` step that is gone (it has no canonical equivalent, so removing it loses coverage);
- a `duplicate` step that is gone while its canonical equivalent is missing from the Required contract
  (`aggregate.MEASURED`/`COMMANDS` for a `pr`-tier lane), asserts less (exit code only versus counted tests) or
  runs on a different runtime than the removed step did.

A step whose `if:` is `github.event_name != 'pull_request'`, alone or as one operand of a top-level `&&` with no
`||` (optionally inside `${{ }}`), is removed from pull requests only and still runs on main pushes and
dispatches. It is held to the same rules as a removed step: allowed for a removable duplicate, a problem for a
unique step. Every other condition (`always()`, `!cancelled()`, matrix filters) counts as present, as before.

A row may name `requiredBy`: the `match` of another row in the same job that consumes its output (a built
binary, for example). It is not removable while that row still runs, and removing it anyway is a problem.

It reads files only. Removing anything is a separate, reviewed change (#968 scope 3-7).
"""
import argparse
import json
from pathlib import Path
import re
import sys

from workflow_bounds import WORKFLOWS, _indent, _meaningful

MATRIX = Path(__file__).resolve().with_name("workflow-parity.json")
PLATFORM = Path(__file__).resolve().parents[1]
STRENGTH = {"exit": 0, "counted": 1}
BLOCK_SCALARS = {"|", "|-", "|+", ">", ">-", ">+"}
PUSH_ONLY = re.compile(r"""^\(*\s*github\.event_name\s*!=\s*'pull_request'\s*\)*$""")


def skips_pull_requests(condition):
    """True when the condition can never hold on a pull_request event (see the module docstring)."""
    if not condition:
        return False
    text = condition.strip()
    if text.startswith("${{") and text.endswith("}}"):
        text = text[3:-2].strip()
    if "||" in text:
        return False
    return any(PUSH_ONLY.match(part.strip()) for part in text.split("&&"))


def job_blocks(text):
    """Job id -> its lines (indented under the top-level `jobs:` mapping)."""
    lines = text.splitlines()
    start = next((i for i, line in enumerate(lines) if line.rstrip() == "jobs:"), None)
    blocks, current = {}, None
    if start is None:
        return blocks
    for line in lines[start + 1:]:
        if _meaningful(line) and _indent(line) == 0:
            break
        if _meaningful(line) and _indent(line) == 2:
            current = line.strip().rstrip(":").strip("'\"")
            blocks[current] = []
        elif current:
            blocks[current].append(line)
    return blocks


def run_steps(lines):
    """Each `run:` step's command lines, in order. Block scalars give one command per non-empty line."""
    steps = []
    index = 0
    while index < len(lines):
        line = lines[index]
        match = re.match(r"^(\s*)(?:- )?run:\s*(.*)$", line)
        index += 1
        if not match:
            continue
        key_indent = len(match.group(1)) + (2 if line.lstrip().startswith("- ") else 0)
        value = match.group(2).strip()
        if not value:
            continue  # `defaults: run:` is a mapping, not a step.
        if value in BLOCK_SCALARS:
            body = []
            while index < len(lines) and (not lines[index].strip() or _indent(lines[index]) > key_indent):
                if lines[index].strip():
                    body.append(lines[index].strip())
                index += 1
            steps.append(body)
        else:
            if len(value) >= 2 and value[0] == value[-1] and value[0] in "'\"":
                value = value[1:-1]
            steps.append([value])
    return steps


def step_items(lines):
    """Each list item under the job's `steps:` key, as its own lines."""
    start = next((i for i, line in enumerate(lines) if line.strip() == "steps:"), None)
    if start is None:
        return []
    items, indent = [], None
    for line in lines[start + 1:]:
        if not _meaningful(line):
            if items:
                items[-1].append(line)
            continue
        if indent is None and line.lstrip().startswith("- "):
            indent = _indent(line)
        if indent is not None and _indent(line) < indent:
            break
        if _indent(line) == indent and line.lstrip().startswith("- "):
            items.append([line])
        elif items:
            items[-1].append(line)
    return items


def conditioned_steps(lines):
    """(commands, skipped on pull requests) for each run step, read item by item so an `if:` stays with its step."""
    out = []
    for item in step_items(lines):
        first = _indent(item[0]) + 2
        condition = next((re.match(r"^\s*(?:- )?if:\s*(.*)$", line).group(1).strip() for line in item
                          if re.match(r"^\s*(?:- )?if:", line) and (_indent(line) == first or line.lstrip().startswith("- if:"))),
                         None)
        if condition and len(condition) >= 2 and condition[0] == condition[-1] and condition[0] in "'\"":
            condition = condition[1:-1]
        for step in run_steps(item):
            out.append((step, skips_pull_requests(condition)))
    return out


def runtimes(lines, platform=PLATFORM):
    """Runtime name -> versions a job declares (setup actions, version files, explicit rustup installs)."""
    found = {"node": [], "python": [], "rust": []}
    for line in lines:
        text = line.strip()
        for key, name in (("node-version:", "node"), ("python-version:", "python")):
            if text.startswith(key):
                found[name].append(text.split(":", 1)[1].strip().strip("'\""))
        if text.startswith("node-version-file:"):
            path = PLATFORM.parent / text.split(":", 1)[1].strip().strip("'\"")
            found["node"].append(path.read_text().strip() if path.is_file() else f"unreadable {path.name}")
        rustup = re.search(r"rustup toolchain install (\S+)", text)
        if rustup:
            found["rust"].append(rustup.group(1).strip("'\""))
        action = re.search(r"uses:\s*dtolnay/rust-toolchain@(\S+)", text)
        if action:
            # cargo inside platform/ follows rust-toolchain.toml whatever the action installed.
            pinned = re.search(r'channel\s*=\s*"([^"]+)"', (platform / "rust-toolchain.toml").read_text())
            found["rust"].append(pinned.group(1) if pinned else action.group(1))
    return {name: versions for name, versions in found.items() if versions}


def covered(version, canonical):
    """The canonical runtime is equal or stricter: the same version, or an exact pin within the floating one."""
    return any(pin == version or pin.startswith(version + ".") for pin in canonical)


def canonical_contract():
    """(lane, check) -> assertion strength, for the checks Required counts on pull requests."""
    from aggregate import COMMANDS, MEASURED, required_lanes
    contract = {}
    for lane in required_lanes("pr"):
        for name in COMMANDS.get(lane, set()):
            contract[(lane, name)] = "exit"
        for name in MEASURED.get(lane, set()):
            contract[(lane, name)] = "counted"
    return contract


def _matches(row, commands):
    return any(command == row["match"] if row.get("exact") else row["match"] in command for command in commands)


def assess(workflows=WORKFLOWS, matrix=MATRIX, contract=None):
    spec = json.loads(Path(matrix).read_text())
    contract = canonical_contract() if contract is None else contract
    workflows = Path(workflows)
    canonical_jobs = job_blocks((workflows / spec["canonical"]["workflow"]).read_text())
    lane_runtimes = {lane: runtimes(lines) for lane, lines in canonical_jobs.items()}
    rows, problems, texts = [], [], {}
    for scanned in spec["jobs"]:
        path = workflows / scanned["workflow"]
        texts[scanned["workflow"]] = path.read_text() if path.is_file() else ""
    for scanned in spec["jobs"]:
        lines = job_blocks(texts[scanned["workflow"]]).get(scanned["job"])
        if lines is None:
            continue
        mine = [row for row in spec["rows"] if (row["workflow"], row["job"]) == (scanned["workflow"], scanned["job"])]
        for step in run_steps(lines):
            if not any(_matches(row, step) for row in mine):
                problems.append(f"{scanned['workflow']}:{scanned['job']}: unclassified run step {step[0]!r}; add it to workflow-parity.json")
    def runs_on_pull_requests(workflow, job, match):
        lines = job_blocks(texts.get(workflow, "")).get(job) or []
        commands = [command for step, skipped in conditioned_steps(lines) if not skipped for command in step]
        return any(match in command for command in commands)

    for row in spec["rows"]:
        lines = job_blocks(texts.get(row["workflow"], "")).get(row["job"]) or []
        steps = conditioned_steps(lines)
        present = _matches(row, [command for step, _ in steps for command in step])
        on_pull_requests = _matches(row, [command for step, skipped in steps if not skipped for command in step])
        where = f"{row['workflow']}:{row['job']}"
        entry = {"workflow": row["workflow"], "job": row["job"], "command": row["match"], "class": row["class"],
                 "present": present, "pullRequests": on_pull_requests,
                 "canonical": [f"{lane}/{name}" for lane, name in row.get("canonical", [])],
                 "removable": None, "note": row.get("note")}
        if row["class"] == "unique":
            entry["removable"] = "no: no canonical equivalent"
            if not present:
                problems.append(f"{where}: unique command removed: {row['match']} (no canonical equivalent)")
            elif not on_pull_requests:
                problems.append(f"{where}: unique command skipped on pull requests: {row['match']} (no canonical equivalent)")
        elif row["class"] == "duplicate":
            blockers = []
            for lane, name in row["canonical"]:
                strength = contract.get((lane, name))
                if strength is None:
                    blockers.append(f"{lane}/{name} is not a Required pr-tier check")
                elif STRENGTH[strength] < STRENGTH[row["assertion"]]:
                    blockers.append(f"{lane}/{name} asserts {strength}, weaker than {row['assertion']}")
                elsewhere = runtimes(lines)
                for runtime in row.get("runtimes", []):
                    theirs, ours = elsewhere.get(runtime, []), lane_runtimes.get(lane, {}).get(runtime, [])
                    for version in theirs:
                        if not covered(version, ours):
                            blockers.append(f"{runtime} {version} here, {'/'.join(ours) or 'none'} in {lane}")
            for consumer in row.get("requiredBy", []):
                if runs_on_pull_requests(row["workflow"], row["job"], consumer):
                    blockers.append(f"required by {consumer!r}, which still runs")
            blockers = list(dict.fromkeys(blockers))
            entry["removable"] = "yes" if not blockers else "blocked: " + "; ".join(blockers)
            if not on_pull_requests and blockers:
                removed = "removed" if not present else "skipped on pull requests"
                problems.append(f"{where}: duplicate command {removed} without an equal or stricter canonical equivalent: "
                                f"{row['match']} ({'; '.join(blockers)})")
        else:
            entry["removable"] = "setup"
        rows.append(entry)
    return rows, problems


def presence(row):
    if not row["present"]:
        return "no"
    return "yes" if row["pullRequests"] else "push only"


def render(rows):
    out = ["| Workflow | Job | Command | Class | Present | Canonical | Removable |", "|---|---|---|---|---|---|---|"]
    for row in rows:
        out.append(f"| {row['workflow']} | {row['job']} | `{row['command']}` | {row['class']} | {presence(row)} | "
                   f"{', '.join(row['canonical']) or '-'} | {row['removable']} |")
    return "\n".join(out)


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--workflows", default=str(WORKFLOWS))
    parser.add_argument("--matrix", default=str(MATRIX))
    parser.add_argument("--json", action="store_true", help="print rows and problems as JSON instead of a table")
    args = parser.parse_args(argv)
    rows, problems = assess(args.workflows, args.matrix)
    if args.json:
        print(json.dumps({"status": "failed" if problems else "passed", "problems": problems, "rows": rows}, indent=2))
    else:
        print(render(rows))
        print()
        print("\n".join(f"PROBLEM: {problem}" for problem in problems) or f"passed: {len(rows)} rows, no lost coverage")
    return 1 if problems else 0


if __name__ == "__main__":
    sys.exit(main())
