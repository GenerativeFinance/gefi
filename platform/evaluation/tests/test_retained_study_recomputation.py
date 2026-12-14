"""Retained GF-M38-RT (#113) and GF-M49-FA (#161) final attempts, recomputed from the paths they store.

test_retained_study_results.py pins the GF-M49-FA bytes and re-derives its decision from the recorded metrics, and
ci/registered-studies.mts re-derives GF-M38-RT's embedded contract outcome from its recorded metrics. Nothing re-derived
those metrics from the detail the files hold, so an attempt whose summary disagreed with its own paths would be pinned
as faithfully as a correct one. Here each file must first match its published SHA-256; then every stored cash path,
absolute error, score, aggregate and decision-bearing bootstrap interval is recomputed from the stored cohorts and
weekly ledgers with integer and Fraction arithmetic, without importing the producers or regenerating the populations.

Standard library only. Arithmetic over synthetic populations, not model validation: GF-M38-RT stays passed on its
invented cohorts and GF-M49-FA stays FAILED on its cash-gap criterion.
"""
from collections import Counter
from datetime import date, timedelta
from fractions import Fraction
import hashlib
import json
import math
from pathlib import Path
from random import Random
import unittest

EVALUATION = Path(__file__).resolve().parents[1]
PUBLISHED = {  # The bytes the study summaries cite; a new attempt is a new file, never a replacement.
    "gfm38-receipt-timing": "8e50d9e73ec14a69edb7e6c3c105fc056818845c780b4872c5a9aa9a7179cb95",
    "gfm49-forecast-accuracy": "e55d3fa776fadd2732f1f607239a35027c488baaf3e223c0e3a57ce89c15e33a",
}
# The producers average in binary floating point, so a stored float may sit a few ulps from the exact value. Anything
# larger is a disagreement between detail and summary. The largest drift on the retained files is below 1e-15.
RELATIVE = 1e-12
_CACHE = {}


def published(study):
    """The final attempt's parsed JSON, only after its bytes match the published digest."""
    if study not in _CACHE:
        raw = (EVALUATION / "results" / study / "final-attempt-1.json").read_bytes()
        if hashlib.sha256(raw).hexdigest() != PUBLISHED[study]:
            raise AssertionError(f"{study}/final-attempt-1.json is not the published attempt")
        _CACHE[study] = raw
    return json.loads(_CACHE[study])


def same(stored, exact, what):
    if type(stored) not in (int, float) or abs(Fraction(stored) - exact) > RELATIVE * max(1, abs(exact)):
        raise AssertionError(f"{what}: stored {stored!r}, recomputed {float(exact)!r}")


def nearest_rank(weighted, q):
    """Smallest value whose cumulative weight reaches ceil(q * n), the producers' quantile rule; weighted is sorted."""
    n = sum(count for _, count in weighted)
    target, seen = max(1, math.ceil(q * n)), 0
    for value, count in weighted:
        seen += count
        if seen >= target:
            return value


def cluster_interval(values, reps, seed, level):
    """Percentile interval of the pooled mean, resampling whole clusters in the registered draw order; exact sums."""
    keys = sorted(values)
    scale = math.lcm(*(Fraction(v).denominator for k in keys for v in values[k]))
    sums = [(sum(int(v * scale) for v in values[k]), len(values[k])) for k in keys]
    rng = Random(seed)
    stats = []
    for _ in range(reps):
        total = count = 0
        for _ in keys:
            s, n = sums[rng.randrange(len(keys))]
            total, count = total + s, count + n
        stats.append(Fraction(total, count * scale))
    stats.sort()
    tail = (1 - level) / 2  # Index rule as registered and executed, with the recorded float level.
    return stats[max(0, math.floor(tail * reps))], stats[min(reps - 1, math.ceil((1 - tail) * reps) - 1)]


# --------------------------------------------------------------------------------------------- GF-M38-RT receipt timing

