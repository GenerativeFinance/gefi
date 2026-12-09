"""Registered GF-M60 paper stresses over the pinned producer and Decimal oracle."""

import argparse
from datetime import date
from decimal import Decimal as D, localcontext
from fractions import Fraction as F
import hashlib
import json
import math
from pathlib import Path
import sys

import fixed_income_declaration_reference as reference


HERE = Path(__file__).resolve().parent
QUANT = HERE.parent / "services/quant-engine"
PROTOCOL = HERE / "protocols/gfm60-fixed-income-paper-stress-v1.json"
RESULT = HERE / "results/gfm60-fixed-income-paper-stress/attempt-1.json"
DECLARATION = QUANT / "declarations/fixed-income-arb-1.0.0.json"
EXAMPLE = QUANT / "declarations/fixed-income-arb-1.0.0-example.json"
REGISTRATION = "f5e0744dd366fd0b58c7f520883303355e1763b1"
PROTOCOL_SHA256 = "836b53d34948d21993ff7e38af4155f006fc9a2e6358d48f110b2727c4239f02"
AMOUNT_TOLERANCE = D("0.000001")

sys.path.insert(0, str(QUANT))
from gefi_quant.fixed_income_arb import fixed_income_arb


def checked_bytes(path, expected):
    data = path.read_bytes()
    if hashlib.sha256(data).hexdigest() != expected:
        raise ValueError(f"digest mismatch: {path.name}")
    return data


def load_protocol():
    protocol = json.loads(checked_bytes(PROTOCOL, PROTOCOL_SHA256))
    pins = protocol["producer"]
    for name, sha in pins["filesSha256"].items():
        checked_bytes(QUANT / "gefi_quant" / name, sha)
    for kind, key in (("inputs", "legacyInputsSha256"), ("observed", "legacyObservedSha256")):
        checked_bytes(QUANT / f"tests/reference_studies/fixed-income-arb-2026-12-04-{kind}.json", pins[key])
    checked_bytes(DECLARATION, pins["declarationSha256"])
    checked_bytes(EXAMPLE, pins["workedExampleSha256"])
    checked_bytes(HERE / "fixed_income_declaration_reference.py", pins["decimalReferenceSha256"])
    return protocol


def exact(value):
    return F(int(value["numerator"]), int(value["denominator"]))


def ratio(value):
    return {"numerator": str(value.numerator), "denominator": str(value.denominator)}


def build_input(protocol, example, scenario):
    entry = example["entry"]
    baseline = {key: entry[key] for key in ("longYield", "shortYield", "repoRate", "reverseRepoRate", "longHaircut", "shortHaircut")}
    mark_source = next(s for s in protocol["scenarios"] if s["id"] == scenario.get("reuseMarksFrom", scenario["id"]))
    marks = [{"date": day, **baseline, **mark_source.get("fundingFromFirstMark", {}), **mark_source.get("marks", {}).get(day, {})}
             for day in protocol["markDates"] if day <= scenario.get("stopAt", protocol["markDates"][-1])]
    costs = {**example["costs"], **scenario.get("costs", {})}
    if scenario.get("unavailableExit"):
        # The kernel requires an exit cost even for mark diagnostics. Drop all terminal cost/net fields below.
        costs["exitBpsOfPrice"] = "0"
    return {**example, "costs": costs, "paths": [{"id": scenario["id"], "marks": marks}]}


def numeric_mismatches(expected, observed):
    actual = {}

    def collect(value, path=""):
        if isinstance(value, dict):
            for key, child in value.items():
                collect(child, f"{path}.{key}" if path else key)
        elif isinstance(value, list):
            for idx, child in enumerate(value):
                collect(child, f"{path}.{idx}")
        elif type(value) is float:
            actual[path] = value

    collect(observed)
    mismatches = sorted(set(expected) ^ set(actual))
    for key in expected.keys() & actual.keys():
        if key == "legs.short.exactHedgeFace":
            tolerance = D("0.001")
        elif key.endswith(("dirtyPrice", "cleanPrice", "dv01Per100", "dirtyLong", "dirtyShort")):
            tolerance = D("1e-10")
        else:
            tolerance = AMOUNT_TOLERANCE
        if not math.isfinite(actual[key]) or abs(D.from_float(actual[key]) - expected[key]) > tolerance:
            mismatches.append(key)
    return sorted(mismatches)


