"""Reproduce the frozen synthetic GF-M29 output-validation population."""

from copy import deepcopy
from hashlib import sha256
import json
from pathlib import Path
import platform
import subprocess
import sys

ROOT = Path(__file__).resolve().parents[2]
QUANT = ROOT / "platform/services/quant-engine"
sys.path.insert(0, str(QUANT))
from gefi_quant.cash import NumericalError
from gefi_quant.growth_equity import growth_equity
from gefi_quant.growth_equity_exit import growth_equity_exit_scenarios
from gefi_quant.growth_equity_result_validation import MAX_BYTES, validate_growth_equity_result

FIXTURES = QUANT / "tests/growth-equity-result-validation-fixtures.json"
BRIDGE = QUANT / "tests/reference_studies/growth-equity-exit-2026-12-07-observed.json"


def encode(value):
    return json.dumps(value, sort_keys=True, separators=(",", ":"), allow_nan=False).encode()


def corruptions(output):
    """Frozen adversarial shapes, never modifications to retained source receipts."""
    changes = {
        "wrong-model": ("model", "GF-M30"), "wrong-version": ("modelVersion", "growth-equity-2.0.0"),
        "wrong-currency": ("currency", "EUR"), "wrong-minor-digits": ("minorDigits", 0),
        "invented-study-status": ("experimentStatus", "passed"),
        "seller-cash-as-company-funding": ("issuerGrossPrimaryMinor", "200"),
        "secondary-issues-new-units": ("postRoundUnits", "120"),
        "seller-cash-lost": ("secondarySellerProceedsMinor", "0"),
        "inventor-closing-plug": ("issuerClosingCashMinor", "250"),
        "wrong-ownership": ("investorAsConvertedOwnership", {"numerator": "1", "denominator": "5"}),
        "secondary-dilutes": ("remainingCommonDilutionFraction", {"numerator": "1", "denominator": "6"}),
        "numeric-money": ("issuerGrossPrimaryMinor", 100),
        "numeric-boolean-minor-digits": ("minorDigits", True),
        "wrong-investor-total": ("investorExitProceedsMinor", "199"),
        "wrong-moic": ("investorMoic", {"numerator": "2", "denominator": "1"}),
        "changed-irr": ("investorIrr", None),
        "missing-waterfall": ("exitWaterfall", None),
    }
    cases = []
    for name, (key, value) in changes.items():
        changed = deepcopy(output)
        changed[key] = value
        cases.append((name, encode(changed)))
    changed = deepcopy(output)
    del changed["modelVersion"]
    cases.append(("missing-version", encode(changed)))
    changed = deepcopy(output)
    changed["exitWaterfall"]["classes"][0]["election"] = "converted_common"
    cases.append(("changed-election", encode(changed)))
    changed = deepcopy(output)
    rows = {r["classId"]: r for r in changed["exitWaterfall"]["classes"]}
    # Same total, investor total and MOIC: incorrect security attribution must
    # still fail accepted waterfall replay, despite valid aggregate identities.
    for key, value in (("investorPrimary", "90"), ("investorSecondary", "110")):
        rows[key]["payoutMinor"] = value
        rows[key]["payoutExactMinor"] = {"numerator": value, "denominator": "1"}
    cases.append(("shifted-class-payouts-zero-residual", encode(changed)))
    changed = deepcopy(output)
    changed["exitWaterfall"]["classes"].append(deepcopy(changed["exitWaterfall"]["classes"][0]))
    cases.append(("duplicate-class", encode(changed)))
    cases.extend([("duplicate-json-key", b'{"model":"GF-M29","model":"GF-M29"}'),
                  ("nonfinite-json", b'{"bad":NaN}'), ("overflow-json-number", b'{"bad":1e400}'),
                  ("invalid-utf8", b'\xff'), ("truncated-json", b'{"model":'),
                  ("oversized-json", b' ' * (MAX_BYTES + 1))])
    return cases


