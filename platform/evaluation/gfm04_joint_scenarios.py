"""Joint conditional rate-change resampling on an explicit synthetic zero curve."""

import argparse
from datetime import date
from hashlib import sha256
import json
from math import dist, sqrt
from pathlib import Path
import platform
from random import Random
from statistics import mean
import subprocess

from gfm_experiments import evaluate, metric
from cashflow_generator_experiment import cluster_bootstrap, crps, quantile
from gefi_quant.cash import month
from gefi_quant.yield_curve import forward_implied, parse_curve

PROTOCOL = Path(__file__).parent / "protocols/gfm04-joint-scenarios-v1.json"


def data(plan, stage):
    spec = plan["data"][stage]
    rng = Random(spec["seed"])
    for i in range(spec["size"]):
        stressed = bool(i % 2)
        scale = 65 if stressed else 15
        shift = rng.randint(-20, 20)
        level = rng.randint(-scale, scale)
        slope = rng.randint(-scale // 3, scale // 3)
        yield {
            "id": f"{stage}-{i}", "month": spec["firstMonth"] + i, "regime": "stressed" if stressed else "calm",
            "currentBp": [base + shift for base in (-30, 10, 30, 60)],
            "changeBp": [level + factor * slope + rng.randint(-3, 3) for factor in (-2, -1, 1, 2)],
        }


def curve(plan, origin, values):
    at = month(date(2000, 1, 1), origin["month"])
    return parse_curve({
        "curveId": origin["id"], "geography": "synthetic", "asOf": at.isoformat() + "T00:00:00Z",
        "period": at.strftime("%Y-%m"), "constructionVersion": "synthetic-zero-v1",
        "compounding": plan["compounding"], "unit": "bp", "regime": origin["regime"],
        "points": [{"tenorMonths": tenor, "rate": str(rate)} for tenor, rate in zip(plan["tenors"], values, strict=True)],
    })


def sample(history, origin, plan, rng):
    mature = [row for row in history if row["month"] + plan["horizonMonths"] <= origin["month"]]
    pooled = [row["changeBp"] for row in mature]
    regime = [row["changeBp"] for row in mature if row["regime"] == origin["regime"]]
    if not regime:
        raise ValueError("no previously matured changes for this regime")
    count = plan["draws"]
    changes = {
        "pooledJoint": rng.choices(pooled, k=count),
        "conditionalJoint": rng.choices(regime, k=count),
        "conditionalIndependent": [
            [rng.choice(regime)[i] for i in range(len(plan["tenors"]))] for _ in range(count)
        ],
    }
    return {name: [list(map(sum, zip(origin["currentBp"], change, strict=True))) for change in values]
            for name, values in changes.items()}


def energy(paths, truth):
    """Mean Euclidean error less half the empirical pairwise spread."""
    n = len(paths)
    return mean(dist(path, truth) for path in paths) - sum(
        dist(path, previous) for i, path in enumerate(paths) for previous in paths[:i]
    ) / (n * n)


def run(plan, stage):
    history = list(data(plan, "train"))
    rng = Random(plan["sampleSeed"])
    observations, paired = [], {}
    indices = [plan["tenors"].index(tenor) for tenor in plan["scoredTenors"]]
    for origin in data(plan, stage):
        current = curve(plan, origin, origin["currentBp"])
        actual = list(map(sum, zip(origin["currentBp"], origin["changeBp"], strict=True)))
        curve(plan, origin, actual)
        draws = sample(history, origin, plan, rng)
        for vector in {tuple(p) for paths in draws.values() for p in paths}:
            curve(plan, origin, vector)
        forward = forward_implied(current, plan["horizonMonths"], plan["scoredTenors"])
        forecasts = {method: [[path[i] for i in indices] for path in paths] for method, paths in draws.items()}
        forecasts["unchanged"] = [[origin["currentBp"][i] for i in indices]]
        forecasts["forwardImplied"] = [[float(forward[tenor] * 10_000) for tenor in plan["scoredTenors"]]]
        truth = [actual[i] for i in indices]
        scores = {}
        for method, paths in forecasts.items():
            columns = list(zip(*paths, strict=True))
            scores[method] = {
                "energyBp": energy(paths, truth), "uniquePaths": len({tuple(path) for path in paths}),
                "tenors": [
                    {"crpsBp": crps(column, y), "squaredErrorBp": (quantile(column, 0.5) - y) ** 2,
                     "coverage80": int(quantile(column, 0.1) <= y <= quantile(column, 0.9)),
                     "widthBp": quantile(column, 0.9) - quantile(column, 0.1)}
                    for column, y in zip(columns, truth, strict=True)
                ],
            }
        paired[origin["id"]] = [scores["conditionalJoint"]["energyBp"] - scores["unchanged"]["energyBp"]]
        observations.append({"origin": origin, "actualBp": actual, "generatedFullCurvesBp": draws,
                             "benchmarksBp": {name: forecasts[name] for name in ("unchanged", "forwardImplied")}, "scores": scores})
    summary = {}
    for method in observations[0]["scores"]:
        rows = [row["scores"][method] for row in observations]
        summary[method] = {
            "energyBp": mean(row["energyBp"] for row in rows),
            "uniquePaths": mean(row["uniquePaths"] for row in rows),
            "tenors": {
                tenor: {"rmseBp": sqrt(mean(row["tenors"][i]["squaredErrorBp"] for row in rows)),
                        **{metric_name: mean(row["tenors"][i][metric_name] for row in rows)
                           for metric_name in ("crpsBp", "coverage80", "widthBp")}}
                for i, tenor in enumerate(plan["scoredTenors"])
            },
        }
    bounds = cluster_bootstrap(paired, plan["bootstrapReplications"], plan["bootstrapSeed"], 0.95)
    n = len(observations)
    metrics = [metric("curve-domain-violations", 0, "violations", n),
               {**metric("joint-energy-difference", mean(x[0] for x in paired.values()), "basis points", n),
                "interval": [bounds["lower"], bounds["upper"]]}]
    criteria = plan["criteria"]
    _, outcomes = evaluate(criteria[:1], metrics)
    decision = "passed" if bounds["upper"] < 0 else "failed" if bounds["lower"] > 0 else "inconclusive"
    outcomes["joint-energy-difference"] = decision
    return {
        "experimentId": plan["experimentId"], "stage": stage, "status": decision,
        "training": history, "observations": observations, "summary": summary, "pairedEnergyInterval": bounds,
        "contract": {"criteria": criteria, "metrics": metrics, "criterionOutcomes": outcomes,
                     "states": {"computation": decision, "proof": "not_run", "privacy": "not_run", "review": "unreviewed"}},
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
