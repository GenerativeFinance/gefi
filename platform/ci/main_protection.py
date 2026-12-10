"""Check the versioned main-branch ruleset statically and against the live repository (read-only).

    python ci/main_protection.py check                 # offline: definition and required-check producers
    python ci/main_protection.py read-back OWNER/REPO  # compare the live ruleset and effective main rules

Applying or changing the live ruleset is a separate, owner-approved action documented in
MAIN-PROTECTION.md; this module never writes repository settings.
"""
import json
from pathlib import Path
import subprocess
import sys

CI = Path(__file__).resolve().parent
DEFINITION = CI / "main-ruleset.json"
CONTRACT = CI / "merge-contract.json"
# Merge decisions that Platform / Required enforces today (#966); "blocking" is proposed until its lane exists.
GATED_DECISIONS = ("required_check", "required_lane")
WORKFLOWS = CI.parents[1] / ".github" / "workflows"
ACTIONS_APP_ID = 15368
REQUIRED_RULES = ("deletion", "non_fast_forward", "pull_request", "required_status_checks")
TRIGGER_FILTERS = ("paths", "paths-ignore", "branches", "branches-ignore", "types")


def load_definition(path=DEFINITION):
    return json.loads(Path(path).read_text())


def required_contexts(ruleset):
    for rule in ruleset.get("rules", []):
        if rule.get("type") == "required_status_checks":
            return rule.get("parameters", {}).get("required_status_checks", [])
    return []


def definition_problems(ruleset):
    """Policy invariants the definition itself must keep."""
    problems = []
    types = [rule.get("type") for rule in ruleset.get("rules", [])]
    problems += [f"missing rule {name}" for name in REQUIRED_RULES if name not in types]
    if len(types) != len(set(types)):
        problems.append("duplicate rule type")
    if ruleset.get("enforcement") != "active":
        problems.append("enforcement must be active")
    if ruleset.get("conditions", {}).get("ref_name", {}).get("include") != ["~DEFAULT_BRANCH"]:
        problems.append("ruleset must target only the default branch")
    for actor in ruleset.get("bypass_actors", []):
        if actor.get("bypass_mode") != "pull_request":
            problems.append("bypass must be limited to auditable pull-request merges")
    checks = required_contexts(ruleset)
    if not checks:
        problems.append("at least one required status check")
    for check in checks:
        if check.get("integration_id") != ACTIONS_APP_ID:
            problems.append(f"{check.get('context')} must be pinned to the GitHub Actions app")
    for rule in ruleset.get("rules", []):
        if rule.get("type") == "required_status_checks" and rule["parameters"].get("strict_required_status_checks_policy"):
            problems.append("strict up-to-date policy would serialize concurrent session merges")
    return problems


def _block(lines, start):
    """Lines indented deeper than lines[start], stopping at the first shallower non-blank line."""
    indent = len(lines[start]) - len(lines[start].lstrip())
    out = []
    for line in lines[start + 1:]:
        if line.strip() and not line.lstrip().startswith("#") and len(line) - len(line.lstrip()) <= indent:
            break
        out.append(line)
    return out


def _keys(block):
    lines = [line for line in block if line.strip() and not line.lstrip().startswith("#")]
    if not lines:
        return set()
    indent = min(len(line) - len(line.lstrip()) for line in lines)
    return {line.strip().split(":", 1)[0].strip("'\"") for line in lines if len(line) - len(line.lstrip()) == indent}


