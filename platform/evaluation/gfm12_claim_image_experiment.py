"""GF-M12 (#125): registered claim-photo reuse experiment.

Runs `protocols/gfm12-claim-image-reuse-v1.json` on the synthetic claims of
`synthetic_claim_image_dgp.py`, whose photos are rendered and transformed with Pillow:

* `development`: development seed. Exercises the pipeline; nothing is tuned on it.
* `final`: final seed, from a clean committed tree whose producer and generator versions equal the
  registered ones. Attempts are appended and never overwritten.

`gefi_quant.claim_anomaly` is used unchanged. This runner is the caller: it computes the registered
perceptual hash of every uploaded photo, chooses the near-duplicate threshold on training claimants,
screens the held-out claimants and devices once, compares pair retrieval with the exact-hash
baseline under an image-cluster bootstrap, runs the invariant checks and writes the #73 contract.
Results describe the synthetic population only.

Usage (from platform/):
  PYTHONPATH=evaluation:services/quant-engine python3 evaluation/gfm12_claim_image_experiment.py --stage development
  PYTHONPATH=evaluation:services/quant-engine python3 evaluation/gfm12_claim_image_experiment.py --stage final
"""
from __future__ import annotations

import argparse
import copy
import io
import json
import math
import platform
import random
import resource
import sys
import time
from datetime import datetime
from fractions import Fraction as F
from pathlib import Path

import numpy as np
from PIL import Image

import synthetic_claim_image_dgp as dgp
from cashflow_generator_experiment import canonical, contract_status, criterion_outcome, git, next_attempt, sha256

from gefi_quant import claim_anomaly as ca

HERE = Path(__file__).resolve().parent
PROTOCOL = HERE / "protocols" / "gfm12-claim-image-reuse-v1.json"
RESULTS = HERE / "results" / "gfm12-claim-image-reuse"
VERSIONS = {"gefi_quant.claim_anomaly": ca.VERSION}
TIMELINE = ("photo_before_loss_date", "capture_after_upload")


def _dct_matrix(n):
    k = np.arange(n)
    m = np.cos(np.pi * (2 * k[None, :] + 1) * k[:, None] / (2 * n)) * math.sqrt(2.0 / n)
    m[0, :] = math.sqrt(1.0 / n)
    return m


DCT32 = _dct_matrix(32)


def phash(data):
    """gfm12-dct-phash-64-v1 (see the protocol's callerHash)."""
    grey = Image.open(io.BytesIO(data)).convert("L").resize((32, 32), Image.LANCZOS)
    a = np.asarray(grey, dtype=np.float64)
    low = (DCT32 @ a @ DCT32.T)[:8, :8].flatten()
    med = np.median(low[1:])
    value = 0
    for c in low:
        value = (value << 1) | int(c > med)
    return f"{value:016x}"


def ts(text):
    return datetime.strptime(text, "%Y-%m-%dT%H:%M:%SZ")


def with_hashes(pop):
    return [{**m, "perceptualHash": phash(pop["payloads"][m["id"]])} for m in pop["images"]]


def labelled_pairs(pop):
    """Cross-claim pairs inside each reuse group (components of source -> reuse links)."""
    parent = {}

    def find(x):
        parent.setdefault(x, x)
        while parent[x] != x:
            parent[x] = parent[parent[x]]
            x = parent[x]
        return x

    for r, info in pop["truth"]["reuse"].items():
        parent[find(r)] = find(info["source"])
    groups = {}
    for x in list(parent):
        groups.setdefault(find(x), []).append(x)
    claim = {m["id"]: m["claimId"] for m in pop["images"]}
    out = set()
    for members in groups.values():
        members.sort()
        for i, a in enumerate(members):
            for b in members[i + 1:]:
                if claim[a] != claim[b]:
                    out.add(frozenset((a, b)))
    return out


