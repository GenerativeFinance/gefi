"""Registered GF-M67-WF synthetic evaluation using the unchanged #406 engines."""
import argparse
from collections import defaultdict
from datetime import date, timedelta
from decimal import Decimal, localcontext
from fractions import Fraction
from hashlib import sha256
import json
from math import ceil, isclose
from pathlib import Path
import platform
from random import Random
from statistics import mean
import subprocess

from gfm_experiments import HERE
from cashflow_generator_experiment import contract_status, criterion_outcome
from gefi_quant.multifactor_ranking import multifactor_ranking
from gefi_quant.ranking_eval import spearman
from gefi_quant.ranking_walk_forward import multifactor_walk_forward
from synthetic_multifactor_panel import VERSION, panel

PROTOCOL = HERE / "protocols/gfm67-ranking-walk-forward-v1.json"
REFERENCE = HERE.parent / "services/quant-engine/tests/reference_studies"
ENGINE = HERE.parent / "services/quant-engine/gefi_quant"
REGISTRATION = "2a11ad7f461944784566317eb0d1d549aaf46a1d"


def fingerprint(value):
    return sha256(json.dumps(value, sort_keys=True, separators=(",", ":"), allow_nan=False).encode()).hexdigest()


def windows(protocol, stage):
    declarations = protocol["partitions"][stage]["windows"]
    previous_end = ""
    for spec in declarations:
        if not previous_end < spec["cutoff"] < spec["outcomeStart"] <= spec["outcomeEnd"]:
            raise ValueError(f"invalid or overlapping window {spec['id']}")
        for key in ("cutoff", "outcomeStart", "outcomeEnd"):
            date.fromisoformat(spec[key])
        previous_end = spec["outcomeEnd"]
    return declarations


def configurations(protocol, stage, data, method):
    norm = protocol["normalizations"]["globalWinsor" if method == "momentumOnly" else method]
    pol = protocol["cutoffPolicy"]
    for spec in windows(protocol, stage):
        weights = protocol["weights"]["comparator" if method == "momentumOnly" else spec["weightSet"]]
        yield {
            "id": spec["id"], "outcomeStartDate": spec["outcomeStart"], "outcomeEndDate": spec["outcomeEnd"],
            "forwardReturns": data["forwardReturns"][spec["id"]],
            "config": {
                "asOfDate": spec["cutoff"], "universe": data["universe"], "observations": data["observations"],
                "factors": [{"id": name, "direction": protocol["direction"][name], "weight": weights[name]}
                            for name in protocol["factorOrder"]],
                "weightsApprovedBy": "synthetic-preregistration", "evaluation": None, "requestedAssurance": "none",
                "policy": {"winsorizeLowerQuantile": norm["lower"], "winsorizeUpperQuantile": norm["upper"],
                           "sectorNeutral": norm["sectorNeutral"], "standardization": "population_zscore",
                           "maxObservationAgeDays": pol["maxAgeDays"], "minimumFactorCoverage": pol["minimumFactorCoverage"],
                           "missingPolicy": pol["missingPolicy"]},
            },
        }


def eligible_filings(config):
    """Independent effective-date join over the immutable input tape."""
    cutoff = config["asOfDate"]
    first = (date.fromisoformat(cutoff) - timedelta(days=config["policy"]["maxObservationAgeDays"])).isoformat()
    members = {row["id"]: row["sector"] for row in config["universe"]
               if row["eligibleFrom"] <= cutoff and (row["eligibleTo"] is None or cutoff < row["eligibleTo"])}
    by_key = defaultdict(list)
    for filing in config["observations"]:
        if filing["securityId"] in members and first <= filing["publishedDate"] <= cutoff:
            if filing["periodEnd"] > filing["publishedDate"]:
                raise ValueError("filing publication predates its period")
            by_key[filing["securityId"], filing["factor"]].append(filing)
    chosen = {}
    for key, candidates in by_key.items():
        versions = sorted(candidates, key=lambda row: (row["publishedDate"], row["periodEnd"]), reverse=True)
        winner = versions[0]
        if len(versions) > 1 and all(versions[1][k] == winner[k] for k in ("publishedDate", "periodEnd")):
            raise ValueError(f"ambiguous observation {key}")
        chosen[key] = winner
    return members, chosen


