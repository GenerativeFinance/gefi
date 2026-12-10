"""Model-local evidence handoff for the retained GF-M07 (#120) liquidity early-warning attempts.

Regenerates both partitions of each retained attempt from the public synthetic generator and binds them to the
recorded bytes: frozen protocol, generator parameters, dataset digests, population counts, realised outcome labels and
the entity-disjoint holdout. Each attempt's status is re-derived from its own recorded contract metrics under the
#73 rule. Nothing is admitted here, and no ladder, baseline, bootstrap or other model code runs: the holdout is
regenerated only to recompute digests and labels, never scored. The output is a handoff for the shared research
admission owner, who declares the snapshot and the `entity` cohort; it is not a parallel admission path.
"""
from __future__ import annotations

import argparse
import hashlib
import json
from collections import Counter
from pathlib import Path

import synthetic_liquidity_firms_dgp as dgp
from cashflow_generator_experiment import canonical, contract_status, sha256

HERE = Path(__file__).resolve().parent
PROTOCOL = HERE / "protocols" / "gfm07-liquidity-early-warning-v1.json"
RESULTS = HERE / "results" / "gfm07-liquidity-early-warning"
HANDOFF = HERE / "results" / "gfm07-research-handoff" / "handoff-1.json"
ATTEMPTS = {"development": "development-attempt-1.json", "final": "final-attempt-1.json"}
# The registered outcomes this handoff must carry unchanged; a mismatch refuses the handoff.
REGISTERED = {"development": "passed", "final": "inconclusive"}
PARTITIONS = ("training", "holdout")


class HandoffMismatch(ValueError):
    pass


def require(actual, expected, field):
    if actual != expected:
        raise HandoffMismatch(f"retained attempt mismatch: {field}")


