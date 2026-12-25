"""Generate the fictional Northwind venture round pack fixture by executing GF-M32 and GF-M38.

Every figure in ``northwind-vc.json`` is produced here by calling the pinned
``vc-valuation-1.0.0`` and ``runway-1.0.0`` producer functions on the committed,
analyst-entered fictional inputs in ``northwind-vc.inputs.json``. Nothing is typed
by hand and no dataset is read. The fixture holds no stored run id: each execution
is a local fixture execution, not a stored project run.

    python3 evaluation/northwind_vc_fixture.py --write   # (re)generate the file
    python3 evaluation/northwind_vc_fixture.py --check   # regenerate in memory, compare bytes and digests
"""

from __future__ import annotations

import argparse
import copy
from datetime import date
import json
from pathlib import Path
import sys

from gfm_experiments import HERE, QUANT, Runner, canonical, sha256

PLATFORM = HERE.parent
DATA = PLATFORM / "docs/design/g11-workbench/data"
INPUTS = DATA / "northwind-vc.inputs.json"
OUTPUT = DATA / "northwind-vc.json"
COMMAND = "python3 evaluation/northwind_vc_fixture.py --write"
CHECK_COMMAND = "python3 evaluation/northwind_vc_fixture.py --check"
MODELS = {
    "GF-M32": ("vc-valuation-1.0.0.json", "vc_valuation", "vc_valuation"),
    "GF-M38": ("runway-1.0.0.json", "runway", "plan_runway"),
}
NOT_STORED = "Fictional record · not a stored run"


def _relative(path: Path) -> str:
    return path.relative_to(PLATFORM).as_posix()


def _pins(model: str) -> dict:
    """Check the producer and dependency bytes against the model's declaration pins."""
    name, _, _ = MODELS[model]
    declaration_path = QUANT / "declarations" / name
    declaration_bytes = declaration_path.read_bytes()
    producer = json.loads(declaration_bytes)["producer"]
    for pin in [producer, *producer["dependencies"]]:
        if sha256((PLATFORM / pin["path"]).read_bytes()) != pin["sha256"]:
            raise ValueError(f"{model} producer pin changed: {pin['path']}")
    return {
        "model": model,
        "version": producer["version"],
        "modelVersionId": producer["modelVersionId"],
        "entry": producer["entry"],
        "producerPath": producer["path"],
        "producerSha256": producer["sha256"],
        "dependencies": [{"path": pin["path"], "sha256": pin["sha256"]} for pin in producer["dependencies"]],
        "declarationPath": _relative(declaration_path),
        "declarationSha256": sha256(declaration_bytes),
    }


def _replace(base: dict, replace: dict) -> dict:
    config = copy.deepcopy(base)
    for key, value in replace.items():
        if key not in config:
            raise ValueError(f"case replaces an unknown input: {key}")
        config[key] = copy.deepcopy(value)
    return config


def _execute(run: Runner, execution_id: str, config: dict) -> dict:
    output = run(config)
    if "errorCode" in output:
        state = "refused"
    elif output.get("computationStatus") == "undefined":
        state = "undefined"
    else:
        state = "computed"
    return {
        "executionId": execution_id,
        "storedRunId": None,
        "runRecordLabel": NOT_STORED,
        "state": state,
        "inputSha256": sha256(canonical(config)),
        "input": config,
        "output": output,
    }


def _valuation(inputs: dict, run: Runner) -> dict:
    section = inputs["valuation"]
    base = section["base"]
    grid = section["grid"]
    schedule = [{"date": row["date"], "dilutionPpm": row["dilutionPpm"]} for row in grid["roundSchedule"]]
    cells = []
    for multiple in grid["exitMultiplePpm"]:
        for count in grid["roundCounts"]:
            config = _replace(base, {"exitMultiplePpm": multiple, "dilutionRounds": schedule[:count]})
            cell = _execute(run, f"northwind-gf-m32-grid-m{multiple}-r{count}", config)
            cell.update(exitMultiplePpm=multiple, roundCount=count,
                        baseCase=(multiple, count) == (grid["baseCell"]["exitMultiplePpm"], grid["baseCell"]["roundCount"]))
            cells.append(cell)
    base_cells = [cell for cell in cells if cell["baseCase"]]
    if len(base_cells) != 1 or base_cells[0]["input"] != base:
        raise ValueError("the grid's base cell must reproduce the base inputs exactly")
    cases = []
    for case in section["cases"]:
        result = _execute(run, f"northwind-gf-m32-{case['id']}", _replace(base, case["replace"]))
        result.update(id=case["id"], rule=case["rule"], replaced=sorted(case["replace"]))
        if result["state"] == "computed" and result["output"].get("feasibility") == "feasible":
            raise ValueError(f"refusal case {case['id']} produced a feasible valuation")
        cases.append(result)
    return {
        "base": _execute(run, "northwind-gf-m32-base", base),
        "grid": {"rule": grid["rule"], "exitMultiplePpm": grid["exitMultiplePpm"],
                 "roundCounts": grid["roundCounts"], "roundSchedule": grid["roundSchedule"], "cells": cells},
        "cases": cases,
    }


