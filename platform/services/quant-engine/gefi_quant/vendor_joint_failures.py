"""GF-M09 pairs of parties whose joint failure disrupts a critical process.

vendor-dependencies-1.0.0 covers one failing party at a time. This lists the
minimal pairs: neither party disrupts the process alone, both together do. A
party is a vendor or a sub-processor at any declared tier.
"""
from fractions import Fraction as F

from .reference_common import NumericalError, blocked, fields, integer, metadata, ratio
from .vendor_dependencies import _closures, _graph, analyse_dependencies

VERSION = "vendor-joint-failures-1.0.0"
MAX_PAIRS = 100_000


def joint_failures(config):
    fields(config, "graph maxPairs requestedAssurance", "jointFailures")
    meta = metadata(config, "GF-M09", VERSION)
    if config["requestedAssurance"] == "proof_required":
        return blocked(meta)
    graph = config["graph"]
    if not isinstance(graph, dict) or graph.get("requestedAssurance") != "none":
        raise NumericalError("ASSURANCE_POLICY", "graph.requestedAssurance")
    limit = integer(config["maxPairs"], 1, MAX_PAIRS, "maxPairs")
    single = analyse_dependencies(graph)  # validates the graph and finds single points of failure
    vendors, subs, services, processes = _graph(graph)
    closure = _closures(subs)
    parties = {s: frozenset({v["vendor"]}).union(*(closure[x] for x in v["subs"])) for s, v in services.items()}
    alone = {row["processId"]: frozenset(row["singlePointsOfFailure"]) for row in single["processes"]}
    critical = sorted(p for p in processes if processes[p]["critical"])

    found, per_process = {}, []
    for pid in critical:
        pairs = {}
        for requirement in processes[pid]["requirements"]:
            sets = [parties[s] - alone[pid] for s in requirement["services"]]
            if len(sets) < 2:
                continue  # one service: each of its parties already disrupts alone
            for a in sets[0]:
                rest = [s for s in sets if a not in s]
                # rest is never empty: a party in every service is a single point of failure.
                for b in frozenset.intersection(*rest):
                    pairs.setdefault(tuple(sorted((a, b))), set()).add(requirement["id"])
        for pair in pairs:
            found.setdefault(pair, []).append(pid)
        if len(found) > limit:
            raise NumericalError("PAIR_LIMIT", "maxPairs")  # refuse, never truncate
        per_process.append({"processId": pid, "singlePointsOfFailure": sorted(alone[pid]),
                            "minimalPairs": [{"partyIds": list(pair), "requirementIds": sorted(pairs[pair])}
                                             for pair in sorted(pairs)],
                            "status": "single_point_of_failure" if alone[pid] else
                                      "fails_with_two" if pairs else "survives_any_two"})

    disrupted_alone = {}
    for pid in critical:
        for party in alone[pid]:
            disrupted_alone.setdefault(party, set()).add(pid)
    kinds = {**{v: "vendor" for v in vendors}, **{s: "sub_processor" for s in subs}}
    rows = []
    for (a, b), added in found.items():
        either = disrupted_alone.get(a, set()) | disrupted_alone.get(b, set())
        total = either | set(added)
        rows.append({"partyIds": [a, b], "partyTypes": [kinds[a], kinds[b]], "addedCriticalProcesses": sorted(added),
                     "alreadyDisruptedByOneAlone": sorted(either), "criticalProcessesDisrupted": len(total),
                     "criticalDisruptionShare": ratio(F(len(total), len(critical)))})
    rows.sort(key=lambda r: (-len(r["addedCriticalProcesses"]), -r["criticalProcessesDisrupted"], r["partyIds"]))
    return {**meta, "computationStatus": "computed_provisional", "comparedModelVersion": single["modelVersion"],
            "graphVersion": single["graphVersion"], "criticalProcesses": len(critical), "pairs": rows,
            "processes": per_process,
            "criticalProcessesSurvivingAnyTwo": [p["processId"] for p in per_process if p["status"] == "survives_any_two"],
            "utilityClaim": "none: declared-graph arithmetic only",
            "limitations": ["declared graph only; undeclared shared dependencies are invisible",
                            "failures are complete outages; no probability, correlation, capacity or recovery time",
                            "sets of three or more parties are not listed"]}