def file_sha256(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def membership(protocol, seed, pop):
    """Per-firm identity rows: the firm is the entity and its own single record; the label is the realised outcome."""
    horizon = protocol["warning"]["horizonDays"]
    order = protocol["ladder"]["settlementOrder"]
    rows = []
    for f in pop:
        real = dgp.realise(seed, f, order)
        rows.append({"firmId": f["id"], "severity": f["severity"],
                     "failedWithinHorizon": real["daysCovered"] < horizon,
                     "failedWithin90Days": real["failedAccount"] is not None})
    rows.sort(key=lambda r: r["firmId"])
    require(len({r["firmId"] for r in rows}), len(rows), "unique firm ids")
    return rows


def read_attempt(protocol, protocol_canonical_sha, stage, report_bytes):
    report = json.loads(report_bytes)
    require((report["experimentId"], report["stage"], report["attempt"]), ("GF-M07", stage, 1), f"{stage} attempt identity")
    require(report["protocolSha256"], protocol_canonical_sha, f"{stage} protocol digest")
    require(report["seed"], protocol["dgp"]["seeds"][stage], f"{stage} seed")
    require(report["generatorVersion"], dgp.VERSION, f"{stage} generator version")
    require(report["generatorParamsSha256"], sha256(canonical(dgp.PARAMS)), f"{stage} generator parameters")
    seed = report["seed"]
    parts = protocol["partitions"]
    pops = {k: dgp.population(parts[k]["prefix"], seed, parts[k]["firms"]) for k in PARTITIONS}
    partitions = {}
    for k in PARTITIONS:
        pop, recorded = pops[k], report["population"][k]
        require(sha256(canonical(pop)), report["datasetSha256"][k], f"{stage} {k} dataset")
        require(len(pop), recorded["firms"], f"{stage} {k} firms")
        require(sum(len(f["flows"]) for f in pop), recorded["flows"], f"{stage} {k} flows")
        require(sum(len(f["collateral"]) for f in pop), recorded["collateral"], f"{stage} {k} collateral")
        require(dict(sorted(Counter(f["severity"] for f in pop).items())), recorded["severity"], f"{stage} {k} severity")
        rows = membership(protocol, seed, pop)
        require(sum(r["failedWithinHorizon"] for r in rows), recorded["realisedFailWithinHorizon"], f"{stage} {k} horizon labels")
        require(sum(r["failedWithin90Days"] for r in rows), recorded["realisedFailWithin90Days"], f"{stage} {k} 90-day labels")
        require(all(r["firmId"].startswith(parts[k]["prefix"] + "-") for r in rows), True, f"{stage} {k} firm namespace")
        partitions[k] = {"prefix": parts[k]["prefix"], "datasetSha256": report["datasetSha256"][k],
                         "members": len(rows), "membersSha256": sha256(canonical(rows)),
                         "failedWithinHorizon": recorded["realisedFailWithinHorizon"]}
    firms = [{f["id"] for f in pops[k]} for k in PARTITIONS]
    sources = [{e["sourceId"] for f in pops[k] for e in f["flows"]} for k in PARTITIONS]
    overlap = len(firms[0] & firms[1]) + len(sources[0] & sources[1])
    require(overlap, 0, f"{stage} entity overlap")
    recorded_overlap = report["metrics"]["partition-overlap-count"]["value"]
    require(recorded_overlap, overlap, f"{stage} recorded partition overlap")
    contract = report["contract"]
    rederived = contract_status(contract["criteria"], contract["metrics"])
    require(rederived, contract["states"]["computation"], f"{stage} contract status")
    require(rederived, REGISTERED[stage], f"{stage} registered status")
    primary = next(m for m in contract["metrics"] if m["id"] == "balanced-accuracy-difference")
    return {
        "stage": stage, "attempt": 1, "seed": seed,
        "reportSha256": hashlib.sha256(report_bytes).hexdigest(),
        "sourceRevision": report["sourceRevision"], "protocolCommit": report["protocolCommit"],
        "producerSha256": report["producerSha256"],
        "recordedStatus": contract["states"]["computation"], "rederivedStatus": rederived,
        "primaryMetric": {"id": primary["id"], "value": primary["value"], "interval": primary["interval"],
                          "denominator": primary["denominator"]},
        "partitions": partitions, "entityOverlap": overlap,
    }


def build_handoff():
    protocol_bytes = PROTOCOL.read_bytes()
    protocol = json.loads(protocol_bytes)
    protocol_canonical_sha = sha256(canonical(protocol))
    attempts = [read_attempt(protocol, protocol_canonical_sha, stage, (RESULTS / name).read_bytes())
                for stage, name in ATTEMPTS.items()]
    return {
        "id": "gfm07-research-handoff-1",
        "experimentId": "GF-M07", "issue": 120,
        "scope": "model_local_readback_for_shared_research_admission",
        "modelExecution": "not_run", "holdoutScoring": "not_run", "admission": "not_admitted_here",
        "protocol": {"path": "evaluation/protocols/gfm07-liquidity-early-warning-v1.json",
                     "fileSha256": hashlib.sha256(protocol_bytes).hexdigest(), "canonicalSha256": protocol_canonical_sha,
                     "id": protocol["id"], "version": protocol["version"]},
        "generator": {"module": protocol["dgp"]["module"], "version": dgp.VERSION,
                      "paramsSha256": sha256(canonical(dgp.PARAMS))},
        "cohortRule": {"holdout": "entity",
                       "basis": "Held-out firms form a separate namespace (HO-*) generated with the same seed and as-of as "
                                "training (TR-*); they share no firm or flow source with training and not a later period, "
                                "so the held-out set answers the new-entity question only.",
                       "entity": "firm; one record per firm"},
        "attempts": attempts,
        "forAdmissionOwner": ["declare the dataset snapshot from the regenerated partitions",
                              "declare the holdout as an entity cohort (not time or entity_and_time)",
                              "admit each attempt with its recorded status; no refit or rescoring"],
    }


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("output", type=Path, nargs="?", default=HANDOFF)
    output = parser.parse_args().output
    output.parent.mkdir(parents=True, exist_ok=True)
    output.write_text(json.dumps(build_handoff(), sort_keys=True, indent=2) + "\n", encoding="utf-8")
