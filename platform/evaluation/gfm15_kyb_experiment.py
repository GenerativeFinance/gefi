"""GF-M15 (#128): registered KYB entity-resolution and ownership experiment.

Runs `protocols/gfm15-kyb-entity-resolution-v1.json` on the synthetic cases of
`synthetic_kyb_graph_dgp.py`:

* `development`: development seed. Exercises the pipeline; nothing is tuned on it.
* `final`: final seed, from a clean committed tree whose producer and generator versions equal the
  registered ones. Attempts are appended and never overwritten.

`gefi_quant.kyb_graph` is used unchanged. This runner chooses the merge threshold on training cases,
scores the held-out cases once with `evaluate_entity_matching` and `analyse_kyb_graph`, compares pair F1
with the exact-name baseline under a case bootstrap, runs the invariant checks and writes the #73
contract. Results describe the synthetic population only.

Usage (from platform/):
  PYTHONPATH=evaluation:services/quant-engine python3 evaluation/gfm15_kyb_experiment.py --stage development
  PYTHONPATH=evaluation:services/quant-engine python3 evaluation/gfm15_kyb_experiment.py --stage final
"""
from __future__ import annotations

import argparse
import copy
import json
import math
import platform
import random
import resource
import sys
import time
from collections import Counter
from fractions import Fraction as F
from pathlib import Path

import synthetic_kyb_graph_dgp as dgp
from cashflow_generator_experiment import canonical, contract_status, criterion_outcome, git, next_attempt, sha256

from gefi_quant import kyb_graph as kg
from gefi_quant.cash import NumericalError

HERE = Path(__file__).resolve().parent
PROTOCOL = HERE / "protocols" / "gfm15-kyb-entity-resolution-v1.json"
RESULTS = HERE / "results" / "gfm15-kyb-entity-resolution"
VERSIONS = {"gefi_quant.kyb_graph": kg.VERSION}
IGNORED = ("withheld", "configurationSha256")


def fr(r):
    return F(int(r["numerator"]), int(r["denominator"]))


def f1(tp, fp, fn):
    return 2 * tp / (2 * tp + fp + fn) if tp + fp + fn else None


def rules(protocol, merge):
    m = protocol["matchRules"]
    return {"mergeThreshold": merge, "reviewThreshold": min(m["reviewThreshold"], merge, key=F),
            "legalFormTokens": list(m["legalFormTokens"])}


def eval_input(protocol, case, cutoff, merge, assurance="none"):
    return {"informationCutoff": cutoff, "matchRules": rules(protocol, merge), "records": case["records"],
            "labels": case["labels"], "requestedAssurance": assurance}


def analyse_input(protocol, case, cutoff, merge, assurance="none"):
    return {"informationCutoff": cutoff, "matchRules": rules(protocol, merge), "records": case["records"],
            "ownershipEdges": case["ownershipEdges"], "subject": case["subject"],
            "beneficialOwnerPolicy": dict(protocol["beneficialOwnerPolicy"]), "requestedAssurance": assurance}


def call(fn, cfg, errors):
    """Run a producer call; NumericalError codes and unexpected exceptions are counted, never raised."""
    try:
        return fn(cfg)
    except NumericalError as e:
        errors["numerical"][getattr(e, "code", str(e))] += 1
    except Exception as e:  # noqa: BLE001 - every other exception is an invariant failure
        errors["unexpected"].append(f"{fn.__name__}: {type(e).__name__}: {e}")
    return None


def counts(ev, method):
    m = ev[method]
    return m["truePositivePairs"], m["falsePositivePairs"], m["falseNegativePairs"]


def current(case, cutoff):
    return {r["id"] for r in case["records"] if r["observedDate"] <= cutoff}


def pairs_of(groups, keep):
    out = set()
    for g in groups:
        ids = sorted(i for i in g if i in keep)
        out.update((a, b) for i, a in enumerate(ids) for b in ids[i + 1:])
    return out


