"""GF-M51 (#163): point-in-time dataset provenance and per-market retrieval for the retained attempts.

The original attempts (#803) retain aggregate metrics and one canonical dataset digest per partition, but no
per-market rows. This module adds what can be established without scoring the sealed final holdout again:

* **Dataset provenance, both stages.** It regenerates every declared market from the registered generator
  version and seed (data only: no producer call, no metric) and requires the canonical digest of each
  partition to equal the retained `datasetSha256`. It then records a per-market input manifest (id, world,
  bar count, first/last date, roll count, sha256 of the bars), so each held-out market's exact input is
  retrievable and bound to the retained digest.
* **Per-market scored rows, development only.** The development seed is not sealed. The module rescores its
  held-out markets with the registered runner's own `score_market` and the parameters the retained development
  attempt chose, and requires the rows to reproduce the retained development aggregates and bootstrap
  intervals exactly.
* **Per-market scored rows, final: unavailable.** They were not retained. Recomputing them would score the
  sealed final holdout again, which the protocol forbids; `development_rows` refuses the final seed.

Every pinned source and result byte is checked first (the #803 pin set in
`fixtures/gfm51-retained-artifacts-v1.json`), so the retrieval binds to exactly the code and data that
produced the retained attempts.

Usage (from platform/):
  PYTHONPATH=evaluation:services/quant-engine python3 evaluation/gfm51_provenance_retrieval.py --write
  PYTHONPATH=evaluation:services/quant-engine python3 evaluation/gfm51_provenance_retrieval.py --verify
"""
from __future__ import annotations

import argparse
import hashlib
import json
import statistics
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
PINS = HERE / "fixtures" / "gfm51-retained-artifacts-v1.json"
PROTOCOL = HERE / "protocols" / "gfm51-trend-following-v1.json"
RESULTS = HERE / "results" / "gfm51-trend-following"
OUTPUT = RESULTS / "provenance-retrieval.json"
FINAL_ROWS_UNAVAILABLE = ("not retained by final attempt 1; recomputing them would score the sealed final "
                          "holdout again (protocol stages.final), so they stay unavailable")


class RetrievalError(ValueError):
    pass


def require(ok, code):
    if not ok:
        raise RetrievalError(code)


def canonical(value):
    return json.dumps(value, sort_keys=True, separators=(",", ":"), allow_nan=False)


def sha(raw: bytes) -> str:
    return hashlib.sha256(raw).hexdigest()


def check_pins(root=ROOT):
    """Every pinned file must exist with its pinned bytes; returns the pin record."""
    pins = json.loads(PINS.read_text())
    for path, digest in pins["files"].items():
        file = root / path
        require(file.exists(), f"artifact_missing:{path}")
        require(sha(file.read_bytes()) == digest, f"artifact_digest_mismatch:{path}")
    return pins


def load(stage, root=ROOT):
    return json.loads((root / "platform/evaluation/results/gfm51-trend-following" / f"{stage}-attempt-1.json").read_text())


def partitions(protocol):
    return {k: v for k, v in protocol["partitions"].items() if isinstance(v, dict)}


def dataset_provenance(protocol, report, dgp):
    """Regenerate the declared markets (no scoring) and bind them to the retained digests."""
    require(dgp.VERSION == protocol["dgp"]["version"] == report["generatorVersion"], "generator_version_mismatch")
    require(sha(canonical(dgp.PARAMS).encode()) == report["generatorParamsSha256"], "generator_params_mismatch")
    seed = protocol["dgp"]["seeds"][report["stage"]]
    require(report["seed"] == seed, "seed_mismatch")
    out = {}
    for name, part in partitions(protocol).items():
        pop = dgp.population(part["world"], part["prefix"], seed, part["markets"])
        digest = sha(canonical([m["bars"] for m in pop]).encode())
        require(digest == report["datasetSha256"][name], f"dataset_digest_mismatch:{report['stage']}:{name}")
        out[name] = {"world": part["world"], "markets": len(pop), "datasetSha256": digest, "matchesRetained": True,
                     "manifest": [{"id": m["id"], "bars": len(m["bars"]), "first": m["bars"][0]["date"],
                                   "last": m["bars"][-1]["date"],
                                   "rolls": sum(b["rollFromClose"] is not None for b in m["bars"]),
                                   "barsSha256": sha(canonical(m["bars"]).encode())} for m in pop]}
    return out


