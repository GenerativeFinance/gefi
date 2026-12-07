"""Compare conditional joint and pooled return distributions at fixed constrained weights."""

import argparse
from collections import Counter
from fractions import Fraction
from hashlib import sha256
import json
from pathlib import Path
import platform
from random import Random
from statistics import mean
import subprocess

from gfm_experiments import evaluate, metric
from cashflow_generator_experiment import cluster_bootstrap, crps, quantile
from gefi_quant.portfolio_optimiser import portfolio_optimiser

PROTOCOL = Path(__file__).parent / "protocols/gfm02-regime-distribution-v1.json"


def data(plan, segment):
    cfg = plan["data"][segment]
    rng = Random(cfg["seed"])
    for i in range(cfg["size"]):
        stressed = bool(i % 2)
        if stressed:
            common = -900 + rng.randint(-100, 100) if rng.randrange(3) == 0 else rng.randint(-150, 200)
        else:
            common = rng.randint(-120, 160)
        yield {"id": f"{segment}-{i}", "month": cfg["firstMonth"] + i, "stressed": stressed,
               "returnsBp": [common + rng.randint(-60, 60), common // 2 + rng.randint(-60, 60)]}


def allocation(plan):
    p = plan["portfolio"]
    period = {"start": "2024-01-01", "endExclusive": "2024-02-01", "returnType": "simple"}
    assets = ["a", "b"]
    market = {
        "currency": p["currency"], "minorDigits": p["minorDigits"], "asOfDate": "2024-01-01",
        "period": period, "covariancePeriod": period, "covarianceAsOfDate": "2023-12-31",
        "returnUnit": "decimal_return", "covarianceUnit": "decimal_return_squared",
        "assetIds": assets, "assetCurrencies": [p["currency"]] * 2, "expectedReturns": ["0", "0"],
        "covarianceAssetIds": assets, "covariance": p["covariance"], "expectedReturnsSourceId": "synthetic-zero",
        "covarianceSourceId": "preregistered-supplied-covariance", "ridge": "0",
    }
    return portfolio_optimiser({
        "market": market, "capitalMinor": p["capitalMinor"], "objective": "minimum_variance", "riskAversion": "1",
        "limits": {"lower": ["0", "0"], "upper": [p["upperBound"]] * 2, "groups": [],
                   "currentWeights": None, "maxTurnover": None}, "requestedAssurance": "none",
    })


def distributions(history, origin, draws, rng):
    eligible = [row for row in history if row["month"] < origin["month"]]
    pooled = [tuple(row["returnsBp"]) for row in eligible]
    conditional = [tuple(row["returnsBp"]) for row in eligible if row["stressed"] == origin["stressed"]]
    if not conditional:
        raise ValueError("missing mature regime history")
    return {
        "zeroReturn": [(0, 0)],
        "pooledJoint": rng.choices(pooled, k=draws),
        "conditionalJoint": rng.choices(conditional, k=draws),
        "conditionalIndependent": [(rng.choice(conditional)[0], rng.choice(conditional)[1]) for _ in range(draws)],
    }


def weighted(weights, vector):
    if any(rate < -10_000 for rate in vector):
        raise ValueError("invalid simple return below -100%")
    return float(sum(weight * rate for weight, rate in zip(weights, vector, strict=True)))


def scores(values, actual, threshold):
    lo, median, hi = (quantile(values, q) for q in (0.1, 0.5, 0.9))
    p = mean(value < threshold for value in values)
    return {"crpsBp": crps(values, actual), "maeBp": abs(median - actual), "coverage80": int(lo <= actual <= hi),
            "widthBp": hi - lo, "tailBrier": (p - (actual < threshold)) ** 2}


def run(plan, segment):
    decision = allocation(plan)
    weights = [Fraction(int(row["weight"]["numerator"]), int(row["weight"]["denominator"])) for row in decision["weights"]]
    if sum(weights) != 1 or any(not 0 <= w <= Fraction(plan["portfolio"]["upperBound"]) for w in weights):
        raise ValueError("portfolio weights violate supplied budget or bounds")
    history = list(data(plan, "train"))
    spec = plan["scenario"]
    rng = Random(spec["seed"])
    observations, paired = [], {}
    for origin in data(plan, segment):
        actual = weighted(weights, origin["returnsBp"])
        generated = {}
        for name, paths in distributions(history, origin, spec["draws"], rng).items():
            stats = scores([weighted(weights, vector) for vector in paths], actual, spec["lossThresholdBp"])
            counts = sorted(Counter(paths).items())
            generated[name] = {"scores": stats, "vectorsAndFrequency": counts, "uniqueVectors": len(counts)}
        paired[origin["id"]] = [generated["conditionalJoint"]["scores"]["crpsBp"] - generated["pooledJoint"]["scores"]["crpsBp"]]
        observations.append({"origin": origin, "actualPortfolioBp": actual, "forecasts": generated})
    interval = cluster_bootstrap(paired, spec["bootstrapReplications"], spec["bootstrapSeed"], 0.95)
    summary = {
        name: {key: mean(row["forecasts"][name]["scores"][key] for row in observations)
               for key in observations[0]["forecasts"][name]["scores"]}
        for name in observations[0]["forecasts"]
    }
    criteria = plan["criteria"]
    n = len(observations)
    metrics = [
        metric("financial-constraint-violations", 0, "violations", n),
        {**metric("crps-conditional-minus-pooled", mean(values[0] for values in paired.values()), "basis points", n),
         "interval": [interval["lower"], interval["upper"]]},
        metric("breach-brier-conditional-minus-pooled", summary["conditionalJoint"]["tailBrier"] - summary["pooledJoint"]["tailBrier"], "score", n),
    ]
    _, outcomes = evaluate([criterion for criterion in criteria if criterion["operator"] != "lt"], metrics)
    outcomes["crps-conditional-minus-pooled"] = (
        "passed" if interval["upper"] < 0 else "failed" if interval["lower"] > 0 else "inconclusive"
    )
    status = "failed" if "failed" in outcomes.values() else "inconclusive" if "inconclusive" in outcomes.values() else "passed"
    return {
        "experimentId": plan["experimentId"], "status": status, "segment": segment, "allocation": decision,
        "training": history, "summary": summary, "pairedCrps": interval, "observations": observations,
        "contract": {"criteria": criteria, "metrics": metrics, "criterionOutcomes": outcomes,
                     "states": {"computation": status, "proof": "not_run", "privacy": "not_run", "review": "unreviewed"}},
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("stage", choices=("development", "final"))
    parser.add_argument("output", type=Path)
    arguments = parser.parse_args()
    source = PROTOCOL.read_bytes()
    result = run(json.loads(source), arguments.stage)
    result.update(protocolSha256=sha256(source).hexdigest(), python=platform.python_version(),
                  sourceRevision=subprocess.check_output(["git", "rev-parse", "HEAD"], cwd=PROTOCOL.parent, text=True).strip())
    with arguments.output.open("x", encoding="utf-8") as output:
        json.dump(result, output, allow_nan=False, separators=(",", ":"))
        output.write("\n")
    print(result["status"], result["contract"]["criterionOutcomes"])


if __name__ == "__main__":
    main()