def month(origin, k):
    m = origin.month - 1 + k
    return origin.replace(year=origin.year + m // 12, month=m % 12 + 1)


def runway(cohort, delays, spec):
    """Month-end balances, first month-end below the floor, and receipts still pending at the horizon.

    Invoice i falls due mid-month (day 15) of month i // invoicesPerMonth and posts after its delay; each month's
    payments leave at its end, so the balance can only cross the floor on a month's last day."""
    a, origin, h = spec["cashAssumptions"], date.fromisoformat(cohort["origin"]), spec["horizonMonths"]
    posted = [(month(origin, i // a["invoicesPerMonth"]) + timedelta(days=14 + lag), value)
              for i, (value, lag) in enumerate(zip(cohort["invoiceMinor"], delays, strict=True))]
    closing, crossing = [], None
    for m in range(1, h + 1):
        end = month(origin, m)
        balance = cohort["openingMinor"] + sum(v for day, v in posted if day < end) - m * a["paymentsMinor"]
        closing.append(balance)
        if crossing is None and balance < a["thresholdMinor"]:
            crossing = (end - timedelta(days=1)).isoformat()
    pending = sum(v for day, v in posted if day >= month(origin, h))
    if closing[-1] + pending != cohort["openingMinor"] + sum(cohort["invoiceMinor"]) - h * a["paymentsMinor"]:
        raise AssertionError(f"{cohort['id']}: invoices, posted cash and pending receipts do not reconcile")
    return {"closingMinor": closing, "crossing": crossing, "pendingMinor": pending}


def ensemble_scores(outcomes, actual):
    """Exact scores of a weighted path ensemble: pairwise empirical CRPS, nearest-rank 10/50/90% bands, breach Brier."""
    n = sum(o["count"] for o in outcomes)
    h = len(actual["closingMinor"])
    crps = point = cover = width = Fraction(0)
    for m, truth in enumerate(actual["closingMinor"]):
        tally = Counter()
        for o in outcomes:
            tally[o["closingMinor"][m]] += o["count"]
        column = sorted(tally.items())
        absolute = sum(c * abs(x - truth) for x, c in column)
        spread = sum(c * d * abs(x - y) for x, c in column for y, d in column)
        crps += Fraction(absolute, n) - Fraction(spread, 2 * n * n)
        low, median, high = (nearest_rank(column, Fraction(q, 10)) for q in (1, 5, 9))
        point += abs(median - truth)
        cover += low <= truth <= high
        width += high - low
    p = Fraction(sum(o["count"] for o in outcomes if o["crossing"] is not None), n)
    return {"crpsMinor": crps / h, "medianAbsoluteErrorMinor": point / h, "coverage80": cover / h,
            "intervalWidthMinor": width / h, "breachProbability": p,
            "breachBrier": (p - (actual["crossing"] is not None)) ** 2,
            "uniqueOutcomePaths": len({(tuple(o["closingMinor"]), o["crossing"]) for o in outcomes})}


def check_receipt_timing(record, spec):
    """Recompute GF-M38-RT from its stored cohorts and outcome paths; returns the recomputed summary."""
    if (record["experimentId"], record["stage"]) != (spec["experimentId"], "final"):
        raise AssertionError("not the GF-M38-RT final attempt")
    final, draws = spec["population"]["final"], spec["draws"]
    observations, training = record["observations"], record["training"]
    if len(observations) != final["size"] or len(training) != spec["population"]["train"]["size"]:
        raise AssertionError("population sizes differ from the protocol")
    sampler, paths = Random(spec["sampleSeed"]), 0
    per_unit = {name: [] for name in ("dueDate", "pooled", "conditional")}
    for row in observations:
        cohort = row["cohort"]
        if runway(cohort, cohort["delays"], spec) != row["actual"]:
            raise AssertionError(f"{cohort['id']}: realised path differs from its cohort")
        paths += 1
        # The due-date ensemble is one zero-delay path; the bootstraps draw whole mature training blocks by seed.
        selections = {"dueDate": [tuple([0] * len(cohort["delays"]))]}
        for name, condition in (("pooled", None), ("conditional", cohort["condition"])):
            eligible = [t["delays"] for t in training
                        if t["availableOn"] < cohort["origin"] and condition in (None, t["condition"])]
            rng = Random(sampler.randrange(2 ** 32))
            selections[name] = [tuple(eligible[rng.randrange(len(eligible))]) for _ in range(draws)]
        for name, selection in selections.items():
            stored = row["predictions"][name]
            outcomes = stored["outcomes"]
            if Counter({tuple(o["delays"]): o["count"] for o in outcomes}) != Counter(selection) or \
                    len(outcomes) != len(set(selection)):
                raise AssertionError(f"{cohort['id']} {name}: stored delay blocks or multiplicities differ from the draws")
            for o in outcomes:
                if runway(cohort, o["delays"], spec) != {k: o[k] for k in ("closingMinor", "crossing", "pendingMinor")}:
                    raise AssertionError(f"{cohort['id']} {name}: outcome path differs from its delays")
                paths += o["count"]
            exact = ensemble_scores(outcomes, row["actual"])
            if set(stored["scores"]) != set(exact):
                raise AssertionError(f"{cohort['id']} {name}: score names differ")
            for key, value in exact.items():
                same(stored["scores"][key], value, f"{cohort['id']} {name} {key}")
            per_unit[name].append(exact)
    aggregates = {name: {key: sum(s[key] for s in rows) / len(rows) for key in rows[0]} for name, rows in per_unit.items()}
    for name, values in aggregates.items():
        if set(record["aggregates"][name]) != set(values):
            raise AssertionError(f"aggregates {name}: names differ")
        for key, value in values.items():
            same(record["aggregates"][name][key], value, f"aggregates {name} {key}")
    paired = {row["cohort"]["id"]: [c["crpsMinor"] - d["crpsMinor"]]
              for row, c, d in zip(observations, per_unit["conditional"], per_unit["dueDate"], strict=True)}
    boot = spec["bootstrap"]
    lower, upper = cluster_interval(paired, boot["replications"], boot["seed"], boot["level"])
    for key, value in (("lower", lower), ("upper", upper)):
        same(record["pairedCrpsInterval"][key], value, f"pairedCrpsInterval {key}")
    exact_metrics = {  # runway() refuses any path whose cash and receipts do not reconcile, so no break survives to here.
        "cash-or-receivable-breaks": 0, "scored-population-share": Fraction(len(observations), final["size"]),
        "conditional-crps-difference": sum(v for [v] in paired.values()) / len(paired),
        "conditional-breach-brier-difference": aggregates["conditional"]["breachBrier"] - aggregates["dueDate"]["breachBrier"],
    }
    metrics = {m["id"]: m for m in record["contract"]["metrics"]}
    if set(metrics) != set(exact_metrics):
        raise AssertionError("contract metric names differ")
    for key, value in exact_metrics.items():
        same(metrics[key]["value"], value, f"contract metric {key}")
    for stored, value in zip(metrics["conditional-crps-difference"]["interval"], (lower, upper), strict=True):
        same(stored, value, "contract conditional-crps-difference interval")
    outcomes = {}
    for c in spec["criteria"]:
        value = exact_metrics[c["metricId"]]
        if c["id"] == "conditional-crps-difference":  # Registered as the bootstrap bound, not the point estimate.
            ok = "passed" if upper < c["threshold"] else "failed" if lower > c["threshold"] else "inconclusive"
        else:
            ok = "passed" if {"eq": value == c["threshold"], "lte": value <= c["threshold"]}[c["operator"]] else "failed"
        outcomes[c["id"]] = ok
    status = "failed" if "failed" in outcomes.values() else "inconclusive" if "inconclusive" in outcomes.values() else "passed"
    if outcomes != record["contract"]["criterionOutcomes"] or status != record["status"] or \
            status != record["contract"]["states"]["computation"]:
        raise AssertionError(f"recorded outcome differs from the recomputed {status} {outcomes}")
    return {"paths": paths, "aggregates": sum(map(len, aggregates.values())), "status": status}


# -------------------------------------------------------------------------------------- GF-M49-FA forecast accuracy

def cash_gap(opening, path, weeks):
    """Funding gap (positive part of the lowest balance, opening included) and the first week closing below zero."""
    if len(path["collections"]) != weeks or len(path["payments"]) != weeks:
        raise AssertionError("unexpected cash horizon")
    balance, low, first = opening, opening, None
    for week, (inflow, outflow) in enumerate(zip(path["collections"], path["payments"], strict=True), 1):
        balance += inflow - outflow
        low = min(low, balance)
        if balance < 0 and first is None:
            first = week
    return max(0, -low), first


# Per-unit error field: its descriptive level summary and its baseline-wins entry.
LABELS = {"collectionWeeklyAbsErrorMean": ("collection-weekly-mae", "collections"),
          "paymentWeeklyAbsErrorMean": ("payment-weekly-mae", "payments"),
          "cashGapAbsError": ("cash-gap-abs-error", "cashGap")}


def check_forecast_accuracy(record, spec):
    """Recompute GF-M49-FA from its stored weekly ledgers; returns the recomputed summary."""
    if (record["experimentId"], record["stage"], record["attempt"]) != (spec["experimentId"], "final", 1):
        raise AssertionError("not the first GF-M49-FA final attempt")
    weeks, units = spec["horizon"]["weeks"], record["units"]
    paths, errors, shortfalls = 0, 0, 0
    by_entity = {key: {} for key in LABELS}
    level = {(m, key): [] for m in ("model", "baseline") for key in by_entity}
    wins = Counter()
    status = {side: Counter() for side in ("receivables", "payables")}
    # Per method: missed shortfalls, false alarms, first shortfall week right, alarms raised.
    detection = {m: [0, 0, 0, 0] for m in ("baseline", "model")}
    for u in units:
        opening = u["openingCashMinor"]
        actual, actual_week = cash_gap(opening, u["actual"], weeks)
        if actual != u["actualCashGapMinor"]:
            raise AssertionError(f"{u['id']}: stored actual cash gap differs from its weekly ledger")
        paths += 1
        shortfalls += actual > 0
        exact = {}
        for m in ("model", "baseline"):
            f = u[m]
            gap, week = cash_gap(opening, f, weeks)
            paths += 1
            if gap != f["cashGapMinor"] or abs(gap - actual) != f["cashGapAbsError"]:
                raise AssertionError(f"{u['id']} {m}: stored cash gap or its absolute error differs from the ledgers")
            errors += 1
            for flow, key, horizon in (("collections", "collectionWeeklyAbsErrorMean", "collectionHorizonError"),
                                       ("payments", "paymentWeeklyAbsErrorMean", "paymentHorizonError")):
                if f[horizon] != sum(f[flow]) - sum(u["actual"][flow]):
                    raise AssertionError(f"{u['id']} {m}: {horizon} differs from the weekly ledgers")
                exact[m, key] = Fraction(sum(abs(x - y) for x, y in zip(f[flow], u["actual"][flow], strict=True)), weeks)
                same(f[key], exact[m, key], f"{u['id']} {m} {key}")
            exact[m, "cashGapAbsError"] = abs(gap - actual)
            row = detection[m]
            row[0] += actual > 0 and gap == 0
            row[1] += actual == 0 and gap > 0
            row[2] += week is not None and week == actual_week
            row[3] += gap > 0
        for key, entities in by_entity.items():
            entities.setdefault(u["entity"], []).append(exact["model", key] - exact["baseline", key])
            wins[key] += exact["model", key] > exact["baseline", key]
            for m in ("model", "baseline"):
                level[m, key].append(exact[m, key])
        for side in status:
            status[side].update({k: int(v) for k, v in u["producerStatusMinor"][side].items()})
    population = record["population"]
    if (population["scored"], population["entities"], population["unitWeeks"]) != \
            (len(units), len(by_entity["cashGapAbsError"]), len(units) * weeks):
        raise AssertionError("population summary differs from the stored units")
    if hashlib.sha256(json.dumps(units, sort_keys=True, separators=(",", ":"), allow_nan=False).encode()).hexdigest() \
            != record["artifacts"]["unitRowsSha256"]:
        raise AssertionError("stored units differ from the digest recorded at run time")
    descriptive = record["descriptive"]
    if descriptive["actual-cash-gap-units"] != shortfalls:
        raise AssertionError("actual-cash-gap-units differs from the ledgers")
    for key, (label, wins_label) in LABELS.items():
        if descriptive["baseline-wins"][wins_label]["count"] != wins[key]:
            raise AssertionError(f"baseline-wins {wins_label} differs from the ledgers")
        for m in ("model", "baseline"):
            same(descriptive[label][m]["estimate"], sum(level[m, key]) / len(units), f"descriptive {label} {m}")
    for side, totals in status.items():
        if descriptive["producer-status-minor"][side] != dict(totals):
            raise AssertionError(f"producer-status-minor {side} differs from the stored units")
    boot, outcomes = spec["bootstrap"], {}
    metric_of = {"collection-weekly-mae-difference": ("collectionWeeklyAbsErrorMean", 1),
                 "payment-weekly-mae-difference": ("paymentWeeklyAbsErrorMean", 2),
                 "cash-gap-abs-error-difference": ("cashGapAbsError", 3)}
    for metric, (key, offset) in metric_of.items():
        stored = record["metrics"][metric]
        estimate = sum(map(sum, by_entity[key].values())) / len(units)
        lower, upper = cluster_interval(by_entity[key], boot["replications"], boot["seed"] + offset, boot["level"])
        for field, value in (("value", estimate), ("estimate", estimate), ("lower", lower), ("upper", upper)):
            same(stored[field] if field == "value" else stored["interval"][field], value, f"{metric} {field}")
        criterion = next(c for c in spec["criteria"] if c["metricId"] == metric)
        if criterion["operator"] != "interval_below_zero":
            raise AssertionError(f"{metric}: unexpected registered rule")
        outcomes[criterion["id"]] = "passed" if upper < 0 else "failed" if lower > 0 else "inconclusive"
    for criterion, outcome in outcomes.items():
        if record["decision"]["criteria"][criterion] != outcome:
            raise AssertionError(f"{criterion}: recorded {record['decision']['criteria'][criterion]}, recomputed {outcome}")
    return {"paths": paths, "absoluteErrors": errors, "shortfalls": shortfalls, "outcomes": outcomes,
            "detection": detection, "status": record["decision"]["status"]}


def protocol(name):
    return json.loads((EVALUATION / "protocols" / name).read_text())


class RetainedStudyRecomputation(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.receipt_spec = protocol("gfm38-receipt-timing-v1.json")
        cls.gap_spec = protocol("gfm49-forecast-accuracy-v1.json")

    def test_receipt_timing_paths_scores_and_aggregates_recompute(self):
        record = published("gfm38-receipt-timing")
        raw = (EVALUATION / "protocols" / "gfm38-receipt-timing-v1.json").read_bytes()
        self.assertEqual(record["protocolSha256"], hashlib.sha256(raw).hexdigest(), "registered protocol unchanged")
        summary = check_receipt_timing(record, self.receipt_spec)
        # 64 realised paths plus 64 x (1 due-date + 64 pooled + 64 conditional) weighted predictive paths.
        self.assertEqual(summary, {"paths": 8_320, "aggregates": 21, "status": "passed"})

    def test_forecast_accuracy_gaps_errors_and_intervals_recompute_and_stay_failed(self):
        summary = check_forecast_accuracy(published("gfm49-forecast-accuracy"), self.gap_spec)
        self.assertEqual((summary["paths"], summary["absoluteErrors"], summary["shortfalls"]), (6_324, 4_216, 426))
        self.assertEqual(summary["outcomes"], {"collection-accuracy": "passed", "payment-accuracy": "passed",
                                               "cash-gap-accuracy": "failed"})
        self.assertEqual(summary["status"], "failed")
        # Why it failed, from the stored weekly paths: [missed, false alarms, first shortfall week right, alarms] of
        # 426 real shortfalls. The model misses fewer but raises 116 more false alarms than due dates.
        self.assertEqual(summary["detection"], {"baseline": [316, 3, 75, 113], "model": [169, 119, 98, 376]})

    # Mutation guards: the recomputation must refuse detail and summary that disagree, independently of the digest.
    def test_a_changed_aggregate_is_refused(self):
        record = published("gfm38-receipt-timing")
        record["aggregates"]["conditional"]["crpsMinor"] += 0.01
        with self.assertRaisesRegex(AssertionError, "aggregates conditional crpsMinor"):
            check_receipt_timing(record, self.receipt_spec)

    def test_a_changed_path_value_is_refused(self):
        record = published("gfm38-receipt-timing")
        record["observations"][0]["predictions"]["pooled"]["outcomes"][0]["closingMinor"][1] += 1
        with self.assertRaisesRegex(AssertionError, "final-0 pooled: outcome path differs"):
            check_receipt_timing(record, self.receipt_spec)
        record = published("gfm49-forecast-accuracy")
        record["units"][0]["model"]["payments"][3] += 1
        with self.assertRaisesRegex(AssertionError, "w060@2025-01-02 model: paymentHorizonError differs"):
            check_forecast_accuracy(record, self.gap_spec)

    def test_a_changed_absolute_error_is_refused(self):
        record = published("gfm49-forecast-accuracy")
        record["units"][-1]["baseline"]["cashGapAbsError"] += 1
        with self.assertRaisesRegex(AssertionError, "baseline: stored cash gap or its absolute error differs"):
            check_forecast_accuracy(record, self.gap_spec)


if __name__ == "__main__":
    unittest.main()
