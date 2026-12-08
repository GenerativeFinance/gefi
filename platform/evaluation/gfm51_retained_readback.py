"""Read #803's frozen GF-M51 evidence. Never import a generator, producer or scorer.

This is retrospective artifact validation, not another evaluation attempt or admission.
Declared membership/window reconstruction is explicitly weaker than observed row receipts:
the original archive contains aggregate metrics and dataset digests, not per-market rows.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import math
import subprocess
from datetime import date, timedelta
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
PINS = ROOT / "platform/evaluation/fixtures/gfm51-retained-artifacts-v1.json"
PROTOCOL = "platform/evaluation/protocols/gfm51-trend-following-v1.json"
RESULTS = "platform/evaluation/results/gfm51-trend-following"


def canonical(value):
    return json.dumps(value, sort_keys=True, separators=(",", ":"), allow_nan=False)


def sha(raw):
    return hashlib.sha256(raw).hexdigest()


def require(ok, code):
    if not ok:
        raise ValueError(code)


def number(value):
    return type(value) in (int, float) and math.isfinite(value)


def outcome(criterion, metric):
    """Independent application of the frozen inclusive/point rules, without scoring."""
    if metric["value"] is None or metric["unit"] != criterion["unit"]:
        return "inconclusive"
    lo, hi = metric["interval"] or [metric["value"], metric["value"]]
    t, op = criterion["threshold"], criterion["operator"]
    if op == "gte":
        return "passed" if lo >= t else "failed" if hi < t else "inconclusive"
    if op == "eq":
        return "passed" if lo == hi == t else "failed" if t < lo or t > hi else "inconclusive"
    raise ValueError("unregistered_operator")


def audit_attempt(protocol, report):
    """Semantic audit used after pinned-byte checks; also exercised with adversarial copies."""
    stage = report.get("stage")
    require(stage in ("development", "final") and report.get("attempt") == 1, "attempt_identity")
    require(report.get("experimentId") == protocol["experimentId"]
            and report.get("protocolId") == protocol["id"]
            and report.get("protocolVersion") == protocol["version"], "protocol_identity")
    require(report.get("protocolSha256") == sha(canonical(protocol).encode()), "protocol_digest")
    require(report.get("seed") == protocol["dgp"]["seeds"][stage], "seed_identity")
    require(report.get("producerVersions") == protocol["engine"]["modules"]
            and report.get("generatorVersion") == protocol["dgp"]["version"], "version_identity")
    require(report.get("treeDirty") is False, "dirty_attempt")
    require(report.get("environment", {}).get("python") and report["environment"].get("platform"), "environment_missing")
    parts = {k: v for k, v in protocol["partitions"].items() if isinstance(v, dict)}
    require(set(report["population"]) == set(parts) == set(report["datasetSha256"]), "population_identity")
    for key, part in parts.items():
        require(report["population"][key] == {"world": part["world"], "markets": part["markets"],
                "bars": 1000, "rolls": 15}, "population_count")
        require(len(report["datasetSha256"][key]) == 64, "dataset_digest_missing")
    grid = report["selection"]["grid"]
    require([row["parameters"] for row in grid] == protocol["selection"]["candidates"], "candidate_grid")
    require(all(row["markets"] == parts["training"]["markets"] and number(row["meanSharpe"])
                and number(row["meanSharpeDifference"]) for row in grid), "training_population")
    require(report["selection"]["trainingErrors"] == {"numerical": {}, "unexpected": 0}, "training_errors")
    best = max(range(len(grid)), key=lambda i: (grid[i]["meanSharpe"], -i))
    chosen = grid[best]["parameters"]
    require(report["selection"]["chosen"] == report["holdout"]["parameters"] == chosen, "selection_identity")
    require(report["selection"]["rule"] == protocol["selection"]["rule"], "selection_rule")
    require(report["bootstrap"] == {**protocol["bootstrap"], "clusters": parts["holdout"]["markets"]}, "bootstrap_identity")
    require(report["compute"]["bounds"] == protocol["computeBounds"], "compute_bounds")
    contract = report["contract"]
    require(contract["criteria"] == protocol["criteria"], "criteria_identity")
    require(len(contract["metrics"]) == len(protocol["criteria"]), "metric_count")
    metrics = {m["id"]: m for m in contract["metrics"]}
    require(len(metrics) == len(contract["metrics"]), "duplicate_metric")
    require(set(metrics) == set(report["metrics"]) == {c["metricId"] for c in protocol["criteria"]}, "metric_missing")
    outcomes = {}
    for c in protocol["criteria"]:
        m = metrics[c["metricId"]]
        raw = report["metrics"][c["metricId"]]
        iv = raw["interval"]
        expected = {"id": c["metricId"], **raw, "interval": None if iv is None else [iv["lower"], iv["upper"]]}
        require(m == expected and m["unit"] == c["unit"], "metric_projection")
        require(number(m["value"]), "metric_unavailable")
        require(m["interval"] is None or (all(number(n) for n in m["interval"])
                and m["interval"][0] <= m["value"] <= m["interval"][1]), "interval_invalid")
        outcomes[c["id"]] = outcome(c, m)
    n = parts["holdout"]["markets"] + parts["nullHoldout"]["markets"]
    expected_n = {"sharpe-difference": 80, "replay-mismatch-count": 4*n,
                  "lookahead-violation-count": 2*n, "planted-refusal-failure-count": 80,
                  "failed-run-count": n, "unexpected-exception-count": None,
                  "isolation-failure-count": 1, "partition-overlap-count": None}
    require({k: m["denominator"] for k, m in metrics.items()} == expected_n, "metric_denominator")
    primary = metrics["sharpe-difference"]
    require(primary["value"] == report["holdout"]["trend"]["meanSharpeDifference"], "primary_projection")
    require(report["holdout"]["trend"]["markets"] == 80
            and report["holdout"]["null"]["markets"] == 80, "holdout_population")
    status = "failed" if "failed" in outcomes.values() else "inconclusive" if "inconclusive" in outcomes.values() else "passed"
    require(contract["criterionOutcomes"] == outcomes, "criterion_decision")
    require(contract["states"] == {"computation": status, "proof": "not_run", "privacy": "not_run", "review": "unreviewed"}, "retained_decision")
    # Both frozen records are inconclusive; this does not replace their decision with an audit pass.
    require(status == "inconclusive", "frozen_outcome_changed")
    days, day = [], date(2016, 1, 4)
    while len(days) < 1000:
        if day.weekday() < 5:
            days.append(day.isoformat())
        day += timedelta(days=1)
    # Momentum/breakout first define signal at slow; MA at slow-1. Exposure labels an interval's start bar.
    first = chosen["slowBars"] - (chosen["rule"] == "moving_average_crossover")
    start = first + protocol["strategy"]["executionLagBars"] - 1
    membership = {key: {"world": part["world"], "ids": [f'{part["prefix"]}-M{i:03d}' for i in range(part["markets"])],
                        "reportedDatasetSha256": report["datasetSha256"][key]} for key, part in parts.items()}
    return {"stage": stage, "attempt": 1, "retainedStatus": status, "criterionOutcomes": outcomes,
            "chosen": chosen, "primary": primary, "baseline": protocol["engine"]["baseline"],
            "costs": {**protocol["strategy"], "ratePerUnitTurnover": "1/2000",
                      "formula": "net[t] = exposure[t] * rollAwareReturn[t+1] - abs(exposure[t]-previousExposure) / 2000",
                      "baselineEntry": "same window; entry cost subtracted on first scored interval",
                      "notMeasured": ["slippage", "financing", "margin", "capacity", "execution fills"]},
            "declaredMembership": membership,
            "declaredWindow": {"firstDefinedSignalIndex": first, "firstExposureIndex": start,
                               "firstInterval": [days[start], days[start+1]],
                               "lastInterval": [days[-2], days[-1]], "scoredIntervalsPerMarket": 999-start,
                               "exposureConvention": "signal at close labels exposure over next interval; fixed lag=1"},
            "membershipEvidence": "declared reconstruction only; no archived per-market rows, interval receipts or observed membership manifest",
            "intervalEvidence": "retained aggregate interval; individual market differences/bootstrap draws are not archived; interval not recomputed",
            "sourceRevision": report["sourceRevision"], "environment": report["environment"],
            "startedAt": None, "completedAt": None, "admission": "not_admitted"}


def readback(root=ROOT, verify_git=False):
    pins = json.loads(PINS.read_bytes())
    require(sorted(p.name for p in (root / RESULTS).glob("*-attempt-*.json"))
            == ["development-attempt-1.json", "final-attempt-1.json"], "retained_attempt_set")
    raw = {}
    for path, digest in pins["files"].items():
        try:
            raw[path] = (root / path).read_bytes()
        except FileNotFoundError as e:
            raise ValueError(f"artifact_missing:{path}") from e
        require(sha(raw[path]) == digest, f"artifact_digest_mismatch:{path}")
        if verify_git:
            old = subprocess.check_output(["git", "show", f'{pins["sourceHead"]}:{path}'], cwd=root)
            require(sha(old) == digest, f"original_source_mismatch:{path}")
    protocol = json.loads(raw[PROTOCOL])
    attempts = []
    for stage in ("development", "final"):
        report = json.loads(raw[f"{RESULTS}/{stage}-attempt-1.json"])
        require(report["stage"] == stage, "attempt_path_identity")
        require(report["protocolCommit"] == pins["registrationCommit"], "registration_identity")
        producer = "platform/services/quant-engine/gefi_quant/trend_following.py"
        require(report["producerSha256"] == {"gefi_quant.trend_following": sha(raw[producer])}, "producer_digest")
        if verify_git:
            # Same working directory/path and stripped Git output as the original runner; read-only source audit.
            source = report["sourceRevision"]
            subprocess.run(["git", "merge-base", "--is-ancestor", pins["registrationCommit"], source], cwd=root, check=True)
            require(subprocess.check_output(["git", "show", f'{source}:{PROTOCOL}'], cwd=root) == raw[PROTOCOL], "registered_protocol_changed")
            listing = subprocess.check_output(["git", "ls-tree", "-r", source, "--", ".", "../services/quant-engine/gefi_quant"],
                                             cwd=root / "platform/evaluation").decode().strip()
            require(sha(listing.encode()) == report["sourceTreeSha256"], "source_tree_digest")
        attempts.append(audit_attempt(protocol, report))
    return {"scope": pins["scope"], "artifactValidation": "passed", "sourcePR": 803,
            "sourceHistory": "verified" if verify_git else "not_checked_requires_full_git_history",
            "sourceHead": pins["sourceHead"], "registrationCommit": pins["registrationCommit"],
            "artifactDigests": pins["files"], "attempts": attempts,
            "finalDecision": attempts[-1]["retainedStatus"], "newHoldoutScores": 0,
            "gates": ["Observed per-market/window receipts and bootstrap inputs were not retained; do not fabricate them",
                      "Original execution timestamps were not recorded; do not backdate admission",
                      "S01/S02 must bind authorized population snapshot, current rights, actual attempt/holdout ancestry and durable artifacts",
                      "No product activation or permitted historical market evidence is established"]}


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--verify-git", action="store_true", help="also verify original Git blobs, registration ancestry and recorded source trees; requires full history")
    args = parser.parse_args()
    print(json.dumps(readback(verify_git=args.verify_git), indent=2, sort_keys=True, allow_nan=False))
