"""Conditional joint invoice-delay scenarios over the existing exact runway engine."""

import argparse
from collections import Counter
from datetime import date, timedelta
import hashlib
import json
import platform
from pathlib import Path
import random
import subprocess
from statistics import mean

from gfm_experiments import evaluate, metric
from cashflow_generator_experiment import cluster_bootstrap, crps, quantile
from gefi_quant.cash import month
from gefi_quant.runway import plan_runway

EVALUATION = Path(__file__).resolve().parent
PROTOCOL = EVALUATION / "protocols/gfm38-receipt-timing-v1.json"


def cohort(stage, spec):
    population = spec["population"][stage]
    rng = random.Random(population["seed"])
    start = date.fromisoformat(population["origin"])
    h, assumptions = spec["horizonMonths"], spec["cashAssumptions"]
    for index in range(population["size"]):
        condition = "strained" if index % 2 else "stable"
        delays, invoices = [], []
        opening = assumptions["openingMinor"] + rng.randint(assumptions["minOpeningNoise"], assumptions["maxOpeningNoise"])
        for _ in range(h):
            common = 35 if rng.randrange(100) < (70 if condition == "strained" else 15) else 0
            for _ in range(assumptions["invoicesPerMonth"]):
                delays.append(common + rng.choice((0, 3, 9)))
                invoices.append(rng.randint(assumptions["minInvoiceMinor"], assumptions["maxInvoiceMinor"]))
        yield {
            "id": f"{stage}-{index}", "condition": condition, "origin": start.isoformat(),
            "availableOn": (month(start, h) + timedelta(days=45)).isoformat(),
            "openingMinor": opening, "invoiceMinor": invoices, "delays": delays,
        }


def sample_blocks(history, origin, condition, draws, seed):
    eligible = [row["delays"] for row in history
                if row["availableOn"] < origin and (condition is None or row["condition"] == condition)]
    if not eligible:
        raise ValueError("no mature training blocks")
    rng = random.Random(seed)
    return [eligible[rng.randrange(len(eligible))] for _ in range(draws)]


