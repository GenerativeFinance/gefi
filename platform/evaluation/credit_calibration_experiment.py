"""GF-M06 credit calibration study (#119): registered protocol `protocols/gfm06-credit-calibration-v1.json`.

Question: when the scorecard assigns a group of loans a 10% probability of default, how often does default actually
occur within the 12-month horizon?

* Population: the explicit synthetic process `synthetic_loan_dgp.py` (no real borrowers or lenders).
* Model: `gefi_quant.credit_oracle.fit_scorecard` on the training partition only, then `score_borrower` per loan.
* Baseline: the default rate of the evaluated training loans, given to every loan.
* `development` stage: fit on the 2027-2028 training-lender loans, evaluate on their 2029 loans. It reads no
  held-out lender and nothing originated after 2029.
* `final` stage: fit on the 2027-2029 training-lender loans, evaluate later originations and held-out lenders, once
  per attempt, from a clean committed tree with the registered protocol. Attempts are appended and never overwritten.

Usage (from platform/):
  PYTHONPATH=evaluation:services/quant-engine python3 evaluation/credit_calibration_experiment.py --stage development
  PYTHONPATH=evaluation:services/quant-engine python3 evaluation/credit_calibration_experiment.py --stage final
PR-CI (reduced population, development partitions only):
  PYTHONPATH=evaluation:services/quant-engine python3 -m unittest evaluation/tests/test_credit_calibration_experiment.py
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
import subprocess
import sys
import time
from datetime import date
from fractions import Fraction as F
from pathlib import Path

import synthetic_loan_dgp as dgp

from gefi_quant import credit_oracle
from gefi_quant.cash import NumericalError
from gefi_quant.credit_oracle import evaluate_scorecard, fit_scorecard, logistic, score_borrower
from gefi_quant.forecast_common import text
from gefi_quant.glm_fit import fit_multinomial

HERE = Path(__file__).resolve().parent
PROTOCOL = HERE / "protocols" / "gfm06-credit-calibration-v1.json"
RESULTS = HERE / "results" / "gfm06-credit-calibration"
PRODUCER_FILES = ("gefi_quant/credit_oracle.py", "gefi_quant/glm_fit.py", "gefi_quant/cash.py",
                  "gefi_quant/reference_common.py", "gefi_quant/forecast_common.py")
QUANT = HERE.parent / "services" / "quant-engine"


def canonical(value) -> str:
    return json.dumps(value, sort_keys=True, separators=(",", ":"), allow_nan=False)


def sha256(data) -> str:
    return hashlib.sha256(data if isinstance(data, bytes) else data.encode()).hexdigest()


# ----------------------------------------------------------------------------- statistics

def wilson(defaults: int, n: int, z: float = 1.959963984540054):
    if n == 0:
        return None
    p = defaults / n
    centre = (p + z * z / (2 * n)) / (1 + z * z / n)
    half = z * math.sqrt(p * (1 - p) / n + z * z / (4 * n * n)) / (1 + z * z / n)
    return [max(0.0, centre - half), min(1.0, centre + half)]


def average_precision(pairs):
    """Step-wise AP over distinct scores, highest first; ties form one threshold (credit_oracle definition)."""
    positives = sum(y for _, y in pairs)
    if positives == 0:
        return None
    ordered = sorted(pairs, key=lambda t: -t[0])
    ap, tp, seen, last_recall, i = 0.0, 0, 0, 0.0, 0
    while i < len(ordered):
        j = i
        while j < len(ordered) and ordered[j][0] == ordered[i][0]:
            tp += ordered[j][1]
            j += 1
        seen = j
        recall = tp / positives
        ap += (recall - last_recall) * (tp / seen)
        last_recall, i = recall, j
    return ap


def brier(pairs):
    return math.fsum((p - y) ** 2 for p, y in pairs) / len(pairs)


def percentile(values, q):
    s = sorted(values)
    k = (len(s) - 1) * q
    lo, hi = math.floor(k), math.ceil(k)
    return s[lo] + (s[hi] - s[lo]) * (k - lo)


def bootstrap(rows, baseline, reps, seed, level):
    """Loan-level percentile intervals for Brier and PR-AUC differences (model - baseline)."""
    rng = random.Random(seed)
    n = len(rows)
    brier_d, ap_d = [], []
    for _ in range(reps):
        sample = [rows[rng.randrange(n)] for _ in range(n)]
        brier_d.append(brier([(r["pd"], r["y"]) for r in sample]) - brier([(baseline, r["y"]) for r in sample]))
        model_ap = average_precision([(r["pd"], r["y"]) for r in sample])
        base_ap = average_precision([(baseline, r["y"]) for r in sample])
        if model_ap is not None:
            ap_d.append(model_ap - base_ap)
    a = (1 - level) / 2
    return ({"lower": percentile(brier_d, a), "upper": percentile(brier_d, 1 - a), "replications": len(brier_d)},
            {"lower": percentile(ap_d, a), "upper": percentile(ap_d, 1 - a), "replications": len(ap_d)})


# ----------------------------------------------------------------------------- population

def in_range(day: str, bounds) -> bool:
    return bounds[0] <= day <= bounds[1]


def lenders_of(protocol, spec):
    parts = protocol["partitions"]
    return set(parts[spec["lenders"]]) if spec["lenders"] != "all" else set(protocol["dgp"]["lenders"])


def partition_of(protocol, stage, loan):
    """The single partition a loan belongs to in this stage, or None when the stage does not read it."""
    specs = protocol["partitions"][stage]
    found = [name for name, spec in specs.items() if isinstance(spec, dict) and "lenders" in spec
             and loan["lenderId"] in lenders_of(protocol, spec) and in_range(loan["originationDate"], spec["originated"])]
    if len(found) > 1:
        raise ValueError(f"partition overlap for {loan['loanId']}: {found}")
    return found[0] if found else None


def classify(protocol, loan):
    """eligibility, maturity and censoring per the registered rules: ('ineligible', reason) | 'immature' | 'censored' | 'evaluated'."""
    if loan["termMonths"] < protocol["outcome"]["horizonMonths"]:
        return "ineligible", "term_shorter_than_horizon"
    if any(loan["features"][f] is None for f in protocol["features"]["model"]):
        return "ineligible", "missing_required_feature"
    end = dgp.add_months(date.fromisoformat(loan["originationDate"]), protocol["outcome"]["horizonMonths"])
    if end > date.fromisoformat(protocol["labelMaturity"]["asOf"]):
        return "immature", None
    if loan["outcome"]["status"] == "censored":
        return "censored", None
    return "evaluated", None


def label(loan) -> int:
    return 1 if loan["outcome"]["status"] == "defaulted" else 0


def denominators(protocol, loans, stage):
    """Per partition: originated = ineligible + immature + censored + evaluated, with defaults and resolved immature loans."""
    table = {}
    for loan in loans:
        part = partition_of(protocol, stage, loan)
        if part is None:
            continue
        row = table.setdefault(part, {"originated": 0, "ineligible": {}, "immature": 0, "immatureDefaultedByAsOf": 0,
                                      "immatureRepaidByAsOf": 0, "censored": 0, "evaluated": 0, "defaults": 0})
        row["originated"] += 1
        kind, reason = classify(protocol, loan)
        if kind == "ineligible":
            row["ineligible"][reason] = row["ineligible"].get(reason, 0) + 1
        elif kind == "immature":
            row["immature"] += 1
            row["immatureDefaultedByAsOf"] += loan["outcome"]["status"] == "defaulted"
            row["immatureRepaidByAsOf"] += loan["outcome"]["status"] == "repaid"
        elif kind == "censored":
            row["censored"] += 1
        else:
            row["evaluated"] += 1
            row["defaults"] += label(loan)
    return dict(sorted(table.items()))


def denominator_violations(table):
    bad = 0
    for row in table.values():
        if row["originated"] != sum(row["ineligible"].values()) + row["immature"] + row["censored"] + row["evaluated"]:
            bad += 1
        elif row["defaults"] > row["evaluated"]:
            bad += 1
    return bad


# ----------------------------------------------------------------------------- producer calls

def training_row(loan):
    status = loan["outcome"]["status"]
    return {"loanId": loan["loanId"], "lenderId": loan["lenderId"], "originationDate": loan["originationDate"],
            "featuresObservedBy": loan["featuresObservedBy"], "defaulted": status == "defaulted",
            "defaultDate": loan["outcome"]["date"] if status == "defaulted" else None,
            "features": {k: str(v) for k, v in loan["features"].items()}}


def fit_config(protocol, rows):
    s = protocol["engine"]["fitSettings"]
    return {"id": "gfm06-study-scorecard", "version": protocol["version"], "horizonMonths": protocol["outcome"]["horizonMonths"],
            "defaultDefinition": protocol["outcome"]["id"],
            "features": [{"name": n, "required": True} for n in protocol["features"]["model"]],
            "ridge": s["ridge"], "maxIterations": s["maxIterations"], "tolerance": s["tolerance"],
            "evaluationDate": protocol["labelMaturity"]["asOf"], "rows": rows, "requestedAssurance": "none"}


def score_config(protocol, scorecard, loan):
    s = protocol["engine"]["scoringSettings"]
    return {"scorecard": scorecard, "currency": "USD", "minorDigits": 2, "requestedAssurance": "none",
            "applicant": {"id": loan["loanId"], "lenderId": loan["lenderId"], "decisionDate": loan["originationDate"],
                          "features": {k: {"value": str(v), "observedAt": loan["featuresObservedBy"], "sourceId": "synthetic-bureau"}
                                       for k, v in loan["features"].items()}},
            "lgd": dict(s["lgd"]), "ead": {"amountMinor": "100000", "status": "assumed", "sourceId": "gfm06-study-fixed-ead"},
            "policy": dict(s["policy"])}


def recompute(scorecard, loan, policy):
    """Independent recomputation of the producer's log-odds, PD, reason codes and escalations (exact rationals)."""
    z = F(scorecard["intercept"])
    terms = []
    for f in scorecard["features"]:
        value = F(str(loan["features"][f["name"]]))
        coef, ref = F(f["coefficient"]), F(f["reference"])
        z += coef * value
        terms.append({"feature": f["name"], "value": str(loan["features"][f["name"]]), "coefficient": f["coefficient"],
                      "reference": f["reference"], "coefficientTimesValue": text(coef * value),
                      "contribution": coef * (value - ref)})
    reasons = [{"feature": t["feature"], "logOddsContribution": text(t["contribution"])}
               for t in sorted(terms, key=lambda t: (-t["contribution"], t["feature"])) if t["contribution"] > 0][:4]
    pd = logistic(z)
    grey = F(policy["approveBelowPd"]) <= pd < F(policy["declineAtOrAbovePd"])
    return {"logOdds": text(z), "probabilityOfDefault": text(pd), "reasonCodes": reasons,
            "escalations": ["GREY_BAND_PD"] if grey else [], "terms": terms}


