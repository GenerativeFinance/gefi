"""Reproduce the registered synthetic GF-M39 financial and timing checks."""

import argparse
from collections import Counter
from fractions import Fraction
import json
from math import ceil
from pathlib import Path
import platform

from gfm_experiments import Runner, canonical, check_agreement, evaluate, load_study, metric, rational, sha256, unavailable
from frozen_owner_study import STUDIES


PROTOCOL = Path(__file__).with_name("protocols") / "gfm39-fund-cash-conformance-v1.json"
RECONCILIATION_CHECKS = {
    "call_allocation_conservation", "distribution_allocation_conservation",
    "contribution_conservation", "fulfillment_rule", "cash_roll_forward",
    "called_paid_unpaid_reconciliation", "commitment_reconciliation",
    "recallable_capacity_reconciliation", "recycling_no_double_count",
}


def stress_checks(output):
    computed = [row for row in output["stresses"] if row["status"] == "computed"]
    excluded = [row["stressId"] for row in output["stresses"] if row["status"] == "infeasible_stressed_plan"]
    checks = checked = 0
    for audit in [output["baselineReconciliation"], *(row["reconciliation"] for row in computed)]:
        seen = Counter(row["check"] for row in audit["checks"])
        checked += len(RECONCILIATION_CHECKS)
        checks += sum(seen[name] != 1 for name in RECONCILIATION_CHECKS)
        checks += sum(row["check"] not in RECONCILIATION_CHECKS or row["status"] != "passed" or
                      row["absoluteResidualMinor"] != "0" for row in audit["checks"])
    gaps = {"baseline": int(output["baseline"]["maxFundingGapMinor"])}
    gaps.update((row["stressId"], int(row["metrics"]["maxFundingGapMinor"])) for row in computed)
    maximum = max(gaps.values())
    attained = [name for name, value in gaps.items() if value == maximum]
    reported = output["liquidityRequirement"]
    gap_violation = (int(reported["maxFundingGapMinor"]) != maximum or
                     Counter(reported["attainedBy"]) != Counter(attained) or
                     Counter(reported["excludedInfeasibleStressIds"]) != Counter(excluded))
    return (checks, checked), gap_violation, {"maxFundingGapMinor": str(maximum), "infeasibleStresses": len(excluded)}


def call_dates(scenarios, distributions, quantiles):
    bundles = max(len(distributions), max((len(row["callDates"]) for row in scenarios), default=0))
    violations = 0
    for index in range(bundles):
        if index >= len(distributions) or any(index >= len(row["callDates"]) for row in scenarios):
            violations += 1
            continue
        row = distributions[index]
        values = sorted(scenario["callDates"][index] for scenario in scenarios)
        total = len(values)
        if total == 0:
            violations += 1
            continue
        counts = Counter(values)
        feasible = Counter(scenario["callDates"][index] for scenario in scenarios if scenario["status"] == "computed")
        expected = [(key, counts[key], feasible[key], Fraction(counts[key], total)) for key in sorted(counts)]
        observed = [(item["callDate"], item["count"], item["feasibleCount"], rational(item["frequency"]))
                    for item in row["outcomes"]]
        ranks = [ceil(Fraction(p) * total) for p in quantiles]
        expected_ranks = [(p, rank, values[rank - 1]) for p, rank in zip(quantiles, ranks)]
        observed_ranks = [(item["p"], item["rank"], item["callDate"]) for item in row["quantiles"]]
        violations += row["scenarioCount"] != total or observed != expected or observed_ranks != expected_ranks
    return violations, bundles


def gap_counts(output):
    scenarios = output["scenarios"]
    feasible = [row for row in scenarios if row["status"] == "computed"]
    total, count = len(scenarios), len(feasible)
    inconsistent = (output["scenarioCount"] != total or output["feasibleScenarioCount"] != count or
                    output["infeasibleScenarioCount"] != total - count)
    gap, period = output["firstFundingGapDateDistribution"], output["periodDispersion"]
    inconsistent |= any(item["scenarioCount"] != count or item["basis"] != "feasible_scenarios_only"
                        for item in (gap, period))
    if not count:
        return (inconsistent or gap["outcomes"] is not None or period["periods"] is not None or
                output["computationStatus"] != "unavailable_no_feasible_scenarios" or
                any(item["status"] != "unavailable_no_feasible_scenarios" for item in (gap, period)))
    counts = Counter(row["firstFundingGapDate"] or "no_funding_gap" for row in feasible)
    expected = [(key, counts[key], Fraction(counts[key], count)) for key in sorted(counts)]
    observed = [(item["firstFundingGapDate"], item["count"], rational(item["frequency"])) for item in gap["outcomes"]]
    return (inconsistent or sorted(observed) != expected or not period["periods"] or
            any(item["status"] != "computed" for item in (gap, period)))