def screen_input(protocol, pop, images, as_of, threshold):
    s = protocol["screening"]
    return {"claims": pop["claims"], "images": images, "asOf": as_of, "currency": protocol["dgp"]["currency"],
            "minorDigits": protocol["dgp"]["minorDigits"], "hashBits": s["hashBits"],
            "nearDuplicateThreshold": threshold, "maxImageBytes": s["maxImageBytes"],
            "peerGroups": copy.deepcopy(s["peerGroups"]), "requestedAssurance": "none"}


def detected_pairs(result, exact_only=False):
    """Cross-claim pairs reported by screen_claims; exact_only keeps distance 0 (the exact-hash baseline)."""
    return {frozenset(p["imageIds"]) for p in result["reusePairs"] if not exact_only or p["hammingDistance"] == 0}


def evaluate_pairs(detected, labelled_screened):
    tp = len(detected & labelled_screened)
    fp = len(detected - labelled_screened)
    fn = len(labelled_screened - detected)
    return {"truePositives": tp, "falsePositives": fp, "falseNegatives": fn,
            "recall": tp / (tp + fn) if tp + fn else None, "f1": f1(tp, fp, fn)}


def f1(tp, fp, fn):
    return 2 * tp / (2 * tp + fp + fn) if tp + fp + fn else None


def screened_ids(protocol, pop, images, as_of):
    """Images the producer screens: claim reported and image uploaded by asOf, within the size limit."""
    reported = {k["id"]: k["reportedAt"] for k in pop["claims"]}
    return {m["id"] for m in images if reported[m["claimId"]] <= as_of and m["uploadedAt"] <= as_of
            and m["byteSize"] <= protocol["screening"]["maxImageBytes"]}


def bootstrap(det_model, det_base, labelled, spec):
    parent = {}

    def find(x):
        parent.setdefault(x, x)
        while parent[x] != x:
            parent[x] = parent[parent[x]]
            x = parent[x]
        return x

    pairs = det_model | det_base | labelled
    for p in pairs:
        a, b = sorted(p)
        parent[find(a)] = find(b)
    clusters = {}
    for p in pairs:
        clusters.setdefault(find(min(p)), []).append(p)
    keys = sorted(clusters)
    if len(keys) < spec["minimumClusters"]:
        return None, len(keys)

    def counts(p):
        lab = p in labelled
        return ((p in det_model and lab), (p in det_model and not lab), (lab and p not in det_model),
                (p in det_base and lab), (p in det_base and not lab), (lab and p not in det_base))

    per = {k: [sum(c) for c in zip(*(counts(p) for p in clusters[k]))] for k in keys}
    rng = random.Random(spec["seed"])
    diffs = []
    for _ in range(spec["replications"]):
        tot = [0] * 6
        for k in rng.choices(keys, k=len(keys)):
            tot = [a + b for a, b in zip(tot, per[k])]
        fm, fb = f1(*tot[:3]), f1(*tot[3:])
        diffs.append((fm or 0.0) - (fb or 0.0))
    diffs.sort()
    n, alpha = len(diffs), (1 - F(str(spec["level"]))) / 2
    return {"lower": diffs[max(0, math.ceil(alpha * n) - 1)], "upper": diffs[min(n - 1, math.ceil((1 - alpha) * n) - 1)]}, len(keys)


def leakage_failures(protocol, train_pop, train_imgs, hold_pop, hold_imgs):
    def rows(pop, imgs, part):
        claimant = {k["id"]: k["claimantId"] for k in pop["claims"]}
        return [{"id": m["id"], "claimantId": claimant[m["claimId"]], "deviceId": pop["truth"]["device"][m["id"]],
                 "perceptualHash": m["perceptualHash"], "partition": part} for m in imgs]

    base = rows(train_pop, train_imgs, "train") + rows(hold_pop, hold_imgs, "test")
    s = protocol["screening"]
    cfg = lambda images: {"images": images, "hashBits": s["hashBits"], "nearDuplicateThreshold": 0,  # noqa: E731
                          "requestedAssurance": "none"}
    checks = [{"check": "registered_split_clean", "status": ca.check_split_leakage(cfg(base))["status"], "expected": "clean"}]
    first_train = next(r for r in base if r["partition"] == "train")
    for name, field in (("planted_hash", "perceptualHash"), ("planted_claimant", "claimantId"), ("planted_device", "deviceId")):
        altered = copy.deepcopy(base)
        target = next(r for r in altered if r["partition"] == "test")
        target[field] = first_train[field]
        checks.append({"check": name, "status": ca.check_split_leakage(cfg(altered))["status"], "expected": "leakage_detected"})
    for c in checks:
        c["behaved"] = c["status"] == c["expected"]
    return sum(not c["behaved"] for c in checks), checks


