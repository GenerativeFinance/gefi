"""Replay the declared GF-M25 transition and stranded-cost sensitivity appendix."""

import argparse
from copy import deepcopy
from datetime import date
from hashlib import sha256
import json
from pathlib import Path
import platform
import sys


PLATFORM = Path(__file__).resolve().parents[1]
QUANT = PLATFORM / "services/quant-engine"
sys.path.insert(0, str(QUANT))
from gefi_quant.spin_off import spin_off

PLAN = Path(__file__).with_name("protocols") / "gfm25-transition-stranded-sensitivity-v1.json"
DECLARATION = QUANT / "declarations/spin-off-1.0.0.json"
DELTA_FIELDS = (
    "transitionFeeMinor", "parentStrandedCostMinor", "parentClosingCashMinor",
    "spinClosingCashMinor", "combinedClosingCashMinor", "parentFundingGapMinor", "spinFundingGapMinor",
)


def _pinned(path, digest):
    raw = path.read_bytes()
    if sha256(raw).hexdigest() != digest:
        raise ValueError(f"pinned bytes changed: {path.relative_to(PLATFORM)}")
    return raw


def _source(plan):
    declaration = json.loads(_pinned(DECLARATION, plan["declarationSha256"]))
    producer = declaration["producer"]
    if Path(sys.modules[spin_off.__module__].__file__).resolve() != PLATFORM / producer["path"]:
        raise ValueError("the imported producer is outside the pinned path")
    for pin in [producer, *producer["dependencies"]]:
        _pinned(PLATFORM / pin["path"], pin["sha256"])

    retained = declaration["evidence"]["registered"]
    if retained["profile"] != plan["baselineProfile"]:
        raise ValueError("frozen profile mismatch")
    frozen = {key: json.loads(_pinned(PLATFORM / retained[key]["path"], retained[key]["sha256"]))
              for key in ("protocol", "inputs", "observations")}
    inputs = {row["id"]: row["input"] for row in frozen["inputs"]["cases"]}
    outputs = {row["id"]: row["observed"] for row in frozen["observations"]["cases"]}
    return producer, retained, inputs, outputs


def _span(start, end):
    return {"start": start.isoformat(), "endExclusive": end.isoformat(), "days": (end - start).days} if start < end else None


def _timing(config, period):
    start, end = (date.fromisoformat(config[key]) for key in ("transitionStartDate", "transitionEndExclusive"))
    first, last = (date.fromisoformat(period[key]) for key in ("startDate", "endExclusive"))
    before = _span(start, min(first, end))
    within = _span(max(first, start), min(last, end))
    after = _span(max(last, start), end)
    return {
        "serviceStart": start.isoformat(), "serviceEndExclusive": end.isoformat(),
        "forecastStart": first.isoformat(), "forecastEndExclusive": last.isoformat(),
        "beforeHorizon": before, "inHorizon": within, "afterHorizon": after,
        "outsideHorizonFeeMinor": None if before or after else "0",
        "outsideHorizonFeeStatus": "unavailable_no_fee_input" if before or after else "no_service_outside_horizon",
    }


def _config(case, frozen):
    config = deepcopy(frozen[case["frozenCase"]])
    if "transitionWindow" in case:
        config["transitionStartDate"], config["transitionEndExclusive"] = case["transitionWindow"]
    if "parentOpeningCashMinor" in case:
        config["parentOpeningCashMinor"] = case["parentOpeningCashMinor"]
    if "itPool" in case:
        it = next(pool for pool in config["periods"][0]["poolOutcomes"] if pool["poolId"] == "it")
        it.update(case["itPool"])
    return config


