"""Record the three-statement reference for the builder page (#1542). Synthetic cases only; not a registered run.

Runs the unchanged `three_statements` on a fixed plan and keeps each exact input with its output or refusal.
Regenerate from `platform/`:
  python evaluation/three_statement_view.py --output apps/web/src/lib/m8/three-statement-observed.json
"""
import copy
from hashlib import sha256
import json
from pathlib import Path
import sys

PLATFORM = Path(__file__).resolve().parents[1]
PLAN = PLATFORM / "evaluation/fixtures/three-statement-view-v1.json"
STORED = PLATFORM / "apps/web/src/lib/m8/three-statement-observed.json"
sys.path.insert(0, str(PLATFORM / "services/quant-engine"))

from gefi_quant.cash import NumericalError  # noqa: E402
from gefi_quant.three_statement import VERSION, three_statements  # noqa: E402


def encode(value):
    return json.dumps(value, ensure_ascii=False, indent=2) + "\n"


def blob(value):
    raw = encode(value)
    return {"json": raw, "sha256": sha256(raw.encode()).hexdigest()}


def observe(model):
    try:
        return {"status": "computed", "result": three_statements(model)}
    except NumericalError as error:
        return {"status": "refused", "code": error.code, "field": error.field}


def pinned(producer):
    """The code that runs must be the file at the named revision; otherwise the page would link to different code."""
    if sha256((PLATFORM / producer["path"]).read_bytes()).hexdigest() != producer["sha256"]:
        raise ValueError(f"{producer['path']} changed. Update sourceRevision and sha256 in the plan together.")
    return {**producer, "version": VERSION}


def build():
    raw = PLAN.read_bytes()
    plan = json.loads(raw)
    cases = []
    for case in plan["cases"]:
        model = copy.deepcopy(plan["input"])
        for group, key, value in case["changes"]:
            if key not in model[group]:
                raise ValueError(f"Unknown input {group}.{key}")
            model[group][key] = value
        changed = [f"{group}.{key}" for group, key, _ in case["changes"]]
        cases.append({"id": case["id"], "label": case["label"], "changed": changed, "input": blob(model), "outcome": blob(observe(model))})
    return {
        "schema": "gefi.three-statement-view.v1", "scope": plan["scope"],
        "producer": pinned(plan["producer"]),
        "plan": {"path": str(PLAN.relative_to(PLATFORM)), "sha256": sha256(raw).hexdigest()}, "cases": cases,
    }


if __name__ == "__main__":
    import argparse
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", type=Path, default=STORED)
    parser.parse_args().output.write_text(encode(build()))