def size_and_metadata_counts(protocol, images, result):
    limit = protocol["screening"]["maxImageBytes"]
    by_id = {m["id"]: m for m in images}
    big = {i for i, m in by_id.items() if m["byteSize"] > limit}
    used = set()
    for p in result["reusePairs"] + result["withinClaimDuplicates"]:
        used.update(p["imageIds"])
    reasons = [r for q in result["referralQueue"] for r in q["reasons"]]
    used.update(r["imageId"] for r in reasons if "imageId" in r)
    admitted_big = len([i for i in big if i not in set(result["admission"]["withheldImageIds"])])
    size = len(used & big) + abs(result["abstentionCounts"]["image_size_limit"] - admitted_big)
    missing = 0
    for r in reasons:
        m = by_id.get(r.get("imageId"))
        if m is None:
            continue
        if r["kind"] in TIMELINE and m["captureTimestamp"] is None:
            missing += 1
        if r["kind"] == "edited_after_report" and m["modifiedAt"] is None:
            missing += 1
        if r["kind"].startswith("image_reuse") and m["perceptualHash"] is None:
            missing += 1
    return size, missing


def point_in_time_mismatches(protocol, pop, images, threshold):
    t = protocol["partitions"]["pointInTimeAsOf"]
    full = ca.screen_claims(screen_input(protocol, pop, images, t, threshold))
    claims = [k for k in pop["claims"] if k["reportedAt"] <= t]
    keep = {k["id"] for k in claims}
    cut = {**pop, "claims": claims}
    part = ca.screen_claims(screen_input(protocol, cut, [m for m in images if m["claimId"] in keep and m["uploadedAt"] <= t],
                                         t, threshold))
    items = 0
    items += full["referralQueue"] != part["referralQueue"]
    items += full["reusePairs"] != part["reusePairs"]
    items += full["abstentionCounts"] != part["abstentionCounts"]
    return items, t


def isolation_failures(protocol, pop, images, threshold):
    cfg = {**screen_input(protocol, pop, images, protocol["partitions"]["holdoutAsOf"], threshold),
           "requestedAssurance": "proof_required"}
    calls = (("screen_claims", ca.screen_claims, cfg),
             ("check_split_leakage", ca.check_split_leakage,
              {"images": [], "hashBits": 64, "nearDuplicateThreshold": 0, "requestedAssurance": "proof_required"}),
             ("evaluate_screening", ca.evaluate_screening, {"cases": [], "requestedAssurance": "proof_required"}))
    checks = []
    for name, fn, c in calls:
        out = fn(c)
        checks.append({"check": f"proof_required:{name}",
                       "behaved": out.get("computationStatus") == "blocked" and out.get("code") == "UNSUPPORTED_CAPABILITY"})
    return sum(not c["behaved"] for c in checks), checks


