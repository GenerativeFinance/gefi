"""Duplicate-work parity matrix for platform CI (#968 scope 1).

Reads `workflow-parity.json` and the workflows it names, then prints one row per classified run step: what it
runs, whether it is still there, which canonical lane checks cover it and whether it could be removed. It exits 1
when the matrix and the workflows disagree in a way that could hide lost coverage:

- a run step in a scanned job that no row classifies (the matrix is incomplete);
- a `unique` step that is gone (it has no canonical equivalent, so removing it loses coverage);
- a `duplicate` step that is gone while its canonical equivalent is missing from the Required contract
  (`aggregate.MEASURED`/`COMMANDS` for a `pr`-tier lane), asserts less (exit code only versus counted tests) or
  runs on a different runtime than the removed step did.

A command counts as running on pull requests only when it executes there: its workflow starts on `pull_request`,
neither its job's `if:` (nor that of a job it `needs`) nor its step's `if:` rules a pull request out, the shell
runs it instead of printing it, and its failure fails the job. workflow_execution.py reads the conditions and the
shell lines; a condition the event does not decide (`always()`, `!cancelled()`, matrix filters) counts as running,
as before. A command that is written but does not run on pull requests (`if: github.event_name == 'push'`, a
push-only job, `echo <command>`), whose failure is ignored there (`|| true`, `|| :`, `continue-on-error` on its
step or job: state "failure ignored") or that sits in shell this does not decide (an `if`/loop body, a function,
after `false &&` or an `exit`, a non-bash `shell:`: state "undecided shell") is held to the same rules as a removed
step: allowed for a removable duplicate, a problem for a unique step.

Not reported (owner decision 4 on #968): `pull_request` `paths`, `branches` or `types` filters that keep the
workflow from starting for some pull requests.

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
from workflow_execution import STATES, execution, on_pull_request

MATRIX = Path(__file__).resolve().with_name("workflow-parity.json")
PLATFORM = Path(__file__).resolve().parents[1]
STRENGTH = {"exit": 0, "counted": 1}
BLOCK_SCALARS = {"|", "|-", "|+", ">", ">-", ">+"}
STATUS_CHECK = re.compile(r"\b(?:always|failure|cancelled)\s*\(", re.I)


def _plain(value, quoted=True):
    """A YAML scalar without its trailing comment or surrounding quotes. A value that is only a comment is empty."""
    head, comment, _ = (" " + value).partition(" #")
    if comment and head.count("'") % 2 == 0 and head.count('"') % 2 == 0:
        value = head
    value = value.strip()
    return value[1:-1] if quoted and len(value) >= 2 and value[0] == value[-1] and value[0] in "'\"" else value


def keyed(lines, key, column):
    """The value of `key:` written at `column` (after any `- `), None when absent. A block scalar or a value
    continued on deeper lines is folded to one line, so a multi-line `if:` is read whole: quotes belong to the
    whole value, not to one of its lines. A list may also sit at its key's own column (`needs:` over `- job` lines)."""
    for index, line in enumerate(lines):
        match = re.match(rf"^(\s*(?:- )?){re.escape(key)}:\s*(.*)$", line)
        if not match or len(match.group(1)) != column or not _meaningful(line):
            continue
        block = match.group(2).strip() in BLOCK_SCALARS
        parts = [] if block else [match.group(2)]
        listed = not _plain(match.group(2))
        for more in lines[index + 1:]:
            if more.strip() and _indent(more) <= column and not (listed and _indent(more) == column and more.lstrip().startswith("- ")):
                break
            parts.append(more if _meaningful(more) else "")
        return _plain(" ".join(_plain(part, False) for part in parts if part.strip()), not block)
    return None


def triggers(text):
    """The event names under the workflow's top-level `on:`."""
    lines = text.splitlines()
    for index, line in enumerate(lines):
        match = re.match(r"""^['"]?on['"]?:\s*(.*)$""", line)
        if not match:
            continue
        if _plain(match.group(1)):
            return set(re.findall(r"\w+", _plain(match.group(1))))
        block = []
        for more in lines[index + 1:]:
            if _meaningful(more) and _indent(more) == 0:
                break
            if _meaningful(more):
                block.append(more)
        depth = min(map(_indent, block), default=0)
        return {more.strip().removeprefix("- ").split(":")[0].strip("'\" ") for more in block if _indent(more) == depth}
    return set()


def job_runs(text, job, seen=()):
    """Whether the job can run on a pull request: the workflow starts on one, the job's own `if:` does not rule
    it out, and no job it `needs` is skipped there (a skipped need skips the job unless its `if:` calls a status
    check such as always()). A workflow reached only through `workflow_call` is read as not starting on one."""
    lines = job_blocks(text).get(job)
    if lines is None or "pull_request" not in triggers(text):
        return False
    condition = keyed(lines, "if", 4)
    if on_pull_request(condition) is False:
        return False
    if condition and STATUS_CHECK.search(condition):
        return True
    needed = re.findall(r"\w[\w-]*", keyed(lines, "needs", 4) or "")
    return all(job_runs(text, need, (*seen, job)) for need in needed if need not in seen)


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
    return [(step, skipped) for step, skipped, _, _ in _item_steps(lines)]