def project(row, delays, spec):
    start = date.fromisoformat(row["origin"])
    h, assumptions = spec["horizonMonths"], spec["cashAssumptions"]
    end = month(start, h)
    events, pending = [], 0
    for index, (value, latency) in enumerate(zip(row["invoiceMinor"], delays, strict=True)):
        if type(latency) is not int or not 0 <= latency <= 44 or value <= 0:
            raise ValueError("invalid invoice or delay")
        due = month(start, index // assumptions["invoicesPerMonth"]) + timedelta(days=14)
        posted = due + timedelta(days=latency)
        if posted >= end:
            pending += value
        else:
            events.append({"id": f"invoice-{index}", "date": posted.isoformat(), "amountMinor": str(value), "currency": "USD"})
    cash = {
        "currency": "USD", "minorDigits": 2, "startDate": row["origin"], "horizonMonths": h,
        "openingCashMinor": str(row["openingMinor"]), "thresholdMinor": str(assumptions["thresholdMinor"]),
        "monthlyReceiptsMinor": "0", "monthlyPaymentsMinor": str(assumptions["paymentsMinor"]),
        "growthPpm": 0, "collectionDelayDays": 0, "events": events,
    }
    projection = plan_runway({"cash": cash, "hires": [], "funding": [], "fundingScenarioId": "synthetic",
                              "sourceObservedOn": row["origin"], "maxAgeDays": 0, "stalePolicy": "block"})["projection"]
    opening = row["openingMinor"]
    for point in projection["points"]:
        closing = opening + int(point["inflowsMinor"]) - int(point["outflowsMinor"])
        if int(point["openingMinor"]) != opening or int(point["closingMinor"]) != closing:
            raise ValueError("cash roll-forward does not reconcile")
        opening = closing
    if sum(int(point["inflowsMinor"]) for point in projection["points"]) + pending != sum(row["invoiceMinor"]):
        raise ValueError("invoice settlement does not reconcile")
    return {
        "closingMinor": [int(period["closingMinor"]) for period in projection["periods"]],
        "crossing": projection["thresholdCrossing"]["date"], "pendingMinor": pending,
    }


def score(paths, actual):
    columns = list(zip(*(p["closingMinor"] for p in paths), strict=True))
    y = actual["closingMinor"]
    bands = [(quantile(xs, 0.1), quantile(xs, 0.9)) for xs in columns]
    p = mean(path["crossing"] is not None for path in paths)
    return {
        "crpsMinor": mean(crps(xs, value) for xs, value in zip(columns, y, strict=True)),
        "medianAbsoluteErrorMinor": mean(abs(quantile(xs, 0.5) - value) for xs, value in zip(columns, y, strict=True)),
        "coverage80": mean(lo <= value <= hi for (lo, hi), value in zip(bands, y, strict=True)),
        "intervalWidthMinor": mean(hi - lo for lo, hi in bands),
        "breachProbability": p, "breachBrier": (p - (actual["crossing"] is not None)) ** 2,
        "uniqueOutcomePaths": len({(tuple(path["closingMinor"]), path["crossing"]) for path in paths}),
    }


def run(stage, spec):
    history = list(cohort("train", spec))
    rng = random.Random(spec["sampleSeed"])
    observed = []
    for row in cohort(stage, spec):
        actual = project(row, row["delays"], spec)
        blocks = {
            "dueDate": [[0] * len(row["delays"])],
            "pooled": sample_blocks(history, row["origin"], None, spec["draws"], rng.randrange(2**32)),
            "conditional": sample_blocks(history, row["origin"], row["condition"], spec["draws"], rng.randrange(2**32)),
        }
        measures = {}
        for name, selection in blocks.items():
            unique = Counter(map(tuple, selection))
            predictions = {block: project(row, block, spec) for block in unique}
            metrics = score([predictions[tuple(block)] for block in selection], actual)
            measures[name] = {"scores": metrics, "outcomes": [
                {"delays": block, "count": count, **predictions[block]} for block, count in sorted(unique.items())
            ]}
        observed.append({"cohort": row, "actual": actual, "predictions": measures})
    aggregates = {
        name: {key: mean(row["predictions"][name]["scores"][key] for row in observed)
               for key in observed[0]["predictions"][name]["scores"]}
        for name in ("dueDate", "pooled", "conditional")
    }
    paired = {row["cohort"]["id"]: [
        row["predictions"]["conditional"]["scores"]["crpsMinor"] - row["predictions"]["dueDate"]["scores"]["crpsMinor"]
    ] for row in observed}
    bounds = spec["bootstrap"]
    interval = cluster_bootstrap(paired, bounds["replications"], bounds["seed"], bounds["level"])
    metrics = [
        metric("cash-or-receivable-breaks", 0, "violations", len(observed)),
        metric("scored-population-share", len(observed) / spec["population"][stage]["size"], "fraction", len(observed)),
        {**metric("conditional-crps-difference", mean(x[0] for x in paired.values()), "USD minor units", len(observed)),
         "interval": [interval["lower"], interval["upper"]]},
        metric("conditional-breach-brier-difference", aggregates["conditional"]["breachBrier"] - aggregates["dueDate"]["breachBrier"], "score", len(observed)),
    ]
    directional = next(c for c in spec["criteria"] if c["id"] == "conditional-crps-difference")
    _, outcomes = evaluate([c for c in spec["criteria"] if c is not directional], metrics)
    threshold = directional["threshold"]
    outcomes[directional["id"]] = (
        "passed" if interval["upper"] < threshold else "failed" if interval["lower"] > threshold else "inconclusive"
    )
    status = "failed" if "failed" in outcomes.values() else "inconclusive" if "inconclusive" in outcomes.values() else "passed"
    return {
        "experimentId": spec["experimentId"], "stage": stage, "status": status,
        "aggregates": aggregates, "pairedCrpsInterval": interval, "training": history, "observations": observed,
        "contract": {"criteria": spec["criteria"], "metrics": metrics, "criterionOutcomes": outcomes,
                     "states": {"computation": status, "proof": "not_run", "privacy": "not_run", "review": "unreviewed"}},
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("stage", choices=("development", "final"))
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    raw = PROTOCOL.read_bytes()
    result = run(args.stage, json.loads(raw))
    result.update(protocolSha256=hashlib.sha256(raw).hexdigest(), python=platform.python_version(),
                  sourceRevision=subprocess.check_output(["git", "rev-parse", "HEAD"], cwd=EVALUATION, text=True).strip())
    with args.output.open("x", encoding="utf-8") as handle:
        json.dump(result, handle, allow_nan=False, separators=(",", ":"))
        handle.write("\n")
    print(result["status"], result["contract"]["criterionOutcomes"])


if __name__ == "__main__":
    main()
