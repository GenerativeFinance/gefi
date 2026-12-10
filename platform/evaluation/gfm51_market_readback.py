"""GF-M51 (#163): per-market readback of #958's retained provenance retrieval, development rows only.

Reads `results/gfm51-trend-following/provenance-retrieval.json` (byte-pinned) and the two retained attempts (via the
same pins #958 checks). It regenerates nothing and scores nothing. For a request naming a stage and market ids:

* every id is resolved within that stage's declared partitions; an id that is not declared there comes back as
  `{"status": "unavailable", "reason": "market_not_declared"}`, never as an empty or zero row;
* a development held-out market (holdout or nullHoldout) returns its retained row and its input manifest entry;
* a training market returns its manifest entry; its row is unavailable (`training_rows_not_retained`);
* every final-stage market returns its manifest entry only; its row stays unavailable with the sealed-holdout reason;
* a caller that supplies an expected bars digest for an id must match the retained manifest, or the whole request is
  refused (`market_provenance_mismatch:<stage>:<id>`) and nothing is returned;
* duplicate ids, an unknown stage and a changed retained file are refused.

Usage (from platform/): PYTHONPATH=evaluation python3 evaluation/gfm51_market_readback.py development HO-M000 NU-M079
"""
from __future__ import annotations

import json
import sys
from pathlib import Path

import gfm51_provenance_retrieval as retrieval

RETRIEVAL_SHA256 = "2233272cd8d03c344ffee2ca2d2542d52d641ae1dccaca2f2a2bbc6ba3cfd9e5"
HELD_OUT = ("holdout", "nullHoldout")
STAGES = ("development", "final")


class ReadbackError(ValueError):
    pass


def require(ok, code):
    if not ok:
        raise ReadbackError(code)


def unavailable(reason):
    return {"status": "unavailable", "reason": reason}


def load(path: Path = retrieval.OUTPUT, root=retrieval.ROOT):
    require(path.exists(), "artifact_missing:provenance-retrieval.json")
    raw = path.read_bytes()
    require(retrieval.sha(raw) == RETRIEVAL_SHA256, "artifact_digest_mismatch:provenance-retrieval.json")
    pins = retrieval.check_pins(root)
    record = json.loads(raw)
    require(record["pinnedFiles"] == pins["files"], "attempt_pins_changed")
    require(record["newHoldoutScores"] == 0, "holdout_rescored")
    return record


def read(record, stage, ids, expected=None):
    """Read retained per-market provenance (and development held-out rows) for `ids` in `stage`."""
    require(stage in STAGES, f"unknown_stage:{stage}")
    require(len(ids) == len(set(ids)), "duplicate_market_ids")
    expected = expected or {}
    require(set(expected) <= set(ids), "expected_digest_for_unrequested_market")
    partitions = record["provenance"][stage]["partitions"]
    index = {m["id"]: (name, m) for name, part in partitions.items() for m in part["manifest"]}
    rows = record["perMarketRows"][stage]
    retained = {r["id"]: (name, r) for name in HELD_OUT for r in rows.get("rows", {}).get(name, [])}
    for market_id, digest in expected.items():
        if market_id in index:
            require(index[market_id][1]["barsSha256"] == digest, f"market_provenance_mismatch:{stage}:{market_id}")
    out = []
    for market_id in ids:
        if market_id not in index:
            out.append({"id": market_id, "stage": stage, "partition": None,
                        "provenance": unavailable("market_not_declared"), "row": unavailable("market_not_declared")})
            continue
        partition, manifest = index[market_id]
        if stage == "final":
            row = unavailable("sealed_final_rows_not_retained")
        elif partition in HELD_OUT:
            name, row = retained[market_id]
            require(name == partition, f"partition_mismatch:{market_id}")
        else:
            row = unavailable("training_rows_not_retained")
        out.append({"id": market_id, "stage": stage, "partition": partition,
                    "world": partitions[partition]["world"], "seed": record["provenance"][stage]["seed"],
                    "partitionDatasetSha256": partitions[partition]["datasetSha256"],
                    "provenance": manifest, "row": row})
    return out


def main(argv=None):
    argv = sys.argv[1:] if argv is None else argv
    require(len(argv) >= 2, "usage: gfm51_market_readback.py <stage> <market-id>...")
    print(json.dumps(read(load(), argv[0], argv[1:]), indent=1, sort_keys=True))
    return 0


if __name__ == "__main__":
    sys.exit(main())