def run(protocol, stage):
    started, cpu0 = time.perf_counter(), time.process_time()
    seed = protocol["dgp"]["seeds"][stage]
    parts = protocol["partitions"]
    pops = {name: dgp.population(parts[name]["prefix"], seed, parts[name]["imageBudget"],
                                 datetime.fromisoformat(parts[name]["start"].replace("Z", "+00:00")))
            for name in ("training", "holdout")}
    tr, ho = pops["training"], pops["holdout"]
    if not tr["lastReportedAt"] < parts["holdout"]["start"]:
        raise ValueError("training claims must all be reported before the holdout starts")
    tr_imgs, ho_imgs = with_hashes(tr), with_hashes(ho)
    tr_lab, ho_lab = labelled_pairs(tr), labelled_pairs(ho)

    train_as_of = parts["trainingAsOf"]
    tr_screened = screened_ids(protocol, tr, tr_imgs, train_as_of)
    tr_lab_s = {p for p in tr_lab if p <= tr_screened}
    grid = []
    for t in protocol["thresholdGrid"]:
        res = ca.screen_claims(screen_input(protocol, tr, tr_imgs, train_as_of, t))
        grid.append({"threshold": t, **evaluate_pairs(detected_pairs(res), tr_lab_s)})
    best = max(range(len(grid)), key=lambda i: (grid[i]["f1"] or 0.0, -i))
    thr = grid[best]["threshold"]

    as_of = parts["holdoutAsOf"]
    res = ca.screen_claims(screen_input(protocol, ho, ho_imgs, as_of, thr))
    screened = screened_ids(protocol, ho, ho_imgs, as_of)
    lab_s = {p for p in ho_lab if p <= screened}
    det_model, det_base = detected_pairs(res), detected_pairs(res, exact_only=True)
    model, base = evaluate_pairs(det_model, lab_s), evaluate_pairs(det_base, lab_s)
    interval, clusters = bootstrap(det_model, det_base, lab_s, protocol["bootstrap"])
    diff = (model["f1"] or 0.0) - (base["f1"] or 0.0)

    labels = {k["id"]: ho["truth"]["claimFraud"][k["id"]] is not None for k in ho["claims"]}
    case = {"id": "holdout", "input": screen_input(protocol, ho, ho_imgs, as_of, thr), "claimLabels": labels,
            "reusePairs": [sorted(p) for p in sorted(ho_lab, key=sorted)]}
    ev = ca.evaluate_screening({"cases": [case], "requestedAssurance": "none"})
    repro = []
    for name, mine in (("rules", model), ("exact_hash_baseline", base)):
        r = ev["retrieval"][name]
        if r["labelledPairsFound"] != mine["truePositives"]:
            repro.append(f"{name}.labelledPairsFound")
        if r["labelledPairs"] != mine["truePositives"] + mine["falseNegatives"]:
            repro.append(f"{name}.labelledPairs")
        if r["unlabelledDetections"] != mine["falsePositives"]:
            repro.append(f"{name}.unlabelledDetections")

    leak_n, leak_checks = leakage_failures(protocol, tr, tr_imgs, ho, ho_imgs)
    size_n, missing_n = size_and_metadata_counts(protocol, ho_imgs, res)
    pit_n, pit_t = point_in_time_mismatches(protocol, ho, ho_imgs, thr)
    iso_n, iso_checks = isolation_failures(protocol, ho, ho_imgs, thr)

    # descriptive strata
    dist = {}
    by_hash = {m["id"]: int(m["perceptualHash"], 16) for m in ho_imgs}
    for p in lab_s:
        a, b = sorted(p)
        dist[p] = bin(by_hash[a] ^ by_hash[b]).count("1")
    reuse = ho["truth"]["reuse"]
    by_transform = {}
    for p in sorted(lab_s, key=sorted):
        a, b = sorted(p)
        if reuse.get(a, {}).get("source") == b:
            kind = reuse[a]["transform"]
        elif reuse.get(b, {}).get("source") == a:
            kind = reuse[b]["transform"]
        else:
            kind = "sibling_copies"
        row = by_transform.setdefault(kind, {"pairs": 0, "modelFound": 0, "baselineFound": 0, "distances": []})
        row["pairs"] += 1
        row["modelFound"] += p in det_model
        row["baselineFound"] += p in det_base
        row["distances"].append(dist[p])
    for row in by_transform.values():
        row["distances"].sort()
    unl = sorted(p["hammingDistance"] for p in res["reusePairs"] if frozenset(p["imageIds"]) not in lab_s)
    fraud_kinds = {}
    referred = {q["claimId"] for q in res["referralQueue"]}
    for k in ho["claims"]:
        f = ho["truth"]["claimFraud"][k["id"]] or "none"
        row = fraud_kinds.setdefault(f, {"claims": 0, "referred": 0})
        row["claims"] += 1
        row["referred"] += k["id"] in referred

    def conf(c):
        return {k: (float(F(int(v["numerator"]), int(v["denominator"]))) if isinstance(v, dict) else v) for k, v in c.items()}

    metrics = {
        "f1-difference": {"value": diff, "unit": "f1", "denominator": len(lab_s), "interval": interval},
        "leakage-guard-failure-count": {"value": leak_n, "unit": "checks", "denominator": len(leak_checks), "interval": None},
        "size-limit-violation-count": {"value": size_n, "unit": "images", "denominator": None, "interval": None},
        "missing-metadata-reason-count": {"value": missing_n, "unit": "reasons", "denominator": None, "interval": None},
        "point-in-time-mismatch-count": {"value": pit_n, "unit": "items", "denominator": 3, "interval": None},
        "retrieval-reproduction-mismatch-count": {"value": len(repro), "unit": "items", "denominator": 6, "interval": None},
        "isolation-failure-count": {"value": iso_n, "unit": "checks", "denominator": len(iso_checks), "interval": None},
    }
    result = {
        "experimentId": "GF-M12", "protocolId": protocol["id"], "protocolVersion": protocol["version"],
        "protocolSha256": sha256(canonical(protocol)), "stage": stage, "seed": seed,
        "producerVersions": dict(VERSIONS), "generatorVersion": dgp.VERSION, "callerHash": protocol["callerHash"]["id"],
        "generatorParamsSha256": sha256(canonical({"PARAMS": dgp.PARAMS, "SIZE": list(dgp.SIZE)})),
        "producerSha256": {m: sha256((HERE.parent / "services" / "quant-engine" / (m.replace(".", "/") + ".py")).read_text())
                           for m in VERSIONS},
        "datasetSha256": {name: sha256(canonical({"claims": p["claims"], "images": imgs}))
                          for name, p, imgs in (("training", tr, tr_imgs), ("holdout", ho, ho_imgs))},
        "photoBytesSha256": {name: sha256(canonical({i: sha256(b.hex()) for i, b in sorted(p["payloads"].items())}))
                             for name, p in pops.items()},
        "population": {name: {"claims": len(p["claims"]), "images": len(p["images"]),
                              "fraudClaims": sum(v is not None for v in p["truth"]["claimFraud"].values()),
                              "reusedImages": len(p["truth"]["reuse"]), "labelledPairs": len(labelled_pairs(p)),
                              "lastReportedAt": p["lastReportedAt"]} for name, p in pops.items()},
        "selection": {"grid": grid, "chosenThreshold": thr, "rule": protocol["selection"]["rule"],
                      "labelledPairsScreened": len(tr_lab_s)},
        "holdout": {"threshold": thr, "labelledPairs": len(ho_lab), "labelledPairsScreened": len(lab_s),
                    "model": model, "exactBaseline": base, "clusters": clusters,
                    "byTransform": by_transform, "unlabelledDetectionDistances": unl,
                    "screenedImages": res["admission"]["screenedImages"], "abstentionCounts": res["abstentionCounts"],
                    "reasonCounts": res["reasonCounts"], "referredClaims": len(res["referralQueue"]),
                    "referralByFraudKind": dict(sorted(fraud_kinds.items()))},
        "referral": {name: conf(c) for name, c in ev["referral"].items()},
        "checks": {"leakage": leak_checks, "isolation": iso_checks, "reproductionMismatches": repro,
                   "pointInTimeAsOf": pit_t},
        "bootstrap": {**protocol["bootstrap"], "clusters": clusters},
        "notComputed": ev["notComputed"],
        "metrics": metrics,
    }
    result["compute"] = {"wallSeconds": time.perf_counter() - started, "cpuSeconds": time.process_time() - cpu0,
                         "maxRssBytes": resource.getrusage(resource.RUSAGE_SELF).ru_maxrss * 1024,
                         "bounds": protocol["computeBounds"]}
    result["contract"] = to_contract(protocol, result)
    return result


