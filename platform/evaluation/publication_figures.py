#!/usr/bin/env python3
"""Recompute every figure of the research publications from their inputs (#1534).

Needs only this repository and Python 3.11 or later. From the repository root:

    python3 platform/evaluation/publication_figures.py

For each figure it runs the model named by the study on the recorded inputs, and compares the result with the recorded one
and with what the page shows. Exit code 0 means every figure matches, 1 means one differs, 2 means it could not be checked.
"""
from __future__ import annotations

import hashlib
import importlib
import json
from pathlib import Path
import sys

PLATFORM = Path(__file__).resolve().parents[1]
REGISTRY = PLATFORM / "apps/web/src/lib/site/publications.json"
PRODUCERS = {"gefi_quant.runway.plan_runway"}


def at(value, path):
    for key in path.split("."):
        value = value[key]
    return value


def shown(value, show):
    if show == "months":
        whole, rest = divmod(int(value["numerator"]), int(value["denominator"]))
        if value["status"] != "finite" or rest:
            raise ValueError("not a whole number of months")
        return f"{whole} months"
    return value.replace("_", " ")


def check(registry, platform=PLATFORM):
    """Yield (study, revision, figure id, shown value, problem or None)."""
    for study in registry["studies"]:
        for row in study["revisions"]:
            raw = (platform / row["source"]["file"]).read_bytes()
            changed = hashlib.sha256(raw).hexdigest() != row["source"]["sha256"]
            cases = {case["id"]: case for case in json.loads(raw)["cases"]}
            if row["model"]["producer"] not in PRODUCERS:
                raise ValueError(f"unknown producer {row['model']['producer']}")
            module, entry = row["model"]["producer"].rsplit(".", 1)
            run = getattr(importlib.import_module(module), entry)
            results = {}
            for figure in row["figures"]:
                case = cases[figure["case"]]
                result = results.setdefault(figure["case"], run(case["input"]))
                recorded, computed = at(case["observed"], figure["path"]), at(result, figure["path"])
                problem = "the source file changed" if changed else None if recorded == computed else f"recomputed {computed}, recorded {recorded}"
                yield study["id"], row["revision"], figure["id"], shown(recorded, figure["show"]), problem


def main():
    sys.path.insert(0, str(PLATFORM / "services/quant-engine"))
    try:
        rows = list(check(json.loads(REGISTRY.read_text())))
    except (KeyError, ValueError, TypeError, OSError, ImportError) as error:
        print(f"could not check: {type(error).__name__}: {error}", file=sys.stderr)
        return 2
    for study, revision, figure, value, problem in rows:
        print(f"{'DIFFERS' if problem else 'matches'}  {study} r{revision}  {figure}: {value}{f'  ({problem})' if problem else ''}")
    return 1 if any(problem for *_, problem in rows) else 0


if __name__ == "__main__":
    sys.exit(main())
