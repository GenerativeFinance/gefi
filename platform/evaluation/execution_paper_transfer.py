"""Preregistered GF-M73 paper comparison and independent retained-result readback."""

import argparse
from fractions import Fraction as F
import hashlib
import importlib.util
import json
from pathlib import Path
import sys


HERE = Path(__file__).resolve().parent
QUANT = HERE.parent / "services/quant-engine"
PROTOCOL = HERE / "protocols/gfm73-paper-transfer-v1.json"
RESULT = HERE / "results/gfm73-paper-transfer-v1.json"
REGISTRATION = "a929082ca3aa820add1e969b3dfb5e3f46ee8997"
PROTOCOL_DIGEST = "11025041c70df002fc23f33f7daad472c98cef9443f24f97d39ede7e5512054b"
POLICIES = ("learned", "arrival", "twap")
BPS = 10_000


def digest(data):
    return hashlib.sha256(data).hexdigest()


def checked_bytes(path, expected):
    data = path.read_bytes()
    if digest(data) != expected:
        raise ValueError(f"source digest mismatch: {path.name}")
    return data


def load_protocol():
    return json.loads(checked_bytes(PROTOCOL, PROTOCOL_DIGEST))


def fraction(value):
    return F(int(value["numerator"]), int(value["denominator"]))


def ratio(value):
    value = F(value)
    return {"numerator": str(value.numerator), "denominator": str(value.denominator)}


def action(protocol, greedy, bucket, filled):
    capacity = int(F(protocol["participationCap"]) * protocol["forecastVolumes"][bucket])
    return min(protocol["order"]["quantity"] - filled, int(capacity * (greedy if bucket == 0 else 1)))


def ledger_row(index, decision, requested, filled, price, fee, volume, cap):
    return {
        "bucket": index, "arrivingDecisionBucket": decision, "requestedShares": requested,
        "filledShares": filled, "fillPriceMinor": ratio(price) if price is not None else None,
        "feeMinor": ratio(fee), "marketVolume": volume,
        "missingLiquidity": volume is None,
        "proposalOverParticipationCap": volume is not None and requested > int(cap * volume),
    }


def outcome(protocol, scenario, variant, policy, schedule, rows):
    quantity = protocol["order"]["quantity"]
    arrival = F(protocol["order"]["arrivalPriceMinor"])
    filled = sum(row["filledShares"] for row in rows)
    unfilled = quantity - filled
    execution = sum(
        row["filledShares"] * (fraction(row["fillPriceMinor"]) - arrival) + fraction(row["feeMinor"])
        for row in rows if row["filledShares"]
    )
    opportunity = unfilled * (scenario["mids"][-1] - arrival)
    penalty = unfilled * arrival * F(protocol["completionPenaltyBps"]) / BPS
    delay = scenario["book"]["latency"] if variant == "displayed-book" else 0
    return {
        "scenarioId": scenario["id"], "simulator": variant, "policy": policy,
        "decisionSchedule": schedule, "buckets": rows,
        "completionStatus": "complete" if not unfilled else "incomplete_unfilled",
        "filledShares": filled, "unfilledShares": unfilled, "completion": ratio(F(filled, quantity)),
        "expiredShares": sum(schedule[len(schedule) - delay:]),
        "overParticipationProposals": sum(row["proposalOverParticipationCap"] for row in rows),
        "executionShortfallMinor": ratio(execution), "terminalOpportunityCostMinor": ratio(opportunity),
        "rawShortfallBps": ratio((execution + opportunity) * BPS / (quantity * arrival)),
        "completionPenaltyMinor": ratio(penalty),
        "penalizedCostBps": ratio((execution + opportunity + penalty) * BPS / (quantity * arrival)),
    }