def run():
    raw = PROTOCOL.read_bytes()
    protocol = json.loads(raw)
    numerators, denominators = Counter(), Counter()
    observations = []
    for population in protocol["populations"]:
        spec = load_study(protocol, population)
        archive = (STUDIES / f'{population["study"]}-observed.json').read_bytes()
        if sha256(archive) != population["observedSha256"]:
            raise ValueError("archived fund cash observations changed")
        archived = {row["id"]: row["observed"] for row in json.loads(archive)["cases"]}
        if list(archived) != population["caseIds"]:
            raise ValueError("archived fund cash population changed")
        producer = Runner(spec)
        matched, total, outputs = check_agreement(spec, producer)
        numerators["hand-reference-mismatches"] += total - matched
        denominators["hand-reference-mismatches"] += total
        numerators["repeatability-mismatches"] += producer.reexecution_mismatches()
        denominators["repeatability-mismatches"] += len(producer.calls)
        for case in spec["cases"]:
            name = case["id"]
            output = outputs[name]
            original = archived[name]
            version = output.get("modelVersion")
            numerators["archive-replay-mismatches"] += output != original or (
                "errorCode" not in output and version != population["producerVersion"])
            denominators["archive-replay-mismatches"] += 1
            row = {"study": population["study"], "caseId": name, "version": version,
                   "outcome": output.get("computationStatus", output.get("errorCode")),
                   "outputSha256": sha256(canonical(output))}
            if population["role"] == "stress" and "baselineReconciliation" in output:
                (failures, checked), gap_violation, summary = stress_checks(output)
                numerators["stress-reconciliation-violations"] += failures
                denominators["stress-reconciliation-violations"] += checked
                numerators["stress-gap-scope-violations"] += gap_violation
                denominators["stress-gap-scope-violations"] += 1
                row.update(summary)
            if population["role"] == "dispersion" and "callDateDistributions" in output:
                failures, checked = call_dates(output["scenarios"], output["callDateDistributions"],
                                               case["input"]["timing"]["quantiles"])
                numerators["call-date-population-violations"] += failures
                denominators["call-date-population-violations"] += checked
                numerators["gap-population-violations"] += gap_counts(output)
                denominators["gap-population-violations"] += 1
                row.update({key: output[key] for key in ("scenarioCount", "feasibleScenarioCount", "infeasibleScenarioCount")})
            observations.append(row)
    metrics = []
    unavailable_metrics = dict(protocol["unavailableMetrics"])
    for criterion in protocol["criteria"]:
        key, unit = criterion["metricId"], criterion["unit"]
        if denominators[key]:
            metrics.append(metric(key, numerators[key], unit, denominators[key]))
        else:
            metrics.append(unavailable(key, unit))
            unavailable_metrics[key] = "No observations reached the registered check."
    status, outcomes = evaluate(protocol["criteria"], metrics)
    return {
        "experimentId": protocol["experimentId"], "experimentVersion": protocol["version"],
        "issue": protocol["issue"], "modelDefinitionId": protocol["modelDefinitionId"],
        "protocolSha256": sha256(raw), "baseline": protocol["baseline"], "populations": protocol["populations"],
        "measurementSha256": sha256(Path(__file__).read_bytes()),
        "criteria": protocol["criteria"], "criterionOutcomes": outcomes, "metrics": metrics,
        "observations": observations, "unavailableMetrics": unavailable_metrics,
        "status": status, "proof": "not_run", "proofScope": protocol["proofStatus"], "privacy": "not_run",
        "environment": {"python": platform.python_version(), "implementation": platform.python_implementation()},
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", type=Path, required=True)
    args = parser.parse_args()
    report = run()
    with args.output.open("x") as stream:
        json.dump(report, stream, indent=2)
        stream.write("\n")
    return int(report["status"] != "passed")


if __name__ == "__main__":
    raise SystemExit(main())
