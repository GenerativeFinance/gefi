"""GF-M49 forecast-accuracy study (#161): registered protocol `protocols/gfm49-forecast-accuracy-v1.json`.

Measures how accurately the GF-M49 producer's scheduling function forecasts the cash collected from
receivables and paid on supplier bills that are open at a forecast origin, week by week over 13 weeks,
and the resulting cash gap, against a contractual due-date baseline on identical items, entities,
origins and horizons. The population is the explicit synthetic process `synthetic_invoice_dgp.py`.

This is separate from the GF-M49 v1 accounting study (`gfm_protocols/GF-M49.json`), which is unchanged.

* Model: `gefi_quant.working_capital.schedule_collections` (working-capital-1.0.0) on the open items known
  at the origin, with `delayDays` = the entity's trailing median lateness of payments known by the origin
  (floored at 0). Payments use the same producer function on supplier bills.
* Baseline: each open item is paid on its due date; items already past due at the origin are paid in
  week 1.
* `development` stage: development entities and origins only. `final` stage: holdout entities and
  origins, once per attempt, from a clean committed tree with a registered protocol. Attempts are
  appended and never overwritten.

Usage (from platform/):
  PYTHONPATH=evaluation:services/quant-engine python3 evaluation/working_capital_forecast_experiment.py --stage development
  PYTHONPATH=evaluation:services/quant-engine python3 evaluation/working_capital_forecast_experiment.py --stage final
"""
from __future__ import annotations

import argparse
import copy
import hashlib
import json
import math
import platform
import random
import re
import resource
import statistics
import subprocess
import sys
import time
from datetime import date
from pathlib import Path

import synthetic_invoice_dgp as dgp

from gefi_quant.cash import NumericalError
from gefi_quant.working_capital import schedule_collections

HERE = Path(__file__).resolve().parent
PROTOCOL = HERE / "protocols" / "gfm49-forecast-accuracy-v1.json"
RESULTS = HERE / "results" / "gfm49-forecast-accuracy"
PRODUCER_VERSION = "working-capital-1.0.0"
STATUSES = ("scheduled", "deferred", "overdue_unresolved", "missing_due_date", "settled")


def canonical(value) -> str:
    return json.dumps(value, sort_keys=True, separators=(",", ":"), allow_nan=False)


def sha256(text: str) -> str:
    return hashlib.sha256(text.encode()).hexdigest()


def iso(ordinal: int) -> str:
    return date.fromordinal(ordinal).isoformat()


# ----------------------------------------------------------------------------- knowability

def origins_for(cal, months):
    """First business day of each declared month."""
    out = []
    for m in months:
        y, mo = map(int, m.split("-"))
        o = date(y, mo, 1).toordinal()
        out.append(cal.roll_forward(o))
    return out


def known_state(data, entity, origin, kind):
    """Open items and lateness observations known at the start of `origin` (reporting lag applied)."""
    cal, lag = data["calendar"], data["lag"]
    items = entity["invoices"] if kind == "receivables" else entity["bills"]
    open_items, lateness, paid_known = [], [], []
    for row in items:
        index, issued, due, amount, paid = row[:5]
        if dgp.reported(cal, lag, issued) > origin:
            continue
        paid_reported = dgp.reported(cal, lag, paid)
        if paid is not None and paid_reported <= origin:
            paid_known.append((paid, amount))
            lateness.append((paid, paid - due))
            continue
        open_items.append({"index": index, "issued": issued, "due": due, "amount": amount, "paid": paid})
    return open_items, lateness, paid_known


def trailing_median_delay(lateness, origin, window_days, minimum):
    window = [late for paid, late in lateness if origin - window_days <= paid < origin]
    if len(window) < minimum:
        return None, len(window)
    return max(0, statistics.median_low(window)), len(window)


# ----------------------------------------------------------------------------- forecasts and actuals

