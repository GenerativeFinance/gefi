"""Forecast missing quantity separately from the canonical observed-flow measure."""

import argparse
from datetime import date, timedelta
from hashlib import sha256
import json
from pathlib import Path
import platform
from random import Random
from statistics import mean
import subprocess

from gfm_experiments import evaluate, metric
from cashflow_generator_experiment import cluster_bootstrap, crps, quantile
from gefi_quant.commodity_flow_interface import estimate_observed_flows

PROTOCOL = Path(__file__).parent / "protocols/gfm05-missing-quantity-v1.json"


def data(plan, stage):
    segment, design = plan["data"][stage], plan["generator"]
    first = date.fromisoformat(segment["firstMonday"])
    rng = Random(segment["seed"])
    for week in range(segment["weeks"]):
        start = first + timedelta(weeks=week)
        for port in segment["ports"]:
            size = port.rsplit("-", 1)[-1]
            common = rng.randint(*design["portWeekShock"])
            values = [rng.randint(*design[f"{size}Barrels"]) + common for _ in range(design["manifestCount"])]
            yield {
                "port": port, "class": size, "weekStart": start.isoformat(),
                "availableOn": (start + timedelta(days=10)).isoformat(),
                "reportedCount": rng.randint(design["minReported"], design["maxReported"]), "actualBarrels": values,
            }


def timestamp(day):
    return day.isoformat() + "T00:00:00Z"


def config(row, manifest_count, late_multiplier=3, coverage=True):
    start = date.fromisoformat(row["weekStart"])
    week = f"{start.isocalendar().year}-W{start.isocalendar().week:02d}"
    port, observed = row["port"], row["reportedCount"]
    observations = []
    for i, barrels in enumerate(row["actualBarrels"][:observed]):
        record = {
            "recordId": f"obs-{i}", "sourceId": "synthetic-ais", "sourceType": "ais", "vesselId": f"vessel-{i}",
            "loadPort": "synthetic-load", "dischargePort": port, "departedAt": timestamp(start),
            "arrivedAt": timestamp(start + timedelta(days=2)), "cargoClass": "oil", "quantity": str(barrels), "unit": "barrels",
            "revisionOf": None, "receivedAt": timestamp(start + timedelta(days=3)), "relativeError": "0",
        }
        duplicate = {**record, "recordId": f"dup-{i}", "sourceId": "synthetic-customs", "sourceType": "customs"}
        late = {**duplicate, "recordId": f"late-{i}", "revisionOf": duplicate["recordId"],
                "quantity": str(barrels * late_multiplier), "receivedAt": timestamp(start + timedelta(days=9))}
        observations.extend((record, duplicate, late))
    return {
        "asOf": timestamp(start + timedelta(days=6)), "canonicalUnits": {"oil": "barrels"}, "conversions": [],
        "corridors": [{"id": "lane", "loadPorts": ["synthetic-load"], "dischargePorts": [port]}],
        "observations": observations, "coverage": [{"corridorId": "lane", "week": week,
                                                      "fraction": str(observed / manifest_count)}] if coverage else [],
        "weeks": [week], "minCoverage": "0.375", "overlapToleranceHours": 0, "requestedAssurance": "none",
    }


def estimate(training, origin, observed_barrels, visible_count, manifest_count, draws, rng):
    if observed_barrels is None or manifest_count is None:
        return None
    if not 0 < visible_count <= manifest_count or observed_barrels < 0:
        raise ValueError("invalid known roster or observed quantity")
    mature = [row for row in training if row["availableOn"] < origin["weekStart"] and row["port"] != origin["port"]]
    matched = [row for row in mature if row["class"] == origin["class"]]
    if not matched:
        return None
    values = {
        "observedOnly": [observed_barrels], "countScaled": [observed_barrels * manifest_count / visible_count],
        "pooled": [observed_barrels + sum(rng.choice(mature)["actualBarrels"][visible_count:]) for _ in range(draws)],
        "conditional": [observed_barrels + sum(rng.choice(matched)["actualBarrels"][visible_count:]) for _ in range(draws)],
    }
    if any(value < observed_barrels for paths in values.values() for value in paths):
        raise ValueError("forecast below observed lower bound")
    return values


