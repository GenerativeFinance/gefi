"""ENG-28 (#87) post-hoc analysis 1: entity-clustered re-analysis of the secondary comparison.

Not part of the registered protocol. The registered primary (scaled CRPS, entity-cluster
bootstrap) and every registered criterion are unchanged; this file re-reads only the retained
rows of `results/eng28/final-attempt-1.json`. No generator is run, no unit is re-scored and no
holdout data are read beyond those stored rows.

Why: the stored secondary comparison (#86 `compare_forecasts`, medians, absolute loss) used a
moving-block bootstrap and Diebold-Mariano on rows ordered by origin. With 153 entities scored at
up to 7 origins, blocks span different entities at one date, which #86 showed can make the
interval far too narrow (null decisive rate 48.75% at 30 clusters). #422 added an optional
`cluster` row field; this analysis supplies `cluster = entity` and reports both results.

Identity: `eng28-posthoc-1`, bound to the source result file by SHA-256 and to the analysis code
by the git blob of this file and of `backtest.py`.

Usage (from platform/):
  PYTHONPATH=evaluation:services/quant-engine python3 evaluation/eng28_posthoc.py
"""
from __future__ import annotations

import hashlib
import json
import math
import subprocess
from pathlib import Path

import synthetic_cashflow_dgp as dgp
from backtest import MIN_CLUSTERS, compare_forecasts

HERE = Path(__file__).resolve().parent
SOURCE = HERE / "results" / "eng28" / "final-attempt-1.json"
PROTOCOL = HERE / "protocols" / "eng28-cashflow-generator-v1.json"
OUTPUT = HERE / "results" / "eng28" / "posthoc" / "eng28-posthoc-1-clustered-secondary.json"
POSTHOC_ID = "eng28-posthoc-1"
BASELINE = "seasonal_naive_bootstrap"
KEYS = ("bootstrap", "dieboldMariano", "pooled", "status", "statusReason")
# libm can differ in the last digits of an extreme tail probability across platforms.
TAIL_PROBABILITY_REL_TOL = 1e-12


def _iso_month(label):
    return f"{label}-01T00:00:00Z"


def _protocol_digest(protocol):
    # Same rule as cashflow_generator_experiment.protocol_digest, kept local so this file imports no runner.
    return hashlib.sha256(json.dumps(protocol, sort_keys=True, separators=(",", ":"), allow_nan=False).encode()).hexdigest()


def secondary_rows(result, protocol, *, cluster):
    """The stored secondary rows, rebuilt from retained unit fields exactly as the runner built them."""
    fold_of = {dgp.month_index(m): k for k, m in enumerate(protocol["partitions"]["final"]["origins"])}
    rows = []
    for u in result["units"]:
        if "crpsDifference" not in u:
            continue
        s = u["scaleMinor"]
        row = {"id": u["id"], "at": _iso_month(u["origin"]), "fold": fold_of[dgp.month_index(u["origin"])],
               "regime": u["regime"], "actual": u["actualMinor"] / s, "forecast": u["model"]["q50"] / s,
               "baseline": u["baseline"]["q50"] / s, "interval": [u["model"]["q05"] / s, u["model"]["q95"] / s],
               "quantiles": {"0.05": u["model"]["q05"] / s, "0.5": u["model"]["q50"] / s, "0.95": u["model"]["q95"] / s}}
        if cluster:
            row["cluster"] = u["entity"]
        rows.append(row)
    return rows


def secondary_spec(protocol):
    return {"protocolDigest": _protocol_digest(protocol), "loss": "absolute", "unit": "months of receipts",
            "horizon": f"{protocol['horizonMonths']} months cumulative net operating cash flow", "baselineId": BASELINE,
            "intervalLevel": 0.9, "blockLength": protocol["secondary"]["blockLength"],
            "bootstrapReps": protocol["bootstrap"]["replications"], "seed": protocol["secondary"]["seed"],
            "dmLags": protocol["secondary"]["dmLags"], "tailLevel": 0.95, "worstK": 5, "proofStatus": "unsupported"}


def _blob(path):
    done = subprocess.run(["git", "hash-object", str(path)], capture_output=True, text=True, cwd=HERE)
    return done.stdout.strip() if done.returncode == 0 else None