def audit_accrual(protocol, config, observed, expected):
    calendar = protocol["handCalendar"]
    errors = []
    for side, fraction in calendar["entryAccrualFractions"].items():
        accrued = F(fraction) * F(config[side]["couponRate"]) * 100 / config[side]["frequency"]
        if exact(observed["legs"][side]["accruedFraction"]) != F(fraction):
            errors.append(f"{side}.entry_accrued_fraction")
        if exact(observed["legs"][side]["accruedPer100"]) != accrued:
            errors.append(f"{side}.entry_accrued_interest")
    short_face = F(expected["legs.short.face"])
    lots = short_face / F(config["hedgeLotFace"])
    if observed["legs"]["short"]["lots"] != lots or observed["legs"]["short"]["face"] != short_face:
        errors.append("hedge_lot_face")

    path, = observed["paths"]
    coupon_days = calendar["couponDates"]
    dates = sorted((coupon_day, side) for side, coupon_day in coupon_days.items()
                   if config["settlement"] < coupon_day <= path["marks"][-1]["date"])
    if dates != [(row["date"], row["leg"]) for row in path["cashFlows"]]:
        errors.append("coupon_dates_and_sides")
    accruals = []
    for mark in path["marks"]:
        when = date.fromisoformat(mark["date"])
        row = {"date": mark["date"]}
        for side in ("long", "short"):
            bond = config[side]
            previous, following, *_ = reference._dates(bond, when)
            if side == "long":
                # Every anchor in the pinned long bond is the 15th; no EOM adjustment applies.
                def calendar_days(start, end):
                    return (end.year - start.year) * 360 + (end.month - start.month) * 30 + end.day - start.day

                amount = F(calendar_days(previous, when), calendar_days(previous, following))
            else:
                amount = F((when - previous).days, (following - previous).days)
            accrued = amount * F(bond["couponRate"]) * 100 / bond["frequency"]
            row[side] = {"accruedFraction": ratio(amount), "accruedPer100": ratio(accrued),
                         "cleanPrice": mark["dirty" + side.capitalize()] - float(accrued)}
            edge = calendar["couponWindowLongAccruedPer100"].get(mark["date"])
            if side == "long" and edge is not None and accrued != F(edge):
                errors.append(f"long.accrual_at_{mark['date']}")
        accruals.append(row)
    return accruals, errors


def financing_intervals(config, expected, path):
    """Split financing into currency legs using the original entry principals."""
    entry = config["entry"]
    with localcontext() as context:
        context.prec = 60
        long_dirty = expected["legs.long.face"] * expected["legs.long.dirtyPrice"] / 100
        short_dirty = expected["legs.short.face"] * expected["legs.short.dirtyPrice"] / 100
        repo_principal = long_dirty * (1 - D(entry["longHaircut"]))
        start, terms, running = config["settlement"], entry, D(0)
        rows, errors = [], []
        for mark, observed in zip(config["paths"][0]["marks"], path["marks"], strict=True):
            date_span = (date.fromisoformat(mark["date"]) - date.fromisoformat(start)).days
            long_cost = -repo_principal * D(terms["repoRate"]) * date_span / 360
            short_credit = short_dirty * D(terms["reverseRepoRate"]) * date_span / 360
            running += long_cost + short_credit
            if abs(D.from_float(observed["financingToDate"]) - running) > AMOUNT_TOLERANCE:
                errors.append(f"{mark['date']}.financing")
            rows.append({"startExclusive": start, "endInclusive": mark["date"], "days": date_span,
                         "repoRateAtStart": terms["repoRate"], "reverseRepoRateAtStart": terms["reverseRepoRate"],
                         "longRepoExpense": float(long_cost), "shortReverseRepoIncome": float(short_credit),
                         "netFinancingToDate": float(running)})
            start, terms = mark["date"], mark
        return rows, long_dirty + short_dirty, errors


def audit_case(protocol, config, output, scenario):
    path, = output["paths"]
    expected = reference.expectations(config)
    mismatch = numeric_mismatches(expected, output)
    accruals, accrued_errors = audit_accrual(protocol, config, output, expected)
    funding, gross, funding_errors = financing_intervals(config, expected, path)
    with localcontext() as context:
        context.prec = 60
        net_return = path["netOutcome"] / float(gross)
        if abs(D.from_float(net_return) - expected["paths.0.netOutcome"] / gross) > D("1e-12"):
            mismatch.append("net_return_on_gross_dirty_face")

    unavailable = scenario.get("unavailableExit")
    observed_path = {**path, "netReturnOnGrossEntryDirty": net_return}
    if unavailable:
        observed_path.update(netOutcome=None, netReturnOnGrossEntryDirty=None, maxDrawdown=None,
                             decomposition={**path["decomposition"], "exitCost": None})
    peak, marked_drawdown = 0.0, 0.0
    for value in [-output["entryCost"], *(row["cumulativePnl"] for row in path["marks"])]:
        peak = max(peak, value)
        marked_drawdown = max(marked_drawdown, peak - value)
    return {"observed": observed_path, "unavailableReason": unavailable,
            "lastDiagnosticMark": path["marks"][-1]["date"], "accrualByMark": accruals, "financingIntervals": funding,
            "markedDrawdownBeforeExit": marked_drawdown, "openingGrossDirtyMarketValue": float(gross), "entry": {
                key: output[key] for key in ("legs", "hedge", "initialMarginDemand", "entryCost", "entrySpreadBps")},
            "audit": {"decimalFieldsChecked": len(expected), "mismatches": mismatch + accrued_errors + funding_errors}}


