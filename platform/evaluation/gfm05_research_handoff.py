"""Model-local digest and cutoff readback for the retained GF-M05 missing-quantity attempts (#118).

The retained development and final reports record their protocol digest but no dataset digest or per-origin
timing. This readback regenerates the registered synthetic rows from the public generator (`data`) and the
as-of interface inputs (`config`). It checks them byte for byte against the rows each retained report carries.
It then records what shared research admission would need to declare:
- the protocol and report digests;
- membership digests per partition;
- the held-out ports;
- the training availability cutoff;
- each origin's event, decision and availability times.

It also records why the current shared route cannot admit this study: GF-M05-MQ is a nowcast, so every scored
target event precedes its decision origin.

Nothing is estimated, scored or admitted here: `estimate` and `run` are never called, and no retained file is
written.
"""
from __future__ import annotations

import argparse
from datetime import date
import hashlib
import json
from pathlib import Path

from cashflow_generator_experiment import canonical, sha256
import gfm05_missing_quantity as mq

HERE = Path(__file__).resolve().parent
RESULTS = HERE / "results" / "gfm05-missing-quantity"
HANDOFF = HERE / "results" / "gfm05-research-handoff" / "handoff-1.json"
ATTEMPTS = {"development": "development-attempt-1.json", "final": "final-attempt-1.json"}
REGISTERED = {"development": "passed", "final": "passed"}
OFFSETS = {"event": 2, "reportsReceived": 3, "origin": 6, "lateRevisions": 9, "realisedAvailable": 10}


def criterion_outcome(criterion, metric):
    """Mirror of packages/schemas/src/domain/evidence.ts `evaluate`, including the `lt`/`gt` operators this study registered.

    The Python mirror `cashflow_generator_experiment.criterion_outcome` predates `lt`/`gt` and treats them as `eq`. It
    would read the registered `lt 0` criterion as failed, so this readback does not use it.
    """
    if metric is None or metric["value"] is None or metric["unit"] != criterion["unit"]:
        return "inconclusive"
    low, high = metric["interval"] if metric["interval"] else (metric["value"], metric["value"])
    t, op = criterion["threshold"], criterion["operator"]
    if op == "gte":
        return "passed" if low >= t else "failed" if high < t else "inconclusive"
    if op == "lte":
        return "passed" if high <= t else "failed" if low > t else "inconclusive"
    if op == "lt":
        return "passed" if high < t else "failed" if low > t else "inconclusive"
    if op == "gt":
        return "passed" if low > t else "failed" if high < t else "inconclusive"
    return "passed" if low == high == t else "failed" if t < low or t > high else "inconclusive"


def contract_status(criteria, metrics):
    by_id = {m["id"]: m for m in metrics}
    outcomes = {criterion_outcome(c, by_id.get(c["metricId"])) for c in criteria}
    return "failed" if "failed" in outcomes else "inconclusive" if "inconclusive" in outcomes else "passed"


class HandoffMismatch(ValueError):
    pass


def require(actual, expected, field):
    if actual != expected:
        raise HandoffMismatch(f"retained attempt mismatch: {field}")


def timing(row):
    """Event, decision and availability instants for one lane-week origin, read from the as-of interface input."""
    supplied = mq.config(row, 8)
    arrivals = {o["arrivedAt"] for o in supplied["observations"]}
    received = sorted({o["receivedAt"] for o in supplied["observations"] if o["revisionOf"] is None})
    revisions = sorted({o["receivedAt"] for o in supplied["observations"] if o["revisionOf"] is not None})
    require(len(arrivals), 1, f"{row['port']} {row['weekStart']} single arrival instant")
    return {"port": row["port"], "weekStart": row["weekStart"], "eventTime": arrivals.pop(), "originAt": supplied["asOf"],
            "reportsReceivedAt": received, "lateRevisionsReceivedAt": revisions,
            "realisedAvailableAt": mq.timestamp(date.fromisoformat(row["availableOn"]))}


