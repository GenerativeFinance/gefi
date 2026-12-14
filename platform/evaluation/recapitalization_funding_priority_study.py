"""GF-M27-FP: measure the declared recapitalization-1.1.0 funding-priority entry against its registered protocol.

The protocol and the synthetic inputs were registered and pushed (REGISTRATION) before this measure first ran.
GF-M27 v1 (recapitalization-1.0.0) is not re-scored: its frozen study is only replayed, read-only, as a retention
check and as the comparison population for the withholding rule.

  python evaluation/recapitalization_funding_priority_study.py --out <path>      # run and write an attempt
  python evaluation/recapitalization_funding_priority_study.py --verify <path>   # rerun and require identical bytes
"""
import argparse
import copy
import hashlib
import json
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
PLATFORM = HERE.parent
QUANT = PLATFORM / "services/quant-engine"
PROTOCOL = HERE / "protocols/gfm27-funding-priority-v1.json"
RESULT = HERE / "results/gfm27-funding-priority/attempt-1.json"
DECLARATION = QUANT / "declarations/recapitalization-1.1.0.json"
REGISTRATION = "2eefbe05eaadc1ae98415323e0dcf79e86512add"
PROTOCOL_SHA256 = "ad9670e6b8f116d69f79290706649ff0cc3888d0b84c1c3a4e8d4374643e9368"
V1_PROTOCOL = HERE / "gfm_protocols/GF-M27.json"

sys.path.insert(0, str(QUANT))
from gefi_quant.cash import NumericalError  # noqa: E402
from gefi_quant.recapitalization import recapitalization, recapitalization_funding_priority  # noqa: E402

UNIT = "USD minor units"
ADDED = {"modelVersion", "requestedDistributionMinor", "unfulfilledDistributionMinor",
         "proposedDistributionFundingStatus", "distributionWithheldForDebtFunding"}


def sha256(path):
    return hashlib.sha256(Path(path).read_bytes()).hexdigest()


def pinned(path, expected, what):
    actual = sha256(path)
    if actual != expected:
        raise SystemExit(f"{what} changed: {path} {actual} != {expected}")
    return actual


def run(entry, supplied):
    value = copy.deepcopy(supplied)
    try:
        out = entry(value)
    except NumericalError as error:
        out = {"errorCode": error.code, "field": error.field}
    if value != supplied:
        raise SystemExit("entry mutated its input")
    return out


def resolve(observed, path):
    actual = observed
    for part in path.split("."):
        actual = actual[int(part)] if isinstance(actual, list) else actual[part]
    return actual


def bridge(case_input):
    debt = case_input["proposedDebt"]
    sources = int(case_input["openingCashMinor"]) + int(case_input["equityInjectionMinor"]) + sum(
        int(f["openingPrincipalMinor"]) for f in debt["facilities"])
    mandatory = sum(int(f[k]) for f in case_input["oldFacilities"]
                    for k in ("principalMinor", "accruedInterestMinor", "prepaymentFeeMinor")) + int(case_input["transactionFeesMinor"])
    return sources, mandatory, int(debt["reserveCashMinor"])


