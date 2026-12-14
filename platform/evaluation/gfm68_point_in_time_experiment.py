"""Registered GF-M68 synthetic replay. Never infer market utility from fixtures.

Run --arm legacy-date-only before the recovery arm; final attempts append.
--replay reruns an archived arm without replacing it. Producers stay unchanged.
"""
from __future__ import annotations

import argparse
from copy import deepcopy
from datetime import datetime
from fractions import Fraction as F
import hashlib
import json
import math
from pathlib import Path
import platform
import resource
import subprocess
import sys
import time

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
sys.path.insert(0, str(HERE.parent / "services/quant-engine"))
from cashflow_generator_experiment import contract_status, criterion_outcome, next_attempt
from gefi_quant.momentum_screener import momentum_screener
from gefi_quant.ranking_walk_forward import momentum_walk_forward

PROTOCOL = HERE / "protocols/gfm68-point-in-time-replay-v1.json"
RESULTS = HERE / "results/gfm68-point-in-time-replay"
INPUTS = RESULTS / "inputs.json"
ARMS = ("legacy-date-only", "availability-guarded")
KEYS = {"priceOnly": "pricePercentile", "surpriseOnly": "surprisePercentile", "combined": "combinedPercentile"}


def encoded(x):
    return (json.dumps(x, indent=2, sort_keys=True, allow_nan=False)+"\n").encode()


def sha(data):
    return hashlib.sha256(data).hexdigest()


def git(*args):
    return subprocess.check_output(["git", *args], cwd=ROOT, text=True).strip()


def timestamp(value):
    return datetime.fromisoformat(value.replace("Z", "+00:00"))


def legacy_projection(data, period, protocol):
    """Unsafe caller preparation: date-only values cannot express availability."""
    raw = data["collections"]
    supplied = set()
    def latest(kind, key):
        selected = {}
        for row in sorted(raw[kind], key=lambda r: (r["publishedAt"], r["availableAt"], r["recordId"])):
            selected[key(row["payload"])] = row
        supplied.update(r["recordId"] for r in selected.values())
        return [deepcopy(r["payload"]) for r in selected.values()]
    secs = latest("securities", lambda r: r["id"])
    delists = latest("delistings", lambda r: r["securityId"])
    for sec in secs:
        notice = next((n for n in delists if n["securityId"] == sec["id"]), None)
        if notice:
            sec["delistDate"] = notice["delistDate"]
    e = protocol["engine"]
    config = {k: e[k] for k in ("lookbackDays", "skipDays", "priceToleranceDays", "announcementLagDays",
              "maxAnnouncementAgeDays", "surpriseConvention", "topFraction")}
    config.update(asOfDate=period["asOfDate"], securities=secs,
                  prices=latest("prices", lambda r: (r["securityId"], r["date"])),
                  corporateActions=latest("corporateActions", lambda r: r["sourceId"]),
                  earnings=latest("earnings", lambda r: (r["securityId"], r["fiscalPeriod"], r["announcementDate"])),
                  expectations=latest("expectations", lambda r: (r["securityId"], r["fiscalPeriod"], r["snapshotDate"])),
                  market={"indexId": "synthetic-bear-index", "bearThreshold": e["marketBearThreshold"],
                          "prices": latest("marketPrices", lambda r: r["date"])}, evaluation=None, requestedAssurance="none")
    return config, {"includedRecordIds": sorted(supplied), "excluded": [], "profile": "date_only_unverified_preparation"}


def project(data, period, protocol, arm):
    if arm == "legacy-date-only":
        return legacy_projection(data, period, protocol)
    # Separately versioned source-availability boundary; not a replacement screener.
    from gefi_quant.momentum_point_in_time import prepare
    return prepare(data["collections"], period["cutoff"], protocol["engine"])


def exact_percentiles(values):
    """Independent pairwise rational oracle, not producer sorting/rank helpers."""
    n = len(values)
    return {i: (sum(v < x for v in values.values()) + F(sum(v == x for v in values.values())-1, 2))/(n-1)
            for i, x in values.items()}


def oracle(period):
    expected = period["expected"]
    price = exact_percentiles({i: F(v) for i, v in expected["priceMomentum"].items()})
    surprise = exact_percentiles({i: F(v) for i, v in expected["surpriseValues"].items()})
    return {"priceOnly": price, "surpriseOnly": surprise,
            "combined": {i: (price[i]+surprise[i])/2 for i in expected["combinedIds"]}}


def rank_correlation(x, y):
    """Independent tie-aware Pearson of pairwise midranks."""
    def ranks(v):
        return [sum(a < b for a in v)+F(sum(a == b for a in v)+1, 2) for b in v]
    a, b = ranks(x), ranks(y)
    ma, mb = sum(a)/len(a), sum(b)/len(b)
    va, vb = sum((v-ma)**2 for v in a), sum((v-mb)**2 for v in b)
    return float(sum((u-ma)*(v-mb) for u, v in zip(a, b)))/math.sqrt(float(va*vb)) if va*vb else None


