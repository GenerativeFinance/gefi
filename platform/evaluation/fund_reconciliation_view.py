"""Record the fund reconciliation checks for the Fund Performance Engine page (#1563). Invented cases only; not a registered run.

Runs the unchanged checks in `gefi_quant.fund_reconciliation` on a fixed plan and keeps each exact input with its output
or refusal. Beside each installment case it keeps the unchanged GF-M35 payouts at every cumulative amount, so the page can
show exact and displayed payouts per class. From `fund_performance` it keeps only the net multiple and the mark's
freshness, as exact text. Regenerate from `platform/`:
  python evaluation/fund_reconciliation_view.py --output apps/web/src/lib/m8/fund-reconciliation-observed.json
"""
from hashlib import sha256
import json
from pathlib import Path
import sys

PLATFORM = Path(__file__).resolve().parents[1]
PLAN = PLATFORM / "evaluation/fixtures/fund-reconciliation-view-v1.json"
STORED = PLATFORM / "apps/web/src/lib/m8/fund-reconciliation-observed.json"
sys.path.insert(0, str(PLATFORM / "services/quant-engine"))

from gefi_quant.cash import NumericalError  # noqa: E402
from gefi_quant.fund_performance import fund_performance  # noqa: E402
from gefi_quant.fund_reconciliation import (check_rate, convert_note, facility_comparison, ownership_by_effective_order,  # noqa: E402
                                            perspective_bridge, reconcile_installments, roll_value_forward)
from gefi_quant.waterfall import distribute_waterfall  # noqa: E402


def encode(value):
    return json.dumps(value, ensure_ascii=False, indent=2) + "\n"


def blob(value):
    raw = encode(value)
    return {"json": raw, "sha256": sha256(raw.encode()).hexdigest()}


def pinned(producer):
    """The code that runs must be the file at the named revision; otherwise the page would link to different code."""
    if sha256((PLATFORM / producer["path"]).read_bytes()).hexdigest() != producer["sha256"]:
        raise ValueError(f"{producer['path']} changed. Update sourceRevision and sha256 in the plan together.")
    return dict(producer)


def text_rate(value):
    """Rates are text or absent in the plan, so the recorded residual never depends on how a float prints."""
    if value is not None and not isinstance(value, str):
        raise ValueError("A rate in the plan must be text or null.")
    return value


def installments(case):
    """The check itself, then the unchanged waterfall at each cumulative amount for the exact payout per class."""
    result = reconcile_installments(case["terms"], case["installments"])
    payouts, total = [], 0
    for proceeds in case["installments"]:
        total += int(proceeds)
        classes = distribute_waterfall({**case["terms"], "proceedsMinor": str(total)})["classes"]
        payouts.append({"cumulativeProceedsMinor": str(total),
                        "classes": [{key: row[key] for key in ("classId", "payoutMinor", "payoutExactMinor")} for row in classes]})
    return {**result, "waterfallAtCumulative": payouts}


def producer_contrast(case):
    net = fund_performance(case)["net"]
    return {"netTvpi": {key: net["tvpi"][key] for key in ("numerator", "denominator")}, "netMarkFreshness": net["markFreshness"]["status"]}


def rate_sides(case):
    return [{"flows": side["flows"], "annualRate": text_rate(side["annualRate"])} for side in (case["without"], case["withFacility"])]


CALLS = {
    "value": lambda c: roll_value_forward(c["mark"], c["movements"], c["asOf"], c["reportedResidual"]),
    "order": lambda c: ownership_by_effective_order(c["config"], c["effectiveOrder"]),
    "conversion": lambda c: convert_note(c["note"], c["requests"]),
    "installments": installments,
    "bridge": lambda c: perspective_bridge(c["gross"], c["fees"], c["carry"], c["net"]),
    "rates": lambda c: check_rate(c["flows"], text_rate(c["exportedRate"]), c["toleranceMinor"]),
    "facility": lambda c: facility_comparison(*rate_sides(c), c["toleranceMinor"]),
    "producerContrast": producer_contrast,
}
GROUPS = ("value", "order", "conversion", "installments", "bridge", "rates")


def record(group, case):
    try:
        outcome = {"status": "computed", "result": CALLS[group](case["input"])}
    except NumericalError as error:
        outcome = {"status": "refused", "code": error.code, "field": error.field}
    return {"id": case["id"], "label": case["label"], "input": blob(case["input"]), "outcome": blob(outcome)}


def build():
    raw = PLAN.read_bytes()
    plan = json.loads(raw)
    return {
        "schema": "gefi.fund-reconciliation-view.v1", "scope": plan["scope"],
        "producers": [pinned(producer) for producer in plan["producers"]],
        "plan": {"path": str(PLAN.relative_to(PLATFORM)), "sha256": sha256(raw).hexdigest()},
        **{group: [record(group, case) for case in plan[group]] for group in GROUPS},
        "facility": record("facility", plan["facility"]),
        "producerContrast": record("producerContrast", plan["producerContrast"]),
    }


if __name__ == "__main__":
    import argparse
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", type=Path, default=STORED)
    parser.parse_args().output.write_text(encode(build()))
