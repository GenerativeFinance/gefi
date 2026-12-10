"""Measure the frozen GF-M50-WF explicit-schedule population."""

from datetime import date
from fractions import Fraction
from hashlib import sha256
import json
from pathlib import Path
import platform
import subprocess
import sys

from gfm_experiments import Runner, check_agreement, evaluate, metric


PLATFORM = Path(__file__).resolve().parents[1]
PROTOCOL = PLATFORM / "evaluation/protocols/gfm50-waterfall-v1.json"
PRODUCER = PLATFORM / "services/quant-engine/gefi_quant/securitization.py"
PAYMENTS = ("interestPaidMinor", "principalPaidMinor", "arrearsPaidMinor", "writedownReimbursedMinor")


def digest(raw):
    return sha256(raw).hexdigest()


def ratio(value):
    return None if value is None else Fraction(int(value["numerator"]), int(value["denominator"]))


def measure_waterfall(supplied, actual):
    """Rebuild the cash, priority and balance identities from the contractual inputs."""
    terms = sorted(supplied["tranches"], key=lambda row: row["priority"])
    identities = [row["id"] for row in terms]
    balances = [int(row["openingBalanceMinor"]) for row in terms]
    opening_tranches = balances.copy()
    principal_cash = [0] * len(terms)
    weighted_days = [0] * len(terms)
    pool = int(supplied["pool"]["openingBalanceMinor"])
    reserve = int(supplied["reserve"]["openingMinor"])
    reserve_limit = int(supplied["reserve"]["targetMinor"])
    origin = date.fromisoformat(supplied["closingDate"])
    max_residual = priority_errors = position_errors = 0

    for planned, row in zip(supplied["pool"]["periods"], actual["periods"], strict=True):
        opening_pool = pool
        days = (date.fromisoformat(planned["date"]) - origin).days
        scheduled = int(planned["scheduledPrincipalMinor"])
        prepaid = int(planned["prepaymentMinor"])
        recoveries = sum(int(recovery["amountMinor"]) for recovery in planned["recoveries"])
        pool -= scheduled + prepaid + int(planned["defaultMinor"])
        reserve_row = row["reserve"]
        draw = int(reserve_row["drawMinor"])
        deposit = int(reserve_row["depositMinor"])
        release = int(reserve_row["releaseMinor"])
        reserve += deposit - draw - release
        tranches = row["tranches"]
        sources = int(planned["interestMinor"]) + scheduled + prepaid + recoveries + draw + release
        uses = int(row["feesPaidMinor"]) + deposit + int(row["residualMinor"])
        uses += sum(int(tranche[key]) for tranche in tranches for key in PAYMENTS)
        max_residual = max(max_residual, abs(sources - uses),
                           abs(int(row["pool"]["openingBalanceMinor"]) - opening_pool),
                           abs(int(row["pool"]["endingBalanceMinor"]) - pool),
                           abs(int(row["pool"]["recoveryMinor"]) - recoveries))
        position_errors += int(row["date"] != planned["date"])
        position_errors += int(reserve != int(reserve_row["closingMinor"]) or not 0 <= reserve <= reserve_limit)
        priority_errors += int([tranche["trancheId"] for tranche in tranches] != identities)

        cumulative_close = remaining_senior = senior_unpaid_interest = senior_loss = 0
        for index, tranche in enumerate(tranches):
            principal = int(tranche["principalPaidMinor"])
            write_down = int(tranche["writedownMinor"])
            cash = principal + int(tranche["writedownReimbursedMinor"])
            current_interest = int(tranche["interestPaidMinor"])
            interest_due = int(tranche["interestDueMinor"])
            position_errors += int(int(tranche["openingBalanceMinor"]) != balances[index])
            after_principal = balances[index] - principal
            balances[index] = after_principal - write_down
            position_errors += int(balances[index] != int(tranche["closingBalanceMinor"]) or balances[index] < 0)
            priority_errors += int(current_interest > 0 and senior_unpaid_interest > 0)
            priority_errors += int(row["principalMode"] == "sequential" and principal > 0 and remaining_senior > 0)
            priority_errors += int(senior_loss > 0 and balances[index] > 0)
            senior_unpaid_interest += interest_due - current_interest
            remaining_senior += after_principal
            senior_loss += write_down
            principal_cash[index] += cash
            weighted_days[index] += cash * days
            cumulative_close += balances[index]
            enhancement = Fraction(pool + reserve - cumulative_close, pool) if pool else None
            position_errors += int(ratio(tranche["creditEnhancement"]) != enhancement)

    priority_errors += int([tranche["trancheId"] for tranche in actual["tranches"]] != identities)
    for index, tranche in enumerate(actual["tranches"]):
        wal = Fraction(weighted_days[index], principal_cash[index] * 365) if principal_cash[index] else None
        position_errors += int(int(tranche["closingBalanceMinor"]) != balances[index])
        position_errors += int(int(tranche["principalShortfallMinor"]) != opening_tranches[index] - principal_cash[index])
        position_errors += int(ratio(tranche["weightedAverageLifeYears"]) != wal)
    return max_residual, priority_errors, position_errors