def next_round_outcome(next_round: str, horizon_end: str, zero: dict) -> str:
    """Date comparison only. A zero-cash date before the round is an answer even when the projection ends sooner."""
    due = date.fromisoformat(next_round)
    crossing = None if zero.get("status") == "not_reached" else date.fromisoformat(zero["date"])
    if crossing is not None and crossing < due:
        return "zero_cash_before_next_round"
    if due >= date.fromisoformat(horizon_end):
        return "next_round_beyond_horizon"
    return "reaches_next_round"


def _runway(inputs: dict, run: Runner) -> dict:
    section = inputs["runway"]
    base = section["base"]
    next_round = inputs["valuation"]["base"]["dilutionRounds"][0]["date"]
    if section["nextRound"]["source"] != "valuation.base.dilutionRounds[0].date":
        raise ValueError("the runway panel reads the next round date from the valuation inputs")
    result = _execute(run, "northwind-gf-m38-base", base)
    if result["state"] != "computed":
        raise ValueError("the Northwind base runway must compute")
    projection = result["output"]["projection"]
    start = date.fromisoformat(base["cash"]["startDate"])
    horizon_end = projection["endExclusive"]
    zero = projection["zeroCashCrossing"]
    reaches = next_round_outcome(next_round, horizon_end, zero)
    cases = []
    for case in section["cases"]:
        outcome = _execute(run, f"northwind-gf-m38-{case['id']}", _replace(base, case["replace"]))
        outcome.update(id=case["id"], rule=case["rule"], replaced=sorted(case["replace"]))
        cases.append(outcome)
    return {
        "base": result,
        "comparison": {
            "nextRoundId": section["nextRound"]["id"],
            "nextRoundDate": next_round,
            "nextRoundSource": section["nextRound"]["source"],
            "runwayStartDate": start.isoformat(),
            "horizonMonths": base["cash"]["horizonMonths"],
            "horizonEndExclusive": horizon_end,
            "staticRunway": projection["staticRunway"],
            "staticRunwayBasis": result["output"]["staticRunwayBasis"],
            "thresholdCrossing": projection["thresholdCrossing"],
            "zeroCashCrossing": zero,
            "dataFreshness": result["output"]["dataFreshness"],
            "outcome": reaches,
            "basis": "Compares two dates only: the analyst's dated next round and GF-M38's zero-cash crossing. Recurring payments and hire costs post at month end, so cash can dip within a month that closes positive.",
        },
        "cases": cases,
    }


def build() -> dict:
    inputs_bytes = INPUTS.read_bytes()
    inputs = json.loads(inputs_bytes)
    modules = [_pins(model) for model in MODELS]
    runners = {model: Runner({"module": module, "entry": entry}) for model, (_, module, entry) in MODELS.items()}
    valuation = _valuation(inputs, runners["GF-M32"])
    runway = _runway(inputs, runners["GF-M38"])
    mismatches = {model: run.reexecution_mismatches() for model, run in runners.items()}
    if any(mismatches.values()):
        raise ValueError(f"re-execution differed: {mismatches}")
    results = {"valuation": valuation, "runway": runway}
    return {
        "fixture": inputs["fixture"],
        "label": inputs["label"],
        "notice": inputs["notice"],
        "company": inputs["company"],
        "project": inputs["project"],
        "case": inputs["case"],
        "dataset": inputs["dataset"],
        "datasetStatement": inputs["datasetStatement"],
        "inputOrigin": inputs["inputOrigin"],
        "storedRunIds": "none",
        "runRecordLabel": NOT_STORED,
        "generatedBy": {
            "command": COMMAND,
            "checkCommand": CHECK_COMMAND,
            "script": _relative(Path(__file__).resolve()),
            "inputsPath": _relative(INPUTS),
            "inputsSha256": sha256(inputs_bytes),
            "modules": modules,
            "executions": {model: len(run.calls) for model, run in runners.items()},
            "reexecutionMismatches": mismatches,
        },
        "results": results,
        "outputSha256": sha256(canonical(results)),
    }


def render(document: dict) -> str:
    return json.dumps(document, indent=2, ensure_ascii=False) + "\n"


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    mode = parser.add_mutually_exclusive_group(required=True)
    mode.add_argument("--write", action="store_true")
    mode.add_argument("--check", action="store_true")
    args = parser.parse_args(argv)
    text = render(build())
    if args.write:
        OUTPUT.write_text(text, encoding="utf-8")
        print(f"wrote {_relative(OUTPUT)} sha256={sha256(text.encode())}")
        return 0
    committed = OUTPUT.read_bytes() if OUTPUT.exists() else b""
    if committed != text.encode():
        print(f"{_relative(OUTPUT)} differs from a regeneration of {_relative(INPUTS)}", file=sys.stderr)
        return 1
    document = json.loads(text)
    print(f"reproduced {_relative(OUTPUT)} sha256={sha256(committed)} outputSha256={document['outputSha256']} "
          f"inputsSha256={document['generatedBy']['inputsSha256']}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