def producer_problems(context, workflows=WORKFLOWS):
    """A required check must come from a job that reports on every pull request and cannot be left missing."""
    found = []
    for path in sorted(Path(workflows).glob("*.y*ml")):
        lines = path.read_text().splitlines()
        jobs = [i for i, line in enumerate(lines) if line.strip() in (f"name: {context}", f'name: "{context}"', f"name: '{context}'")
                and len(line) - len(line.lstrip()) == 4]
        if not jobs:
            continue
        problems = []
        on = [i for i, line in enumerate(lines) if line.rstrip() in ("on:", '"on":', "'on':")]
        triggers = _block(lines, on[0]) if on else []
        pr = [i for i, line in enumerate(triggers) if line.strip().split(":", 1)[0] == "pull_request" and line.strip().startswith("pull_request")]
        if not pr:
            problems.append("producer workflow does not run on pull_request")
        else:
            filters = _keys(_block(triggers, pr[0])) & set(TRIGGER_FILTERS)
            if filters:
                problems.append(f"pull_request trigger is filtered by {sorted(filters)}")
        key = next(i for i in range(jobs[0] - 1, -1, -1)
                   if lines[i].strip() and len(lines[i]) - len(lines[i].lstrip()) == 2)
        job = _block(lines, key)
        if not any(line.strip() in ("if: always()", "if: ${{ always() }}") and len(line) - len(line.lstrip()) == 4 for line in job):
            problems.append("required job must run with if: always() so it reports after failed or skipped needs")
        found.append((path.name, problems))
    if not found:
        return [f"no workflow job named {context}"]
    if len(found) > 1:
        return [f"{context} is produced by several workflows: {[name for name, _ in found]}"]
    return [f"{found[0][0]}: {problem}" for problem in found[0][1]]


def _list_value(lines, start):
    """The YAML list under or inline after lines[start] (`key: [a, b]` or `key:` then `- a` items)."""
    inline = lines[start].split(":", 1)[1].strip()
    if inline.startswith("["):
        return [item.strip().strip("'\"") for item in inline.strip("[]").split(",") if item.strip()]
    return [line.strip()[1:].strip().strip("'\"") for line in _block(lines, start) if line.strip().startswith("- ")]


def workflow_shape(text):
    """(triggers, {event: paths}, jobs) read with the same indentation rules as the producer check."""
    lines = text.splitlines()
    on = [i for i, line in enumerate(lines) if line.rstrip() in ("on:", '"on":', "'on':")]
    if not on:
        return None
    triggers = _keys(_block(lines, on[0]))
    paths = {}
    block = _block(lines, on[0])
    for i, line in enumerate(block):
        event = line.strip().split(":", 1)[0]
        if event in ("pull_request", "push") and line.strip().startswith(event) and len(line) - len(line.lstrip()) == 2:
            for j, inner in enumerate(_block(block, i)):
                if inner.strip().startswith("paths:"):
                    paths[event] = _list_value(_block(block, i), j)
    start = [i for i, line in enumerate(lines) if line.rstrip() == "jobs:"]
    jobs = _keys(_block(lines, start[0])) if start else set()
    return triggers, paths, jobs


def contract_problems(contract=None, workflows=WORKFLOWS):
    """#966: every workflow and job has a merge decision, recorded for the paths it actually triggers on."""
    contract = json.loads(CONTRACT.read_text()) if contract is None else contract
    problems, files = [], {path.name: path for path in sorted(Path(workflows).glob("*.y*ml"))}
    decisions, recorded = contract.get("decisions", {}), contract.get("workflows", {})
    for name in sorted(set(recorded) - set(files)):
        problems.append(f"merge contract lists {name}, which does not exist")
    for name, path in files.items():
        if name not in recorded:
            problems.append(f"{name}: unclassified workflow; add it to ci/merge-contract.json")
            continue
        shape = workflow_shape(path.read_text())
        if shape is None:
            problems.append(f"{name}: no `on:` block could be read")
            continue
        triggers, paths, jobs = shape
        entry = recorded[name]
        if set(entry.get("triggers", [])) != triggers:
            problems.append(f"{name}: trigger drift: contract {sorted(entry.get('triggers', []))}, workflow {sorted(triggers)}")
        for event in sorted(set(paths) | set(entry.get("paths", {}))):
            if paths.get(event) != entry.get("paths", {}).get(event):
                problems.append(f"{name}: {event} paths drift: contract {entry.get('paths', {}).get(event)}, workflow {paths.get(event)}")
        for job in sorted(jobs - set(entry.get("jobs", {}))):
            problems.append(f"{name}: unclassified job {job}")
        for job in sorted(set(entry.get("jobs", {})) - jobs):
            problems.append(f"{name}: contract lists job {job}, which does not exist")
        for job, decided in sorted(entry.get("jobs", {}).items()):
            if decided.get("decision") not in decisions or not str(decided.get("reason", "")).strip():
                problems.append(f"{name}: job {job} needs a known decision and a reason")
            elif decided.get("gated_by_required") is not (decided["decision"] in GATED_DECISIONS):
                problems.append(f"{name}: job {job} gated_by_required disagrees with decision {decided['decision']}")
    return problems