# --- truth -----------------------------------------------------------------------------------------

def truth_at_cutoff(case, truth, cutoff):
    cur = current(case, cutoff)
    reports = {x["id"]: x for x in case["ownershipEdges"]}
    edges = []
    for o, d, bp in truth["edges"]:
        live = [r for r in truth["edgeReports"][f"{o}>{d}"]
                if reports[r]["observedDate"] <= cutoff and reports[r]["owner"] in cur and reports[r]["owned"] in cur]
        if live:
            edges.append((o, d, F(bp, 10000)))
    return edges


def ancestors(subject, edges):
    pred = {}
    for o, d, _ in edges:
        pred.setdefault(d, set()).add(o)
    seen, todo = set(), [subject]
    while todo:
        for w in pred.get(todo.pop(), ()):
            if w not in seen:
                seen.add(w)
                todo.append(w)
    seen.discard(subject)
    return seen


def reach_cyclic(start, succ):
    """True if a cycle is reachable from start following succ."""
    state = {}

    def visit(n):
        state[n] = 1
        for m in succ.get(n, ()):
            if state.get(m) == 1 or (m not in state and visit(m)):
                return True
        state[n] = 2
        return False

    return visit(start)


def truly_complete(subject, edges, types):
    succ = {}
    for o, d, _ in edges:
        succ.setdefault(o, set()).add(d)
    anc = ancestors(subject, edges)
    nodes = anc | {subject}
    if any(reach_cyclic(n, {k: {v for v in vs if v in nodes} for k, vs in succ.items()}) for n in nodes):
        return False
    incoming = {}
    for o, d, s in edges:
        if d in nodes:
            incoming[d] = incoming.get(d, 0) + s
    return all(incoming.get(n, 0) == 1 for n in nodes if types[n] == "organisation")


def effective(subject, edges):
    """Exact effective ownership of every ancestor whose upward reach is acyclic; None where cyclic."""
    succ = {}
    for o, d, s in edges:
        succ.setdefault(o, {})[d] = s
    simple = {k: set(v) for k, v in succ.items()}
    out = {}
    for x in ancestors(subject, edges):
        if reach_cyclic(x, simple):
            out[x] = None
            continue
        memo = {subject: F(1)}

        def eff(n):
            if n not in memo:
                memo[n] = sum((s * eff(v) for v, s in succ.get(n, {}).items()), F(0))
            return memo[n]

        out[x] = eff(x)
    return out


def simple_paths(subject, edges):
    succ = {}
    for o, d, s in edges:
        succ.setdefault(o, {})[d] = s
    paths = []

    def walk(n, trail, share):
        if n == subject:
            paths.append((tuple(trail), share))
            return
        for v, s in sorted(succ.get(n, {}).items()):
            if v not in trail:
                walk(v, trail + [v], share * s)

    for x in sorted(ancestors(subject, edges)):
        walk(x, [x], F(1))
    return paths


# --- per-case scoring ------------------------------------------------------------------------------

def entity_map(result, of_entity):
    """Producer entity -> true entity when pure, else None; and the member records."""
    out = {}
    for e in result["entities"]:
        truths = {of_entity[m] for m in e["memberRecordIds"]}
        out[e["entityId"]] = (truths.pop() if len(truths) == 1 else None, set(e["memberRecordIds"]))
    return out