# ----------------------------------------------------------------------------- evaluation of one population

def summarise(protocol, rows, baseline, censored_pds, boot=None):
    edges = protocol["metrics"]["calibrationBands"]
    n, d = len(rows), sum(r["y"] for r in rows)
    pairs = [(r["pd"], r["y"]) for r in rows]
    bands = []
    for k, (lo, hi) in enumerate(zip(edges, edges[1:])):
        last = k == len(edges) - 2
        inside = [r for r in rows if lo <= r["pd"] < hi or (last and r["pd"] == hi)]
        cens = sum(1 for p in censored_pds if lo <= p < hi or (last and p == hi))
        dd = sum(r["y"] for r in inside)
        bands.append({"lower": lo, "upper": hi, "count": len(inside), "defaults": dd,
                      "meanPredicted": math.fsum(r["pd"] for r in inside) / len(inside) if inside else None,
                      "predictedDefaults": math.fsum(r["pd"] for r in inside),
                      "observedRate": dd / len(inside) if inside else None, "wilson95": wilson(dd, len(inside)),
                      "censoredInBand": cens,
                      "observedRateBounds": None if not inside else [dd / (len(inside) + cens), (dd + cens) / (len(inside) + cens)]})
    pr = []
    for t in protocol["metrics"]["precisionRecallThresholds"]:
        flagged = [r for r in rows if r["pd"] >= t]
        tp = sum(r["y"] for r in flagged)
        pr.append({"pdAtLeast": t, "flagged": len(flagged), "truePositives": tp,
                   "precision": tp / len(flagged) if flagged else None, "recall": tp / d if d else None})
    # Logistic recalibration (descriptive): y on logit(PD).
    logits = [[math.log(r["pd"] / (1 - r["pd"]))] for r in rows]
    recal = fit_multinomial(logits, [r["y"] for r in rows], 1, 0.0, 50, 1e-10) if 0 < d < n else None
    policy = protocol["engine"]["scoringSettings"]["policy"]
    approve = []
    for cut in (float(policy["approveBelowPd"]), 0.10, float(policy["declineAtOrAbovePd"])):
        ok = [r for r in rows if r["pd"] < cut]
        approve.append({"approveBelowPd": cut, "approvalRate": len(ok) / n, "badRateApproved": sum(r["y"] for r in ok) / len(ok) if ok else None,
                        "defaultsDeclinedShare": (d - sum(r["y"] for r in ok)) / d if d else None})
    out = {
        "loans": n, "defaults": d, "defaultRate": d / n, "censored": len(censored_pds),
        "defaultRateBounds": [d / (n + len(censored_pds)), (d + len(censored_pds)) / (n + len(censored_pds))],
        "meanPredicted": math.fsum(r["pd"] for r in rows) / n,
        "calibrationInTheLarge": math.fsum(r["pd"] for r in rows) / n - d / n,
        "brier": {"model": brier(pairs), "baseline": brier([(baseline, y) for _, y in pairs]),
                  "oracle": brier([(r["truth"], r["y"]) for r in rows])},
        "prAuc": {"model": average_precision(pairs), "baseline": average_precision([(baseline, y) for _, y in pairs])},
        "calibration": bands, "precisionRecall": pr, "approvalPolicy": approve,
        "recalibration": None if recal is None else {"status": recal["status"], "intercept": recal["coefficients"][0][0],
                                                     "slope": recal["coefficients"][0][1],
                                                     "standardErrors": recal["standardErrors"][0]},
    }
    out["brier"]["difference"] = out["brier"]["model"] - out["brier"]["baseline"]
    out["brier"]["skill"] = 1 - out["brier"]["model"] / out["brier"]["baseline"]
    out["prAuc"]["difference"] = None if out["prAuc"]["model"] is None else out["prAuc"]["model"] - out["prAuc"]["baseline"]
    band = next(b for b in bands if [b["lower"], b["upper"]] == protocol["metrics"]["tenPercentBand"])
    out["tenPercentBand"] = {**band, "error": None if band["count"] == 0 else band["observedRate"] - band["meanPredicted"],
                             "errorInterval": None if band["count"] == 0 else [band["wilson95"][0] - band["meanPredicted"],
                                                                               band["wilson95"][1] - band["meanPredicted"]]}
    if boot is not None:
        b_int, ap_int = bootstrap(rows, baseline, *boot)
        out["brier"]["differenceInterval"], out["prAuc"]["differenceInterval"] = b_int, ap_int
    return out