def expected_rows(protocol, scenario, variant, policy, greedy):
    """Compute prices, capacity and decisions from raw protocol inputs without either engine."""
    book = scenario["book"]
    cap = F(protocol["participationCap"])
    quantity = protocol["order"]["quantity"]
    delay = book["latency"] if variant == "displayed-book" else 0
    schedule, rows, filled = [], [], 0
    for i, (volume, mid) in enumerate(zip(scenario["volumes"], scenario["mids"], strict=True)):
        proposal = int(action(protocol, greedy, i, filled)) if policy == "learned" else protocol["baselines"][policy]["schedule"][i]
        schedule.append(proposal)
        decision = i - delay
        requested = schedule[decision] if decision >= 0 else 0
        executable = min(requested, quantity - filled, int(cap * volume) if volume is not None else 0)
        if variant == "displayed-book":
            spread = book["halfSpread"][i]
            shares = min(executable, book["depth"][i]) if spread is not None else 0
            price = mid + spread if shares else None
            fee = F(price * shares) * F(book["feeBps"]) / BPS if shares else F(0)
        else:
            shares = executable
            price = mid * (1 + F(scenario["temporaryImpact"]) * F(shares, volume)) if shares else None
            fee = F(0)
        rows.append(ledger_row(i, decision if decision >= 0 else None, requested, shares, price, fee, volume, cap))
        filled += shares
    return outcome(protocol, scenario, variant, policy, schedule, rows)


def load_policy(protocol, path):
    source = json.loads(checked_bytes(path, protocol["policy"]["workedSha256"]))
    config, exported = source["input"], source["observedOutput"]
    for field in ("order", "forecastVolumes", "participationCap", "completionPenaltyBps"):
        if config[field] != protocol[field]:
            raise ValueError(f"worked policy and protocol disagree on {field}")
    prior = {
        tuple((row["midPriceMinor"], row["marketVolume"]) for row in case["buckets"])
        for split in ("trainScenarios", "validationScenarios", "testScenarios") for case in config[split]
    }
    population = [tuple(zip(map(str, s["mids"]), s["volumes"], strict=True)) for s in protocol["scenarios"]]
    if prior.intersection(population) or len(population) != len(set(population)):
        raise ValueError("duplicate or previously used market path")
    if exported["modelVersion"] != protocol["policy"]["version"] or config["learning"]["remainingBins"] != 1:
        raise ValueError("wrong exported model version or state dimension")
    row, = exported["training"]["rows"]
    values, grid = row["values"], config["learning"]["actionGrid"]
    first_best = values.index(max(values))
    if (row["bucket"], row["remainingBin"], row["greedyAction"]) != (0, 0, grid[first_best]):
        raise ValueError("wrong exported greedy decision")
    return {
        "sourceSha": protocol["policy"]["sourceSha"], "workedSha256": protocol["policy"]["workedSha256"],
        "version": exported["modelVersion"], "seed": exported["training"]["seed"], "state": row,
    }


def simulator_functions(protocol, paper_source):
    # The proposed #753 source is verified before execution. It need not be installed on main.
    paper = protocol["simulators"]["displayed-book"]
    checked_bytes(paper_source, paper["sourceSha256"])
    checked_bytes(QUANT / "gefi_quant/execution_sim.py", protocol["simulators"]["linear-impact"]["sourceSha256"])
    sys.path.insert(0, str(QUANT))
    from gefi_quant import execution_sim

    loaded = importlib.util.spec_from_file_location("gefi_quant.paper_book_execution", paper_source)
    module = importlib.util.module_from_spec(loaded)
    loaded.loader.exec_module(module)
    if module.VERSION != paper["version"]:
        raise ValueError("displayed-book simulator version mismatch")
    cap = F(protocol["participationCap"])
    baselines = execution_sim.baseline_schedules(protocol["order"]["quantity"], protocol["forecastVolumes"], cap)
    if (baselines["arrival_front_loaded"], baselines["twap"]) != tuple(protocol["baselines"][name]["schedule"] for name in POLICIES[1:]):
        raise ValueError("baseline binding mismatch")
    return execution_sim, module