def score_case(protocol, case, truth, cutoff, merge, errors):
    row = {"case": case["id"]}
    ev = call(kg.evaluate_entity_matching, eval_input(protocol, case, cutoff, merge), errors)
    an = call(kg.analyse_kyb_graph, analyse_input(protocol, case, cutoff, merge), errors)
    row["evaluated"] = ev is not None
    row["analysed"] = an is not None
    of = truth["entityOf"]
    cur = current(case, cutoff)
    if ev is not None:
        row["model"], row["baseline"] = counts(ev, "model"), counts(ev, "baseline")
        truth_pairs = pairs_of(_groups(of, cur), cur)
        reg = {r["id"]: (r["registry"], kg.normalise_identifier(r["registryId"]) if r["registry"] else None)
               for r in case["records"]}
        shared = {p for p in truth_pairs if reg[p[0]][0] and reg[p[0]] == reg[p[1]]}
        decoy = {d["entity"]: d["kind"] for d in truth["decoys"]}
        row["recallSplit"] = {}
        row["falsePositivesByKind"] = {}
        for method in ("model", "baseline"):
            fn = {tuple(x) for x in ev[method]["falseNegatives"]}
            row["recallSplit"][method] = {"sharedId": [len(shared - fn), len(shared)],
                                          "noSharedId": [len((truth_pairs - shared) - fn), len(truth_pairs - shared)]}
            kinds = Counter()
            for a, b in ev[method]["falsePositives"]:
                kinds[decoy.get(of[a]) or decoy.get(of[b]) or "graph_entities"] += 1
            row["falsePositivesByKind"][method] = dict(kinds)
        if an is not None:
            mp = pairs_of([e["memberRecordIds"] for e in an["entities"]], cur)
            bp = pairs_of(_name_groups(protocol, case, cur), cur)
            mismatch = 0
            for got, want in ((_tpfpfn(mp, truth_pairs), row["model"]), (_tpfpfn(bp, truth_pairs), row["baseline"])):
                mismatch += sum(g != w for g, w in zip(got, want))
            row["entryPointMismatches"] = mismatch
    if an is None:
        return row, None
    true_edges = [(o, d, F(b, 10000)) for o, d, b in truth["edges"]]
    subject = truth["subjectEntity"]
    complete = truly_complete(subject, true_edges, truth["types"])
    row["coverage"], row["trulyComplete"] = an["coverageStatus"], complete
    row["falseComplete"] = an["coverageStatus"] == "complete" and not complete
    row["boOutcome"] = an["beneficialOwnerOutcome"]
    row["unresolvedExposure"] = None if an["unresolvedExposureShare"] is None else float(fr(an["unresolvedExposureShare"]))
    row["freshnessNewestAgeDays"] = [s["newestAgeDays"] for s in an["sourceFreshness"]]

    tac = truth_at_cutoff(case, truth, cutoff)
    emap = entity_map(an, of)
    records_of = {}
    for r in cur:
        records_of.setdefault(of[r], set()).add(r)
    relevant = ancestors(subject, tac) | {subject}
    artefact_kinds = set(truth["artefacts"].values())
    clean = not ({"conflicting_share", "stale_former_holder"} & artefact_kinds)
    pure = all(t is not None and members == records_of.get(t, set())
               for t, members in emap.values() if any(of[m] in relevant for m in members))
    row["eligible"] = clean and pure
    true_eff = effective(subject, tac)
    if row["eligible"]:
        mism = []
        for o in an["owners"]:
            t = emap[o["entityId"]][0]
            if o["type"] != "person" or o["status"] != "computed":
                continue
            want = true_eff.get(t)
            if want is None or fr(o["effectiveOwnership"]) != want:
                mism.append(o["entityId"])
        if an["unresolvedExposureShare"] is not None:
            persons = [v for k, v in true_eff.items() if truth["types"][k] == "person"]
            if any(v is None for v in true_eff.values()) or fr(an["unresolvedExposureShare"]) != 1 - sum(persons, F(0)):
                mism.append("unresolvedExposureShare")
        row["arithmeticMismatches"] = mism
    # path completeness: true person-to-subject paths returned with the exact share
    tpaths = [(p, s) for p, s in simple_paths(subject, tac) if truth["types"][p[0]] == "person"]
    got = set()
    for o in an["owners"]:
        for path in o["paths"] or []:
            ents = tuple(emap[e][0] for e in path["entities"])
            if None not in ents:
                got.add((ents, fr(path["share"])))
    row["paths"] = [sum((p, s) in got for p, s in tpaths), len(tpaths)]
    row["trulyCyclic"] = any(v is None for v in true_eff.values())
    return row, an