def by_group(protocol, rows, baseline, key):
    groups = {}
    for r in rows:
        groups.setdefault(r[key], []).append(r)
    return {g: {"loans": len(v), "defaults": sum(r["y"] for r in v), "defaultRate": sum(r["y"] for r in v) / len(v),
                "meanPredicted": math.fsum(r["pd"] for r in v) / len(v),
                "calibrationInTheLarge": math.fsum(r["pd"] for r in v) / len(v) - sum(r["y"] for r in v) / len(v),
                "brierModel": brier([(r["pd"], r["y"]) for r in v]), "brierBaseline": brier([(baseline, r["y"]) for r in v]),
                "prAucModel": average_precision([(r["pd"], r["y"]) for r in v])}
            for g, v in sorted(groups.items())}


# ----------------------------------------------------------------------------- canaries and cross-check

def canaries(protocol, scorecard, train_rows, loan):
    """Count the declared leakage and invalid-probability canaries that are NOT rejected."""
    undetected = 0

    def rejects(call, code):
        try:
            call()
        except NumericalError as error:
            return error.code == code
        return False

    base = [r for r in train_rows[:40]]
    defaulted = next(r for r in train_rows if r["defaulted"])
    on_default = dict(defaulted, loanId="canary-on-default", featuresObservedBy=defaulted["defaultDate"])
    current = next(r for r in train_rows if not r["defaulted"])
    after = dict(current, loanId="canary-after-decision", featuresObservedBy="2099-01-01")
    undetected += not rejects(lambda: fit_scorecard(fit_config(protocol, base + [on_default])), "POST_DEFAULT_FEATURE")
    undetected += not rejects(lambda: fit_scorecard(fit_config(protocol, base + [after])), "FEATURE_AFTER_DECISION")
    late = score_config(protocol, scorecard, loan)
    first = protocol["features"]["model"][0]
    late["applicant"]["features"][first]["observedAt"] = "2099-01-01"
    undetected += not rejects(lambda: score_borrower(late), "FEATURE_AFTER_DECISION")
    post = score_config(protocol, copy.deepcopy(scorecard), loan)
    post["scorecard"]["features"][0]["postOutcome"] = True
    undetected += not rejects(lambda: score_borrower(post), "POST_DEFAULT_FEATURE")
    for bad in ("1.2", "-0.1"):
        rows = [{"loanId": "c-train", "lenderId": "lender-x", "cohort": "train", "originationDate": "2027-01-01", "pd": "0.1",
                 "defaulted": False, "defaultDate": None, "featuresObservedBy": "2027-01-01", "group": "g"},
                {"loanId": "c-test", "lenderId": "lender-y", "cohort": "test", "originationDate": "2028-01-01", "pd": bad,
                 "defaulted": False, "defaultDate": None, "featuresObservedBy": "2028-01-01", "group": "g"}]
        undetected += not rejects(lambda: evaluate_scorecard(producer_eval_config(protocol, rows)), "INVALID_PROBABILITY")
    return undetected