def read_stage(plan, stage, report_bytes, protocol_sha):
    report = json.loads(report_bytes)
    require(report["protocolSha256"], protocol_sha, f"{stage} protocol digest")
    require(report["stage"], stage, f"{stage} stage")
    train, rows = list(mq.data(plan, "train")), list(mq.data(plan, stage))
    require(report["training"], train, f"{stage} training rows")
    require([o["origin"] for o in report["observations"]], rows, f"{stage} origin rows")
    require([o["realizedTotalBarrels"] for o in report["observations"]], [sum(r["actualBarrels"]) for r in rows], f"{stage} realised totals")
    times = [timing(r) for r in rows]
    offsets = {k: set() for k in OFFSETS}
    for t in times:
        start = date.fromisoformat(t["weekStart"])
        days = lambda instant: (date.fromisoformat(instant[:10]) - start).days
        offsets["event"].add(days(t["eventTime"]))
        offsets["reportsReceived"].update(days(x) for x in t["reportsReceivedAt"])
        offsets["origin"].add(days(t["originAt"]))
        offsets["lateRevisions"].update(days(x) for x in t["lateRevisionsReceivedAt"])
        offsets["realisedAvailable"].add(days(t["realisedAvailableAt"]))
    require({k: sorted(v) for k, v in offsets.items()}, {k: [v] for k, v in OFFSETS.items()}, f"{stage} timing offsets")
    for t in times:
        # Nowcast chronology: event < reports <= decision < late revisions and realised availability.
        require(t["eventTime"] < t["originAt"], True, f"{stage} event before origin")
        require(all(r <= t["originAt"] for r in t["reportsReceivedAt"]), True, f"{stage} reports by the cutoff")
        require(all(r > t["originAt"] for r in t["lateRevisionsReceivedAt"]), True, f"{stage} revisions after the cutoff")
        require(t["realisedAvailableAt"] > t["originAt"], True, f"{stage} target unavailable at origin")
    train_ports, ports = {r["port"] for r in train}, {r["port"] for r in rows}
    require(train_ports & ports, set(), f"{stage} held-out ports")
    latest = max(r["availableOn"] for r in train)
    require(latest < rows[0]["weekStart"], True, f"{stage} training available before the first origin")
    contract = report["contract"]
    rederived = contract_status(contract["criteria"], contract["metrics"])
    require(rederived, report["status"], f"{stage} contract status")
    require({c["id"]: criterion_outcome(c, next(m for m in contract["metrics"] if m["id"] == c["metricId"])) for c in contract["criteria"]},
            contract["criterionOutcomes"], f"{stage} criterion outcomes")
    require(rederived, REGISTERED[stage], f"{stage} registered status")
    return {
        "stage": stage, "attempt": 1, "reportSha256": hashlib.sha256(report_bytes).hexdigest(),
        "sourceRevision": report["sourceRevision"], "recordedStatus": report["status"], "rederivedStatus": rederived,
        "pairedCrpsInterval": [report["pairedCrps"]["lower"], report["pairedCrps"]["upper"]],
        "partitions": {
            "train": {"rows": len(train), "ports": sorted(train_ports), "seed": plan["data"]["train"]["seed"],
                      "weekStarts": [train[0]["weekStart"], train[-1]["weekStart"]], "latestAvailableOn": latest,
                      "rowsSha256": sha256(canonical(train))},
            stage: {"rows": len(rows), "ports": sorted(ports), "seed": plan["data"][stage]["seed"],
                    "weekStarts": [rows[0]["weekStart"], rows[-1]["weekStart"]], "rowsSha256": sha256(canonical(rows))}},
        "cohortRule": "entity_and_time",
        "originTiming": {"rows": len(times), "timingSha256": sha256(canonical(times)),
                         "offsetsFromWeekStartDays": dict(OFFSETS),
                         "eventBeforeOrigin": sum(t["eventTime"] < t["originAt"] for t in times)},
    }


def build_handoff():
    protocol_bytes = mq.PROTOCOL.read_bytes()
    plan = json.loads(protocol_bytes)
    protocol_sha = hashlib.sha256(protocol_bytes).hexdigest()
    stages = [read_stage(plan, stage, (RESULTS / name).read_bytes(), protocol_sha) for stage, name in ATTEMPTS.items()]
    return {
        "id": "gfm05-research-handoff-1", "experimentId": plan["experimentId"], "issue": 118,
        "scope": "model_local_digest_and_cutoff_readback", "modelExecution": "not_run", "scoring": "not_run",
        "admission": "not_admitted_here",
        "protocol": {"path": "evaluation/protocols/gfm05-missing-quantity-v1.json", "sha256": protocol_sha,
                     "modelDefinitionId": plan["modelDefinitionId"], "registeredAt": plan["registeredAt"]},
        "attempts": stages,
        "sharedRouteBlocker": {
            "check": "ci/gfm-research-admission.mts research_target_before_origin (target eventTime must follow its origin)",
            "finding": "every scored origin has eventTime (week start + 2) before originAt (week start + 6); the target is a nowcast "
                       "of already-arrived cargo whose realised total becomes available at week start + 10",
            "ownerDecisions": ["restate the target eventTime as a publication or week-close time (study owner)",
                               "add an opt-in nowcast profile requiring availableAt > originAt (evaluation/admission owner)"]},
    }


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("output", type=Path, nargs="?", default=HANDOFF)
    output = parser.parse_args().output
    if output.exists():
        parser.error("a fresh output path is required; retained handoffs are immutable")
    output.parent.mkdir(parents=True, exist_ok=True)
    with output.open("x", encoding="utf-8") as target:
        target.write(json.dumps(build_handoff(), sort_keys=True, indent=2) + "\n")