def _groups(of, keep):
    g = {}
    for r in keep:
        g.setdefault(of[r], []).append(r)
    return g.values()


def _name_groups(protocol, case, keep):
    legal = frozenset(protocol["matchRules"]["legalFormTokens"])
    g = {}
    for r in case["records"]:
        if r["id"] in keep:
            g.setdefault((r["type"], kg.normalise_name(r["name"], legal)), []).append(r["id"])
    return g.values()


def _tpfpfn(pred, truth):
    return len(pred & truth), len(pred - truth), len(truth - pred)


def point_in_time(protocol, case, cutoff, merge, full, errors):
    keep = current(case, cutoff)
    cut = {**case, "records": [r for r in case["records"] if r["id"] in keep],
           "ownershipEdges": [e for e in case["ownershipEdges"]
                              if e["observedDate"] <= cutoff and e["owner"] in keep and e["owned"] in keep]}
    part = call(kg.analyse_kyb_graph, analyse_input(protocol, cut, cutoff, merge), errors)
    if part is None:
        return True
    strip = lambda r: {k: v for k, v in r.items() if k not in IGNORED}  # noqa: E731
    return strip(full) != strip(part)


def bootstrap(rows, spec):
    keys = [r for r in rows if "model" in r]
    if len(keys) < spec["minimumClusters"]:
        return None, len(keys)
    rng = random.Random(spec["seed"])
    diffs = []
    for _ in range(spec["replications"]):
        tot = [0] * 6
        for r in rng.choices(keys, k=len(keys)):
            tot = [a + b for a, b in zip(tot, r["model"] + r["baseline"])]
        diffs.append((f1(*tot[:3]) or 0.0) - (f1(*tot[3:]) or 0.0))
    diffs.sort()
    n, alpha = len(diffs), (1 - F(str(spec["level"]))) / 2
    return {"lower": diffs[max(0, math.ceil(alpha * n) - 1)],
            "upper": diffs[min(n - 1, math.ceil((1 - alpha) * n) - 1)]}, len(keys)


def isolation(protocol, case, cutoff, merge):
    checks = []
    for name, fn, cfg in (("analyse_kyb_graph", kg.analyse_kyb_graph, analyse_input(protocol, case, cutoff, merge, "proof_required")),
                          ("evaluate_entity_matching", kg.evaluate_entity_matching,
                           eval_input(protocol, case, cutoff, merge, "proof_required"))):
        out = fn(cfg)
        checks.append({"check": f"proof_required:{name}",
                       "behaved": out.get("computationStatus") == "blocked" and out.get("code") == "UNSUPPORTED_CAPABILITY"})
    return sum(not c["behaved"] for c in checks), checks


def overlap(train, hold):
    def keys(pop):
        recs = {r["id"] for c in pop["cases"] for r in c["records"]}
        labels = {lab["entityLabel"] for c in pop["cases"] for lab in c["labels"]}
        regs = {kg.normalise_identifier(r["registryId"]) for c in pop["cases"] for r in c["records"] if r["registryId"]}
        return recs, labels, regs
    return sum(len(a & b) for a, b in zip(keys(train), keys(hold)))