def run_study():
    protocol_bytes = PROTOCOL.read_bytes()
    protocol = json.loads(protocol_bytes)
    population = protocol["population"]
    fixture_bytes = (PLATFORM / population["path"]).read_bytes()
    producer = protocol["producer"]
    if digest(fixture_bytes) != population["sha256"] or digest(PRODUCER.read_bytes()) != producer["sha256"]:
        raise ValueError("GF-M50-WF frozen inputs or producer bytes differ")
    fixture = json.loads(fixture_bytes)
    cases = fixture["cases"]
    if (f"gefi_quant.{fixture['module']}" != producer["module"] or fixture["entry"] != producer["entry"]
            or [case["id"] for case in cases] != protocol["dataSplit"]["test"]):
        raise ValueError("GF-M50-WF frozen producer entry or population differs")
    run = Runner(fixture)
    matched, total, observed = check_agreement(fixture, run)
    completed = [case for case in cases if observed[case["id"]].get("computationStatus") == "computed"]
    if any(observed[case["id"]]["modelVersion"] != producer["version"] for case in completed):
        raise ValueError("GF-M50-WF producer version differs")
    evaluations = [measure_waterfall(case["input"], observed[case["id"]]) for case in completed]
    metrics = [
        metric("reference-check-agreement", matched, "checks", total),
        metric("computed-case-count", len(completed), "cases", len(cases)),
        metric("reexecution-mismatch-count", run.reexecution_mismatches(), "executions", len(cases)),
        metric("pool-and-cash-residual-max", max((entry[0] for entry in evaluations), default=0), "USD minor units", len(completed)),
        metric("tranche-priority-violations", sum(entry[1] for entry in evaluations), "violations", len(completed)),
        metric("reserve-credit-wal-violations", sum(entry[2] for entry in evaluations), "violations", len(completed)),
    ]
    status, outcomes = evaluate(protocol["criteria"], metrics)
    return {
        "experimentId": protocol["experimentId"],
        "experimentVersion": protocol["version"],
        "protocolSha256": digest(protocol_bytes),
        "populationSha256": digest(fixture_bytes),
        "producer": producer,
        "measurementSha256": digest(Path(__file__).read_bytes()),
        "measurementHarnessSha256": digest((PLATFORM / "evaluation/gfm_experiments.py").read_bytes()),
        "status": status,
        "contract": {"criteria": protocol["criteria"], "metrics": metrics, "criterionOutcomes": outcomes,
                     "states": {"computation": status, "proof": "not_run", "privacy": "not_run", "review": "unreviewed"}},
        "observations": [{**case, "observed": observed[case["id"]]} for case in cases],
        "limitations": protocol["limitations"],
    }


if __name__ == "__main__":
    import resource
    import signal
    import time

    if len(sys.argv) != 2:
        raise SystemExit("usage: python evaluation/securitization_waterfall_evaluation.py NEW_OUTPUT.json")
    bounds = json.loads(PROTOCOL.read_bytes())["computeBounds"]
    resource.setrlimit(resource.RLIMIT_CPU, (bounds["cpuSeconds"], bounds["cpuSeconds"]))
    resource.setrlimit(resource.RLIMIT_AS, (bounds["memoryBytes"], bounds["memoryBytes"]))
    signal.alarm(bounds["wallSeconds"])
    began = time.monotonic()
    result = run_study()
    result["sourceRevision"] = subprocess.check_output(["git", "rev-parse", "HEAD"], cwd=PLATFORM, text=True).strip()
    result["environment"] = {"python": platform.python_version(), "platform": platform.platform()}
    result["elapsedSeconds"] = time.monotonic() - began
    with Path(sys.argv[1]).open("x", encoding="utf-8") as output:
        json.dump(result, output, ensure_ascii=False, allow_nan=False, indent=2)
        output.write("\n")
    print(result["experimentId"], result["status"], result["contract"]["criterionOutcomes"])