def run_rows(protocol, scenario, variant, policy, greedy, linear, paper):
    cap, order = F(protocol["participationCap"]), protocol["order"]
    mids, volumes = scenario["mids"], scenario["volumes"]
    book = scenario["book"]

    def run(schedule):
        count = len(schedule)
        if variant == "linear-impact":
            buckets = [{"bucket": i, "marketVolume": volumes[i], "midPriceMinor": str(mids[i])} for i in range(count)]
            result = linear.simulate_execution({"order": order, "market": {
                "buckets": buckets, "participationCap": protocol["participationCap"],
                "temporaryImpact": scenario["temporaryImpact"], "permanentImpact": "0",
            }, "schedule": schedule, "requestedAssurance": "none"})
            return [ledger_row(i, i, r["proposedShares"], r["executedShares"],
                               fraction(r["fillPriceMinor"]) if r["fillPriceMinor"] else None,
                               F(0), r["marketVolume"], cap) for i, r in enumerate(result["buckets"])]

        quotes = []
        for i in range(count):
            spread, depth = book["halfSpread"][i], book["depth"][i]
            quote = None if spread is None else {"bidMinor": str(mids[i] - spread), "askMinor": str(mids[i] + spread),
                                                 "bidShares": depth, "askShares": depth}
            quotes.append({"marketVolume": volumes[i], "quote": quote})
        # Prefix replay sees only earlier buckets. Its terminal mark is discarded.
        result = paper._replay(linear._order(order), paper._book(quotes, order["side"]), schedule,
                               book["latency"], (0, 0, order["quantity"]), cap, F(book["feeBps"]),
                               F(protocol["completionPenaltyBps"]), F(mids[count - 1]))
        return [ledger_row(i, r["arrivingDecisionBucket"], r["requestedShares"], r["filledShares"],
                           fraction(r["fillPriceMinor"]) if r["fillPriceMinor"] else None,
                           fraction(r["feeMinor"]), r["marketVolume"], cap) for i, r in enumerate(result["buckets"])]

    if policy == "learned":
        first = action(protocol, greedy, 0, 0)
        previous = run([first])[0]["filledShares"]
        schedule = [first, action(protocol, greedy, 1, previous)]
    else:
        schedule = protocol["baselines"][policy]["schedule"]
    return outcome(protocol, scenario, variant, policy, schedule, run(schedule))


def metrics(protocol, rows, expected):
    bounds = F(protocol["participationCap"])
    quantity = protocol["order"]["quantity"]
    executed_violations = 0
    for row in rows:
        executed_violations += int(not 0 <= row["filledShares"] <= quantity)
        for step in row["buckets"]:
            volume, fill = step["marketVolume"], step["filledShares"]
            limit = min(step["requestedShares"], int(bounds * volume) if volume is not None else 0)
            executed_violations += int(not 0 <= fill <= limit or (fill > 0 and step["arrivingDecisionBucket"] is None))
    return {
        "policyScenarioRows": len(rows),
        "reconciliationMismatches": sum(actual != reference for actual, reference in zip(rows, expected, strict=True)),
        "executedConstraintViolations": executed_violations,
        "allMissingLiquidityScenarioRows": sum(all(step["missingLiquidity"] for step in row["buckets"])
                                                and row["filledShares"] == 0 and row["unfilledShares"] == quantity
                                                for row in rows),
    }


