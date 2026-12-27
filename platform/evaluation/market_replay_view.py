"""Record the paper replay reference for the portfolio page (#1562). Synthetic cases only; not PF-01, a model or an order.

Runs the unchanged `audit_replay_windows`, `funded_buy_quantity` and `qualify_fx_replay` on a fixed plan and keeps each
exact input with its output or refusal. The quote check also runs gefi_quant.fx_depth_ladder and fx_triangular, so
those two files are pinned as well.
Regenerate from `platform/`:
  python evaluation/market_replay_view.py --output apps/web/src/lib/m8/market-replay-observed.json
"""
import copy
from hashlib import sha256
import importlib
import json
from pathlib import Path
import sys

PLATFORM = Path(__file__).resolve().parents[1]
PLAN = PLATFORM / "evaluation/fixtures/market-replay-view-v1.json"
STORED = PLATFORM / "apps/web/src/lib/m8/market-replay-observed.json"
sys.path.insert(0, str(PLATFORM / "services/quant-engine"))
sys.path.insert(0, str(PLATFORM / "evaluation"))

from gefi_quant.cash import NumericalError  # noqa: E402
from fx_depth_admission_reference import qualify_fx_replay  # noqa: E402
from market_replay_funding import audit_replay_windows, funded_buy_quantity, schedule_digest  # noqa: E402

MODULES = {
    "evaluation/market_replay_funding.py": "market_replay_funding",
    "evaluation/fx_depth_admission_reference.py": "fx_depth_admission_reference",
    "services/quant-engine/gefi_quant/fx_depth_ladder.py": "gefi_quant.fx_depth_ladder",
    "services/quant-engine/gefi_quant/fx_triangular.py": "gefi_quant.fx_triangular",
}


def encode(value):
    return json.dumps(value, ensure_ascii=False, indent=2) + "\n"


def blob(value):
    raw = encode(value)
    return {"json": raw, "sha256": sha256(raw.encode()).hexdigest()}


def observe(run, *args):
    try:
        return {"status": "computed", "result": run(*args)}
    except NumericalError as error:
        return {"status": "refused", "code": error.code, "field": error.field}


def pinned(producer):
    """The code that runs must be the file at the named revision; otherwise the page would link to different code."""
    if producer["path"] not in MODULES:
        raise ValueError(f"{producer['path']} is not one of the files this replay runs.")
    if sha256((PLATFORM / producer["path"]).read_bytes()).hexdigest() != producer["sha256"]:
        raise ValueError(f"{producer['path']} changed. Update sourceRevision and sha256 in the plan together.")
    return {**producer, "version": importlib.import_module(MODULES[producer["path"]]).VERSION}


def put(target, path, value):
    """Change one value that already exists, so a misspelt path cannot add an input the code never reads."""
    *parents, last = path
    for key in parents:
        target = target[key]
    target[last]  # noqa: B018 - raises on an unknown key or index
    target[last] = value


def window_cases(spec):
    lock = schedule_digest(spec["plan"])
    for case in spec["cases"]:
        plan = copy.deepcopy(spec["plan"])
        for *path, value in case["planChangesAfterLock"]:
            put(plan, path, value)
        observations = []
        for name, changes in case["observations"]:
            row = copy.deepcopy(spec["rows"][name])
            for key, value in changes.items():
                put(row, [key], value)
            observations.append(row)
        given = {"plan": plan, "lockedScheduleSha256": lock, "observations": observations}
        yield case, given, observe(audit_replay_windows, plan, lock, observations)


def funding_cases(spec):
    for case in spec["cases"]:
        given = copy.deepcopy(spec["input"])
        for key, value in case["changes"].items():
            put(given, [key], value)
        yield case, given, observe(funded_buy_quantity, given)


def quote_cases(spec):
    for case in spec["cases"]:
        given = copy.deepcopy(spec["input"])
        for path, value in case["changes"]:
            put(given, path, value)
        yield case, {"path": spec["path"], "config": given}, observe(qualify_fx_replay, given)


def build():
    raw = PLAN.read_bytes()
    plan = json.loads(raw)
    if sorted(item["path"] for item in plan["producers"]) != sorted(MODULES):
        raise ValueError("The plan must pin every file this replay runs.")
    cases = []
    for kind, reader in (("windows", window_cases), ("funding", funding_cases), ("quotes", quote_cases)):
        for case, given, outcome in reader(plan[kind]):
            cases.append({"id": case["id"], "kind": kind, "label": case["label"], "input": blob(given), "outcome": blob(outcome)})
    if len({case["id"] for case in cases}) != len(cases):
        raise ValueError("Case ids must be unique.")
    return {
        "schema": "gefi.market-replay-view.v1", "scope": plan["scope"], "minorDigits": plan["minorDigits"],
        "producers": [pinned(producer) for producer in plan["producers"]],
        "plan": {"path": str(PLAN.relative_to(PLATFORM)), "sha256": sha256(raw).hexdigest()}, "cases": cases,
    }


if __name__ == "__main__":
    import argparse
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", type=Path, default=STORED)
    parser.parse_args().output.write_text(encode(build()))
