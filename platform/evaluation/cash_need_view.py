"""Record the cash-order and group-cash references for /scenarios/observed (#1550). Synthetic cases only; not a registered run.

Runs the unchanged `cash_need`, `group_cash`, `receivable_at`, `payment_status` and `accuracy_basis` on a fixed plan
and keeps each exact input with its output or refusal. Nothing here pays, funds, transfers or looks up a rate.
Regenerate from `platform/`:
  python evaluation/cash_need_view.py --output apps/web/src/lib/m8/cash-need-observed.json
"""
import copy
from hashlib import sha256
import json
from pathlib import Path
import sys

PLATFORM = Path(__file__).resolve().parents[1]
PLAN = PLATFORM / "evaluation/fixtures/cash-need-view-v1.json"
STORED = PLATFORM / "apps/web/src/lib/m8/cash-need-observed.json"
sys.path.insert(0, str(PLATFORM / "services/quant-engine"))

from gefi_quant import cash_order_gap, group_cash as group_module  # noqa: E402
from gefi_quant.cash import NumericalError  # noqa: E402

VERSIONS = {"services/quant-engine/gefi_quant/cash_order_gap.py": cash_order_gap.VERSION,
            "services/quant-engine/gefi_quant/group_cash.py": group_module.VERSION}


def encode(value):
    return json.dumps(value, ensure_ascii=False, indent=2) + "\n"


def blob(value):
    raw = encode(value)
    return {"json": raw, "sha256": sha256(raw.encode()).hexdigest()}


def observe(call, *args):
    try:
        return {"status": "computed", "result": call(*args)}
    except NumericalError as error:
        return {"status": "refused", "code": error.code, "field": error.field}


def pinned(producer):
    """The code that runs must be the file at the named revision; otherwise the page would link to different code."""
    if producer["path"] not in VERSIONS:
        raise ValueError(f"{producer['path']} is not a producer of this view.")
    if sha256((PLATFORM / producer["path"]).read_bytes()).hexdigest() != producer["sha256"]:
        raise ValueError(f"{producer['path']} changed. Update sourceRevision and sha256 in the plan together.")
    return {**producer, "version": VERSIONS[producer["path"]]}


def changed(base, changes):
    """A copy of `base` with each [path, value] set. Every path must already exist, so a typo cannot add a field."""
    value = copy.deepcopy(base)
    for path, new in changes:
        target = value
        for key in path[:-1]:
            target = target[key]
        if isinstance(target, dict) and path[-1] not in target:
            raise ValueError(f"Unknown input {path}")
        target[path[-1]] = new
    return value


def invoice_record(plan):
    views = [cash_order_gap.receivable_at(plan["invoice"], cutoff) for cutoff in plan["cutoffs"]]
    statuses = [{"cutoff": cutoff, "status": cash_order_gap.payment_status(plan["payment"], cutoff)} for cutoff in plan["paymentCutoffs"]]
    accuracy = cash_order_gap.accuracy_basis(plan["forecastCutoffs"], plan["outcomeObservedOn"])
    return {"input": blob(plan), "outcome": blob({"views": views, "paymentStatus": statuses, "accuracy": accuracy})}


def build():
    raw = PLAN.read_bytes()
    plan = json.loads(raw)
    producers = [pinned(producer) for producer in plan["producers"]]
    if {producer["path"] for producer in producers} != set(VERSIONS):
        raise ValueError("The plan must pin every producer exactly once.")
    cases = []
    for case in plan["company"]["cases"]:
        book = changed(plan["company"]["input"], case["changes"])
        cases.append({"id": case["id"], "label": case["label"], "kind": "company", "input": blob(book),
                      "outcome": blob(observe(cash_order_gap.cash_need, book))})
    for case in plan["group"]["cases"]:
        book = changed(plan["group"]["input"], case["changes"])
        for currency, date in case["dropRates"]:
            kept = [row for row in book["rates"] if (row["currency"], row["date"]) != (currency, date)]
            if len(kept) != len(book["rates"]) - 1:
                raise ValueError(f"Unknown rate {currency} {date}")
            book["rates"] = kept
        cutoffs = plan["group"]["cutoffs"]
        cases.append({"id": case["id"], "label": case["label"], "kind": "group", "input": blob({"book": book, "cutoffs": cutoffs}),
                      "outcome": blob(observe(group_module.group_cash, book, cutoffs))})
    if len({case["id"] for case in cases}) != len(cases):
        raise ValueError("Case ids must be unique.")
    return {
        "schema": "gefi.cash-need-view.v1", "scope": plan["scope"], "producers": producers,
        "plan": {"path": str(PLAN.relative_to(PLATFORM)), "sha256": sha256(raw).hexdigest()},
        "cases": cases, "invoice": invoice_record(plan["invoice"]),
    }


if __name__ == "__main__":
    import argparse
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", type=Path, default=STORED)
    parser.parse_args().output.write_text(encode(build()))
