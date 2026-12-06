"""Identify the registered credit and mortgage cohorts without fitting or scoring."""
from __future__ import annotations

import argparse
import json
from pathlib import Path

import credit_calibration_experiment as credit
import mortgage_competing_risk_experiment as mortgage


def require_equal(actual, expected, field):
    if actual != expected:
        raise ValueError(f"retained attempt mismatch: {field}")


def population_identity(rows, key):
    # The digest covers the sorted JSON array, independently of generator iteration order.
    rows = sorted(rows, key=key)
    require_equal(len({key(row) for row in rows}), len(rows), "unique population member keys")
    return {"memberCount": len(rows), "membersSha256": credit.sha256(credit.canonical(rows))}


def credit_populations(protocol, report):
    loans = credit.dgp.generate(protocol["dgp"])
    require_equal(len(loans), report["dataset"]["loans"], "credit generated loan count")
    require_equal(credit.dgp.population_digest(loans), report["dataset"]["sha256"], "credit dataset")
    table = credit.denominators(protocol, loans, "final")
    require_equal(table, report["denominators"], "credit denominator accounting")
    populations = {}
    for name, archived in report["populations"].items():
        partition = "train" if name == "train (in-sample)" else name
        rows = []
        for loan in loans:
            if credit.partition_of(protocol, "final", loan) != partition:
                continue
            if credit.classify(protocol, loan)[0] != "evaluated":
                continue
            rows.append({
                "loanId": loan["loanId"], "lenderId": loan["lenderId"],
                "channel": loan["channel"], "originationDate": loan["originationDate"],
                "label": credit.label(loan),
            })
        require_equal(len(rows), archived["loans"], f"{name} scored count")
        require_equal(sum(row["label"] for row in rows), archived["defaults"], f"{name} defaults")
        require_equal(table[partition]["censored"], archived["censored"], f"{name} censored")
        populations[name] = {
            **population_identity(rows, lambda row: row["loanId"]),
            "partition": protocol["partitions"]["final"][partition],
            "role": "in_sample" if partition == "train" else "holdout",
            "denominators": table[partition],
        }
    return populations


def mortgage_populations(protocol, report):
    loans, market, hpi = mortgage.dgp.generate(protocol["dgp"])
    require_equal(len(loans), report["dataset"]["loans"], "mortgage generated loan count")
    require_equal(sum(len(loan["history"]) for loan in loans), report["dataset"]["loanMonths"], "mortgage loan months")
    require_equal(mortgage.dgp.population_digest(loans), report["dataset"]["sha256"], "mortgage dataset")
    specs = mortgage.stage_spec(protocol, "final")
    require_equal(set(report["populations"]), set(specs) - {"train"}, "mortgage partition names")
    horizon = protocol["horizonMonths"]
    populations = {}
    for name, archived in report["populations"].items():
        members, excluded = mortgage.build_population(protocol, "final", name, loans, market, hpi)
        rows = [{
            "loanId": member["loan"]["loanId"], "servicerId": member["loan"]["servicerId"],
            "vintage": member["loan"]["vintage"], "start": mortgage.dgp.period_of(member["start"]),
            "observedMonths": member["X"], "cause": member["cause"],
        } for member in members]
        observed = {
            "loans": len(rows),
            "defaults": sum(row["cause"] == "default" for row in rows),
            "prepays": sum(row["cause"] == "prepaid" for row in rows),
            "censoredBeforeHorizon": sum(row["cause"] is None and row["observedMonths"] < horizon for row in rows),
            "survivedHorizon": sum(row["cause"] is None and row["observedMonths"] >= horizon for row in rows),
            "excluded": excluded,
        }
        for key, value in observed.items():
            require_equal(value, archived[key], f"{name} {key}")
        populations[name] = {
            **population_identity(rows, lambda row: (row["loanId"], row["start"])),
            "partition": specs[name], "role": "holdout", "observed": observed,
        }
    return populations


def read_retained(study, build_populations):
    protocol_bytes = study.PROTOCOL.read_bytes()
    report_bytes = (study.RESULTS / "final-attempt-1.json").read_bytes()
    contract_bytes = (study.RESULTS / "final-attempt-1.contract.json").read_bytes()
    protocol, report, contract = map(json.loads, (protocol_bytes, report_bytes, contract_bytes))
    protocol_sha, report_sha = map(credit.sha256, (protocol_bytes, report_bytes))
    require_equal((report["stage"], report["attempt"], report["overrides"]), ("final", 1, None), "attempt")
    require_equal(report["protocolSha256"], protocol_sha, "protocol digest")
    require_equal(contract["sourceProtocolSha256"], protocol_sha, "contract protocol digest")
    require_equal(contract["sourceReportSha256"], report_sha, "contract report digest")
    require_equal(contract["registeredStatus"], report["decision"]["status"], "registered status")
    return {
        "experimentId": report["experimentId"], "attempt": report["attempt"],
        "dataset": report["dataset"], "registeredStatus": report["decision"]["status"],
        "protocolSha256": protocol_sha, "reportSha256": report_sha,
        "evidenceContractSha256": credit.sha256(contract_bytes),
        "archivedScoresSha256": report.get("scoresSha256"),
        "populations": build_populations(protocol, report),
    }


def build_readback():
    return {
        "id": "credit-mortgage-population-readback-1",
        "scope": "historical_synthetic_membership_and_observed_labels",
        "modelExecution": "not_run",
        "studies": [
            read_retained(credit, credit_populations),
            read_retained(mortgage, mortgage_populations),
        ],
    }


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("output", type=Path)
    output = parser.parse_args().output
    output.write_text(json.dumps(build_readback(), sort_keys=True, indent=2) + "\n", encoding="utf-8")