def _item_steps(lines, floor=0, shell=None):
    """(commands, skipped, least STATES index, shell) for each run step; see job_steps."""
    out = []
    for item in step_items(lines):
        column = _indent(item[0]) + 2
        skipped = on_pull_request(keyed(item, "if", column)) is False
        ignored = max(floor, _ignored(keyed(item, "continue-on-error", column)))
        for step in run_steps(item):
            out.append((step, skipped, ignored, keyed(item, "shell", column) or shell))
    return out


def _default_shell(lines, column):
    """The `shell:` of a `defaults: run:` mapping written at `column`, None when there is none."""
    for index, line in enumerate(lines):
        if _indent(line) != column or line.strip() != "defaults:":
            continue
        block = []
        for more in lines[index + 1:]:
            if _meaningful(more) and _indent(more) <= column:
                break
            block.append(more)
        for inner, more in enumerate(block):
            if _indent(more) == column + 2 and more.strip() == "run:":
                return keyed(block[inner + 1:], "shell", column + 4)
    return None


def _ignored(value):
    """1 (STATES "failure ignored") when a `continue-on-error:` value may hold on a pull request, else 0."""
    return 0 if value is None or on_pull_request(value) is False else 1


def job_steps(text, job):
    """(commands, skipped on pull requests, least STATES index, shell) for each run step of a job. The index is 1
    when `continue-on-error` on the step or the job may hold; the shell is the step's, the job's or the workflow's
    default, None for GitHub's bash."""
    lines = job_blocks(text).get(job) or []
    shell = _default_shell(lines, 4) or _default_shell(text.splitlines(), 0)
    return _item_steps(lines, _ignored(keyed(lines, "continue-on-error", 4)), shell)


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


def _surest(row, steps):
    """The least STATES index at which one of the (commands, least index, shell) steps executes the row's command,
    None when none even may (an `exact` row is still the whole line)."""
    found = []
    for step, least, shell in steps:
        for line, texts in execution(step, shell):
            if row.get("exact") and line != row["match"]:
                continue
            index = next((index for index, ran in enumerate(texts) if row["match"] in ran), None)
            if index is not None:
                found.append(max(index, least))
    return min(found, default=None)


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
    def pull_request_steps(workflow, job):
        text = texts.get(workflow, "")
        steps = job_steps(text, job) if job_runs(text, job) else []
        return [(step, least, shell) for step, skipped, least, shell in steps if not skipped]

    for row in spec["rows"]:
        lines = job_blocks(texts.get(row["workflow"], "")).get(row["job"]) or []
        everywhere = [(step, 0, shell) for step, _, _, shell in job_steps(texts.get(row["workflow"], ""), row["job"])]
        present = _surest(row, everywhere) is not None
        surest = _surest(row, pull_request_steps(row["workflow"], row["job"]))
        on_pull_requests = surest == 0
        # Why a command that does not surely run on pull requests is not: its failure is ignored there, the shell
        # around it is not decided, or it is gone, only printed, or run on other events.
        steps = [step for step, _, _ in everywhere]
        state = (STATES[surest] if surest is not None else "skipped on pull requests" if present
                 else "printed, not run" if _matches(row, [c for step in steps for c in step]) else "removed")
        where = f"{row['workflow']}:{row['job']}"
        entry = {"workflow": row["workflow"], "job": row["job"], "command": row["match"], "class": row["class"],
                 "present": present, "pullRequests": on_pull_requests, "state": "runs" if on_pull_requests else state,
                 "canonical": [f"{lane}/{name}" for lane, name in row.get("canonical", [])],
                 "removable": None, "note": row.get("note")}
        if row["class"] == "unique":
            entry["removable"] = "no: no canonical equivalent"
            if not on_pull_requests:
                problems.append(f"{where}: unique command {state}: {row['match']} (no canonical equivalent)")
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
                if _surest({"match": consumer}, pull_request_steps(row["workflow"], row["job"])) is not None:
                    blockers.append(f"required by {consumer!r}, which still runs")
            blockers = list(dict.fromkeys(blockers))
            entry["removable"] = "yes" if not blockers else "blocked: " + "; ".join(blockers)
            if not on_pull_requests and blockers:
                problems.append(f"{where}: duplicate command {state} without an equal or stricter canonical equivalent: "
                                f"{row['match']} ({'; '.join(blockers)})")
        else:
            entry["removable"] = "setup"
        rows.append(entry)
    return rows, problems


def presence(row):
    return {"runs": "yes", "removed": "no", "skipped on pull requests": "not on pull requests"}.get(row["state"], row["state"])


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