def same_tail_probability(actual, archived):
    if actual == archived:
        return True
    return (type(actual) is float and type(archived) is float
            and math.isclose(actual, archived, rel_tol=TAIL_PROBABILITY_REL_TOL, abs_tol=0.0))


def _same_diebold_mariano(actual, archived):
    actual, archived = dict(actual), dict(archived)
    return (same_tail_probability(actual.pop("pValue"), archived.pop("pValue"))
            and actual == archived)


def analyse(result, protocol, source_sha256):
    spec = secondary_spec(protocol)
    stored = result["secondaryComparison"]
    reproduced = compare_forecasts(secondary_rows(result, protocol, cluster=False), spec)
    mismatches = sorted(k for k in KEYS if k != "dieboldMariano" and reproduced[k] != stored[k])
    if not _same_diebold_mariano(reproduced["dieboldMariano"], stored["dieboldMariano"]):
        mismatches.append("dieboldMariano")
    if mismatches:
        raise ValueError(f"stored secondary comparison does not reproduce: {mismatches}")
    clustered = compare_forecasts(secondary_rows(result, protocol, cluster=True), spec)
    units = [u for u in result["units"] if "crpsDifference" in u]
    return {
        "posthocId": POSTHOC_ID,
        "kind": "post_hoc_reanalysis",
        "registered": False,
        "experimentId": result["experimentId"], "issue": result["issue"],
        "source": {"result": "results/eng28/final-attempt-1.json", "sha256": source_sha256,
                   "attempt": result["attempt"], "stage": result["stage"], "protocolId": result["protocolId"],
                   "protocolVersion": result["protocolVersion"], "protocolDigest": result["protocolDigest"],
                   "generatorVersion": result["generatorVersion"], "sourceRevision": result["sourceRevision"]},
        "code": {"eng28_posthoc.py": _blob(Path(__file__)), "backtest.py": _blob(HERE / "backtest.py"),
                 "minClusters": MIN_CLUSTERS},
        "estimand": ("Pooled mean over scored units of |actual - model median| - |actual - baseline median|, "
                     "6-month cumulative net operating cash flow scaled by the unit's mean of its last 12 reported "
                     "monthly receipts (months of receipts); negative favours the generator."),
        "population": {"units": len(units), "entities": len({u["entity"] for u in units}),
                       "origins": sorted({u["origin"] for u in units}), "seeds": {"bootstrap": spec["seed"]}},
        "storedReproduced": {"keys": list(KEYS), "mismatches": mismatches},
        "comparison": {
            "stored_moving_block": {"uncertaintyMethod": f"circular moving-block bootstrap, block {spec['blockLength']}, "
                                                         f"rows ordered by origin; Diebold-Mariano, Bartlett lags {spec['dmLags']}",
                                    **{k: stored[k] for k in KEYS}},
            "posthoc_entity_cluster": {"uncertaintyMethod": "whole-entity cluster bootstrap (ratio mean, percentile); "
                                                            "cluster-robust t, CR0 with G/(G-1), Student t with G-1 df",
                                       "resampling": clustered["resampling"], "clusterRobustT": clustered["clusterRobustT"],
                                       **{k: clustered[k] for k in KEYS}},
        },
        "conclusionChanged": clustered["status"] != stored["status"],
        "limitations": [
            "Post-hoc: chosen after the registered result was known; it is reported beside, never instead of, the stored "
            "secondary comparison and does not change any registered criterion or the attempt status.",
            "The registered primary already resampled whole entities; only the descriptive secondary comparison is affected.",
            "The cluster bootstrap and robust t assume independent entities, which holds by construction in this synthetic "
            "process; they remain somewhat liberal near the 20-cluster minimum (153 clusters here).",
            "Synthetic population only (synthetic-cashflow-dgp-1.0.0, seed 87); no real-world forecasting claim.",
        ],
    }


def main():
    raw = SOURCE.read_bytes()
    out = analyse(json.loads(raw), json.loads(PROTOCOL.read_text()), hashlib.sha256(raw).hexdigest())
    OUTPUT.parent.mkdir(parents=True, exist_ok=True)
    OUTPUT.write_text(json.dumps(out, indent=1, sort_keys=True, allow_nan=False) + "\n")
    print(json.dumps({"path": str(OUTPUT.relative_to(HERE.parent)), **{k: out["comparison"][k]["bootstrap"]
                      for k in out["comparison"]}, "conclusionChanged": out["conclusionChanged"]}, indent=1))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