def run(protocol, stage):
    started, cpu0 = time.perf_counter(), time.process_time()
    seed = protocol["dgp"]["seeds"][stage]
    parts = protocol["partitions"]
    pops = {name: dgp.population(parts[name]["prefix"], seed, parts[name]["cases"], parts[name]["informationCutoff"])
            for name in ("training", "holdout")}
    tr, ho = pops["training"], pops["holdout"]
    tr_cut, ho_cut = parts["training"]["informationCutoff"], parts["holdout"]["informationCutoff"]

    grid = []
    for merge in protocol["matchRules"]["mergeThresholdGrid"]:
        errors = {"numerical": Counter(), "unexpected": []}
        tot = [0, 0, 0]
        for case in tr["cases"]:
            ev = call(kg.evaluate_entity_matching, eval_input(protocol, case, tr_cut, merge), errors)
            if ev is not None:
                tot = [a + b for a, b in zip(tot, counts(ev, "model"))]
        grid.append({"mergeThreshold": merge, "truePositives": tot[0], "falsePositives": tot[1],
                     "falseNegatives": tot[2], "f1": f1(*tot), "errors": dict(errors["numerical"]),
                     "unexpected": len(errors["unexpected"])})
    best = max(range(len(grid)), key=lambda i: (grid[i]["f1"] or 0.0, i))
    merge = grid[best]["mergeThreshold"]

    errors = {"numerical": Counter(), "unexpected": []}
    rows, pit = [], 0
    pit_cases = 0
    for case in ho["cases"]:
        row, an = score_case(protocol, case, ho["truth"][case["id"]], ho_cut, merge, errors)
        rows.append(row)
        if an is not None and (an["withheld"]["recordCount"] or an["withheld"]["edgeCount"]):
            pit_cases += 1
            pit += point_in_time(protocol, case, ho_cut, merge, an, errors)

    tot = [0] * 6
    for r in rows:
        if "model" in r:
            tot = [a + b for a, b in zip(tot, r["model"] + r["baseline"])]
    model = {"truePositives": tot[0], "falsePositives": tot[1], "falseNegatives": tot[2], "f1": f1(*tot[:3]),
             "precision": tot[0] / (tot[0] + tot[1]) if tot[0] + tot[1] else None,
             "recall": tot[0] / (tot[0] + tot[2]) if tot[0] + tot[2] else None}
    base = {"truePositives": tot[3], "falsePositives": tot[4], "falseNegatives": tot[5], "f1": f1(*tot[3:]),
            "precision": tot[3] / (tot[3] + tot[4]) if tot[3] + tot[4] else None,
            "recall": tot[3] / (tot[3] + tot[5]) if tot[3] + tot[5] else None}
    interval, clusters = bootstrap(rows, protocol["bootstrap"])
    diff = (model["f1"] or 0.0) - (base["f1"] or 0.0)
    iso_n, iso_checks = isolation(protocol, ho["cases"][0], ho_cut, merge)

    def agg(key, method):
        a = [0, 0]
        for r in rows:
            if "recallSplit" in r:
                a = [x + y for x, y in zip(a, r["recallSplit"][method][key])]
        return a

    fp_kinds = {m: dict(sum((Counter(r["falsePositivesByKind"][m]) for r in rows if "falsePositivesByKind" in r), Counter()))
                for m in ("model", "baseline")}
    analysed = [r for r in rows if r["analysed"]]
    eligible = [r for r in analysed if r["eligible"]]
    paths_all = [sum(r["paths"][i] for r in analysed) for i in (0, 1)]
    paths_eligible = [sum(r["paths"][i] for r in eligible) for i in (0, 1)]
    coverage = Counter(f"{r['coverage']}|trulyComplete={r['trulyComplete']}" for r in analysed)
    exposure = sorted(r["unresolvedExposure"] for r in analysed if r["unresolvedExposure"] is not None)
    ages = sorted(a for r in analysed for a in r["freshnessNewestAgeDays"])
    false_complete = sum(r["falseComplete"] for r in analysed)
    arith = sum(len(r.get("arithmeticMismatches", [])) for r in eligible)
    entry = sum(r.get("entryPointMismatches", 0) for r in rows)
    entry_checked = sum("entryPointMismatches" in r for r in rows)
    overlap_n = overlap(tr, ho)

    metrics = {
        "f1-difference": {"value": diff, "unit": "f1", "denominator": tot[0] + tot[2], "interval": interval},
        "false-complete-count": {"value": false_complete, "unit": "cases", "denominator": len(analysed), "interval": None},
        "ownership-arithmetic-mismatch-count": {"value": arith, "unit": "items", "denominator": len(eligible), "interval": None},
        "unexpected-exception-count": {"value": len(errors["unexpected"]), "unit": "calls", "denominator": None, "interval": None},
        "point-in-time-mismatch-count": {"value": pit, "unit": "cases", "denominator": pit_cases, "interval": None},
        "entry-point-mismatch-count": {"value": entry, "unit": "items", "denominator": 6 * entry_checked, "interval": None},
        "isolation-failure-count": {"value": iso_n, "unit": "checks", "denominator": len(iso_checks), "interval": None},
        "partition-overlap-count": {"value": overlap_n, "unit": "items", "denominator": None, "interval": None},
    }
    result = {
        "experimentId": "GF-M15", "protocolId": protocol["id"], "protocolVersion": protocol["version"],
        "protocolSha256": sha256(canonical(protocol)), "stage": stage, "seed": seed,
        "producerVersions": dict(VERSIONS), "generatorVersion": dgp.VERSION,
        "generatorParamsSha256": sha256(canonical(dgp.PARAMS)),
        "producerSha256": {m: sha256((HERE.parent / "services" / "quant-engine" / (m.replace(".", "/") + ".py")).read_text())
                           for m in VERSIONS},
        "datasetSha256": {name: sha256(canonical(p["cases"])) for name, p in pops.items()},
        "population": {name: {"cases": len(p["cases"]), "records": sum(len(c["records"]) for c in p["cases"]),
                              "reports": sum(len(c["ownershipEdges"]) for c in p["cases"]),
                              "artefacts": dict(Counter(v for t in p["truth"].values() for v in t["artefacts"].values())),
                              "decoys": dict(Counter(d["kind"] for t in p["truth"].values() for d in t["decoys"]))}
                       for name, p in pops.items()},
        "selection": {"grid": grid, "chosenMergeThreshold": merge, "rule": protocol["selection"]["rule"]},
        "holdout": {"mergeThreshold": merge, "model": model, "exactNameBaseline": base, "cases": len(rows),
                    "evaluatedCases": clusters, "analysedCases": len(analysed), "eligibleCases": len(eligible),
                    "recallByIdentifier": {m: {k: agg(k, m) for k in ("sharedId", "noSharedId")} for m in ("model", "baseline")},
                    "falsePositivesByKind": fp_kinds,
                    "pathCompleteness": {"all": paths_all, "eligible": paths_eligible},
                    "coverageVsTruth": dict(sorted(coverage.items())),
                    "beneficialOwnerOutcomes": dict(sorted(Counter(r["boOutcome"] for r in analysed).items())),
                    "trulyCyclicCases": sum(r["trulyCyclic"] for r in analysed),
                    "unresolvedExposure": {"computed": len(exposure),
                                           "zero": sum(x == 0 for x in exposure),
                                           "median": exposure[len(exposure) // 2] if exposure else None},
                    "sourceNewestAgeDays": {"sources": len(ages), "median": ages[len(ages) // 2] if ages else None,
                                            "max": ages[-1] if ages else None},
                    "numericalErrors": dict(errors["numerical"]), "unexpected": errors["unexpected"][:20],
                    "arithmeticMismatchCases": [r["case"] for r in eligible if r.get("arithmeticMismatches")][:20],
                    "falseCompleteCases": [r["case"] for r in analysed if r["falseComplete"]][:20]},
        "checks": {"isolation": iso_checks, "pointInTimeCasesChecked": pit_cases, "entryPointCasesChecked": entry_checked},
        "bootstrap": {**protocol["bootstrap"], "clusters": clusters},
        "notComputed": {"reviewerDisagreement": "no reviewers in the synthetic population",
                        "calibration": "match scores are declared token rules, not probabilities"},
        "metrics": metrics,
    }
    result["compute"] = {"wallSeconds": time.perf_counter() - started, "cpuSeconds": time.process_time() - cpu0,
                         "maxRssBytes": resource.getrusage(resource.RUSAGE_SELF).ru_maxrss * 1024,
                         "bounds": protocol["computeBounds"]}
    result["contract"] = to_contract(protocol, result)
    return result


def to_contract(protocol, result):
    """#73 criteria and metrics; the protocol's criteria are already #73 gte/eq, so no translation."""
    criteria = [{k: c[k] for k in ("id", "metricId", "unit", "operator", "threshold", "description")}
                for c in protocol["criteria"]]
    metrics = []
    for metric_id in sorted({c["metricId"] for c in criteria}):
        m = result["metrics"][metric_id]
        iv = m.get("interval")
        metrics.append({"id": metric_id, "value": m["value"], "unit": m["unit"], "denominator": m["denominator"],
                        "interval": None if iv is None else [iv["lower"], iv["upper"]]})
    by_id = {m["id"]: m for m in metrics}
    limitations = list(protocol["limitations"])
    bounds = protocol["computeBounds"]
    if result["compute"]["wallSeconds"] > bounds["wallSeconds"] or result["compute"]["maxRssBytes"] > bounds["memoryBytes"]:
        limitations.append("the run exceeded a declared compute bound")
    return {"criteria": criteria, "metrics": metrics,
            "criterionOutcomes": {c["id"]: criterion_outcome(c, by_id.get(c["metricId"])) for c in criteria},
            "states": {"computation": contract_status(criteria, metrics), "proof": "not_run", "privacy": "not_run",
                       "review": "unreviewed"},
            "limitations": limitations,
            "note": "proof stays not_run: complete-workload proof is unsupported (proof_required returns blocked / "
                    "UNSUPPORTED_CAPABILITY, criterion isolation-failure-count)"}


def main(argv=None):
    parser = argparse.ArgumentParser()
    parser.add_argument("--stage", choices=("development", "final"), required=True)
    args = parser.parse_args(argv)
    protocol = json.loads(PROTOCOL.read_text())
    dirty = git("status", "--porcelain", "--", ".", "../services/quant-engine")
    registered = git("log", "-1", "--format=%H", "--", str(PROTOCOL))
    if args.stage == "final":
        if protocol.get("registration") != "registered":
            raise SystemExit("final holdout needs a registered protocol")
        if not registered:
            raise SystemExit("final holdout needs a committed protocol")
        if dirty:
            raise SystemExit("final holdout needs a clean tree")
        if protocol["engine"]["modules"] != VERSIONS:
            raise SystemExit(f"final holdout: protocol binds {protocol['engine']['modules']}, code is {VERSIONS}")
        if protocol["dgp"]["version"] != dgp.VERSION:
            raise SystemExit(f"final holdout: protocol binds {protocol['dgp']['version']}, generator is {dgp.VERSION}")
    RESULTS.mkdir(parents=True, exist_ok=True)
    attempt = next_attempt(RESULTS, args.stage)
    path = RESULTS / f"{args.stage}-attempt-{attempt}.json"
    result = run(protocol, args.stage)
    result.update({"attempt": attempt, "sourceRevision": git("rev-parse", "HEAD"), "treeDirty": bool(dirty),
                   "protocolCommit": registered or None,
                   "sourceTreeSha256": sha256(git("ls-tree", "-r", "HEAD", "--", ".", "../services/quant-engine/gefi_quant")),
                   "environment": {"python": sys.version, "platform": platform.platform()}})
    with path.open("x") as handle:
        handle.write(json.dumps(result, indent=1, sort_keys=True, allow_nan=False) + "\n")
    print(json.dumps({"path": str(path.relative_to(HERE.parent)), "status": result["contract"]["states"]["computation"],
                      "criteria": result["contract"]["criterionOutcomes"],
                      "mergeThreshold": result["selection"]["chosenMergeThreshold"],
                      "primary": result["metrics"]["f1-difference"], "model": result["holdout"]["model"],
                      "baseline": result["holdout"]["exactNameBaseline"], "compute": result["compute"]}, indent=1))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