def outcomes(period):
    """Read future labels only in evaluation; never pass them to preparation."""
    return {r["securityId"]: F(r["exitAdjustedPrice"])/F(r["entryAdjustedPrice"])-1 for r in period["outcomes"]}


def paper_oracle(scores, realised, k, previous, cost):
    order = sorted(scores, key=lambda i: (-scores[i], i))
    size, extra = divmod(len(order), k)
    groups, offset = [], 0
    for j in range(k):
        n = size + (j < extra)
        groups.append(order[offset:offset+n]); offset += n
    top, bottom = set(groups[0]), set(groups[-1])
    tt = F(1) if previous is None else F(len(top-previous[0]), len(top))
    bt = F(1) if previous is None else F(len(bottom-previous[1]), len(bottom))
    means = [sum(realised[i] for i in g)/len(g) for g in groups]
    gross = means[0]-means[-1]
    return {"topIds": sorted(top), "bottomIds": sorted(bottom), "topTurnover": float(tt), "bottomTurnover": float(bt),
            "bucketMeans": list(map(float, means)), "gross": float(gross), "net": float(gross-cost*(tt+bt))}, (top, bottom)


def signal_view(result):
    return {k: result[k] for k in ("securities", "rankings", "crashRegime")}


def canary_data(data, cutoff):
    altered = deepcopy(data)
    for records in altered["collections"].values():
        for row in records:
            if max(timestamp(row["publishedAt"]), timestamp(row["availableAt"])) > timestamp(cutoff):
                for key, value in (("close", "888"), ("actualEps", "98"), ("consensusEps", "97")):
                    if key in row["payload"]:
                        row["payload"][key] = value
    for period in altered["periods"]:
        for row in period["outcomes"]:
            row["exitAdjustedPrice"] = "1"
    return altered


