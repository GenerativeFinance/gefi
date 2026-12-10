"""Project the admitted GF-M32 cases and replay its registered grid for the workspace."""

import argparse
from datetime import date
import json
from pathlib import Path

from gfm_experiments import (
    HERE, QUANT, STUDIES, Runner, canonical, check_agreement, evaluate,
    load_protocol, load_study, measure_for, metric, sha256,
)


def _project(config, output):
    path = {row["date"]: row["retention"] for row in output.get("dilutionPath", [])}
    days = (date.fromisoformat(config["exitDate"]) - date.fromisoformat(config["valuationDate"])).days
    return {
        "valuationDate": config["valuationDate"], "exitDate": config["exitDate"], "holdingDays": days,
        "investmentMinor": config["investmentMinor"], "exitMultiplePpm": config["exitMultiplePpm"],
        "exitMetricMinor": config["exitMetricMinor"], "metricBasis": config["metricBasis"],
        "exitNetDebtMinor": config["exitNetDebtMinor"],
        "target": config["target"], "targetMoic": output.get("targetMoic"),
        "rounds": [{"date": row["date"], "dilutionPpm": row["dilutionPpm"], "retention": path.get(row["date"])}
                   for row in config["dilutionRounds"]],
        "retention": output.get("retention"),
        "status": output.get("computationStatus", "rejected"), "feasibility": output.get("feasibility"),
        "reason": output.get("reason", output.get("errorCode")),
        "preMoneyMinor": output.get("impliedPreMoneyMinor"), "postMoneyMinor": output.get("impliedPostMoneyMinor"),
        "currentOwnership": output.get("requiredCurrentOwnership"), "exitOwnership": output.get("requiredExitOwnership"),
    }


def build():
    declaration_path = QUANT / "declarations/vc-valuation-1.0.0.json"
    declaration_bytes = declaration_path.read_bytes()
    declaration = json.loads(declaration_bytes)
    binding = declaration["evidence"]
    producer = declaration["producer"]
    for pin in [producer, *producer["dependencies"]]:
        if sha256((HERE.parent / pin["path"]).read_bytes()) != pin["sha256"]:
            raise ValueError(f"GF-M32 producer pin changed: {pin['path']}")
    protocol, protocol_digest = load_protocol("GF-M32")
    spec = load_study(protocol)
    archive_path = STUDIES / f"{binding['referenceStudy']}-observed.json"
    archive_bytes = archive_path.read_bytes()
    if (protocol_digest, protocol["population"]["inputSha256"], sha256(archive_bytes)) != (
        binding["protocolSha256"], binding["referenceStudyInputSha256"], binding["referenceStudyObservedSha256"],
    ):
        raise ValueError("GF-M32 declaration and study bindings differ")
    archived = json.loads(archive_bytes)
    run = Runner(spec)
    matched, total, observed = check_agreement(spec, run)
    metrics = [metric("reference-check-agreement", matched, "checks", total)]
    metrics += measure_for("GF-M32")(protocol, spec, run, observed)
    metrics.append(metric("reexecution-mismatch-count", run.reexecution_mismatches(), "executions", len(run.calls)))
    status, _ = evaluate(protocol["criteria"], metrics)
    if status != "passed" or any(case["observed"] != observed[case["id"]] for case in archived["cases"]):
        raise ValueError("GF-M32 replay did not reproduce the admitted evidence")

    source = {case["id"]: case["input"] for case in spec["cases"]}
    fixed = source["reference-two-round-dilution"]
    annual = source["annual-rate-target"]
    grid = protocol["population"]["perturbationGrid"]
    replayed = {canonical(config): json.loads(output) for config, output, _ in run.calls[len(source):]}
    groups = {
        "exitMultiple": [dict(fixed, exitMultiplePpm=value) for value in grid["exitMultiplePpm"]],
        "roundCount": [dict(fixed, dilutionRounds=rounds) for rounds in grid["dilutionRounds"].values()],
        "moicHoldingPeriod": [dict(fixed, exitDate=value) for value in grid["holdingPeriodExitDates"]],
        "annualHoldingPeriod": [dict(annual, exitDate=value) for value in grid["holdingPeriodExitDates"]],
    }
    ranges = {}
    for key, configs in groups.items():
        points = []
        for config in configs:
            output = replayed[canonical(config)]
            if output.get("feasibility") != "feasible":
                raise ValueError(f"GF-M32 range includes an infeasible point: {key}")
            points.append({field: output[field] for field in ("impliedPreMoneyMinor", "impliedPostMoneyMinor")})
        ranges[key] = {field: sorted({p[field] for p in points}, key=int) for field in points[0]}

    units = {(config["currency"], config["minorDigits"]) for config, _, _ in run.calls}
    if len(units) != 1:
        raise ValueError("GF-M32 cases have incompatible money units")
    currency, digits = units.pop()
    return {
        "model": "GF-M32", "version": producer["version"], "registryVersion": producer["modelVersionId"],
        "dataRights": protocol["dataRights"], "currency": currency, "minorDigits": digits,
        "study": archived["profile"], "experimentVersion": protocol["version"], "experimentStatus": status,
        "checks": matched, "executions": len(run.calls),
        "sources": {
            "declarationSha256": sha256(declaration_bytes), "observedSha256": sha256(archive_bytes),
            "protocolSha256": protocol_digest,
        },
        "cases": {case["id"]: _project(case["input"], case["observed"]) for case in archived["cases"]},
        "ranges": ranges,
    }


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("output", type=Path)
    output = parser.parse_args().output
    projection = build()
    with output.open("x", encoding="utf-8") as stream:
        stream.write(json.dumps(projection, indent=2) + "\n")