def report(protocol):
    from jsonschema import Draft202012Validator

    declaration = json.loads(DECLARATION.read_bytes())
    example = json.loads(EXAMPLE.read_bytes())["input"]
    input_schema, output_schema = (Draft202012Validator(declaration[f"{key}Schema"]) for key in ("input", "output"))
    records = {}
    for scenario in protocol["scenarios"]:
        config = build_input(protocol, example, scenario)
        input_schema.validate(config)
        out = fixed_income_arb(config)
        output_schema.validate(out)
        if out["modelVersion"] != protocol["producer"]["version"]:
            raise ValueError("unexpected fixed-income producer version")
        records[scenario["id"]] = audit_case(protocol, config, out, scenario)
    paths = [row["observed"] for row in records.values()]
    accruals = records["coupon-window"]["accrualByMark"]
    base, wide, spike, twist = (records[name]["observed"] for name in (
        "coupon-window", "wide-execution-spread", "funding-spike", "curve-twist",
    ))
    cost_delta = sum(wide["decomposition"][k] - base["decomposition"][k] for k in ("entryCost", "exitCost"))
    measured = {"scenarios": len(records), "auditedMarks": sum(len(row["marks"]) for row in paths),
                "couponCashFlows": sum(len(row["cashFlows"]) for row in paths),
                "auditMismatches": sum(len(row["audit"]["mismatches"]) for row in records.values()),
                "nonConverged": sum(row["convergence"] != "converged" for row in paths),
                "unavailableNet": sum(row["netOutcome"] is None and row["netReturnOnGrossEntryDirty"] is None for row in paths),
                "couponResetChecked": int(exact(accruals[1]["long"]["accruedPer100"]) == F(179, 80)
                                          and exact(accruals[2]["long"]["accruedPer100"]) == 0
                                          and exact(accruals[3]["long"]["accruedPer100"]) == F(1, 40)),
                "executionCostIsolated": int(wide["peakMarginDemand"] == base["peakMarginDemand"] and cost_delta < 0
                                             and all(wide["decomposition"][k] == base["decomposition"][k]
                                                     for k in ("dirtyPriceChange", "couponCarry", "repoFinancing"))
                                             and math.isclose(wide["netOutcome"] - base["netOutcome"], cost_delta,
                                                              rel_tol=0, abs_tol=float(AMOUNT_TOLERANCE))),
                "fundingTimingChecked": int(spike["marks"][0]["financingToDate"] == base["marks"][0]["financingToDate"]
                                            and spike["marks"][1]["financingToDate"] < base["marks"][1]["financingToDate"]
                                            and spike["peakMarginDemand"] > base["peakMarginDemand"]),
                "curveTwistWidened": int(twist["convergence"] == "non_convergence_widened"
                                         and twist["marks"][-1]["spreadBps"] > base["marks"][-1]["spreadBps"])}
    criteria = {key: "passed" if measured[key] == value else "failed" for key, value in protocol["criteria"].items()}
    return {"studyId": protocol["studyId"], "attemptId": protocol["attemptId"], "registrationCommit": REGISTRATION,
            "protocolSha256": PROTOCOL_SHA256, "declarationSha256": protocol["producer"]["declarationSha256"],
            "dataClass": protocol["dataClass"], "empiricalStatus": "not_run", "unmeasured": protocol["unmeasured"],
            "status": "failed" if "failed" in criteria.values() else "passed", "criterionOutcomes": criteria,
            "measured": measured, "scenarios": records}


def verify(protocol, retained):
    reproduced = report(protocol)
    if reproduced != retained:
        raise ValueError("retained evidence differs from pinned fixed-income replay")
    return reproduced


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    mode = parser.add_mutually_exclusive_group(required=True)
    mode.add_argument("--out", type=Path, help="Write a new stress result")
    mode.add_argument("--verify", type=Path, help="Verify the retained result")
    args = parser.parse_args()
    protocol = load_protocol()
    if args.verify:
        observed = verify(protocol, json.loads(args.verify.read_bytes()))
    else:
        if args.out.exists():
            parser.error("stress output already exists")
        observed = report(protocol)
        with args.out.open("x") as target:
            target.write(json.dumps(observed, indent=2) + "\n")
    print(json.dumps({key: observed[key] for key in ("status", "measured")}))
    return 0 if observed["status"] == "passed" else 1


if __name__ == "__main__":
    raise SystemExit(main())