def normalised(values, low, high):
    ordered = sorted(values.values())

    def at(q):
        index = (len(ordered) - 1) * Decimal(q)
        left = int(index)
        return ordered[left] * (1 - (index - left)) + ordered[min(left + 1, len(ordered) - 1)] * (index - left)

    lower, upper = at(low), at(high)
    clipped = {sec: max(lower, min(upper, value)) for sec, value in values.items()}
    centre = sum(clipped.values()) / len(clipped)
    variance = sum((value - centre) ** 2 for value in clipped.values()) / len(clipped)
    return {sec: (value - centre) / variance.sqrt() if variance else Decimal(0) for sec, value in clipped.items()}


def independent_ranks(config):
    members, chosen = eligible_filings(config)
    policy = config["policy"]
    factors = {f["id"]: f for f in config["factors"]}
    groups = defaultdict(dict)
    for (sec, factor), filing in chosen.items():
        group = members[sec] if policy["sectorNeutral"] else "__all__"
        groups[group, factor][sec] = Decimal(filing["value"])

    with localcontext() as context:
        context.prec = 50
        zscores = {}
        for (_, factor), group in groups.items():
            scores = normalised(group, policy["winsorizeLowerQuantile"], policy["winsorizeUpperQuantile"])
            for sec, score in scores.items():
                zscores[sec, factor] = -score if factors[factor]["direction"] == "lower_better" else score
        rows = {}
        for sec in members:
            support = {f: Fraction(spec["weight"]) for f, spec in factors.items() if (sec, f) in chosen}
            total = sum(support.values())
            if len(support) < policy["minimumFactorCoverage"] or total == 0:
                continue
            effective = {f: w / total for f, w in support.items()}
            score = sum((zscores[sec, f] * Decimal(w.numerator) / Decimal(w.denominator) for f, w in effective.items()), Decimal(0))
            rows[sec] = {"sources": {f: chosen[sec, f]["sourceId"] for f in support}, "weights": effective, "score": score}
    for row in rows.values():
        row["rank"] = 1 + sum(other["score"] > row["score"] for other in rows.values())
    return rows


def close(a, b):
    return isclose(a, b, rel_tol=0, abs_tol=1e-10)


def audit_ranking(config, ranking):
    expected = independent_ranks(config)
    observed = {row["id"]: row for row in ranking["ranking"]}
    errors = []
    if set(expected) != set(observed):
        errors.append("observed membership")
    for sec in sorted(set(expected) & set(observed)):
        exp, obs = expected[sec], observed[sec]
        weights = {f: Fraction(int(w["numerator"]), int(w["denominator"])) for f, w in obs["effectiveWeights"].items()}
        if (exp["sources"] != obs["sources"] or exp["weights"] != weights or exp["rank"] != obs["rank"]
            or not close(float(exp["score"]), obs["score"]) or not close(sum(obs["contributions"].values()), obs["score"])):
            errors.append(f"independent rank/source/contribution:{sec}")

    next_date = (date.fromisoformat(config["asOfDate"]) + timedelta(days=1)).isoformat()
    tape = config["observations"]
    visible = [row for row in tape if row["publishedDate"] < next_date]
    if multifactor_ranking({**config, "observations": visible})["ranking"] != ranking["ranking"]:
        errors.append("removed future filings changed ranking")
    mutated = [dict(row, value="-9999") if row["publishedDate"] >= next_date else row for row in tape]
    if multifactor_ranking({**config, "observations": mutated})["ranking"] != ranking["ranking"]:
        errors.append("mutated future filings changed ranking")
    return errors


def verify_spread(ranking, result, outcomes, previous, cost):
    """Exact arithmetic for decile membership, costs and active exposure."""
    ranked = sorted(ranking["ranking"], key=lambda row: (row["rank"], row["id"]))
    wide, extra = divmod(len(ranked), 10)
    top = ranked[:wide + bool(extra)]
    bottom = ranked[-wide:]
    legs = tuple({row["id"] for row in side} for side in (top, bottom))
    turns = [Fraction(1) if previous is None else Fraction(len(leg - old), len(leg)) for leg, old in zip(legs, previous or legs)]
    returns = [sum(Fraction(outcomes[sec]) for sec in leg) / len(leg) for leg in legs]
    net = returns[0] - returns[1] - Fraction(cost) * sum(turns)
    exposures = {s: Fraction(sum(r["sector"] == s for r in top), len(top))
                 - Fraction(sum(r["sector"] == s for r in ranked), len(ranked))
                 for s in {r["sector"] for r in ranked}}
    agrees = (result["evaluated"] == len(ranked)
              and all(close(float(turn), result[key]) for key, turn in zip(("topTurnover", "bottomTurnover"), turns))
              and close(float(net), result["topMinusBottomNet"])
              and set(exposures) == set(result["topBucketActiveSectorShare"])
              and all(close(float(v), result["topBucketActiveSectorShare"][s]) for s, v in exposures.items()))
    return legs, agrees