def producer_eval_config(protocol, rows):
    return {"registration": {"id": protocol["id"] + "-" + protocol["version"], "registeredAt": protocol["registeredAt"],
                             "splitId": "heldOutLendersLater", "informationCutoff": protocol["labelMaturity"]["asOf"] + "T00:00:00Z",
                             "baselineId": protocol["baseline"]["id"],
                             "thresholds": {"tenPercentBandTolerance": "0.03"}},
            "labelWindowMonths": protocol["outcome"]["horizonMonths"], "evaluationDate": protocol["labelMaturity"]["asOf"],
            "calibrationEdges": [str(e) for e in protocol["metrics"]["calibrationBands"]],
            "approvalCutoffs": [protocol["engine"]["scoringSettings"]["policy"]["approveBelowPd"], "0.10",
                                protocol["engine"]["scoringSettings"]["policy"]["declineAtOrAbovePd"]],
            "rows": rows}


def producer_cross_check(protocol, train_scored, test_scored, harness):
    def row(r, cohort):
        return {"loanId": r["loanId"], "lenderId": r["lenderId"], "cohort": cohort, "originationDate": r["originationDate"],
                "pd": r["pdText"], "defaulted": bool(r["y"]), "defaultDate": r["defaultDate"],
                "featuresObservedBy": r["featuresObservedBy"], "group": r["channel"]}
    out = evaluate_scorecard(producer_eval_config(protocol, [row(r, "train") for r in train_scored] + [row(r, "test") for r in test_scored]))
    mismatches = []

    def close(name, a, b):
        if a is None or b is None:
            if a != b:
                mismatches.append(name)
        elif abs(float(a) - float(b)) > 1e-9:
            mismatches.append(name)
    close("loans", out["test"]["count"], harness["loans"])
    close("defaults", out["test"]["defaults"], harness["defaults"])
    close("brier", out["test"]["brier"], harness["brier"]["model"])
    close("prAuc", out["prAuc"], harness["prAuc"]["model"])
    for p, h in zip(out["calibration"], harness["calibration"]):
        close(f"band[{p['lower']},{p['upper']}).count", p["count"], h["count"])
        close(f"band[{p['lower']},{p['upper']}).observedRate", p["observedRate"], h["observedRate"])
    return mismatches, {"test": out["test"], "prAuc": out["prAuc"], "immatureExcluded": out["immatureExcluded"],
                        "approvalPolicy": out["approvalPolicy"], "bySubgroup": out["bySubgroup"]}


