"""Record the GF-M78 number check for the Board and LP Report Generator page (#1552). Invented cases only.

Replays the six cases of the registered study `lp-report-facts-2026-12-04` through the unchanged
`gefi_quant.lp_report_facts`, requires each result to equal the study's committed observation, and keeps the exact input
and outcome text with digests. It is a replay of a study that already ran, not a new one. Regenerate from `platform/`:
  python evaluation/report_figures_view.py --output apps/web/src/lib/m8/report-figures-observed.json
"""
from copy import deepcopy
from hashlib import sha256
import json
from pathlib import Path
import sys

PLATFORM = Path(__file__).resolve().parents[1]
PLAN = PLATFORM / "evaluation/fixtures/report-figures-view-v1.json"
STORED = PLATFORM / "apps/web/src/lib/m8/report-figures-observed.json"
sys.path.insert(0, str(PLATFORM / "services/quant-engine"))

from gefi_quant.cash import NumericalError  # noqa: E402
from gefi_quant.lp_report_facts import lp_report_facts  # noqa: E402


def encode(value):
    return json.dumps(value, ensure_ascii=False, indent=2) + "\n"


def blob(value):
    raw = encode(value)
    return {"json": raw, "sha256": sha256(raw.encode()).hexdigest()}


def pinned(source):
    """The files used must be the files at the named revision; otherwise the page would link to different ones."""
    if sha256((PLATFORM / source["path"]).read_bytes()).hexdigest() != source["sha256"]:
        raise ValueError(f"{source['path']} changed. Update sourceRevision and sha256 in the plan together.")
    return dict(source)


def study_cases(source):
    return {case["id"]: case for case in json.loads((PLATFORM / source["path"]).read_text())["cases"]}


def replay(case, observed):
    """The study's outcome, only when the code still produces exactly that from exactly that input."""
    try:
        outcome = lp_report_facts(deepcopy(case["input"]))
    except NumericalError as error:
        outcome = {"errorCode": error.code, "field": error.field}
    if observed["input"] != case["input"] or observed["observed"] != outcome:
        raise ValueError(f"{case['id']} no longer gives the outcome the study recorded.")
    return outcome


def build():
    raw = PLAN.read_bytes()
    plan = json.loads(raw)
    producers = [pinned(producer) for producer in plan["producers"]]
    study = {"id": plan["study"]["id"], "inputs": pinned(plan["study"]["inputs"]), "observed": pinned(plan["study"]["observed"])}
    inputs, observed = study_cases(study["inputs"]), study_cases(study["observed"])
    if [case["id"] for case in plan["cases"]] != list(inputs) or list(inputs) != list(observed):
        raise ValueError("The plan must name every case of the study, in its order.")
    return {
        "schema": "gefi.report-figures-view.v1", "scope": plan["scope"], "producers": producers, "study": study,
        "plan": {"path": str(PLAN.relative_to(PLATFORM)), "sha256": sha256(raw).hexdigest()},
        "cases": [{"id": case["id"], "label": case["label"], "input": blob(inputs[case["id"]]["input"]),
                   "outcome": blob(replay(inputs[case["id"]], observed[case["id"]]))} for case in plan["cases"]],
    }


if __name__ == "__main__":
    import argparse
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", type=Path, default=STORED)
    parser.parse_args().output.write_text(encode(build()))
