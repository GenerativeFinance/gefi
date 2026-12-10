"""Model-local evidence handoff for the retained GF-M06 (#119) credit calibration final attempt.

Builds on the merged population readback (`credit_mortgage_population_readback`, unchanged): the frozen protocol,
report and contract digests, the regenerated synthetic loan dataset and each population's membership and labels. It
adds what shared research admission needs to declare the study's held-out cohorts: each held-out partition's cohort
rule (`time`, `entity` or `entity_and_time`) and cutoff, checked loan by loan against the regenerated population; the
lender -> loan entity map digest; and the final status re-derived from the recorded contract metrics under the #73
rule. Nothing is admitted here and nothing is fitted, scored or rescored.
"""
from __future__ import annotations

import argparse
import hashlib
import json
from pathlib import Path

import credit_calibration_experiment as credit
import credit_mortgage_population_readback as readback
from cashflow_generator_experiment import contract_status

HERE = Path(__file__).resolve().parent
HANDOFF = HERE / "results" / "gfm06-research-handoff" / "handoff-1.json"
REGISTERED_FINAL = "inconclusive"
TRAIN = "train"


class HandoffMismatch(ValueError):
    pass


def require(actual, expected, field):
    if actual != expected:
        raise HandoffMismatch(f"retained attempt mismatch: {field}")


def cohort_rule(protocol, name, spec):
    """The rule follows from the partition's declared lenders and origination window relative to training."""
    final = protocol["partitions"]["final"]
    train_lenders = credit.lenders_of(protocol, final[TRAIN])
    cutoff = final[TRAIN]["originated"][1]
    lenders = credit.lenders_of(protocol, spec)
    new_entities = not (lenders & train_lenders)
    later = spec["originated"][0] > cutoff
    in_period = spec["originated"][1] <= cutoff
    require(new_entities or lenders == train_lenders, True, f"{name} lender set")
    require(later or in_period, True, f"{name} origination window")
    if new_entities and later:
        return "entity_and_time"
    if new_entities:
        return "entity"
    if later:
        return "time"
    raise HandoffMismatch(f"retained attempt mismatch: {name} is neither a new-entity nor an out-of-time cohort")


def build_handoff():
    retained = readback.read_retained(credit, readback.credit_populations)
    protocol = json.loads(credit.PROTOCOL.read_bytes())
    report = json.loads((credit.RESULTS / "final-attempt-1.json").read_bytes())
    contract = json.loads((credit.RESULTS / "final-attempt-1.contract.json").read_bytes())
    final = protocol["partitions"]["final"]
    cutoff = final[TRAIN]["originated"][1]
    train_lenders = credit.lenders_of(protocol, final[TRAIN])

    loans = credit.dgp.generate(protocol["dgp"])
    require(credit.dgp.population_digest(loans), report["dataset"]["sha256"], "credit dataset")
    evaluated = {}
    for loan in loans:
        part = credit.partition_of(protocol, "final", loan)
        if part is not None and credit.classify(protocol, loan)[0] == "evaluated":
            evaluated.setdefault(part, []).append(loan)

    cohorts = []
    for name in sorted(retained["populations"]):
        partition = TRAIN if name == "train (in-sample)" else name
        if partition == TRAIN:
            continue
        rule = cohort_rule(protocol, name, final[partition])
        members = evaluated[partition]
        # Each scored loan satisfies its cohort's rule against training, not just the declared window.
        if rule in ("entity", "entity_and_time"):
            require(all(loan["lenderId"] not in train_lenders for loan in members), True, f"{name} new lenders")
        if rule in ("time", "entity_and_time"):
            require(all(loan["originationDate"] > cutoff for loan in members), True, f"{name} after cutoff")
        if rule == "entity":
            require(all(loan["originationDate"] <= cutoff for loan in members), True, f"{name} within training period")
        if rule == "time":
            require(all(loan["lenderId"] in train_lenders for loan in members), True, f"{name} training lenders")
        population = retained["populations"][name]
        require(len(members), population["memberCount"], f"{name} member count")
        cohorts.append({"id": name, "rule": rule, "lenders": sorted({loan["lenderId"] for loan in members}),
                        "originated": final[partition]["originated"],
                        "memberCount": population["memberCount"], "membersSha256": population["membersSha256"],
                        "defaults": sum(credit.label(loan) for loan in members)})
    require(sorted(c["rule"] for c in cohorts), ["entity", "entity_and_time", "time"], "three held-out cohort rules")

    entities = {}
    for part, members in evaluated.items():
        for loan in members:
            entities.setdefault(loan["lenderId"], []).append(loan["loanId"])
    entities = {lender: sorted(ids) for lender, ids in sorted(entities.items())}
    require(sum(len(v) for v in entities.values()), sum(p["memberCount"] for p in retained["populations"].values()),
            "entity map covers every scored loan once")

    rederived = contract_status(contract["criteria"], contract["metrics"])
    require(rederived, contract["registeredStatus"], "final contract status")
    require(rederived, report["decision"]["status"], "final report status")
    require(rederived, REGISTERED_FINAL, "final registered status")
    unresolved = sorted(k for k, v in report["decision"]["criteria"].items() if v != "passed")
    return {
        "id": "gfm06-research-handoff-1",
        "experimentId": "GF-M06", "issue": 119,
        "scope": "model_local_readback_for_shared_research_admission",
        "modelExecution": "not_run", "holdoutScoring": "not_run", "admission": "not_admitted_here",
        "retained": {k: retained[k] for k in ("attempt", "dataset", "protocolSha256", "reportSha256",
                                              "evidenceContractSha256", "archivedScoresSha256", "registeredStatus")},
        "rederivedStatus": rederived, "unresolvedCriteria": unresolved,
        "split": {"cutoff": cutoff, "trainingLenders": sorted(train_lenders),
                  "train": {"memberCount": retained["populations"]["train (in-sample)"]["memberCount"],
                            "membersSha256": retained["populations"]["train (in-sample)"]["membersSha256"]},
                  "cohorts": cohorts,
                  "entities": {"entity": "lender", "lenders": len(entities),
                               "mapSha256": credit.sha256(credit.canonical(entities))}},
        "forAdmissionOwner": ["declare the dataset snapshot from the regenerated loans",
                              "declare holdout kind cohorts with the three rules above and the training cutoff",
                              "admit final attempt 1 as inconclusive; no refit or rescoring"],
    }


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("output", type=Path, nargs="?", default=HANDOFF)
    output = parser.parse_args().output
    output.parent.mkdir(parents=True, exist_ok=True)
    output.write_text(json.dumps(build_handoff(), sort_keys=True, indent=2) + "\n", encoding="utf-8")