# ----------------------------------------------------------------------------- run

def apply_overrides(protocol, overrides):
    protocol = copy.deepcopy(protocol)
    for path, value in (overrides or {}).items():
        target = protocol
        keys = path.split(".")
        for k in keys[:-1]:
            target = target[k]
        target[keys[-1]] = value
    return protocol


def producer_identity():
    return {f: sha256((QUANT / f).read_bytes()) for f in PRODUCER_FILES}


def run(protocol, stage, *, overrides=None):
    protocol = apply_overrides(protocol, overrides)
    started, cpu0 = time.perf_counter(), time.process_time()
    loans = dgp.generate(protocol["dgp"])
    dataset_digest = dgp.population_digest(loans)
    by_id = {l["loanId"]: l for l in loans}
    table = denominators(protocol, loans, stage)
    evaluated = {}
    censored = {}
    for loan in loans:
        part = partition_of(protocol, stage, loan)
        if part is None:
            continue
        kind, _ = classify(protocol, loan)
        if kind == "evaluated":
            evaluated.setdefault(part, []).append(loan)
        elif kind == "censored":
            censored.setdefault(part, []).append(loan)

    # Fit on the training partition only.
    train_loans = evaluated.get("train", [])
    train_rows = [training_row(l) for l in train_loans]
    fitted = fit_scorecard(fit_config(protocol, train_rows))
    refit = fit_scorecard(fit_config(protocol, train_rows))
    reexecution = int(canonical(fitted) != canonical(refit))
    scorecard = fitted["scorecard"]
    baseline = sum(label(l) for l in train_loans) / len(train_loans)
    partition_violations = 0
    stage_parts = protocol["partitions"][stage]
    train_lenders = lenders_of(protocol, stage_parts["train"])
    partition_violations += sum(1 for l in train_loans if l["lenderId"] not in train_lenders
                                or not in_range(l["originationDate"], stage_parts["train"]["originated"]))
    partition_violations += int(fitted["trainingRows"] != len(train_loans))
    partition_violations += int(bool(set(fitted["lenders"]) & set(protocol["partitions"]["heldOutLenders"])))
    if scorecard is None:
        return {"stage": stage, "fit": fitted, "metrics": {"fit-unavailable-count": {"value": 1, "unit": "fits"}},
                "decision": {"status": "incomplete"}}

    policy = protocol["engine"]["scoringSettings"]["policy"]
    eval_parts = [p for p in evaluated if p != "train"]
    scored, trace_mismatches, invalid, examples = {}, 0, 0, {}
    for part in ["train"] + sorted(eval_parts):
        out_rows = []
        for i, loan in enumerate(sorted(evaluated[part], key=lambda l: l["loanId"])):
            if loan["featuresObservedBy"] > loan["originationDate"]:
                partition_violations += 1
            result = score_borrower(score_config(protocol, scorecard, loan))
            if part != "train" and i % 25 == 0:
                reexecution += int(canonical(result) != canonical(score_borrower(score_config(protocol, scorecard, loan))))
            mine = recompute(scorecard, loan, policy)
            if (result["logOdds"], result["probabilityOfDefault"], result["reasonCodes"], result["escalations"]) != \
                    (mine["logOdds"], mine["probabilityOfDefault"], mine["reasonCodes"], mine["escalations"]):
                trace_mismatches += 1
            pd = float(result["probabilityOfDefault"])
            if not (math.isfinite(pd) and 0 <= pd <= 1):
                invalid += 1
            out_rows.append({"loanId": loan["loanId"], "lenderId": loan["lenderId"], "channel": loan["channel"],
                             "originationDate": loan["originationDate"], "featuresObservedBy": loan["featuresObservedBy"],
                             "defaultDate": loan["outcome"]["date"] if label(loan) else None,
                             "pd": pd, "pdText": result["probabilityOfDefault"], "y": label(loan), "truth": loan["trueProbability"],
                             "result": result, "trace": mine})
        scored[part] = out_rows

    def censored_pds(part):
        return [float(score_borrower(score_config(protocol, scorecard, l))["probabilityOfDefault"]) for l in censored.get(part, [])]

    boot = (protocol["bootstrap"]["replications"], protocol["bootstrap"]["seed"], protocol["bootstrap"]["level"])
    populations = {}
    for part in sorted(eval_parts):
        populations[part] = summarise(protocol, scored[part], baseline, censored_pds(part), boot)
        populations[part]["byLender"] = by_group(protocol, scored[part], baseline, "lenderId")
        populations[part]["byChannel"] = by_group(protocol, scored[part], baseline, "channel")
    populations["train (in-sample)"] = summarise(protocol, scored["train"], baseline, censored_pds("train"))

    # Overlap checks across partitions.
    seen = {}
    for part, rows_ in scored.items():
        for r in rows_:
            if r["loanId"] in seen:
                partition_violations += 1
            seen[r["loanId"]] = part

    # Worked example: first loan by loanId in the first evaluated population with PD in the 10% band.
    example_part = "laterOrigination" if "laterOrigination" in scored else "validation"
    lo, hi = protocol["metrics"]["tenPercentBand"]
    ex = next((r for r in scored[example_part] if lo <= r["pd"] < hi), None)
    worked = None
    if ex is not None:
        loan = by_id[ex["loanId"]]
        worked = {"population": example_part, "loanId": ex["loanId"], "lenderId": ex["lenderId"], "channel": ex["channel"],
                  "decisionDate": loan["originationDate"], "featuresObservedBy": loan["featuresObservedBy"],
                  "intercept": scorecard["intercept"],
                  "terms": [{k: (text(v) if k == "contribution" else v) for k, v in t.items()} for t in ex["trace"]["terms"]],
                  "logOdds": {"recomputed": ex["trace"]["logOdds"], "producer": ex["result"]["logOdds"]},
                  "probabilityOfDefault": {"recomputed": ex["trace"]["probabilityOfDefault"], "producer": ex["result"]["probabilityOfDefault"]},
                  "reasonCodes": {"recomputed": ex["trace"]["reasonCodes"], "producer": ex["result"]["reasonCodes"]},
                  "escalations": ex["result"]["escalations"], "policyCandidate": ex["result"]["policyCandidate"],
                  "featureProvenance": ex["result"]["featureProvenance"],
                  "outcome": loan["outcome"], "label": ex["y"], "generatorTrueProbability": loan["trueProbability"]}

    cross_mismatches, producer_view = [], None
    if "heldOutLendersLater" in scored:
        cross_mismatches, producer_view = producer_cross_check(protocol, scored["train"], scored["heldOutLendersLater"],
                                                               populations["heldOutLendersLater"])
    undetected = canaries(protocol, scorecard, train_rows, train_loans[0])

    def interval_metric(part, key):
        p = populations.get(part)
        if p is None:
            return None
        value = p[key]["difference"]
        interval = p[key].get("differenceInterval")
        return {"value": value, "interval": interval}

    names = {"later": "laterOrigination", "held-out-lenders": "heldOutLenders"}
    if stage == "development":
        names = {"later": "validation", "held-out-lenders": None}
    metrics = {}
    for suffix, part in names.items():
        b = interval_metric(part, "brier") if part else None
        a = interval_metric(part, "prAuc") if part else None
        t = populations[part]["tenPercentBand"] if part else None
        metrics[f"brier-difference-{suffix}"] = {"value": None if b is None else b["value"], "unit": "squared probability",
                                                  "interval": None if b is None else b["interval"], "population": part}
        metrics[f"pr-auc-difference-{suffix}"] = {"value": None if a is None else a["value"], "unit": "average precision",
                                                   "interval": None if a is None else a["interval"], "population": part}
        metrics[f"ten-percent-band-error-{suffix}"] = {
            "value": None if not t or t["error"] is None else t["error"], "unit": "probability", "population": part,
            "interval": None if not t or t["errorInterval"] is None else {"lower": t["errorInterval"][0], "upper": t["errorInterval"][1]},
            "loans": None if not t else t["count"]}
    metrics.update({
        "invalid-probability-count": {"value": invalid, "unit": "loans"},
        "partition-violation-count": {"value": partition_violations, "unit": "violations"},
        "denominator-identity-violation-count": {"value": denominator_violations(table), "unit": "partitions"},
        "score-trace-mismatch-count": {"value": trace_mismatches, "unit": "loans"},
        "undetected-canary-count": {"value": undetected, "unit": "canaries"},
        "reexecution-mismatch-count": {"value": reexecution, "unit": "executions"},
        "producer-cross-check-mismatch-count": {"value": len(cross_mismatches) if producer_view is not None else None,
                                                "unit": "values", "mismatches": cross_mismatches},
        "fit-unavailable-count": {"value": int(fitted["computationStatus"] != "completed"), "unit": "fits"},
    })
    wall, cpu = time.perf_counter() - started, time.process_time() - cpu0
    result = {
        "experimentId": protocol["experimentId"], "protocolId": protocol["id"], "protocolVersion": protocol["version"],
        "protocolSha256": sha256(PROTOCOL.read_bytes()) if not overrides else None,
        "protocolCanonicalSha256": sha256(canonical(protocol)), "overrides": overrides or None,
        "stage": stage, "dataset": {"generator": protocol["dgp"]["version"], "seed": protocol["dgp"]["seed"], "loans": len(loans),
                                    "sha256": dataset_digest},
        "producer": {"module": protocol["engine"]["module"], "version": credit_oracle.VERSION, "files": producer_identity()},
        "denominators": table, "baseline": {"id": protocol["baseline"]["id"], "pd": baseline,
                                            "trainingLoans": len(train_loans), "trainingDefaults": sum(label(l) for l in train_loans)},
        "fit": {k: fitted[k] for k in ("fitStatus", "iterations", "trainingRows", "defaults", "immatureExcluded", "lenders",
                                       "trainingLogLoss", "standardErrors", "scorecard")},
        "populations": populations, "workedExample": worked, "producerCrossCheck": producer_view, "metrics": metrics,
        "runtime": {"wallSeconds": round(wall, 3), "cpuSeconds": round(cpu, 3),
                    "maxRssBytes": resource.getrusage(resource.RUSAGE_SELF).ru_maxrss * 1024},
        "scoresSha256": sha256(canonical([{"loanId": r["loanId"], "pd": r["pdText"], "y": r["y"]}
                                          for part in sorted(scored) for r in scored[part]])),
    }
    result["decision"] = decide(protocol, metrics, stage)
    return result