def static_problems(ruleset=None, workflows=WORKFLOWS, contract=None):
    ruleset = load_definition() if ruleset is None else ruleset
    problems = definition_problems(ruleset)
    for check in required_contexts(ruleset):
        problems += producer_problems(check["context"], workflows)
    problems += contract_problems(contract, workflows)
    return problems


def _subset(expected, actual, where):
    if isinstance(expected, dict):
        if not isinstance(actual, dict):
            return [f"{where}: expected object"]
        return [p for key, value in expected.items() for p in _subset(value, actual.get(key), f"{where}.{key}")]
    if isinstance(expected, list) and expected and isinstance(expected[0], dict):
        if not isinstance(actual, list) or len(actual) != len(expected):
            return [f"{where}: expected {len(expected)} entries"]
        return [p for i, (e, a) in enumerate(zip(expected, actual)) for p in _subset(e, a, f"{where}[{i}]")]
    if isinstance(expected, list) and isinstance(actual, list):
        return [] if sorted(map(str, expected)) == sorted(map(str, actual)) else [f"{where}: {actual} != {expected}"]
    return [] if expected == actual else [f"{where}: {actual!r} != {expected!r}"]


def live_problems(live, expected):
    """Compare a live ruleset (GET repos/{owner}/{repo}/rulesets/{id}) with the definition."""
    problems = []
    for key in ("name", "target", "enforcement", "conditions"):
        problems += _subset(expected[key], live.get(key), key)
    order = lambda actors: sorted(actors or [], key=lambda a: (a.get("actor_type", ""), a.get("actor_id") or 0))
    problems += _subset(order(expected["bypass_actors"]), order(live.get("bypass_actors")), "bypass_actors")
    live_rules = {rule.get("type"): rule for rule in live.get("rules", [])}
    for rule in expected["rules"]:
        problems += _subset(rule, live_rules.get(rule["type"]), f"rules.{rule['type']}")
    extra = set(live_rules) - {rule["type"] for rule in expected["rules"]}
    if extra:
        problems.append(f"unexpected live rules {sorted(extra)}")
    return problems


def effective_problems(branch_rules, expected):
    """GET repos/{owner}/{repo}/rules/branches/main must include every expected rule type."""
    present = {rule.get("type") for rule in branch_rules}
    return [f"main is missing effective rule {rule['type']}" for rule in expected["rules"] if rule["type"] not in present]


def _gh(path):
    return json.loads(subprocess.check_output(["gh", "api", path], text=True))


def read_back(repo):
    expected = load_definition()
    matches = [r for r in _gh(f"repos/{repo}/rulesets") if r.get("name") == expected["name"]]
    report = {"repository": repo, "ruleset": expected["name"], "problems": []}
    if len(matches) != 1:
        report["problems"].append(f"expected exactly one ruleset named {expected['name']}, found {len(matches)}")
    else:
        live = _gh(f"repos/{repo}/rulesets/{matches[0]['id']}")
        report.update(rulesetId=live["id"], enforcement=live.get("enforcement"), updatedAt=live.get("updated_at"))
        report["problems"] += live_problems(live, expected)
    report["problems"] += effective_problems(_gh(f"repos/{repo}/rules/branches/main"), expected)
    report["status"] = "passed" if not report["problems"] else "failed"
    return report


def main(argv):
    if argv[:1] == ["check"]:
        report = {"status": "passed", "problems": static_problems()}
    elif argv[:1] == ["read-back"] and len(argv) == 2:
        report = read_back(argv[1])
    else:
        print(__doc__, file=sys.stderr)
        return 2
    report["status"] = "passed" if not report["problems"] else "failed"
    print(json.dumps(report, indent=2))
    return 0 if report["status"] == "passed" else 1


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