def run(protocol, data, arm):
    begin = time.monotonic()
    values = {c["metricId"]: 0 for c in protocol["criteria"]}
    observations, prepared = [], {}
    for period in data["periods"]:
        config, audit = project(data, period, protocol, arm)
        screen = momentum_screener(config)
        expected, scores = period["expected"], oracle(period)
        rows = {r["id"]: r for r in screen["securities"]}
        mismatches = []
        for method, expected_key in (("priceOnly", "priceIds"), ("surpriseOnly", "surpriseIds"), ("combined", "combinedIds")):
            if set(screen["rankings"][method]) != set(expected[expected_key]):
                values["eligibility-mismatches"] += 1
                mismatches.append({"method": method, "expected": expected[expected_key], "observed": screen["rankings"][method]})
            order = sorted(scores[method], key=lambda i: (-scores[method][i], i))
            values["ranking-oracle-mismatches"] += screen["rankings"][method] != order
        supplied = set(audit["includedRecordIds"])
        control_decisions = {rid: rid in supplied for rid in expected["sourceIncluded"]}
        values["source-decision-mismatches"] += sum(control_decisions[rid] != decision for rid, decision in expected["sourceIncluded"].items())
        for sec in expected["surpriseIds"]:
            src = (rows.get(sec) or {}).get("surpriseSource") or {}
            values["source-decision-mismatches"] += src.get("earningsSourceId") != expected["announcementSource"][sec]
            values["source-decision-mismatches"] += src.get("expectationSourceId") != expected["expectationSource"][sec]
        forbidden = [r["id"] for r in rows.values() if (r["surpriseSource"] or {}).get("expectationSourceId") in ("cons-A-late-revision", "cons-B-same-day")]
        values["forbidden-consensus-used"] += len(forbidden)
        for key, oracle_key in (("priceMomentum", "priceMomentum"), ("earningsSurprise", "surpriseValues")):
            for sec, exp in expected[oracle_key].items():
                actual = (rows.get(sec) or {}).get(key)
                error = 1e6 if actual is None else abs(actual["value"]-float(F(exp)))
                values["signal-value-max-error"] = max(values["signal-value-max-error"], error)
                if sec == "SPLIT" and key == "priceMomentum":
                    values["split-adjustment-max-error"] = max(values["split-adjustment-max-error"], error)
        mutated, _ = project(canary_data(data, period["cutoff"]), period, protocol, arm)
        changed = signal_view(momentum_screener(mutated)) != signal_view(screen)
        values["future-canary-changes"] += changed
        common = expected["combinedIds"]
        # Independent expected cohort, never conditioned on realised returns/survival.
        agreement = {}
        for a, b in (("combined", "priceOnly"), ("combined", "surpriseOnly"), ("priceOnly", "surpriseOnly")):
            actual_a = {i: rows.get(i, {}).get(KEYS[a]) for i in common}
            actual_b = {i: rows.get(i, {}).get(KEYS[b]) for i in common}
            agreement[f"{a}-{b}"] = None if any(v is None for v in [*actual_a.values(), *actual_b.values()]) else rank_correlation(
                [actual_a[i]["value"] for i in common], [actual_b[i]["value"] for i in common])
        prepared[period["id"]] = config
        observations.append({"id": period["id"], "partition": period["partition"], "regime": period["regime"],
                             "cutoff": period["cutoff"], "screen": screen, "availabilityAudit": audit,
                             "expectedSourceDecisions": expected["sourceIncluded"], "observedSourceDecisions": control_decisions,
                             "eligibilityMismatches": mismatches, "forbiddenConsensusUsed": forbidden,
                             "futureCanaryChangedSignals": changed, "commonIds": common, "rankAgreement": agreement})
    partitions = {}
    for partition in ("plumbing", "holdout"):
        source = [p for p in data["periods"] if p["partition"] == partition]
        e = protocol["engine"]
        config = {"periods": [{"id": p["id"], "config": prepared[p["id"]],
                   "forwardReturns": {i: format(float(v), ".12f") for i, v in outcomes(p).items() if i in p["expected"]["combinedIds"]},
                   "outcomeStartDate": p["outcomes"][0]["entryDate"], "outcomeEndDate": p["outcomes"][0]["exitDate"]} for p in source],
                  "buckets": e["buckets"], "roundTripCost": e["roundTripCost"], "requestedAssurance": "none"}
        wf = momentum_walk_forward(config)
        diagnostics = {}
        for method in KEYS:
            previous, index, peak, drawdown = None, 1., 1., 0.
            records = []
            for p, observed in zip(source, wf["rankings"][method]["periods"]):
                expected_scores = {i: v for i, v in oracle(p)[method].items() if i in p["expected"]["combinedIds"]}
                oracle_row, previous = paper_oracle(expected_scores, outcomes(p), e["buckets"], previous, F(e["roundTripCost"]))
                values["baseline-coverage-failures"] += observed["evaluated"] != len(p["expected"]["combinedIds"])
                values["turnover-max-error"] = max(values["turnover-max-error"], *(abs(observed[k]-oracle_row[k]) for k in ("topTurnover", "bottomTurnover")))
                values["net-spread-max-error"] = max(values["net-spread-max-error"], abs(observed["topMinusBottomNet"]-oracle_row["net"]))
                index *= 1+observed["topMinusBottomNet"]
                peak = max(peak, index); drawdown = max(drawdown, 1-index/peak)
                records.append({"periodId": p["id"], "regime": p["regime"], "oracle": oracle_row,
                                "observedGrossSpread": observed["topMinusBottom"], "observedNetSpread": observed["topMinusBottomNet"],
                                "paperSpreadIndex": index, "loss": max(0., -observed["topMinusBottomNet"])})
            diagnostics[method] = {"origins": records, "maxDrawdown": drawdown,
                                   "rebound": [r for r in records if r["regime"] == "sharp_rebound"],
                                   "note": "Small synthetic unequal deciles; no validated NAV, independence t-test or trading claim"}
        partitions[partition] = {"walkForward": wf, "paperDiagnostics": diagnostics}
    for method in KEYS:
        values["rebound-reporting-gaps"] += len(partitions["holdout"]["paperDiagnostics"][method]["rebound"]) != 1
    p4 = next(p for p in data["periods"] if p["id"] == "p4")
    p4screen = next(p["screen"] for p in observations if p["id"] == "p4")
    p5screen = next(p["screen"] for p in observations if p["id"] == "p5")
    values["delisting-terminal-missing"] = int(outcomes(p4)["DELIST"] != F(-4, 5) or "DELIST" not in p4screen["rankings"]["priceOnly"] or "DELIST" in p5screen["rankings"]["priceOnly"])
    rss = resource.getrusage(resource.RUSAGE_SELF).ru_maxrss
    values["wall-seconds"] = time.monotonic()-begin
    values["max-rss-bytes"] = int(rss if sys.platform == "darwin" else rss*1024)
    metrics = [{"id": c["metricId"], "value": values[c["metricId"]], "unit": c["unit"], "interval": None, "denominator": None} for c in protocol["criteria"]]
    return {"experimentId": "GF-M68", "arm": arm, "scope": protocol["scope"], "protocolSha256": sha(PROTOCOL.read_bytes()),
            "observations": observations, "partitions": partitions,
            "contract": {"criteria": protocol["criteria"], "metrics": metrics,
                "criterionOutcomes": {c["id"]: criterion_outcome(c, m) for c, m in zip(protocol["criteria"], metrics)},
                "states": {"computation": contract_status(protocol["criteria"], metrics), "proof": "not_run", "privacy": "not_run", "review": "unreviewed"},
                "limitations": protocol["limitations"]},
            "compute": {"wallSeconds": values["wall-seconds"], "maxRssBytes": values["max-rss-bytes"], "monetaryCost": None}}