def evaluate():
    spec = json.loads(FIXTURES.read_bytes())
    rows = []
    for case in spec["cases"]:
        config = deepcopy(case["input"])
        output = growth_equity(config)
        payload = encode(output)
        checked = validate_growth_equity_result(config, payload)
        if config != case["input"] or encode(checked["output"]) != payload:
            raise RuntimeError(case["id"] + ": mutation or round-trip difference")
        observed = {k: checked["output"][k] for k in case["expected"]}
        payouts = None if output["exitWaterfall"] is None else {
            r["classId"]: r["payoutMinor"] for r in output["exitWaterfall"]["classes"]}
        if observed != case["expected"] or payouts != case["classPayouts"]:
            raise RuntimeError(case["id"] + ": independent reference difference")
        rows.append({**case, "observedReferenceFields": observed, "observedClassPayouts": payouts,
                     "validation": checked, "inputUnchanged": True})

    bridge_record = json.loads(BRIDGE.read_bytes())
    bridge_input = deepcopy(bridge_record["input"])
    bridge = growth_equity_exit_scenarios(bridge_input)
    if bridge_input != bridge_record["input"] or bridge != bridge_record["observed"]:
        raise RuntimeError("accepted exit bridge replay difference")
    bridge_rows = []
    for label, case in bridge["cases"].items():
        config = {**bridge_input["entry"], "exitDate": case["exitDate"],
                  "exitEquityProceedsMinor": case["bridge"]["distributableEquityMinor"]}
        checked = validate_growth_equity_result(config, encode(case["transaction"]))
        bridge_rows.append({"case": label, "input": config, "validation": checked})

    mixed = next(row for row in rows if row["id"] == "mixed")
    refused = []
    for label, data in corruptions(mixed["validation"]["output"]):
        try:
            validate_growth_equity_result(mixed["input"], data)
        except NumericalError as error:
            refused.append({"case": label, "code": error.code, "field": error.field,
                            "artifactSha256": sha256(data).hexdigest()})
        else:
            raise RuntimeError("corrupt output accepted: " + label)
    blocked = next(row for row in rows if row["id"] == "secondary-cannot-fund-issuer-gap")
    changed = deepcopy(blocked["validation"]["output"])
    changed.update(investorExitProceedsMinor="240", investorMoic={"numerator": "6", "denominator": "5"})
    try:
        validate_growth_equity_result(blocked["input"], encode(changed))
    except NumericalError as error:
        refused.append({"case": "fabricated-blocked-return", "code": error.code, "field": error.field,
                        "artifactSha256": sha256(encode(changed)).hexdigest()})
    else:
        raise RuntimeError("blocked return accepted")
    sources = [FIXTURES, BRIDGE, Path(__file__), QUANT / "tests/growth-equity-fixtures.json",
               QUANT / "tests/reference_studies/growth-equity-2026-12-04-inputs.json",
               QUANT / "tests/reference_studies/growth-equity-2026-12-04-observed.json",
               ROOT / "platform/evaluation/results/growth-equity-result-validation/PLAN.md"]
    # Includes transitive local numerical dependencies, not unrelated producers.
    sources.extend(QUANT / "gefi_quant" / (name + ".py") for name in (
        "__init__", "growth_equity", "growth_equity_exit", "growth_equity_result_validation",
        "waterfall", "cap_table", "cash", "debt", "discounting", "dated_returns",
        "fund_performance", "sparse_dated_returns", "reference_common"))
    return {"scope": spec["scope"], "experimentStatus": "not_run", "admissionStatus": "not_admitted",
            "cases": rows, "bridgeTransactions": bridge_rows, "refusals": refused,
            "sources": {str(p.relative_to(ROOT)): sha256(p.read_bytes()).hexdigest() for p in sources},
            "summary": {"referenceCases": len(rows), "bridgeTransactions": len(bridge_rows),
                        "refusedCorruptions": len(refused), "minorUnitTolerance": "0", "ratioTolerance": "0"}}


def main():
    # Require a committed source revision; never attribute dirty implementation
    # bytes to a clean SHA. Evidence output must be a new file, not an old receipt.
    status = subprocess.check_output(["git", "status", "--porcelain"], cwd=ROOT, text=True)
    if status.strip():
        raise SystemExit("commit tracked source before recording evidence")
    target = Path(sys.argv[1])
    report = evaluate()
    report.update(sourceRevision=subprocess.check_output(["git", "rev-parse", "HEAD"], cwd=ROOT, text=True).strip(),
                  python=sys.version, platform=platform.platform(), command=" ".join(sys.argv))
    with target.open("x") as output:
        output.write(json.dumps(report, sort_keys=True, indent=2, allow_nan=False) + "\n")
    print(json.dumps(report["summary"], sort_keys=True))


if __name__ == "__main__":
    main()