def model_forecast(open_items, origin, delay, weeks, kind, entity_id):
    config = {"currency": "USD", "minorDigits": 2, "asOfDate": iso(origin), "endExclusive": iso(origin + 7 * weeks),
              "delayDays": delay,
              "invoices": [{"id": f"{entity_id}-{kind[0]}{i['index']}", "dueDate": iso(i["due"]),
                            "unpaidMinor": str(i["amount"]), "currency": "USD"} for i in open_items]}
    out = schedule_collections(config)
    buckets = [0] * weeks
    for row in out["rows"]:
        if row["status"] == "scheduled":
            buckets[(date.fromisoformat(row["collectionDate"]).toordinal() - origin) // 7] += int(row["unpaidMinor"])
    return config, out, buckets


def baseline_forecast(open_items, origin, weeks):
    buckets = [0] * weeks
    for i in open_items:
        w = 0 if i["due"] < origin else (i["due"] - origin) // 7
        if w < weeks:
            buckets[w] += i["amount"]
    return buckets


def actual(open_items, origin, weeks):
    buckets = [0] * weeks
    for i in open_items:
        if i["paid"] is not None and origin <= i["paid"] < origin + 7 * weeks:
            buckets[(i["paid"] - origin) // 7] += i["amount"]
    return buckets


def cash_gap(opening, collections, payments):
    position, low = opening, opening
    for c, p in zip(collections, payments):
        position += c - p
        low = min(low, position)
    return max(0, -low)


# ----------------------------------------------------------------------------- uncertainty

def cluster_interval(by_entity, reps, seed, level):
    """Percentile interval for the pooled mean (ratio estimator), resampling whole entities."""
    keys = sorted(by_entity)
    sums = [(math.fsum(by_entity[k]), len(by_entity[k])) for k in keys]
    rng = random.Random(seed)
    stats = []
    for _ in range(reps):
        draw = [sums[rng.randrange(len(keys))] for _ in keys]
        stats.append(math.fsum(s for s, _ in draw) / sum(n for _, n in draw))
    stats.sort()
    a = (1 - level) / 2
    lo, hi = stats[max(0, math.floor(a * reps))], stats[min(reps - 1, math.ceil((1 - a) * reps) - 1)]
    mean = math.fsum(s for s, _ in sums) / sum(n for _, n in sums)
    return {"estimate": mean, "lower": lo, "upper": hi, "level": level, "replications": reps, "seed": seed,
            "clusters": len(keys)}


# ----------------------------------------------------------------------------- units

def regimes(data, entity, origin, weeks):
    end = origin + 7 * weeks
    tags = []
    if any(date.fromordinal(o).month in (11, 12) for o in range(origin, end)):
        tags.append("seasonal_peak")
    for j, (a, b, *_rest) in enumerate(data["collectionEpisodes"]):
        if entity["params"]["collectionEpisodeAffected"][j] and a < end and b >= origin - 60:
            tags.append("delayed_collections")
    for j, (a, b, *_rest) in enumerate(data["paymentDisruptions"]):
        if entity["params"]["paymentDisruptionAffected"][j] and a < end and b + 14 >= origin:
            tags.append("disrupted_payments")
    return sorted(set(tags)) or ["normal"]


def build_units(data, protocol, stage):
    part = protocol["partitions"][stage]
    cal = data["calendar"]
    weeks, rules = protocol["horizon"]["weeks"], protocol["eligibility"]
    origins = origins_for(cal, part["originMonths"])
    entities = {e["id"]: e for e in data["entities"]}
    units, excluded = [], []
    for k in range(*part["entityRange"]):
        e = entities[f"w{k:03d}"]
        for o in origins:
            uid = f"{e['id']}@{iso(o)}"
            ar_open, ar_late, _ = known_state(data, e, o, "receivables")
            ap_open, ap_late, ap_paid = known_state(data, e, o, "payables")
            ar_delay, ar_n = trailing_median_delay(ar_late, o, rules["latenessWindowDays"], rules["minReceivablePayments"])
            ap_delay, ap_n = trailing_median_delay(ap_late, o, rules["latenessWindowDays"], rules["minBillPayments"])
            if ar_delay is None or ap_delay is None:
                excluded.append({"id": uid, "reason": "ineligible_history", "receivablePayments": ar_n, "billPayments": ap_n})
                continue
            if not ar_open and not ap_open:
                excluded.append({"id": uid, "reason": "no_open_items"})
                continue
            recent = [a for paid, a in ap_paid if o - 91 <= paid < o]
            opening = round(e["params"]["cashBufferWeeks"] * sum(recent) / 13)
            units.append({"id": uid, "entity": e["id"], "origin": o, "arOpen": ar_open, "apOpen": ap_open,
                          "arDelay": ar_delay, "apDelay": ap_delay, "arLatenessN": ar_n, "apLatenessN": ap_n,
                          "openingCash": opening, "regimes": regimes(data, e, o, weeks)})
    return units, excluded


def cutoff_violations(data, units):
    """Every item and lateness observation supplied to a unit was known at its origin; a canary is refused."""
    cal, lag = data["calendar"], data["lag"]
    count = 0
    for u in units:
        for i in u["arOpen"] + u["apOpen"]:
            count += dgp.reported(cal, lag, i["issued"]) > u["origin"]
            count += i["paid"] is not None and dgp.reported(cal, lag, i["paid"]) <= u["origin"]
    return count


def canary_refused(data, units):
    """A unit given an item issued on its origin must be flagged by the same check."""
    if not units:
        return True
    probe = copy.deepcopy(units[0])
    probe["arOpen"].append({"index": -1, "issued": probe["origin"], "due": probe["origin"] + 30, "amount": 1, "paid": None})
    return cutoff_violations(data, [probe]) == 1


# ----------------------------------------------------------------------------- run

def run(protocol, stage):
    started, cpu0 = time.perf_counter(), time.process_time()
    data = dgp.generate(protocol["dgp"])
    units, excluded = build_units(data, protocol, stage)
    weeks = protocol["horizon"]["weeks"]
    rows, digests = [], hashlib.sha256()
    ageing_violations = conservation_violations = missing = 0
    calls = []
    for u in units:
        row = {"id": u["id"], "entity": u["entity"], "origin": iso(u["origin"]), "regimes": u["regimes"],
               "openingCashMinor": u["openingCash"], "delayDays": {"receivables": u["arDelay"], "payables": u["apDelay"]},
               "openItems": {"receivables": len(u["arOpen"]), "payables": len(u["apOpen"])},
               "openMinor": {"receivables": sum(i["amount"] for i in u["arOpen"]),
                             "payables": sum(i["amount"] for i in u["apOpen"])}}
        try:
            ar_cfg, ar_out, ar_model = model_forecast(u["arOpen"], u["origin"], u["arDelay"], weeks, "receivables", u["entity"])
            ap_cfg, ap_out, ap_model = model_forecast(u["apOpen"], u["origin"], u["apDelay"], weeks, "payables", u["entity"])
        except NumericalError as error:
            missing += 1
            row["modelError"] = {"code": error.code, "field": error.field}
            rows.append(row)
            continue
        for cfg, out, buckets in ((ar_cfg, ar_out, ar_model), (ap_cfg, ap_out, ap_model)):
            text = canonical(out)
            digests.update(text.encode())
            calls.append((cfg, sha256(text)))
            ageing_violations += out["ageingReconciliationResidualMinor"] != "0"
            conservation_violations += sum(buckets) != int(out["amountByStatusMinor"]["scheduled"])
        row["producerStatusMinor"] = {"receivables": ar_out["amountByStatusMinor"], "payables": ap_out["amountByStatusMinor"]}
        f = {"model": {"collections": ar_model, "payments": ap_model},
             "baseline": {"collections": baseline_forecast(u["arOpen"], u["origin"], weeks),
                          "payments": baseline_forecast(u["apOpen"], u["origin"], weeks)}}
        a = {"collections": actual(u["arOpen"], u["origin"], weeks), "payments": actual(u["apOpen"], u["origin"], weeks)}
        row["actual"] = a
        row["actualCashGapMinor"] = cash_gap(u["openingCash"], a["collections"], a["payments"])
        for m in ("model", "baseline"):
            col = [abs(x - y) for x, y in zip(f[m]["collections"], a["collections"])]
            pay = [abs(x - y) for x, y in zip(f[m]["payments"], a["payments"])]
            gap = cash_gap(u["openingCash"], f[m]["collections"], f[m]["payments"])
            row[m] = {**f[m], "collectionWeeklyAbsErrorMean": sum(col) / weeks, "paymentWeeklyAbsErrorMean": sum(pay) / weeks,
                      "collectionHorizonError": sum(f[m]["collections"]) - sum(a["collections"]),
                      "paymentHorizonError": sum(f[m]["payments"]) - sum(a["payments"]),
                      "cashGapMinor": gap, "cashGapAbsError": abs(gap - row["actualCashGapMinor"])}
        rows.append(row)

    scored = [r for r in rows if "model" in r]
    boot = protocol["bootstrap"]

    def diff_interval(key, seed_offset):
        by = {}
        for r in scored:
            by.setdefault(r["entity"], []).append(r["model"][key] - r["baseline"][key])
        return cluster_interval(by, boot["replications"], boot["seed"] + seed_offset, boot["level"]) if by else None

    def level_interval(method, key, seed_offset, subset=None):
        by = {}
        for r in (scored if subset is None else subset):
            by.setdefault(r["entity"], []).append(r[method][key])
        return cluster_interval(by, boot["replications"], boot["seed"] + seed_offset, boot["level"]) if by else None

    rerun = sum(sha256(canonical(schedule_collections(cfg))) != d for cfg, d in calls)
    cutoff = cutoff_violations(data, units) + (0 if canary_refused(data, units) else 1)
    wall, cpu = time.perf_counter() - started, time.process_time() - cpu0
    rss = resource.getrusage(resource.RUSAGE_SELF).ru_maxrss * (1 if sys.platform == "darwin" else 1024)

    metrics = {
        "collection-weekly-mae-difference": {"unit": "USD minor units per week", "denominator": len(scored) * weeks,
                                             "interval": diff_interval("collectionWeeklyAbsErrorMean", 1)},
        "payment-weekly-mae-difference": {"unit": "USD minor units per week", "denominator": len(scored) * weeks,
                                          "interval": diff_interval("paymentWeeklyAbsErrorMean", 2)},
        "cash-gap-abs-error-difference": {"unit": "USD minor units", "denominator": len(scored),
                                          "interval": diff_interval("cashGapAbsError", 3)},
        "ageing-reconciliation-violation-count": {"value": ageing_violations, "unit": "producer calls", "denominator": len(calls)},
        "bucket-conservation-violation-count": {"value": conservation_violations, "unit": "producer calls", "denominator": len(calls)},
        "information-cutoff-violation-count": {"value": cutoff, "unit": "items plus canary",
                                               "denominator": sum(len(u["arOpen"]) + len(u["apOpen"]) for u in units) + 1},
        "reexecution-mismatch-count": {"value": rerun, "unit": "producer calls", "denominator": len(calls)},
        "model-output-missing-count": {"value": missing, "unit": "eligible units", "denominator": len(units)},
        "wall-seconds": {"value": wall, "unit": "seconds", "denominator": None},
        "peak-rss-bytes": {"value": rss, "unit": "bytes", "denominator": None},
    }
    for key in ("collection-weekly-mae-difference", "payment-weekly-mae-difference", "cash-gap-abs-error-difference"):
        iv = metrics[key]["interval"]
        metrics[key]["value"] = None if iv is None else iv["estimate"]

    by_regime = {}
    for tag in sorted({t for r in scored for t in r["regimes"]}):
        sub = [r for r in scored if tag in r["regimes"]]
        by_regime[tag] = {"units": len(sub), "entities": len({r["entity"] for r in sub})}
        for method in ("model", "baseline"):
            for key in ("collectionWeeklyAbsErrorMean", "paymentWeeklyAbsErrorMean", "cashGapAbsError"):
                by_regime[tag][f"{method}.{key}"] = math.fsum(r[method][key] for r in sub) / len(sub)
    def wins(key):
        losing = sorted((r for r in scored if r["model"][key] > r["baseline"][key]),
                        key=lambda r: r["baseline"][key] - r["model"][key])
        return {"count": len(losing), "of": len(scored),
                "cases": [{"id": r["id"], "regimes": r["regimes"], "model": r["model"][key], "baseline": r["baseline"][key],
                           "delayDays": r["delayDays"], "openItems": r["openItems"],
                           "producerStatusMinor": r["producerStatusMinor"]} for r in losing[:5]]}
    descriptive = {
        "collection-weekly-mae": {m: level_interval(m, "collectionWeeklyAbsErrorMean", 10 + i) for i, m in enumerate(("model", "baseline"))},
        "payment-weekly-mae": {m: level_interval(m, "paymentWeeklyAbsErrorMean", 20 + i) for i, m in enumerate(("model", "baseline"))},
        "cash-gap-abs-error": {m: level_interval(m, "cashGapAbsError", 30 + i) for i, m in enumerate(("model", "baseline"))},
        "actual-cash-gap-units": sum(r["actualCashGapMinor"] > 0 for r in scored),
        "by-regime": by_regime,
        "baseline-wins": {"collections": wins("collectionWeeklyAbsErrorMean"), "payments": wins("paymentWeeklyAbsErrorMean"),
                          "cashGap": wins("cashGapAbsError")},
        "producer-status-minor": {side: {s: sum(int(r["producerStatusMinor"][side][s]) for r in scored) for s in STATUSES}
                                  for side in ("receivables", "payables")},
    }
    result = {
        "experimentId": protocol["experimentId"], "issue": protocol["issue"], "protocolId": protocol["id"],
        "protocolVersion": protocol["version"], "protocolDigest": sha256(canonical(protocol)), "stage": stage,
        "producer": {"module": "gefi_quant.working_capital", "function": "schedule_collections", "modelVersion": PRODUCER_VERSION},
        "dgpVersion": dgp.VERSION, "dgpDigest": data["digest"],
        "population": {"units": len(units), "scored": len(scored), "entities": len({r["entity"] for r in scored}),
                       "excluded": len(excluded),
                       "excludedByReason": {k: sum(x["reason"] == k for x in excluded) for k in sorted({x["reason"] for x in excluded})},
                       "unitWeeks": len(scored) * weeks},
        "metrics": metrics, "descriptive": descriptive,
        "unavailableMetrics": protocol["unavailableMetrics"],
        "artifacts": {"producerOutputsSha256": digests.hexdigest(), "unitRowsSha256": sha256(canonical(rows))},
        "units": rows, "excludedUnits": excluded,
        "proofStatus": "unsupported", "assurance": "unsupported_complete_workload",
    }
    result["decision"] = decide(protocol, result)
    return result


def criterion_outcome(c, metric):
    if metric is None or metric.get("value") is None:
        return "missing"
    if c["operator"] == "interval_below_zero":
        iv = metric["interval"]
        return "passed" if iv["upper"] < 0 else "failed" if iv["lower"] > 0 else "inconclusive"
    if c["operator"] == "eq":
        return "passed" if metric["value"] == c["threshold"] else "failed"
    if c["operator"] == "le":
        return "passed" if metric["value"] <= c["threshold"] else "failed"
    raise ValueError(f"unknown operator {c['operator']}")


def decide(protocol, result):
    criteria = {c["id"]: criterion_outcome(c, result["metrics"].get(c["metricId"])) for c in protocol["criteria"]}
    if "missing" in criteria.values() or result["metrics"]["model-output-missing-count"]["value"]:
        status = "incomplete"
    elif "failed" in criteria.values():
        status = "failed"
    elif "inconclusive" in criteria.values():
        status = "inconclusive"
    else:
        status = "passed"
    return {"criteria": criteria, "status": status, "proofOverridesStatus": False}


def git(*args):
    done = subprocess.run(["git", *args], cwd=HERE, capture_output=True, text=True)
    return done.stdout.strip() if done.returncode == 0 else ""


def next_attempt(folder, stage):
    pattern = re.compile(rf"{stage}-attempt-(\d+)\.json")
    numbers = [int(m.group(1)) for f in folder.iterdir() if (m := pattern.fullmatch(f.name))] if folder.exists() else []
    return max(numbers, default=0) + 1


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
    RESULTS.mkdir(parents=True, exist_ok=True)
    attempt = next_attempt(RESULTS, args.stage)
    path = RESULTS / f"{args.stage}-attempt-{attempt}.json"
    result = run(protocol, args.stage)
    result.update({"attempt": attempt, "sourceRevision": git("rev-parse", "HEAD"), "treeDirty": bool(dirty),
                   "protocolCommit": registered or None,
                   "sourceTreeSha256": sha256(git("ls-tree", "-r", "HEAD", "--", ".", "../services/quant-engine/gefi_quant")),
                   "environment": {"python": sys.version, "platform": platform.platform()}})
    with path.open("x") as handle:
        handle.write(json.dumps(result, indent=1, sort_keys=True, allow_nan=False) + "\n")
    print(json.dumps({"path": str(path.relative_to(HERE.parent)), "decision": result["decision"],
                      "population": result["population"],
                      "primary": {k: result["metrics"][k]["interval"] for k in ("collection-weekly-mae-difference",
                                  "payment-weekly-mae-difference", "cash-gap-abs-error-difference")}}, indent=1))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
