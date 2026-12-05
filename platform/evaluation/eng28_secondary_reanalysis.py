"""Post-hoc reanalysis of the ENG-28 (#87) secondary comparison with entity clusters (#86).

The retained final attempt 1 ran `compare_forecasts` on 976 rows treated as one series ordered by
origin (moving-block bootstrap, Diebold-Mariano). Entities are scored at several origins, so the
#86 follow-up added cluster resampling. This script rebuilds the exact secondary rows from the
retained result, first reproduces the stored moving-block output, then reruns the comparison with
`cluster` = entity under the same specification.

It reads only the retained result file: it is not a new holdout read, it is not a registered
criterion, and it changes no registered outcome. The retained result is never modified.
"""
from __future__ import annotations

import argparse
import hashlib
import json
from pathlib import Path

import cashflow_generator_experiment as x
import synthetic_cashflow_dgp as dgp
from backtest import compare_forecasts

SOURCE = x.RESULTS / "final-attempt-1.json"
OUTPUT = x.RESULTS / "final-attempt-1.secondary-cluster-reanalysis.json"


def rows_and_spec(protocol, result):
    """The secondary rows and specification exactly as `cashflow_generator_experiment.run` built them."""
    scored = [r for r in result["units"] if "crpsDifference" in r]
    fold_of = {dgp.month_index(m): k for k, m in enumerate(protocol["partitions"][result["stage"]]["origins"])}
    rows = []
    for r in scored:
        s = r["scaleMinor"]
        rows.append({"id": r["id"], "at": x.iso(x.first_day(dgp.month_index(r["origin"]))),
                     "fold": fold_of[dgp.month_index(r["origin"])], "regime": r["regime"], "actual": r["actualMinor"] / s,
                     "forecast": r["model"]["q50"] / s, "baseline": r["baseline"]["q50"] / s,
                     "interval": [r["model"]["q05"] / s, r["model"]["q95"] / s],
                     "quantiles": {"0.05": r["model"]["q05"] / s, "0.5": r["model"]["q50"] / s, "0.95": r["model"]["q95"] / s}})
    spec = {"protocolDigest": x.protocol_digest(protocol), "loss": "absolute", "unit": "months of receipts",
            "horizon": f"{protocol['horizonMonths']} months cumulative net operating cash flow", "baselineId": x.BASELINE,
            "intervalLevel": 0.9, "blockLength": protocol["secondary"]["blockLength"],
            "bootstrapReps": protocol["bootstrap"]["replications"], "seed": protocol["secondary"]["seed"],
            "dmLags": protocol["secondary"]["dmLags"], "tailLevel": 0.95, "worstK": 5, "proofStatus": "unsupported"}
    return scored, rows, spec


def reanalyse(protocol, result):
    scored, rows, spec = rows_and_spec(protocol, result)
    block = compare_forecasts(rows, spec)
    stored = result["secondaryComparison"]
    for key in ("status", "bootstrap", "dieboldMariano", "pooled"):
        if block[key] != stored[key]:
            raise ValueError(f"stored secondary comparison not reproduced: {key}")
    clustered = compare_forecasts([dict(row, cluster=u["entity"]) for row, u in zip(rows, scored)], spec)
    return {
        "analysis": "post-hoc reanalysis of a retained attempt; not a registered criterion, not a new holdout read",
        "issue": [86, 87], "source": SOURCE.name, "protocolDigest": spec["protocolDigest"],
        "rows": len(rows), "entities": len({u["entity"] for u in scored}),
        "unit": clustered["unit"], "meanDifference": clustered["clusterRobustT"]["meanDifference"],
        "movingBlock": {"status": block["status"], "interval": [block["bootstrap"]["lower"], block["bootstrap"]["upper"]],
                        "blockLength": block["bootstrap"]["blockLength"], "dieboldMariano": block["dieboldMariano"]},
        "entityCluster": {"status": clustered["status"], "statusReason": clustered["statusReason"],
                          "interval": [clustered["bootstrap"]["lower"], clustered["bootstrap"]["upper"]],
                          "clusters": clustered["bootstrap"]["clusters"], "clusterRobustT": clustered["clusterRobustT"],
                          "limitations": clustered["limitations"]},
        "replications": spec["bootstrapReps"], "seed": spec["seed"],
    }


def main(argv=None):
    parser = argparse.ArgumentParser()
    parser.add_argument("--check", action="store_true", help="recompute and compare with the stored reanalysis")
    args = parser.parse_args(argv)
    protocol, data = json.loads(x.PROTOCOL.read_text()), SOURCE.read_bytes()
    out = dict(reanalyse(protocol, json.loads(data)), sourceSha256=hashlib.sha256(data).hexdigest())
    text = json.dumps(out, indent=1, sort_keys=True, allow_nan=False) + "\n"
    if args.check:
        if OUTPUT.read_text() != text:
            raise SystemExit("stored reanalysis differs from a fresh computation")
        print("reanalysis reproduced")
        return 0
    with OUTPUT.open("x") as handle:
        handle.write(text)
    print(text)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