def decide(protocol, metrics, stage):
    outcomes = {}
    for c in protocol["criteria"]:
        m = metrics.get(c["metricId"])
        if m is None or m.get("value") is None:
            outcomes[c["id"]] = "not_evaluated_in_stage" if stage == "development" and m is not None and m.get("population") is None else "missing"
            continue
        op, t = c["operator"], c["threshold"]
        interval = m.get("interval")
        if op == "eq":
            outcomes[c["id"]] = "passed" if m["value"] == t else "failed"
        elif op in ("interval_below_zero", "interval_above_zero", "interval_within"):
            if interval is None:
                outcomes[c["id"]] = "missing"
            elif op == "interval_below_zero":
                outcomes[c["id"]] = "passed" if interval["upper"] < 0 else "failed" if interval["lower"] > 0 else "inconclusive"
            elif op == "interval_above_zero":
                outcomes[c["id"]] = "passed" if interval["lower"] > 0 else "failed" if interval["upper"] < 0 else "inconclusive"
            else:
                lo, hi = t
                outcomes[c["id"]] = ("passed" if lo <= interval["lower"] and interval["upper"] <= hi
                                     else "failed" if interval["lower"] > hi or interval["upper"] < lo else "inconclusive")
        else:
            raise ValueError(f"unknown operator {op}")
    values = set(outcomes.values())
    status = ("incomplete" if "missing" in values else "failed" if "failed" in values
              else "inconclusive" if "inconclusive" in values else "passed")
    if stage == "development":
        status = "development_" + status
    return {"status": status, "criteria": outcomes}