def development_rows(protocol, report, dgp, runner, ids=None):
    """Rescore development held-out markets with the retained development choice. Refuses the final seed."""
    require(report["stage"] == "development" and report["seed"] == protocol["dgp"]["seeds"]["development"],
            "sealed_final_holdout_not_rescored")
    params = report["selection"]["chosen"]
    errors = {"numerical": runner.Counter(), "unexpected": []}
    rows = {}
    for name in ("holdout", "nullHoldout"):
        part = protocol["partitions"][name]
        pop = dgp.population(part["world"], part["prefix"], report["seed"], part["markets"])
        rows[name] = []
        for m in pop:
            if ids is not None and m["id"] not in ids:
                continue
            row = runner.score_market(protocol, m, params, errors, checks=False)
            require(row is not None, f"development_run_failed:{m['id']}")
            rows[name].append({k: row[k] for k in ("id", "world", "sharpe", "holdSharpe", "sharpeDifference",
                                                    "netReturn", "holdNetReturn", "turnover", "maxDrawdown",
                                                    "scoredIntervals", "replayMismatches")})
    require(not errors["unexpected"], "unexpected_exception")
    return {"parameters": params, "rows": rows}


def reconcile(protocol, report, rows, bootstrap):
    """Retained development aggregates must follow exactly from the per-market rows."""
    checks = {}
    for name, key in (("holdout", "trend"), ("nullHoldout", "null")):
        values = [r["sharpeDifference"] for r in rows[name]]
        held = report["holdout"][key]
        require(len(values) == held["markets"], f"row_count_mismatch:{name}")
        require(statistics.mean(values) == held["meanSharpeDifference"], f"mean_mismatch:{name}")
        require(sum(v > 0 for v in values) == held["marketsStrategyBetter"], f"better_count_mismatch:{name}")
        require(statistics.median(r["netReturn"] for r in rows[name]) == held["medianNetReturn"], f"median_mismatch:{name}")
        interval, clusters = bootstrap(values, protocol["bootstrap"])
        retained = report["metrics"]["sharpe-difference"]["interval"] if name == "holdout" else held["interval"]
        require({"lower": interval["lower"], "upper": interval["upper"]} == retained, f"interval_mismatch:{name}")
        require(all(r["replayMismatches"] == 0 for r in rows[name]), f"replay_mismatch:{name}")
        checks[name] = {"markets": len(values), "mean": held["meanSharpeDifference"], "interval": retained,
                        "reproduced": True}
    return checks


def retrieve(root=ROOT):
    import gfm51_trend_experiment as runner
    import synthetic_futures_trend_dgp as dgp

    pins = check_pins(root)
    protocol = json.loads(PROTOCOL.read_text())
    reports = {s: load(s, root) for s in ("development", "final")}
    for r in reports.values():
        require(r["protocolSha256"] == sha(canonical(protocol).encode()), "protocol_digest_mismatch")
        require(r["protocolCommit"] == pins["registrationCommit"], "registration_identity")
    dev = development_rows(protocol, reports["development"], dgp, runner)
    return {
        "scope": "retrieval_of_retained_attempts_not_a_new_experiment",
        "issue": 163, "sourcePR": pins["sourcePR"], "registrationCommit": pins["registrationCommit"],
        "pinnedFiles": pins["files"],
        "provenance": {s: {"seed": r["seed"], "generatorVersion": r["generatorVersion"],
                           "generatorParamsSha256": r["generatorParamsSha256"],
                           "sourceRevision": r["sourceRevision"], "treeDirty": r["treeDirty"],
                           "partitions": dataset_provenance(protocol, r, dgp)} for s, r in reports.items()},
        "perMarketRows": {
            "development": {"status": "retrieved", "parameters": dev["parameters"], "rows": dev["rows"],
                            "reconciliation": reconcile(protocol, reports["development"], dev["rows"], runner.bootstrap)},
            "final": {"status": "unavailable", "reason": FINAL_ROWS_UNAVAILABLE,
                      "retainedDecision": reports["final"]["contract"]["states"]["computation"]},
        },
        "newHoldoutScores": 0,
        "limitations": [
            "Synthetic markets; provenance means the retained digests are reproduced from the registered generator, "
            "version and seed, not that any market data was admitted or licensed.",
            "Development rows are recomputed now from pinned code; they reproduce the retained development aggregates "
            "exactly but are not receipts written at the original execution time.",
            "Final per-market scored rows, window receipts and bootstrap draws remain unavailable.",
        ],
    }


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    group = parser.add_mutually_exclusive_group(required=True)
    group.add_argument("--write", action="store_true", help="write results/gfm51-trend-following/provenance-retrieval.json")
    group.add_argument("--verify", action="store_true", help="recompute and require byte equality with the stored file")
    args = parser.parse_args(argv)
    text = json.dumps(retrieve(), indent=1, sort_keys=True, allow_nan=False) + "\n"
    if args.write:
        OUTPUT.write_text(text)
        print(f"wrote {OUTPUT.relative_to(ROOT)} sha256={sha(text.encode())}")
        return 0
    require(OUTPUT.exists(), "artifact_missing:provenance-retrieval.json")
    same = OUTPUT.read_text() == text
    print(json.dumps({"verified": same, "sha256": sha(text.encode())}))
    return 0 if same else 1


if __name__ == "__main__":
    sys.exit(main())