def summarize(protocol, rows):
    summary, ranking = {}, {}
    for variant in protocol["simulators"]:
        controls = {}
        for policy in POLICIES:
            matched = [row for row in rows if (row["simulator"], row["policy"]) == (variant, policy)]
            costs = sorted(fraction(row["penalizedCostBps"]) for row in matched)
            controls[policy] = {
                "cases": len(matched), "completed": sum(not row["unfilledShares"] for row in matched),
                "filledShares": sum(row["filledShares"] for row in matched),
                "unfilledShares": sum(row["unfilledShares"] for row in matched),
                "noFillCases": sum(not row["filledShares"] for row in matched),
                "overParticipationProposals": sum(row["overParticipationProposals"] for row in matched),
                "expiredShares": sum(row["expiredShares"] for row in matched),
                "meanPenaltyAdjustedBps": ratio(sum(costs) / len(costs)),
                "worstThirdMeanBps": ratio(sum(costs[-2:]) / 2), "maximumBps": ratio(costs[-1]),
            }
        summary[variant] = controls
        means = {key: fraction(value["meanPenaltyAdjustedBps"]) for key, value in controls.items()}
        ranking[variant] = [[name for name in POLICIES if means[name] == mean] for mean in sorted(set(means.values()))]
    return {"bySimulator": summary, "ranking": ranking, "rankingChanged": len({str(r) for r in ranking.values()}) > 1}


def reconcile(protocol, policy, rows):
    greedy = F(policy["state"]["greedyAction"])
    population = [(case, variant, name) for case in protocol["scenarios"]
                  for variant in protocol["simulators"] for name in POLICIES]
    expected = [expected_rows(protocol, case, variant, name, greedy) for case, variant, name in population]
    measured = metrics(protocol, rows, expected)
    criteria = {key: "passed" if measured[key] == limit else "failed" for key, limit in protocol["criteria"].items()}
    return {
        "studyId": protocol["studyId"], "attemptId": protocol["attemptId"], "registrationCommit": REGISTRATION,
        "protocolSha256": PROTOCOL_DIGEST, "dataClass": protocol["dataClass"], "policy": policy,
        "empiricalExperimentStatus": "not_run", "uncertainty": "unmeasured_synthetic_design",
        "status": "failed" if "failed" in criteria.values() else "passed", "criterionOutcomes": criteria,
        "measured": measured, "summary": summarize(protocol, rows), "rows": rows,
    }


def verify(record):
    protocol = load_protocol()
    frozen_policy = {
        "sourceSha": protocol["policy"]["sourceSha"], "workedSha256": protocol["policy"]["workedSha256"],
        "version": protocol["policy"]["version"], "seed": "17",
        "state": {"bucket": 0, "remainingBin": 0, "values": [-500.0, 0.0], "visits": [12, 8], "greedyAction": "1"},
    }
    reconciled = reconcile(protocol, frozen_policy, record["rows"])
    if reconciled != record or reconciled["status"] != "passed":
        raise ValueError("retained paper study differs from the frozen policy, population, or independent ledger")
    return reconciled["measured"]


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--verify", type=Path, help="Read retained evidence without executing either simulator")
    parser.add_argument("--paper-source", type=Path, help="Exact source from the pinned #753 revision")
    parser.add_argument("--policy-worked", type=Path, help="Exact worked export from the pinned #755 revision")
    parser.add_argument("--out", type=Path, help="New result file for a reproduction run")
    args = parser.parse_args()
    if args.verify:
        print(json.dumps(verify(json.loads(args.verify.read_bytes())), sort_keys=True))
        return 0
    if not all((args.paper_source, args.policy_worked, args.out)):
        parser.error("provide --verify or all three replay paths")
    if args.out.exists():
        parser.error("replay output already exists")
    protocol = load_protocol()
    policy = load_policy(protocol, args.policy_worked)
    linear, paper = simulator_functions(protocol, args.paper_source)
    greedy = F(policy["state"]["greedyAction"])
    rows = [run_rows(protocol, case, variant, name, greedy, linear, paper) for case in protocol["scenarios"]
            for variant in protocol["simulators"] for name in POLICIES]
    record = reconcile(protocol, policy, rows)
    with args.out.open("x") as target:
        target.write(json.dumps(record, indent=2) + "\n")
    print(json.dumps({"status": record["status"], "measured": record["measured"], "summary": record["summary"]}))
    return 0 if record["status"] == "passed" else 1


if __name__ == "__main__":
    raise SystemExit(main())
