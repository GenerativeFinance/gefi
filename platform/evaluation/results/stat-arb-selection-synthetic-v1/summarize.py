"""Read retained observations only; no strategy selection, fitting or rescoring."""
import json
from pathlib import Path
import statistics

ROOT = Path(__file__).resolve().parent


def mean(values):
    return statistics.mean(values) if values else None


def summarize(report):
    methods = list(report["folds"][0]["arms"])
    out = {}
    for method in methods:
        if method == "no_position":
            out[method] = {"meanNetPnlBpsPerPanel": 0, "costBpsPerPanel": 0}
            continue
        arms = [f["arms"][method] for f in report["folds"]]
        seeds = sorted({f["seed"] for f in report["folds"]})
        per_seed = []
        for seed in seeds:
            same = [f["arms"][method] for f in report["folds"] if f["seed"] == seed]
            per_seed.append({"seed": seed,
                             "netPnlBps": 10000 * sum(a["summary"]["netPnlFractionOfInitialCapital"] for a in same),
                             "grossPnlBps": 10000 * sum(a["summary"]["grossPnl"] for a in same),
                             "meanFamilyFDP": mean([a["falseDiscoveryProportion"] for a in same])})
        spreads = [r for a in arms for r in a["spreadStability"]]
        false = sum(len(a["selectedUnrelated"]) for a in arms)
        selected = sum(a["selectedPairCount"] for a in arms)
        out[method] = {
            "selectedPairFoldObservations": selected, "unrelatedFalseSelections": false,
            "pooledFalseSelectionFraction": false / max(1, selected),
            "meanFamilyFDP": mean([a["falseDiscoveryProportion"] for a in arms]),
            "familiesWithFalseSelections": sum(a["anyFalseSelection"] for a in arms),
            "meanGrossPnlBpsPerPanel": mean([s["grossPnlBps"] for s in per_seed]),
            "meanNetPnlBpsPerPanel": mean([s["netPnlBps"] for s in per_seed]),
            "panelNetPnlRangeBps": [min(s["netPnlBps"] for s in per_seed), max(s["netPnlBps"] for s in per_seed)],
            "transactionCostBpsPerPanel": 10000 / len(seeds) * sum(a["summary"]["transactionCost"] for a in arms),
            "borrowCostBpsPerPanel": 10000 / len(seeds) * sum(a["summary"]["borrowCost"] for a in arms),
            "fundingCostBpsPerPanel": 10000 / len(seeds) * sum(a["summary"]["fundingCost"] for a in arms),
            "turnoverPerPanel": sum(a["summary"]["turnover"] for a in arms) / len(seeds),
            "meanSelectedSpreadAR1": mean([s["ar1"] for s in spreads if s["ar1"] is not None]),
            "meanSelectedSpreadStdRatio": mean([s["stdRatio"] for s in spreads if s["stdRatio"] is not None]),
            "training3SigmaExceedanceFraction": sum(s["training3SigmaExceedanceFraction"] * s["observedBars"] for s in spreads) /
                max(1, sum(s["observedBars"] for s in spreads)),
            "truncatedSelectedSpreadWindows": sum(s["coverage"] != "complete" for s in spreads),
            "delistingSettlements": sum(a["summary"]["delistingSettlements"] for a in arms),
            "borrowRefusals": sum(a["summary"]["borrowRefusals"] for a in arms),
            "costSensitivityMeanNetBpsPerPanel": {
                str(cost): 10000 / len(seeds) * sum(s["summary"]["netPnlFractionOfInitialCapital"] for a in arms
                    for s in a["costSensitivity"] if s["costPerTurnover"] == cost) for cost in (0.0, .001)},
            "perSeed": per_seed,
        }
    groups = {}
    for fold in report["folds"]:
        for row in fold["allCandidateHeldoutStability"]:
            kind = row["id"].rsplit("-", 1)[0]
            if kind == "break":
                kind = "break_exposed" if fold["split"]["test"][1] > 160 else "break_before_event"
            groups.setdefault(kind, []).append(row)
    stability = {kind: {"pairFoldObservations": len(rows), "meanAR1": mean([r["ar1"] for r in rows]),
                       "meanStdRatio": mean([r["stdRatio"] for r in rows]),
                       "mean3SigmaExceedance": mean([r["training3SigmaExceedanceFraction"] for r in rows]),
                       "truncatedWindows": sum(r["coverage"] != "complete" for r in rows)} for kind, rows in groups.items()}
    return {"scope": "synthetic_descriptive_no_performance_gate", "counts": report["counts"], "methods": out,
            "allCandidateHeldoutStabilityByGeneratorClass": stability,
            "units": "bps of fixed initial gross capital, sum of three flat-ended outer folds per panel, mean of five panels",
            "uncertainty": "Per-seed values/ranges retained; no iid-fold, iid-bar or market significance inference."}


if __name__ == "__main__":
    value = summarize(json.loads((ROOT / "attempt-002/report.json").read_text()))
    print(json.dumps(value, indent=2, allow_nan=False))