# ----------------------------------------------------------------------------- CLI

def git(*args):
    done = subprocess.run(["git", *args], cwd=HERE, capture_output=True, text=True)
    return done.stdout.strip() if done.returncode == 0 else ""


def next_attempt(folder, stage):
    pattern = re.compile(rf"{stage}-attempt-(\d+)\.json")
    numbers = [int(m.group(1)) for f in folder.iterdir() if (m := pattern.fullmatch(f.name))]
    return max(numbers, default=0) + 1


def main(argv=None):
    parser = argparse.ArgumentParser()
    parser.add_argument("--stage", choices=("development", "final"), required=True)
    args = parser.parse_args(argv)
    protocol = json.loads(PROTOCOL.read_text())
    dirty = git("status", "--porcelain", "--", ".", "../services/quant-engine")
    registered = git("log", "-1", "--format=%H", "--", str(PROTOCOL))
    if args.stage == "final":
        if protocol.get("registration") != "registered" or not registered:
            raise SystemExit("final holdout needs a registered, committed protocol")
        if dirty:
            raise SystemExit("final holdout needs a clean tree")
        if protocol["engine"]["version"] != credit_oracle.VERSION:
            raise SystemExit(f"protocol binds {protocol['engine']['version']}, code is {credit_oracle.VERSION}")
    RESULTS.mkdir(parents=True, exist_ok=True)
    attempt = next_attempt(RESULTS, args.stage)
    path = RESULTS / f"{args.stage}-attempt-{attempt}.json"
    result = run(protocol, args.stage)
    result.update({"attempt": attempt, "sourceRevision": git("rev-parse", "HEAD"), "treeDirty": bool(dirty),
                   "protocolCommit": registered or None,
                   "environment": {"python": platform.python_version(), "implementation": platform.python_implementation(),
                                   "platform": platform.platform()}})
    with path.open("x") as handle:
        handle.write(json.dumps(result, indent=1, sort_keys=True, allow_nan=False) + "\n")
    print(json.dumps({"path": str(path.relative_to(HERE.parent)), "status": result["decision"]["status"],
                      "criteria": result["decision"]["criteria"], "runtime": result["runtime"],
                      "tenPercentBand": {p: {k: v["tenPercentBand"][k] for k in ("count", "defaults", "meanPredicted", "observedRate", "wilson95")}
                                         for p, v in result["populations"].items()}}, indent=1))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
