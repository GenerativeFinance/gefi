"""Record the project funding reference for the project finance page (#1560). Synthetic cases only; not a registered run.

Runs the unchanged `project_finance`, `project_draw_availability` and `project_funding_gap` on a fixed plan and keeps
each exact input with its output or refusal. Regenerate from `platform/`:
  python evaluation/project_funding_view.py --output apps/web/src/lib/m8/project-funding-observed.json
"""
import copy
from hashlib import sha256
import json
from pathlib import Path
import sys

PLATFORM = Path(__file__).resolve().parents[1]
PLAN = PLATFORM / "evaluation/fixtures/project-funding-view-v1.json"
STORED = PLATFORM / "apps/web/src/lib/m8/project-funding-observed.json"
sys.path.insert(0, str(PLATFORM / "services/quant-engine"))

from gefi_quant.cash import NumericalError  # noqa: E402
from gefi_quant.project_draw_availability import project_draw_availability  # noqa: E402
from gefi_quant.project_finance import project_finance  # noqa: E402
from gefi_quant.project_funding_gap import project_funding_gap  # noqa: E402

RUN = {"payment": project_finance, "draw": project_draw_availability, "gap": project_funding_gap}


def encode(value):
    return json.dumps(value, ensure_ascii=False, indent=2) + "\n"


def blob(value):
    raw = encode(value)
    return {"json": raw, "sha256": sha256(raw.encode()).hexdigest()}


def observe(kind, model):
    try:
        return {"status": "computed", "result": RUN[kind](model)}
    except NumericalError as error:
        return {"status": "refused", "code": error.code, "field": error.field}


def pinned(producer):
    """The code that runs must be the file at the named revision; otherwise the page would link to different code."""
    if sha256((PLATFORM / producer["path"]).read_bytes()).hexdigest() != producer["sha256"]:
        raise ValueError(f"{producer['path']} changed. Update sourceRevision and sha256 in the plan together.")
    return producer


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


def build():
    raw = PLAN.read_bytes()
    plan = json.loads(raw)
    cases = []
    for case in plan["cases"]:
        model = copy.deepcopy(plan["inputs"][case["base"]])
        for path, value in case["changes"]:
            put(model, path, copy.deepcopy(value))
        cases.append({"id": case["id"], "kind": case["kind"], "label": case["label"],
                      "input": blob(model), "outcome": blob(observe(case["kind"], model))})
    return {
        "schema": "gefi.project-funding-view.v1", "scope": plan["scope"],
        "producers": [pinned(producer) for producer in plan["producers"]],
        "plan": {"path": str(PLAN.relative_to(PLATFORM)), "sha256": sha256(raw).hexdigest()}, "cases": cases,
    }


if __name__ == "__main__":
    import argparse
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", type=Path, default=STORED)
    parser.parse_args().output.write_text(encode(build()))
