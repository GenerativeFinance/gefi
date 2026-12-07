"""Retained GF-M06/GF-M08 acceptance audit; no fitting, scoring or admission."""
from __future__ import annotations

import argparse
import hashlib
import json
import re
from pathlib import Path

import credit_calibration_experiment as credit
import mortgage_competing_risk_experiment as mortgage
from credit_mortgage_population_readback import build_readback, require_equal

HERE = Path(__file__).resolve().parent
STUDIES = ((credit, "credit-oracle-1.0.0", "inconclusive"),
           (mortgage, "mortgage-hazard-1.0.0", "failed"))
ATTEMPT = re.compile(r"(development|final)-attempt-([1-9][0-9]*)\.json")


def sha(data):
    return hashlib.sha256(data).hexdigest()


def project_criteria(protocol, metrics):
    """Existing shared Criterion fields, without inventing a strict-comparison epsilon."""
    result = []
    for c in protocol["criteria"]:
        common = {"id": c["id"], "metricId": c["metricId"], "unit": metrics[c["metricId"]]["unit"]}
        if c["operator"] == "interval_within":
            for suffix, op, threshold in zip(("lower", "upper"), ("gte", "lte"), c["threshold"]):
                result.append({**common, "id": c["id"] + "-" + suffix, "operator": op, "threshold": threshold})
        else:
            op = {"eq": "eq", "interval_below_zero": "lte", "interval_above_zero": "gte"}[c["operator"]]
            result.append({**common, "operator": op, "threshold": c["threshold"]})
    return result


def projected_status(criteria, metrics):
    """Existing shared lte/gte/eq semantics; original study decisions are checked separately."""
    outcomes = []
    for c in criteria:
        m = metrics[c["metricId"]]
        if m["value"] is None:
            outcomes.append("inconclusive")
            continue
        interval = m.get("interval")
        low, high = (interval["lower"], interval["upper"]) if interval else (m["value"], m["value"])
        t = c["threshold"]
        if c["operator"] == "lte":
            state = "passed" if high <= t else "failed" if low > t else "inconclusive"
        elif c["operator"] == "gte":
            state = "passed" if low >= t else "failed" if high < t else "inconclusive"
        else:
            state = "passed" if low == high == t else "failed" if t < low or t > high else "inconclusive"
        outcomes.append(state)
    return "failed" if "failed" in outcomes else "inconclusive" if "inconclusive" in outcomes else "passed"


def shared_projection(protocol, report):
    """Per-attempt Criterion/Metric example, not an authorized ExperimentResult.

    The development study may pass its subset while final-only observations are
    absent. Under the full final plan that is inconclusive, never a final pass.
    """
    criteria = [{**c, "description": "Registered final criterion; original stage decision remains separately retained."}
                for c in project_criteria(protocol, report["metrics"])]
    metrics = []
    for identifier, m in sorted(report["metrics"].items()):
        interval = m.get("interval")
        metrics.append({"id": identifier, "value": m["value"], "unit": m["unit"], "denominator": None,
                        "interval": [interval["lower"], interval["upper"]] if interval else None})
    return {"scope": "full_final_plan_projection_not_admission", "criteria": criteria, "metrics": metrics,
            "status": projected_status(criteria, report["metrics"]),
            "unmeasuredMetricIds": [m["id"] for m in metrics if m["value"] is None]}


def validate_projection(module, protocol, report, contract):
    require_equal(module.decide(protocol, report["metrics"], report["stage"]), report["decision"], "recorded decision")
    require_equal(contract["registeredStatus"], report["decision"]["status"], "projected status")
    expected = project_criteria(protocol, report["metrics"])
    actual = [{k: c[k] for k in ("id", "metricId", "unit", "operator", "threshold")} for c in contract["criteria"]]
    require_equal(actual, expected, "registered criterion projection")
    ids = [m["id"] for m in contract["metrics"]]
    require_equal(len(ids), len(set(ids)), "unique projected metric IDs")
    require_equal(set(ids), set(report["metrics"]), "complete projected metrics")
    for m in contract["metrics"]:
        original = report["metrics"][m["id"]]
        interval = original.get("interval")
        require_equal((m["value"], m["unit"], m["interval"]),
                      (original["value"], original["unit"], [interval["lower"], interval["upper"]] if interval else None),
                      "projected observation " + m["id"])
    require_equal(projected_status(expected, report["metrics"]), report["decision"]["status"],
                  "shared comparator boundary requires owner decision")