def to_contract(protocol, result):
    """#73 criteria and metrics; the protocol's criteria are already #73 gte/eq, so no translation."""
    criteria = [{k: c[k] for k in ("id", "metricId", "unit", "operator", "threshold", "description")}
                for c in protocol["criteria"]]
    metrics = []
    for metric_id in sorted({c["metricId"] for c in criteria}):
        m = result["metrics"][metric_id]
        iv = m.get("interval")
        metrics.append({"id": metric_id, "value": m["value"], "unit": m["unit"], "denominator": m["denominator"],
                        "interval": None if iv is None else [iv["lower"], iv["upper"]]})
    by_id = {m["id"]: m for m in metrics}
    limitations = list(protocol["limitations"])
    bounds = protocol["computeBounds"]
    if result["compute"]["wallSeconds"] > bounds["wallSeconds"] or result["compute"]["maxRssBytes"] > bounds["memoryBytes"]:
        limitations.append("the run exceeded a declared compute bound")
    return {"criteria": criteria, "metrics": metrics,
            "criterionOutcomes": {c["id"]: criterion_outcome(c, by_id.get(c["metricId"])) for c in criteria},
            "states": {"computation": contract_status(criteria, metrics), "proof": "not_run", "privacy": "not_run",
                       "review": "unreviewed"},
            "limitations": limitations,
            "note": "proof stays not_run: complete-workload proof is unsupported (proof_required returns blocked / "
                    "UNSUPPORTED_CAPABILITY, criterion isolation-failure-count)"}


