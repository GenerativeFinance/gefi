"""Independent exact readback of one frozen GF-M73 paper comparison; no model calls."""
import argparse
from fractions import Fraction as F
import hashlib
import json
from pathlib import Path
import subprocess

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
FIXTURE = HERE / "fixtures/gfm73-comparison-parity-v1.json"
SOURCES = {
    "protocol": ("evaluation/protocols/gfm73-paper-transfer-v1.json", "11025041c70df002fc23f33f7daad472c98cef9443f24f97d39ede7e5512054b"),
    "report": ("evaluation/results/gfm73-paper-transfer-v1.json", "8504d44ad5f730d6f1b3b7ca5db9b02a91f84529d59d7f603636c6d55a05d7b8"),
    "worked": ("services/quant-engine/declarations/execution-completion-policy-1.0.0-example.json", "8bcecac0800a656e6229e32bd2d485f7d92830ac89228e16d06672c918c4c43a"),
}


def ratio(value):
    value = F(value)
    return {"numerator": str(value.numerator), "denominator": str(value.denominator)}


def reference():
    # Authored from #810's registered inputs and fixed decisions, never from
    # model-produced costs. Shares, prices and fees are exact rational inputs.
    schedules = {"learned": [10, 5], "arrival": [10, 0], "twap": [5, 5]}
    expected = {}
    for policy, schedule in schedules.items():
        filled, cost, buckets = 0, F(0), []
        for index, (request, mid, volume, depth) in enumerate(zip(schedule, [100, 115], [30, 24], [2, 10], strict=True)):
            shares = min(request, 10 - filled, volume // 2, depth)
            price = mid + 1 if shares else None
            fee = F(shares * price * 4, 10_000) if shares else F(0)
            cost += shares * (price - 100) + fee if shares else fee
            filled += shares
            buckets.append({"bucket": index, "requestedShares": request, "filledShares": shares,
                            "fillPriceMinor": ratio(price) if price is not None else None, "feeMinor": ratio(fee)})
        residual = 10 - filled
        opportunity, penalty = residual * 15, residual * 50
        expected[policy] = {"decisionSchedule": schedule, "filledShares": filled, "unfilledShares": residual,
                            "completionStatus": "incomplete_unfilled", "buckets": buckets,
                            "executionShortfallMinor": ratio(cost), "terminalOpportunityCostMinor": ratio(opportunity),
                            "completionPenaltyMinor": ratio(penalty), "rawShortfallBps": ratio((cost + opportunity) * 10),
                            "penalizedCostBps": ratio((cost + opportunity + penalty) * 10)}
    return {
        "scope": "independent_synthetic_retained_readback_not_scoring_or_admission",
        "scenario": "shallow-rally", "simulator": "displayed-book", "producer": "paper-book-execution-1.0.0",
        "configuration": {"order": {"side": "buy", "quantity": 10, "arrivalPriceMinor": "100", "currency": "USD", "minorDigits": 2},
                          "horizonBuckets": 2, "bucketDurationMs": 250, "participationCap": "0.5",
                          "midsMinor": [100, 115], "volumes": [30, 24],
                          "book": {"halfSpread": [1, 1], "depth": [2, 10], "latency": 0, "feeBps": "4"},
                          "completionPenaltyBps": "5000", "terminalMarkMinor": "115",
                          "normalizerMinor": "1000", "includeIncompleteOrders": True},
        "method": "Fill=min(request, remaining parent, floor(volume/2), displayed depth). Buy price=mid+1. Fee=fill*price*4/10000. Residual move=unfilled*(115-100). Penalty=unfilled*100*5000/10000. Every bps metric divides by the full parent1000minor notional, including incomplete orders.",
        "policyProvenance": "Frozen #755 seed17 decisions only. Its distinct validation/test results are not interchangeable with #810's paper comparison.",
        "expected": expected,
    }


def audit():
    fixture = json.loads(FIXTURE.read_bytes())
    if fixture != reference():
        raise ValueError("independent reference changed")
    records, source_receipts = {}, {}
    for key, (relative, wanted) in SOURCES.items():
        data = (ROOT / relative).read_bytes()
        observed = hashlib.sha256(data).hexdigest()
        if observed != wanted:
            raise ValueError(f"unrecognized {key} bytes")
        records[key] = json.loads(data)
        source_receipts[key] = {"path": relative, "sha256": observed}
    protocol, report, worked = (records[name] for name in ("protocol", "report", "worked"))
    selected = [row for row in report["rows"] if (row["scenarioId"], row["simulator"]) ==
                (fixture["scenario"], fixture["simulator"])]
    scenario = next(row for row in protocol["scenarios"] if row["id"] == fixture["scenario"])
    checks = []

    def check(label, expected, observed):
        checks.append({"label": label, "expected": expected, "observed": observed, "passed": expected == observed})

    context = fixture["configuration"]
    check("all-three-policies-retained-including-incomplete", ["arrival", "learned", "twap"], sorted(row["policy"] for row in selected))
    check("parent-order", context["order"], protocol["order"])
    check("horizon-buckets", context["horizonBuckets"], protocol["computeBounds"]["bucketsPerCase"])
    check("documented-bucket-duration", True, "each 250 ms bucket" in protocol["informationCutoff"])
    check("participation-cap", context["participationCap"], protocol["participationCap"])
    check("spread-depth-fee-latency-shared-input", context["book"], scenario["book"])
    check("market-mids", context["midsMinor"], scenario["mids"])
    check("market-volume", context["volumes"], scenario["volumes"])
    check("residual-penalty-rate", context["completionPenaltyBps"], protocol["completionPenaltyBps"])
    check("parent-not-filled-notional", context["normalizerMinor"], str(protocol["order"]["quantity"] * int(protocol["order"]["arrivalPriceMinor"])))
    check("policy-export-binding", protocol["policy"]["version"], worked["observedOutput"]["modelVersion"])
    for row in selected:
        policy = row["policy"]
        check(policy + "/full-horizon", [0, 1], [step["bucket"] for step in row["buckets"]])
        check(policy + "/quantity-conservation", 10, row["filledShares"] + row["unfilledShares"])
        for field, expected in fixture["expected"][policy].items():
            actual = row[field]
            if field == "buckets":
                actual = [{key: step[key] for key in expected[0]} for step in actual]
            check(policy + "/" + field, expected, actual)
    return {"scope": fixture["scope"], "sourceRevision": subprocess.check_output(["git", "rev-parse", "HEAD"], cwd=ROOT, text=True).strip(),
            "empiricalStatus": report["empiricalExperimentStatus"], "admission": "not_admitted",
            "configurationBinding": "single pinned protocol; no per-policy configuration override or shared authorization inferred",
            "sources": source_receipts, "checks": checks, "checked": len(checks),
            "status": "passed" if all(row["passed"] for row in checks) else "failed"}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--reference", action="store_true", help="Print authored expectations without reading model results")
    args = parser.parse_args()
    result = reference() if args.reference else audit()
    print(json.dumps(result, indent=2))
    return 0 if args.reference or result["status"] == "passed" else 1


if __name__ == "__main__":
    raise SystemExit(main())