def interval(differences, spec):
    rng = Random(spec["seed"])
    n = len(differences)
    draws = sorted(mean(rng.choices(differences, k=n)) for _ in range(spec["replications"]))
    tail = (1 - spec["level"]) / 2
    return [draws[ceil(len(draws) * tail) - 1], draws[ceil(len(draws) * (1 - tail)) - 1]]


def run(protocol, stage):
    data = panel(protocol, stage)
    methods, all_ranks, top_legs, defects = {}, {}, {}, []
    declarations = windows(protocol, stage)
    for method in ("globalWinsor", "momentumOnly", "globalRaw", "sectorWinsor"):
        inputs = list(configurations(protocol, stage, data, method))
        cost = protocol["metrics"]["costPerReplacedLeg"]
        evaluation = multifactor_walk_forward({"periods": inputs, "buckets": protocol["metrics"]["deciles"],
                                               "roundTripCost": cost, "requestedAssurance": "none"})
        ranks, tops, prior = [], [], None
        for index, (request, observed, spec) in enumerate(zip(inputs, evaluation["periods"], declarations)):
            ranking = multifactor_ranking(request["config"])
            errors = audit_ranking(request["config"], ranking)
            if ranking["configurationSha256"] != observed["producerConfigurationSha256"]:
                errors.append("harness used a different ranking configuration")
            if observed["outcomeOverlapsNextRebalance"]:
                errors.append("overlapping returns")
            if set(request["forwardReturns"]) != {row["id"] for row in data["universe"]}:
                errors.append("incomplete or foreign outcome population")
            if index in (0, 1):
                sec = protocol["partitions"][stage]["prefix"] + "-08"
                source = next(row for row in ranking["ranking"] if row["id"] == sec)["sources"].get("quality")
                if not source or not source.endswith("-1" if index == 0 else "-2"):
                    errors.append("late revision did not cross the cutoff as registered")
                observed["lateRevisionAudit"] = {"securityId": sec, "qualitySourceId": source}
            prior, agrees = verify_spread(ranking, observed, request["forwardReturns"], prior, cost)
            if not agrees:
                errors.append("independent net spread, turnover or sector exposure")
            ranks.append({row["id"]: row["rank"] for row in ranking["ranking"]})
            tops.append(prior[0])
            observed.update({"publishedCutoff": spec["cutoff"], "outcomeStartDate": spec["outcomeStart"],
                             "weights": {f["id"]: f["weight"] for f in request["config"]["factors"]},
                             "rankAndSourceSha256": fingerprint([(row["id"], row["rank"], row["sources"]) for row in ranking["ranking"]]),
                             "tieGroups": ranking["tieGroups"], "coverage": ranking["coverage"],
                             "clippedFactorObservationCount": sum(row["clippedCount"] for row in ranking["normalisation"]),
                             "partialCoverageCount": sum(row["coverage"]["available"] < len(protocol["factorOrder"])
                                                         for row in ranking["ranking"])})
            defects.extend({"method": method, "window": spec["id"], "check": issue} for issue in errors)
        methods[method] = {"periods": evaluation["periods"], "summary": {
            **evaluation["summary"],
            "meanBottomTurnover": mean(row["bottomTurnover"] for row in evaluation["periods"][1:]),
            "meanMaxAbsActiveSectorShare": mean(row["maxAbsActiveSectorShare"] for row in evaluation["periods"]),
        }}
        all_ranks[method], top_legs[method] = ranks, tops

    primary = methods["globalWinsor"]
    for method, ranks in all_ranks.items():
        for spec, expected, other in zip(declarations, all_ranks["globalWinsor"], ranks):
            if set(expected) != set(other):
                defects.append({"method": method, "window": spec["id"], "check": "scored populations differ"})
    sensitivities = {}
    for method in ("globalRaw", "sectorWinsor"):
        same_window, details = all_ranks[method], []
        for index, ranks in enumerate(same_window):
            base = all_ranks["globalWinsor"][index]
            ids = sorted(base.keys() & ranks.keys())
            details.append({"window": declarations[index]["id"],
                            "rankCorrelation": spearman([base[sec] for sec in ids], [ranks[sec] for sec in ids]),
                            "topDecileOverlap": len(top_legs[method][index] & top_legs["globalWinsor"][index]) / len(top_legs["globalWinsor"][index])})
        sensitivities[method] = {
            "meanRankCorrelation": mean(row["rankCorrelation"] for row in details),
            "meanTopDecileOverlap": mean(row["topDecileOverlap"] for row in details),
            "meanIcDifference": methods[method]["summary"]["meanIc"] - primary["summary"]["meanIc"],
            "meanNetSpreadDifference": methods[method]["summary"]["meanTopMinusBottomNet"] - primary["summary"]["meanTopMinusBottomNet"],
            "windows": details,
        }
    pairs = [a["topMinusBottomNet"] - b["topMinusBottomNet"] for a, b in zip(primary["periods"], methods["momentumOnly"]["periods"])]
    n = len(declarations)
    scored = sum(all(m["periods"][i]["rankInformationCoefficient"] is not None for m in methods.values()) for i in range(n))
    bands = interval(pairs, protocol["bootstrap"])
    checks = [
        {"id": "pit-audit-mismatch-count", "value": len(defects), "unit": "checks", "denominator": n * len(methods), "interval": None},
        {"id": "scored-window-share", "value": scored / n, "unit": "ratio", "denominator": n, "interval": None},
        {"id": "net-spread-advantage", "value": mean(pairs), "unit": "return_ratio", "denominator": n, "interval": bands},
    ]
    criteria = protocol["criteria"]
    outcomes = {c["id"]: criterion_outcome(c, next(m for m in checks if m["id"] == c["metricId"])) for c in criteria}
    return {
        "experimentId": protocol["experimentId"], "stage": stage, "status": contract_status(criteria, checks),
        "scope": "public_synthetic_walk_forward", "dataset": {"sha256": fingerprint(data), "seed": protocol["partitions"][stage]["seed"],
                                                             "generatorVersion": VERSION, "firms": len(data["universe"]), "windows": n},
        "pairedNetSpreadDifference": pairs, "methods": methods, "normalizationSensitivity": sensitivities,
        "audit": {"checkedRanks": sum(row["ranked"] for method in methods.values() for row in method["periods"]), "defects": defects},
        "contract": {"criteria": criteria, "metrics": checks, "criterionOutcomes": outcomes,
                     "states": {"computation": contract_status(criteria, checks)}},
    }


