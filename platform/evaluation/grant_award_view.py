"""Record the restricted grant reconciliation reference for the funding page (#1573). Invented records only.

Runs the unchanged `reconcile_grant_awards` on a fixed plan whose cases are the ones in the reference's own test,
and keeps each exact input with its output or refusal. Not a stored award and not a reviewed report. Regenerate from
`platform/`:
  python evaluation/grant_award_view.py --output apps/web/src/lib/m8/grant-award-observed.json
"""
import copy
from hashlib import sha256
import json
from pathlib import Path
import sys

PLATFORM = Path(__file__).resolve().parents[1]
PLAN = PLATFORM / "evaluation/fixtures/grant-award-view-v1.json"
STORED = PLATFORM / "apps/web/src/lib/m8/grant-award-observed.json"
sys.path.insert(0, str(PLATFORM / "services/quant-engine"))
sys.path.insert(0, str(PLATFORM / "evaluation"))

from gefi_quant.cash import NumericalError  # noqa: E402
from gefi_quant.grant_award_reconciliation import reconcile_grant_awards  # noqa: E402
from grant_notice_view import blob, encode, pinned  # noqa: E402


def put(model, path, value):
    """Set one existing key, or add the next item of a list. Anything else is a mistake in the plan."""
    *parents, last = path
    target = model
    for step in parents:
        target = target[step]
    if isinstance(target, list):
        if last == len(target):
            target.append(value)
            return
        if not 0 <= last < len(target):
            raise ValueError(f"Unknown input {path}")
    elif last not in target:
        raise ValueError(f"Unknown input {path}")
    target[last] = value


def observe(model):
    try:
        return {"status": "computed", "result": reconcile_grant_awards(model)}
    except NumericalError as error:
        return {"status": "refused", "code": error.code, "field": error.field}


def build():
    raw = PLAN.read_bytes()
    plan = json.loads(raw)
    cases = []
    for case in plan["cases"]:
        model = copy.deepcopy(plan["input"])
        for path, value in case["changes"]:
            put(model, path, copy.deepcopy(value))
        cases.append({"id": case["id"], "group": case["group"], "label": case["label"],
                      "input": blob(model), "outcome": blob(observe(model))})
    return {
        "schema": "gefi.grant-award-view.v1", "scope": plan["scope"],
        "producers": [pinned(producer) for producer in plan["producers"]],
        "plan": {"path": str(PLAN.relative_to(PLATFORM)), "sha256": sha256(raw).hexdigest()}, "cases": cases,
    }


if __name__ == "__main__":
    import argparse
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", type=Path, default=STORED)
    parser.parse_args().output.write_text(encode(build()))