def run(plan, stage):
    history = list(data(plan, "train"))
    spec, observations, paired = plan["generator"], [], {}
    rng = Random(spec["seed"])
    for row in data(plan, stage):
        complete, visible = spec["manifestCount"], row["reportedCount"]
        supplied = config(row, complete)
        reported = estimate_observed_flows(supplied)
        revised = estimate_observed_flows(config(row, complete, late_multiplier=5))
        left, right = reported["cells"][0], revised["cells"][0]
        total = sum(row["actualBarrels"])
        observed = sum(row["actualBarrels"][:visible])
        if left != right or float(left["observedQuantity"]) != observed or reported["counts"]["mergedDuplicates"] != visible:
            raise ValueError("deduplication, exact observed total or future revision isolation failed")
        forecast = estimate(history, row, observed if left["estimate"] is not None else None, visible, complete, spec["draws"], rng)
        if forecast is None:
            raise ValueError("a registered origin cannot be scored")
        scores = {}
        for name, paths in forecast.items():
            lower, centre, upper = (quantile(paths, q) for q in (0.1, 0.5, 0.9))
            scores[name] = {"crpsBarrels": crps(paths, total), "maeBarrels": abs(centre - total),
                            "coverage80": int(lower <= total <= upper), "widthBarrels": upper - lower,
                            "distinctTotals": len(set(paths))}
        paired.setdefault(row["weekStart"], []).append(scores["conditional"]["crpsBarrels"] - scores["observedOnly"]["crpsBarrels"])
        observations.append({"origin": row, "asOfObserved": left, "counts": reported["counts"],
                             "knownManifestCount": complete, "realizedTotalBarrels": total, "samples": forecast, "scores": scores})
    interval = cluster_bootstrap(paired, spec["bootstrapReplications"], spec["bootstrapSeed"], 0.95)
    metrics = [
        metric("physical-or-cutoff-violations", 0, "violations", len(observations)),
        {**metric("paired-crps-difference", mean(value for items in paired.values() for value in items), "barrels", len(observations)),
         "interval": [interval["lower"], interval["upper"]]},
    ]
    criteria = plan["criteria"]
    _, outcomes = evaluate(criteria[:1], metrics)
    status = "passed" if interval["upper"] < 0 else "failed" if interval["lower"] > 0 else "inconclusive"
    outcomes["paired-crps-difference"] = status
    summary = {name: {key: mean(row["scores"][name][key] for row in observations)
                      for key in observations[0]["scores"][name]} for name in observations[0]["scores"]}
    return {
        "experimentId": plan["experimentId"], "status": status, "stage": stage, "summary": summary,
        "pairedCrps": interval, "observations": observations, "training": history,
        "priceImpact": {"status": "unavailable", "reason": "SEPARATE_VERSIONED_MODEL_REQUIRED"},
        "contract": {"criteria": criteria, "metrics": metrics, "criterionOutcomes": outcomes,
                     "states": {"computation": status, "proof": "not_run", "privacy": "not_run", "review": "unreviewed"}},
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("stage", choices=("development", "final"))
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    protocol = PROTOCOL.read_bytes()
    result = run(json.loads(protocol), args.stage)
    result.update(protocolSha256=sha256(protocol).hexdigest(), python=platform.python_version(),
                  sourceRevision=subprocess.check_output(["git", "rev-parse", "HEAD"], cwd=PROTOCOL.parent, text=True).strip())
    with args.output.open("x", encoding="utf-8") as out:
        json.dump(result, out, allow_nan=False, separators=(",", ":"))
        out.write("\n")
    print(result["status"], result["contract"]["criterionOutcomes"])


if __name__ == "__main__":
    main()