def git(*args):
    return subprocess.check_output(["git", *args], cwd=HERE.parent.parent)


def registered_inputs():
    files = [PROTOCOL, HERE / "synthetic_multifactor_panel.py"]
    protocol = json.loads(PROTOCOL.read_bytes())
    for path in files:
        relative = path.relative_to(HERE.parent.parent)
        if path.read_bytes() != git("show", f"{REGISTRATION}:{relative}"):
            raise ValueError(f"registered source bytes changed: {relative}")
    for name, key in (("inputs", "inputsSha256"), ("observed", "observedSha256")):
        file = REFERENCE / f"multifactor-ranking-2026-12-04-{name}.json"
        if sha256(file.read_bytes()).hexdigest() != protocol["sourceReference"][key]:
            raise ValueError(f"#406 frozen {name} changed")
    return protocol


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("stage", choices=("development", "final"))
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    protocol = registered_inputs()
    if args.output.exists():
        parser.error("a fresh output path is required")
    report = run(protocol, args.stage)
    report.update({
        "protocolCommit": REGISTRATION, "protocolSha256": sha256(PROTOCOL.read_bytes()).hexdigest(),
        "sourceRevision": git("rev-parse", "HEAD").decode().strip(), "python": platform.python_version(),
        "sourceSha256": {p.name: sha256(p.read_bytes()).hexdigest()
                        for p in [Path(__file__), HERE / "synthetic_multifactor_panel.py", ENGINE / "multifactor_ranking.py",
                                  ENGINE / "ranking_walk_forward.py", ENGINE / "ranking_eval.py"]},
        "limitations": protocol["limits"],
    })
    with args.output.open("x", encoding="utf-8") as f:
        json.dump(report, f, indent=2, sort_keys=True, allow_nan=False)
        f.write("\n")


if __name__ == "__main__":
    main()