def audit_study(module, version, outcome, population):
    platform = HERE.parent
    path = platform / "services/quant-engine/declarations" / (version + ".json")
    declaration = json.loads(path.read_bytes())
    protocol_bytes = module.PROTOCOL.read_bytes()
    protocol, evidence = json.loads(protocol_bytes), declaration["evidence"]
    require_equal(sha(protocol_bytes), evidence["protocol"]["sha256"], "frozen protocol")
    require_equal((declaration["experimentId"], declaration["producer"]["version"]),
                  (protocol["experimentId"], version), "declaration identity")
    records = []
    for stage in ("development", "final"):
        files = sorted((int(m[2]), p) for p in module.RESULTS.iterdir()
                       if (m := ATTEMPT.fullmatch(p.name)) and m[1] == stage)
        require_equal([n for n, _ in files], list(range(1, len(files) + 1)), "contiguous retained attempts")
        if not files:
            raise ValueError("missing retained stage")
        for number, report_path in files:
            data = report_path.read_bytes()
            report = json.loads(data)
            require_equal((report["stage"], report["attempt"], report["experimentId"], report["protocolVersion"]),
                          (stage, number, protocol["experimentId"], protocol["version"]), "attempt identity")
            require_equal(report["protocolSha256"], sha(protocol_bytes), "attempt protocol")
            require_equal(report["producer"]["version"], version, "attempt producer")
            require_equal(report["treeDirty"], False, "committed attempt source")
            require_equal(module.decide(protocol, report["metrics"], stage), report["decision"], "recorded decision")
            for file, digest in report["producer"]["files"].items():
                require_equal(sha((platform / "services/quant-engine" / file).read_bytes()), digest, "producer file " + file)
            if number == 1:
                require_equal(sha(data), evidence[stage + "Attempt"]["sha256"], "original attempt bytes")
            row = {"id": f'{protocol["experimentId"]}-{stage}-attempt-{number}', "stage": stage, "attempt": number,
                   "reportPath": str(report_path.relative_to(platform)), "reportSha256": sha(data),
                   "status": report["decision"]["status"], "criteria": report["decision"]["criteria"],
                   "sourceRevision": report["sourceRevision"], "environment": report["environment"],
                   "recordedExecutionStartedAt": report.get("startedAt"), "baseline": report["baseline"], "dataset": report["dataset"],
                   "sharedProjection": shared_projection(protocol, report)}
            if stage == "final":
                contract_bytes = report_path.with_suffix(".contract.json").read_bytes()
                contract = json.loads(contract_bytes)
                require_equal(contract["sourceReportSha256"], sha(data), "contract report")
                require_equal(contract["sourceProtocolSha256"], sha(protocol_bytes), "contract protocol")
                validate_projection(module, protocol, report, contract)
                row.update(contractSha256=sha(contract_bytes), metrics=contract["metrics"])
                if number == 1:
                    require_equal(row["status"], outcome, "published outcome")
                    for key, value in (("reportSha256", sha(data)), ("protocolSha256", sha(protocol_bytes)),
                                       ("evidenceContractSha256", sha(contract_bytes)), ("dataset", report["dataset"])):
                        require_equal(population[key], value, "population " + key)
            records.append(row)
    example_path = path.with_name(version + "-example.json")
    example = json.loads(example_path.read_bytes())
    return {"experimentId": protocol["experimentId"], "producerVersion": version,
            "declarationPath": str(path.relative_to(platform)), "declarationSha256": sha(path.read_bytes()),
            "example": {"path": str(example_path.relative_to(platform)), "sha256": sha(example_path.read_bytes()),
                        "configurationSha256": example["output"]["configurationSha256"]},
            "productAvailability": evidence["productAvailability"], "sharedAdmission": evidence["sharedAdmission"],
            "registeredAt": protocol["registeredAt"], "protocolSha256": sha(protocol_bytes), "population": population, "attempts": records}


def build_assessment():
    populations = {r["experimentId"]: r for r in build_readback()["studies"]}
    return {"scope": "retained_synthetic_acceptance_audit_not_admission", "newModelExecution": "not_run",
            "durableAdmission": "not_executed", "studies": [audit_study(m, v, o, populations[json.loads(m.PROTOCOL.read_bytes())["experimentId"]])
                                                             for m, v, o in STUDIES]}


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("output", type=Path)
    output = parser.parse_args().output
    content = json.dumps(build_assessment(), sort_keys=True, indent=2) + "\n"
    with output.open("x", encoding="utf8") as target:
        target.write(content)