def measure():
    protocol = json.loads(PROTOCOL.read_bytes())
    pinned(PROTOCOL, PROTOCOL_SHA256, "protocol")
    revision = protocol["revisionOf"]
    pinned(V1_PROTOCOL, revision["protocolSha256"], "GF-M27 v1 protocol")
    declaration = json.loads(DECLARATION.read_bytes())
    producer = declaration["producer"]
    if producer["version"] != protocol["producer"]["version"]:
        raise SystemExit("declared producer version differs from the registered one")
    engine = pinned(QUANT / producer["path"].removeprefix("services/quant-engine/"), producer["sha256"], "producer")
    dependencies = [{"path": d["path"], "sha256": pinned(PLATFORM / d["path"], d["sha256"], "producer dependency")}
                    for d in producer["dependencies"]]

    studies, rows = [], []
    for study in protocol["population"]["studies"]:
        path = PLATFORM / study["inputs"]
        pinned(path, study["inputSha256"], f"inputs {study['study']}")
        spec = json.loads(path.read_bytes())
        if [c["id"] for c in spec["cases"]] != study["caseIds"]:
            raise SystemExit(f"case ids differ from the protocol: {study['study']}")
        studies.append({"study": study["study"], "inputs": study["inputs"], "inputSha256": study["inputSha256"],
                        "cases": len(spec["cases"])})
        for case in spec["cases"]:
            revised = run(recapitalization_funding_priority, case["input"])
            proposed = run(recapitalization, case["input"])
            zeroed = run(recapitalization, {**case["input"], "requestedDistributionMinor": "0"})
            checked = []
            for check in case["checks"]:
                # The new study's checks apply to 1.1.0; the frozen v1 checks are replayed on 1.0.0 (retention).
                target = revised if study is protocol["population"]["studies"][0] else proposed
                try:
                    actual = resolve(target, check["path"])
                except (KeyError, IndexError, TypeError):
                    actual = "<missing>"
                checked.append({"path": check["path"], "expected": check["expected"], "actual": actual,
                                "matched": actual == check["expected"]})
            rows.append({"study": study["study"], "id": case["id"], "input": case["input"], "revised": revised,
                         "proposed": proposed, "zeroed": zeroed, "checks": checked})

    residual, excess, unfunded, mismatch, parity, withheld, blocked, refused = 0, 0, 0, 0, 0, 0, 0, 0
    mismatches = []
    for row in rows:
        r, p, z, c = row["revised"], row["proposed"], row["zeroed"], row["input"]
        if ("errorCode" in r) != ("errorCode" in p) or ("errorCode" in r and (r["errorCode"], r["field"]) != (p["errorCode"], p["field"])):
            parity += 1
            mismatches.append({"case": row["id"], "criterion": "refusal-parity-mismatch-count"})
        if "errorCode" in r:
            refused += 1
            continue
        s, m, reserve = bridge(c)
        requested = int(c["requestedDistributionMinor"])
        dist, gap, retained = int(r["distributionMinor"]), int(r["fundingGapMinor"]), int(r["retainedCashMinor"])
        residual = max(residual, abs(int(r["sourcesMinor"]) - s), abs(int(r["payoffMinor"]) - (m - int(c["transactionFeesMinor"]))),
                       abs(gap - max(0, m - s)), abs(s + gap - m - dist - retained))
        if (dist < 0 or dist > requested or dist > max(0, s - m - reserve) or (dist > 0 and gap > 0)
                or dist + int(r["unfulfilledDistributionMinor"]) != requested):
            excess += 1
        if dist > 0 and r["computationStatus"] != "computed":
            unfunded += 1
        rule = p["computationStatus"] == "blocked_debt_funding" and p["distributionMinor"] != "0"
        basis = z if rule else p
        wrong = [k for k in basis if k not in ADDED and r.get(k) != basis[k]]
        if (r["distributionWithheldForDebtFunding"] != rule or r["proposedDistributionFundingStatus"] != p["computationStatus"]
                or r["requestedDistributionMinor"] != c["requestedDistributionMinor"] or r["modelVersion"] != "recapitalization-1.1.0"
                or r["unfulfilledDistributionMinor"] != str(requested - dist) or wrong):
            mismatch += 1
            mismatches.append({"case": row["id"], "criterion": "withholding-rule-mismatch-count", "fields": wrong})
        withheld += bool(r["distributionWithheldForDebtFunding"])
        blocked += r["computationStatus"] == "blocked_debt_funding"

    new_rows = [row for row in rows if row["study"] == protocol["population"]["studies"][0]["study"]]
    old_rows = [row for row in rows if row["study"] != protocol["population"]["studies"][0]["study"]]
    values = {
        "reference-check-agreement": (sum(ch["matched"] for row in new_rows for ch in row["checks"]), "checks"),
        "v1-reference-check-agreement": (sum(ch["matched"] for row in old_rows for ch in row["checks"]), "checks"),
        "funding-balance-residual-max": (residual, UNIT),
        "distribution-excess-count": (excess, "executions"),
        "unfunded-distribution-count": (unfunded, "executions"),
        "withholding-rule-mismatch-count": (mismatch, "executions"),
        "refusal-parity-mismatch-count": (parity, "executions"),
        "withheld-execution-count": (withheld, "executions"),
        "blocked-debt-funding-count": (blocked, "executions"),
        "refused-execution-count": (refused, "executions"),
    }
    metrics = [{"id": k, "unit": u, "value": v} for k, (v, u) in values.items()]
    criteria = protocol["criteria"]
    outcomes = {}
    for criterion in criteria:
        value, unit = values[criterion["metricId"]]
        if unit != criterion["unit"]:
            outcomes[criterion["id"]] = "inconclusive"
        else:
            outcomes[criterion["id"]] = "passed" if value == criterion["threshold"] else "failed"
    status = "failed" if "failed" in outcomes.values() else "inconclusive" if "inconclusive" in outcomes.values() else "passed"
    return {
        "experimentId": protocol["experimentId"],
        "catalogueExperimentId": protocol["catalogueExperimentId"],
        "attemptId": "GF-M27-FP-attempt-1",
        "protocol": "evaluation/protocols/gfm27-funding-priority-v1.json",
        "protocolSha256": PROTOCOL_SHA256,
        "registrationCommit": REGISTRATION,
        "revisionOf": revision,
        "producer": {"version": producer["version"], "entry": producer["entry"], "path": producer["path"], "sha256": engine,
                     "dependencies": dependencies, "declaration": "services/quant-engine/declarations/recapitalization-1.1.0.json",
                     "declarationSha256": sha256(DECLARATION)},
        "populations": studies,
        "status": status,
        "criterionOutcomes": outcomes,
        "metrics": metrics,
        "mismatches": mismatches,
        "contract": {"criteria": [{k: c[k] for k in ("id", "metricId", "unit", "operator", "threshold", "description")} for c in criteria],
                     "metrics": [m for m in metrics if m["id"] in {c["metricId"] for c in criteria}],
                     "criterionOutcomes": outcomes, "states": {"computation": status}},
        "executions": [{k: row[k] for k in ("study", "id", "revised", "proposed", "zeroed", "checks")} for row in rows],
        "notClaimed": protocol["notClaimed"],
    }


def encode(report):
    return (json.dumps(report, indent=2, ensure_ascii=False) + "\n").encode()


def main(argv=None):
    parser = argparse.ArgumentParser()
    group = parser.add_mutually_exclusive_group(required=True)
    group.add_argument("--out")
    group.add_argument("--verify")
    args = parser.parse_args(argv)
    report = measure()
    data = encode(report)
    if args.out:
        Path(args.out).parent.mkdir(parents=True, exist_ok=True)
        Path(args.out).write_bytes(data)
    elif Path(args.verify).read_bytes() != data:
        raise SystemExit(f"replay differs from {args.verify}")
    print(json.dumps({"status": report["status"], "criterionOutcomes": report["criterionOutcomes"],
                      "measured": {m["id"]: m["value"] for m in report["metrics"]}}))


if __name__ == "__main__":
    main()