def _cash_bridge(config, period, output):
    opening = int(config["parentOpeningCashMinor"]) + int(config["spinOpeningCashMinor"])
    unseparated = sum(int(period[key]) for key in ("parentRevenueMinor", "spinRevenueMinor")) - sum(
        int(period[key]) for key in ("parentDirectCostMinor", "spinDirectCostMinor")
    ) - sum(int(pool["unseparatedCostMinor"]) for pool in period["poolOutcomes"])
    adjustments = sum(int(pool["eliminatedMinor"]) for pool in period["poolOutcomes"]) - sum(
        int(period[key]) for key in ("spinNewCostMinor", "parentOneTimeCostMinor", "spinOneTimeCostMinor")
    )
    combined_closing = int(output["parentClosingCashMinor"]) + int(output["spinClosingCashMinor"])
    return {
        "combinedOpeningCashMinor": str(opening),
        "unseparatedOperatingCashMinor": str(unseparated),
        "documentedSeparationAdjustmentMinor": str(adjustments),
        "combinedClosingCashMinor": str(combined_closing),
        "combinedCashResidualMinor": str(combined_closing - opening - unseparated - adjustments),
    }


def _measure(case, plan, producer, frozen, frozen_outputs, completed):
    config = _config(case, frozen)
    if len(config["periods"]) != 1:
        raise ValueError("the declared appendix checks single-period scenarios")
    original = deepcopy(config)
    result = spin_off(config)
    replay = spin_off(deepcopy(original))
    row, = result["periods"]
    timing = _timing(original, original["periods"][0])
    columns = plan["expectedColumns"]
    expected = dict(zip(columns, case["expected"], strict=True))
    day_counts = {f"{segment}Days": timing[segment]["days"] if timing[segment] else 0
                  for segment in ("beforeHorizon", "inHorizon", "afterHorizon")}
    observed = {key: day_counts[key] if key in day_counts else row[key] for key in columns}
    bridge = _cash_bridge(original, original["periods"][0], row)
    frozen_replay = None
    if original == frozen[case["frozenCase"]]:
        frozen_replay = result == frozen_outputs[case["frozenCase"]]
    failures = [key for key in columns if expected[key] != observed[key]]
    if config != original or json.dumps(result, sort_keys=True) != json.dumps(replay, sort_keys=True):
        failures.append("repeatability")
    if frozen_replay is False:
        failures.append("frozen_output_replay")
    if bridge["combinedCashResidualMinor"] != "0" or row["combinedResidualMinor"] != "0":
        failures.append("combined_cash_bridge")
    expected_status = "blocked_funding" if any(int(expected[key]) for key in (
        "parentFundingGapMinor", "spinFundingGapMinor",
    )) else "computed"
    if result["computationStatus"] != expected_status:
        failures.append("funding_status")
    if (result["modelVersion"], result["currency"], result["minorDigits"]) != (
        producer["version"], plan["units"]["currency"], plan["units"]["minorDigits"],
    ):
        failures.append("producer_or_money_identity")

    base_id = case.get("compareTo")
    current = {**observed, "combinedClosingCashMinor": bridge["combinedClosingCashMinor"]}
    deltas = None
    if base_id:
        base = completed[base_id]
        deltas = {key: str(int(current[key]) - int(base[key])) for key in DELTA_FIELDS}
    completed[case["id"]] = current
    return {
        "id": case["id"], "frozenCase": case["frozenCase"], "compareTo": base_id,
        "timing": timing, "expected": expected, "observed": observed,
        "cashBridge": bridge, "deltaMinor": deltas, "computationStatus": result["computationStatus"],
        "matchesFrozenOutput": frozen_replay, "failedChecks": failures,
    }


def run():
    raw = PLAN.read_bytes()
    plan = json.loads(raw)
    producer, retained, frozen, frozen_outputs = _source(plan)
    completed = {}
    observations = [_measure(case, plan, producer, frozen, frozen_outputs, completed) for case in plan["cases"]]
    return {
        "id": plan["id"], "version": plan["version"], "scope": plan["scope"], "units": plan["units"],
        "status": "failed" if any(row["failedChecks"] for row in observations) else "passed",
        "planSha256": sha256(raw).hexdigest(), "runnerSha256": sha256(Path(__file__).read_bytes()).hexdigest(),
        "producer": producer, "historicalEvidence": retained,
        "environment": {"python": platform.python_version(), "implementation": platform.python_implementation()},
        "cases": observations,
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", type=Path, required=True)
    options = parser.parse_args()
    report = run()
    with options.output.open("x", encoding="utf-8") as stream:
        stream.write(json.dumps(report, indent=2) + "\n")
    return 0 if report["status"] == "passed" else 1


if __name__ == "__main__":
    raise SystemExit(main())