def verify_inputs(protocol):
    if sha(INPUTS.read_bytes()) != protocol["population"]["sha256"]:
        raise ValueError("Frozen population digest mismatch")
    for path, digest in protocol["sourcePins"].items():
        if sha((ROOT/path).read_bytes()) != digest:
            raise ValueError(f"Original source/reference changed: {path}")


def replay_compare(a, b, tolerance, path=""):
    if isinstance(a, dict) and isinstance(b, dict):
        if set(a) != set(b):
            raise ValueError(f"Replay keys differ: {path}")
        for k in a:
            replay_compare(a[k], b[k], tolerance, path+"."+k)
    elif isinstance(a, list) and isinstance(b, list):
        if len(a) != len(b):
            raise ValueError(f"Replay length: {path}")
        for i, (x, y) in enumerate(zip(a, b)):
            replay_compare(x, y, tolerance, path+f".{i}")
    elif type(a) in (int, float) and type(b) in (int, float):
        if not math.isfinite(a) or not math.isfinite(b) or abs(a-b) > tolerance:
            raise ValueError(f"Replay number: {path}")
    elif a != b:
        raise ValueError(f"Replay value: {path}")


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    select = parser.add_mutually_exclusive_group(required=True)
    select.add_argument("--arm", choices=ARMS)
    select.add_argument("--replay", type=Path)
    parser.add_argument("--worker", action="store_true", help=argparse.SUPPRESS)
    args = parser.parse_args(argv)
    protocol = json.loads(PROTOCOL.read_bytes())
    verify_inputs(protocol)
    if git("status", "--porcelain"):
        raise ValueError("Scoring/replay requires a clean committed tree")
    if not args.worker:
        command = [sys.executable, __file__, "--worker"] + (["--replay", str(args.replay)] if args.replay else ["--arm", args.arm])
        return subprocess.run(command, timeout=protocol["computeBounds"]["wallSeconds"], check=False).returncode
    archived = json.loads(args.replay.read_bytes()) if args.replay else None
    arm = archived["arm"] if archived else args.arm
    if archived and (archived["artifacts"]["inputsSha256"] != sha(INPUTS.read_bytes()) or archived["protocolSha256"] != sha(PROTOCOL.read_bytes())):
        raise ValueError("Archived study identity mismatch")
    result = run(protocol, json.loads(INPUTS.read_bytes()), arm)
    if archived:
        for key in ("observations", "partitions"):
            replay_compare(result[key], archived[key], protocol["archive"]["replayAbsoluteTolerance"], key)
        replay_compare(result["contract"]["criterionOutcomes"], archived["contract"]["criterionOutcomes"], 0)
        print(json.dumps({"replay": "matched", "arm": arm, "sha256": sha(args.replay.read_bytes())}))
        return 0
    attempt = next_attempt(RESULTS, "final")
    result.update({"attempt": attempt, "stage": "final", "sourceRevision": git("rev-parse", "HEAD"),
                   "protocolCommit": git("log", "-1", "--format=%H", "--", str(PROTOCOL)),
                   "inputsCommit": git("log", "-1", "--format=%H", "--", str(INPUTS)),
                   "environment": {"python": sys.version, "platform": platform.platform(), "dependencies": "Python standard library only"},
                   "artifacts": {"inputsSha256": sha(INPUTS.read_bytes()), "runnerSha256": sha(Path(__file__).read_bytes()), "sourcePins": protocol["sourcePins"]}})
    if arm == "availability-guarded":
        from gefi_quant import momentum_point_in_time as adapter
        result["artifacts"]["adapterVersion"] = adapter.VERSION
        result["artifacts"]["adapterSha256"] = sha(Path(adapter.__file__).read_bytes())
    path = RESULTS/f"final-attempt-{attempt}.json"
    with path.open("xb") as stream:
        stream.write(encoded(result))
    print(json.dumps({"path": str(path.relative_to(ROOT)), "sha256": sha(path.read_bytes()), "arm": arm,
                      "status": result["contract"]["states"]["computation"], "metrics": result["contract"]["metrics"],
                      "rebound": {k: v["rebound"] for k, v in result["partitions"]["holdout"]["paperDiagnostics"].items()}}, indent=2))
    return 0  # Retain failed scientific observations; infrastructure exceptions still fail.


if __name__ == "__main__":
    raise SystemExit(main())