def main(argv=None):
    parser = argparse.ArgumentParser()
    parser.add_argument("--stage", choices=("development", "final"), required=True)
    args = parser.parse_args(argv)
    protocol = json.loads(PROTOCOL.read_text())
    dirty = git("status", "--porcelain", "--", ".", "../services/quant-engine")
    registered = git("log", "-1", "--format=%H", "--", str(PROTOCOL))
    if args.stage == "final":
        if protocol.get("registration") != "registered":
            raise SystemExit("final holdout needs a registered protocol")
        if not registered:
            raise SystemExit("final holdout needs a committed protocol")
        if dirty:
            raise SystemExit("final holdout needs a clean tree")
        if protocol["engine"]["modules"] != VERSIONS:
            raise SystemExit(f"final holdout: protocol binds {protocol['engine']['modules']}, code is {VERSIONS}")
        if protocol["dgp"]["version"] != dgp.VERSION:
            raise SystemExit(f"final holdout: protocol binds {protocol['dgp']['version']}, generator is {dgp.VERSION}")
    RESULTS.mkdir(parents=True, exist_ok=True)
    attempt = next_attempt(RESULTS, args.stage)
    path = RESULTS / f"{args.stage}-attempt-{attempt}.json"
    result = run(protocol, args.stage)
    result.update({"attempt": attempt, "sourceRevision": git("rev-parse", "HEAD"), "treeDirty": bool(dirty),
                   "protocolCommit": registered or None,
                   "sourceTreeSha256": sha256(git("ls-tree", "-r", "HEAD", "--", ".", "../services/quant-engine/gefi_quant")),
                   "environment": {"python": sys.version, "platform": platform.platform(),
                                   "pillow": Image.__version__, "numpy": np.__version__}})
    with path.open("x") as handle:
        handle.write(json.dumps(result, indent=1, sort_keys=True, allow_nan=False) + "\n")
    print(json.dumps({"path": str(path.relative_to(HERE.parent)), "status": result["contract"]["states"]["computation"],
                      "criteria": result["contract"]["criterionOutcomes"], "threshold": result["selection"]["chosenThreshold"],
                      "primary": result["metrics"]["f1-difference"], "model": result["holdout"]["model"],
                      "baseline": result["holdout"]["exactBaseline"], "compute": result["compute"]}, indent=1))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
