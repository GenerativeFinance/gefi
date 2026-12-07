"""Synthetic boundary receipt; never retrieves sources or executes a nowcast study."""
import copy
from datetime import date, datetime, timezone
import json
from pathlib import Path
import subprocess
import sys

PLATFORM = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(PLATFORM / "services/quant-engine"))
from gefi_quant.cash import NumericalError
from gefi_quant.commodity_flow_interface import VERSION, estimate_observed_flows
from gefi_quant.commodity_flows import estimate_flows_v1_1


def observe(destination):
    base = json.loads((PLATFORM / "services/quant-engine/declarations" / (VERSION + "-example.json")).read_bytes())["input"]
    invalid = copy.deepcopy(base)
    invalid["weeks"] = ["2021-W53"]
    duplicate = copy.deepcopy(base)
    duplicate["weeks"] *= 2
    old = estimate_flows_v1_1(duplicate)
    before = {"duplicateCells": len(old["cells"]),
              "uniqueCellKeys": len({(c["corridorId"], c["week"], c["cargoClass"]) for c in old["cells"]}),
              "acceptedInvalidWeek": estimate_flows_v1_1(invalid)["cells"][0]["week"]}
    try:
        date.fromisocalendar(2021, 53, 1)
    except ValueError as error:
        before["independentCalendarError"] = str(error)
    try:
        json.dumps(estimate_flows_v1_1(base), allow_nan=False)
    except TypeError as error:
        before["legacyJsonError"] = str(error)
    checks = []

    def run(name, edit, expected):
        case = copy.deepcopy(base)
        edit(case)
        saved = copy.deepcopy(case)
        try:
            output = estimate_observed_flows(case)
            json.loads(json.dumps(output, allow_nan=False))
            if name == "proof-required":
                actual = {"status": output["computationStatus"], "code": output["code"]}
            elif name == "nonterminating-unit-conversion":
                ratio = output["voyages"][0]["quantity"]
                actual = {"crossProductDifference": str(int(ratio["numerator"]) * 158987294928
                                                        - int(ratio["denominator"]) * 10**12)}
            else:
                cell = output["cells"][0]
                actual = {"week": cell["week"], "observed": cell["observedQuantity"],
                          "estimate": cell["estimate"], "coverageFlag": cell["coverageFlag"]}
        except NumericalError as error:
            output = {"code": error.code, "field": error.field}
            actual = {"code": error.code}
        checks.append({"name": name, "input": case, "expected": expected, "observed": actual,
                       "output": output, "inputUnchanged": saved == case, "matches": expected == actual})

    regular = {"week": "2020-W53", "observed": "1000.000000000000", "estimate": "1000.000000000000", "coverageFlag": "sufficient"}
    run("iso-year-boundary", lambda c: None, regular)
    run("duplicate-week", lambda c: c["weeks"].append("2020-W53"), {"code": "DUPLICATE_WEEK"})
    run("impossible-week", lambda c: c.update(weeks=["2021-W53"]), {"code": "INVALID_WEEK"})
    run("invalid-coverage-week", lambda c: c["coverage"][0].update(week="2021-W53"), {"code": "INVALID_WEEK"})
    run("missing-coverage", lambda c: c.update(coverage=[], minCoverage="0"),
        {**regular, "estimate": None, "coverageFlag": "coverage_unavailable"})
    run("nonterminating-unit-conversion", lambda c: c["observations"][1].update(quantity="1"), {"crossProductDifference": "0"})
    run("negative-quantity", lambda c: c["observations"][1].update(quantity="-1"), {"code": "DECIMAL_RANGE"})
    run("zero-quantity", lambda c: c["observations"][1].update(quantity="0"),
        {**regular, "observed": "0.000000000000", "estimate": "0.000000000000"})
    run("before-receipt", lambda c: c.update(asOf="2021-01-01T11:59:59Z"),
        {**regular, "observed": "0.000000000000", "estimate": "0.000000000000"})
    run("at-receipt", lambda c: c.update(asOf="2021-01-01T12:00:00Z"), regular)
    run("proof-required", lambda c: c.update(requestedAssurance="proof_required"),
        {"status": "blocked", "code": "UNSUPPORTED_CAPABILITY"})
    run("missing-required-field", lambda c: c.pop("weeks"), {"code": "INPUT_FIELDS"})
    result = {"scope": "synthetic_interface_conformance_not_forecast_calibration",
              "measuredAt": datetime.now(timezone.utc).isoformat(), "runtime": sys.version,
              "sourceRevision": subprocess.check_output(["git", "rev-parse", "HEAD"], cwd=PLATFORM, text=True).strip(),
              "before": before, "producerVersion": VERSION, "experimentStatus": "not_run", "checks": checks,
              "mismatches": sum(not r["matches"] or not r["inputUnchanged"] for r in checks)}
    with Path(destination).open("x") as output:
        json.dump(result, output, indent=2, allow_nan=False)
        output.write("\n")
    print(json.dumps({"checks": len(checks), "mismatches": result["mismatches"], "before": before}))
    return bool(result["mismatches"])


if __name__ == "__main__":
    sys.exit(observe(sys.argv[1]))
