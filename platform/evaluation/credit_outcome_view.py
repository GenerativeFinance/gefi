"""Record credit outcome checks for the allowance page (#1561). Invented cases only; not a registered run.

Runs the unchanged `competing_exits`, `dated_workout` and `audit_credit_vintages` on a fixed plan and keeps each exact
input with its output or refusal. The retained concentration study is not run again: its committed bytes are copied
unchanged as a separate record, after checking the protocol and runner hashes it names against the files on disk.
Regenerate from `platform/`:
  python evaluation/credit_outcome_view.py --output apps/web/src/lib/m8/credit-outcome-observed.json
"""
import copy
from hashlib import sha256
import json
from pathlib import Path
import sys

PLATFORM = Path(__file__).resolve().parents[1]
PLAN = PLATFORM / "evaluation/fixtures/credit-outcome-view-v1.json"
STORED = PLATFORM / "apps/web/src/lib/m8/credit-outcome-observed.json"
sys.path.insert(0, str(PLATFORM / "services/quant-engine"))
sys.path.insert(0, str(PLATFORM / "evaluation"))

from gefi_quant.cash import NumericalError  # noqa: E402
from credit_outcome_validation import competing_exits, dated_workout  # noqa: E402
from credit_vintage_admission import VERSION, audit_credit_vintages  # noqa: E402


def encode(value):
    return json.dumps(value, ensure_ascii=False, indent=2) + "\n"


def blob(value):
    raw = encode(value)
    return {"json": raw, "sha256": sha256(raw.encode()).hexdigest()}


def file_sha(path):
    return sha256((PLATFORM / path).read_bytes()).hexdigest()


def observe(call, config):
    try:
        return {"status": "computed", "result": call(config)}
    except NumericalError as error:
        return {"status": "refused", "code": error.code, "field": error.field}


def pinned(producer):
    """The code that runs must be the file at the named revision; otherwise the page would link to different code."""
    if file_sha(producer["path"]) != producer["sha256"]:
        raise ValueError(f"{producer['path']} changed. Update sourceRevision and sha256 in the plan together.")
    return dict(producer)


def cohort(spec):
    """The 100-loan case of test_credit_outcome_validation.py, written out loan by loan."""
    loans = []
    for index in range(spec["loanCount"]):
        event = next((e for e in spec["firstExits"] if e["fromLoan"] <= index < e["toLoan"]), None)
        loans.append({"loanId": f"loan-{index}", "followUpThrough": spec["followUpThrough"], "followUpAvailableOn": spec["followUpAvailableOn"],
                      "firstExit": {"kind": event["kind"], "eventOn": event["on"], "availableOn": event["on"]} if event else None})
    return {"origin": spec["origin"], "horizonEnd": spec["horizonEnd"], "dataAsOf": spec["dataAsOf"], "loans": loans}


def changed(base, changes):
    config = copy.deepcopy(base)
    for change in changes:
        *parents, last = change["path"]
        target = config
        for key in parents:
            target = target[key]
        exists = last in target if isinstance(target, dict) else isinstance(last, int) and 0 <= last < len(target)
        if exists == bool(change.get("adds")):
            raise ValueError(f"Unknown or already present input {change['path']}")
        target[last] = change["value"]
    return config


def records(base, cases, call):
    out = []
    for case in cases:
        config = changed(base, case["changes"])
        out.append({"id": case["id"], "label": case["label"], "changed": [".".join(map(str, c["path"])) for c in case["changes"]],
                    "input": blob(config), "outcome": blob(observe(call, config))})
    return out


def retained_study(spec):
    """Copy the committed attempt byte for byte and confirm the two hashes it names are the files on disk."""
    raw = (PLATFORM / spec["attempt"]["path"]).read_bytes()
    if sha256(raw).hexdigest() != spec["attempt"]["sha256"]:
        raise ValueError(f"{spec['attempt']['path']} changed. A retained attempt is never edited; update the plan only for a new attempt.")
    attempt = json.loads(raw)
    files = {"protocol": spec["protocolPath"], "runner": spec["runnerPath"]}
    for name, path in files.items():
        if file_sha(path) != attempt[f"{name}Sha256"]:
            raise ValueError(f"{path} is not the {name} the retained attempt names.")
    return {"path": spec["attempt"]["path"], "json": raw.decode(), "sha256": spec["attempt"]["sha256"],
            # The protocol text travels with the attempt so the page reads the assumptions and limits instead of retyping them.
            "protocol": {"path": files["protocol"], "json": (PLATFORM / files["protocol"]).read_text(), "sha256": attempt["protocolSha256"]},
            "runner": {"path": files["runner"], "sha256": attempt["runnerSha256"]}}


def build():
    raw = PLAN.read_bytes()
    plan = json.loads(raw)
    return {
        "schema": "gefi.credit-outcome-view.v1", "scope": plan["scope"],
        "producers": [pinned(producer) for producer in plan["producers"]], "admissionVersion": VERSION,
        "plan": {"path": str(PLAN.relative_to(PLATFORM)), "sha256": sha256(raw).hexdigest()},
        "exits": records(cohort(plan["exits"]["cohort"]), plan["exits"]["cases"], competing_exits),
        "workouts": records(plan["workouts"]["input"], plan["workouts"]["cases"], dated_workout),
        "admission": {"input": blob(plan["admission"]["input"]), "outcome": blob(observe(audit_credit_vintages, plan["admission"]["input"]))},
        "retainedStudy": retained_study(plan["retainedStudy"]),
    }


if __name__ == "__main__":
    import argparse
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", type=Path, default=STORED)
    parser.parse_args().output.write_text(encode(build()))
