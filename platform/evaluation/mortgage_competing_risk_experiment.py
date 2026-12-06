"""GF-M08 competing-risk study (#121): registered protocol `protocols/gfm08-mortgage-competing-risk-v1.json`.

Evaluates mortgage default and prepayment as competing terminal events, by origination vintage and servicer, on the
explicit synthetic process `synthetic_mortgage_dgp.py`.

* Model: `gefi_quant.mortgage_hazard.fit_hazards` on training loan-months only, then `project_mortgage` from each test
  loan's start month under the scenario matched to its realised rates and house prices.
* Baseline: constant monthly default and prepayment hazards estimated from the same training loan-months. It is
  projected through the same `project_mortgage`, with every slope set to 0.
* Observed incidence: Aalen-Johansen under right censoring. Accuracy: IPCW integrated Brier score per cause.
  Cash flows: expected investor cash against realised cash over observed loan-months.
* `development` stage: training servicers only. Fit on 2027-2028 vintages through 2028-12, evaluate the 2029 vintage
  through 2029-12. `final` stage: as registered, once per attempt, from a clean committed tree.

Usage (from platform/):
  PYTHONPATH=evaluation:services/quant-engine python3 evaluation/mortgage_competing_risk_experiment.py --stage development
  PYTHONPATH=evaluation:services/quant-engine python3 evaluation/mortgage_competing_risk_experiment.py --stage final
PR-CI (reduced population, development partitions only):
  PYTHONPATH=evaluation:services/quant-engine python3 -m unittest evaluation/tests/test_mortgage_competing_risk_experiment.py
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
import time
from fractions import Fraction as F
from pathlib import Path

import synthetic_mortgage_dgp as dgp

from gefi_quant import mortgage_hazard
from gefi_quant.cash import NumericalError
from gefi_quant.forecast_common import text
from gefi_quant.mortgage_hazard import evaluate_hazards, fit_hazards, project_mortgage

HERE = Path(__file__).resolve().parent
PROTOCOL = HERE / "protocols" / "gfm08-mortgage-competing-risk-v1.json"
RESULTS = HERE / "results" / "gfm08-mortgage-competing-risk"
QUANT = HERE.parent / "services" / "quant-engine"
PRODUCER_FILES = ("gefi_quant/mortgage_hazard.py", "gefi_quant/glm_fit.py", "gefi_quant/cash.py",
                  "gefi_quant/reference_common.py", "gefi_quant/forecast_common.py")
CASH = ("interest", "scheduledPrincipal", "prepaidPrincipal", "recovery")
POPULATION_SUFFIX = {"laterVintages": "later-vintages", "heldOutServicers": "held-out-servicers", "futureTime": "future-time"}


def canonical(value) -> str:
    return json.dumps(value, sort_keys=True, separators=(",", ":"), allow_nan=False)


def sha256(data) -> str:
    return hashlib.sha256(data if isinstance(data, bytes) else data.encode()).hexdigest()


def percentile(values, q):
    s = sorted(values)
    k = (len(s) - 1) * q
    lo, hi = math.floor(k), math.ceil(k)
    return s[lo] + (s[hi] - s[lo]) * (k - lo)


# ----------------------------------------------------------------------------- partitions and outcomes

def stage_spec(protocol, stage):
    return protocol["partitions"][stage]


def in_spec(protocol, spec, loan):
    servicers = protocol["partitions"][spec["servicers"]] if isinstance(spec["servicers"], str) else spec["servicers"]
    return loan["servicerId"] in servicers and spec["vintages"][0] <= loan["vintage"] <= spec["vintages"][1]


def outcome(loan, start_index, horizon, last_index):
    """Months after `start_index`: (X, cause) with cause in {default, prepaid, None}; X = event month or last month observed.

    A record with status `censored` at month k means its outcome is unknown, so the loan was observed through k - 1.
    Records after `last_index` (the stage's as-of or information cutoff) are not read. Follow-up is capped at `horizon`.
    """
    observed, cause = 0, None
    for rec in loan["history"]:
        idx = dgp.month_index(rec["period"])
        if idx <= start_index:
            continue
        if idx > last_index:
            break
        k = idx - start_index
        if k > horizon:
            break
        if rec["status"] == "censored":
            break
        observed = k
        if rec["status"] in ("default", "prepaid"):
            cause = rec["status"]
            break
    return observed, cause


def start_record(loan, start_index):
    return next((r for r in loan["history"] if dgp.month_index(r["period"]) == start_index), None)


def build_population(protocol, stage, name, loans, market, hpi):
    """Loans in a test partition with their start month, projection inputs and observed outcome."""
    spec = stage_spec(protocol, stage)[name]
    horizon = protocol["horizonMonths"]
    last = dgp.month_index(spec["observedThrough"])
    members, excluded = [], {}
    for loan in loans:
        if not in_spec(protocol, spec, loan):
            continue
        start = dgp.month_index(loan["originationPeriod"]) if spec["start"] == "origination" else dgp.month_index(spec["start"])
        rec = start_record(loan, start)
        if rec is None or rec["status"] != "current":
            reason = "not_observed_current_at_start"
            excluded[reason] = excluded.get(reason, 0) + 1
            continue
        x, cause = outcome(loan, start, horizon, last)
        members.append({"loan": loan, "start": start, "age0": rec["age"], "X": x, "cause": cause})
    return members, excluded


def strip_for_fit(loan, cutoff_index):
    """Loan-month records the fit reads: age >= 1 (the origination month is not at risk), period <= cutoff."""
    hist = [{"period": r["period"], "status": r["status"], "age": str(r["age"]), "ltv": r["ltv"], "incentive": r["incentive"]}
            for r in loan["history"] if r["age"] >= 1 and dgp.month_index(r["period"]) <= cutoff_index]
    return {"loanId": loan["loanId"], "servicerId": loan["servicerId"], "vintage": loan["vintage"], "history": hist}


# ----------------------------------------------------------------------------- producer configs

def fit_config(protocol, loans):
    s = protocol["engine"]["fitSettings"]
    return {"id": "gfm08-study-hazards", "version": protocol["version"], "terms": ["age", "ltv", "incentive"],
            "ridge": s["ridge"], "maxIterations": s["maxIterations"], "tolerance": s["tolerance"], "loans": loans,
            "requestedAssurance": "none"}


def baseline_model(fitted, version):
    n = fitted["outcomeCounts"]
    zero = {"age": "0", "ltv": "0", "incentive": "0"}
    return {"id": "gfm08-study-constant-hazard", "version": version,
            "default": {"intercept": text(F(math.log(n["default"] / n["current"]))), **zero},
            "prepay": {"intercept": text(F(math.log(n["prepaid"] / n["current"]))), **zero}}


def matched_scenario(protocol, member, market, hpi, last_index, severity):
    """Constant market rate and geometric HPI drift that match the realised path over the loan's projection window."""
    loan, start, horizon = member["loan"], member["start"], protocol["horizonMonths"]
    end = min(start + horizon, last_index)
    rates = [market[i] for i in range(start + 1, end + 1)] or [market[start]]
    series = hpi[loan["region"]]
    span = max(1, end - 1 - start)
    drift = (series[min(end - 1, max(series))] / series[start]) ** (1 / span) - 1 if end - 1 > start else 0.0
    return {"id": "matched-realised-path", "marketRatePercent": f"{sum(rates) / len(rates):.3f}", "rateShockBp": 0,
            "hpiShockPercent": "0", "hpiMonthlyChangePercent": f"{drift * 100:.6f}", "lossSeverity": severity}


def project_config(protocol, member, model, scenario):
    loan = member["loan"]
    age0 = member["age0"]
    _, balances, _ = dgp.schedule(loan["balanceMinor"], F(loan["noteRatePercent"]), loan["termMonths"])
    return {"loan": {"id": loan["loanId"], "servicerId": loan["servicerId"], "vintage": loan["vintage"], "currency": "USD",
                     "minorDigits": 2, "balanceMinor": str(balances[age0]), "noteRatePercent": loan["noteRatePercent"],
                     "remainingTermMonths": loan["termMonths"] - age0, "loanAgeMonths": age0,
                     "propertyValueMinor": str(max(1, round(loan["propertyValueMinor"] * member["hpiRatio"])))},
            "model": model, "scenario": scenario, "horizonMonths": protocol["horizonMonths"], "requestedAssurance": "none"}


# ----------------------------------------------------------------------------- estimators

def aalen_johansen(rows, horizon):
    """Observed all-cause survival and cause-specific cumulative incidence by month (right-censored, discrete time).

    rows: (X, cause). A loan is at risk in month t when X >= t; it leaves the risk set after month X, with an event if
    cause is set, otherwise censored (observed through X only).
    """
    last = [0] * (horizon + 2)
    deaths = {"default": [0] * (horizon + 1), "prepaid": [0] * (horizon + 1)}
    for x, cause in rows:
        last[x] += 1
        if cause is not None:
            deaths[cause][x] += 1
    at_risk, remaining = [0] * (horizon + 2), len(rows)
    for t in range(1, horizon + 1):
        remaining -= last[t - 1]
        at_risk[t] = remaining
    s, cif = 1.0, {"default": 0.0, "prepaid": 0.0}
    out = []
    for t in range(1, horizon + 1):
        n = at_risk[t]
        d, p = deaths["default"][t], deaths["prepaid"][t]
        if n:
            cif["default"] += s * d / n
            cif["prepaid"] += s * p / n
            s *= 1 - (d + p) / n
        out.append({"month": t, "atRisk": n, "defaults": d, "prepays": p,
                    "survival": s, "cumulativeDefault": cif["default"], "cumulativePrepay": cif["prepaid"]})
    return out


def censoring_survival(rows, horizon):
    """G(t) = P(still observed through month t): Kaplan-Meier of the censoring time, events treated as non-censoring.

    A loan with (X, None) and X < horizon was censored entering month X + 1; it was under observation at the start of
    that month, as were all loans with X >= X + 1.
    """
    ends = [0] * (horizon + 2)
    lost = [0] * (horizon + 2)
    for x, cause in rows:
        ends[x] += 1
        if cause is None and x < horizon:
            lost[x + 1] += 1
    g, out, beyond = 1.0, [1.0], len(rows)
    for t in range(1, horizon + 1):
        beyond -= ends[t - 1]                      # loans with X >= t
        under = beyond + lost[t]                   # plus loans censored entering month t
        if under:
            g *= 1 - lost[t] / under
        out.append(g)
    return out


def ipcw_contributions(rows, preds, g, horizon, floor, cause):
    """Per-loan integrated Brier contribution for `cause` over months with G(t) >= floor."""
    months = [t for t in range(1, horizon + 1) if g[t] >= floor]
    key = "cumulativeDefault" if cause == "default" else "cumulativePrepay"
    contributions = []
    for (x, c), pred in zip(rows, preds):
        total = 0.0
        for t in months:
            f = pred[t - 1][key]
            if c is not None and x <= t:
                total += ((1.0 if c == cause else 0.0) - f) ** 2 / g[x]
            elif x >= t:
                total += f * f / g[t]
        contributions.append(total / len(months) if months else 0.0)
    return contributions, months


def complete_case(test, horizons):
    """The complete-case rule of mortgage_hazard.evaluate_hazards, for the producer cross-check."""
    out = {}
    for h in horizons:
        inc, cens = [], 0
        for t in test:
            if t["last"] in ("default", "prepaid") and t["months"] <= h:
                o = t["last"]
            elif t["months"] >= h:
                o = "surviving"
            else:
                cens += 1
                continue
            inc.append((t["pred"][h], o))
        out[h] = {"included": len(inc), "censoredBeforeHorizon": cens,
                  "brierDefault": sum((p[0] - (o == "default")) ** 2 for p, o in inc) / len(inc) if inc else None,
                  "brierPrepay": sum((p[1] - (o == "prepaid")) ** 2 for p, o in inc) / len(inc) if inc else None}
    return out


# ----------------------------------------------------------------------------- reconciliation

def reconcile(result):
    """Count violations: S + CIF_d + CIF_p = 1, CIF increments = S(t-1) x hazard, monotone CIFs, cash components add up."""
    bad, prev = 0, {"survival": F(1), "cumulativeDefault": F(0), "cumulativePrepay": F(0)}
    tol = F(1, 10 ** 11)
    for p in result["periods"]:
        s, cd, cp = F(p["survival"]), F(p["cumulativeDefault"]), F(p["cumulativePrepay"])
        hd, hp = F(p["defaultHazard"]), F(p["prepayHazard"])
        if abs(s + cd + cp - 1) > tol:
            bad += 1
        if abs((cd - prev["cumulativeDefault"]) - prev["survival"] * hd) > tol or abs((cp - prev["cumulativePrepay"]) - prev["survival"] * hp) > tol:
            bad += 1
        if cd < prev["cumulativeDefault"] or cp < prev["cumulativePrepay"] or s > prev["survival"] or s < 0:
            bad += 1
        flows = p["cashFlowsMinor"]
        if abs(int(p["investorCashMinor"]) - sum(int(flows[k]) for k in CASH)) > 2:
            bad += 1
        if abs(int(flows["defaultedBalance"]) - int(flows["recovery"]) - int(flows["loss"])) > 2:
            bad += 1
        prev = {"survival": s, "cumulativeDefault": cd, "cumulativePrepay": cp}
    return bad


# ----------------------------------------------------------------------------- evaluation

def evaluate_population(protocol, members, preds_model, preds_base, cash_actual, boot):
    horizon = protocol["horizonMonths"]
    rows = [(m["X"], m["cause"]) for m in members]
    aj = aalen_johansen(rows, horizon)
    g = censoring_survival(rows, horizon)
    floor = protocol["metrics"]["ipcwFloor"]
    out = {"loans": len(members),
           "defaults": sum(1 for _, c in rows if c == "default"), "prepays": sum(1 for _, c in rows if c == "prepaid"),
           "censoredBeforeHorizon": sum(1 for x, c in rows if c is None and x < horizon),
           "survivedHorizon": sum(1 for x, c in rows if c is None and x >= horizon)}
    out["eventsByHorizon"] = {str(h): {"defaults": sum(1 for x, c in rows if c == "default" and x <= h),
                                       "prepays": sum(1 for x, c in rows if c == "prepaid" and x <= h),
                                       "censoredBefore": sum(1 for x, c in rows if c is None and x < h),
                                       "atRisk": aj[h - 1]["atRisk"]} for h in protocol["horizons"]}
    out["ajIdentityViolations"] = sum(1 for a in aj if abs(a["survival"] + a["cumulativeDefault"] + a["cumulativePrepay"] - 1) > 1e-12)
    out["censoringSurvival"] = {str(h): g[h] for h in protocol["horizons"]}

    def mean_pred(preds, h, key):
        return math.fsum(p[h - 1][key] for p in preds) / len(preds)

    cal = {}
    for h in protocol["horizons"]:
        a = aj[h - 1]
        cal[str(h)] = {"observed": {"survival": a["survival"], "cumulativeDefault": a["cumulativeDefault"], "cumulativePrepay": a["cumulativePrepay"]},
                       "model": {k: mean_pred(preds_model, h, k) for k in ("survival", "cumulativeDefault", "cumulativePrepay")},
                       "baseline": {k: mean_pred(preds_base, h, k) for k in ("survival", "cumulativeDefault", "cumulativePrepay")}}
    out["byHorizon"] = cal

    ibs = {}
    contrib = {}
    for cause in ("default", "prepaid"):
        cm, months = ipcw_contributions(rows, preds_model, g, horizon, floor, cause)
        cb, _ = ipcw_contributions(rows, preds_base, g, horizon, floor, cause)
        contrib[cause] = (cm, cb)
        ibs[cause] = {"model": math.fsum(cm) / len(cm), "baseline": math.fsum(cb) / len(cb),
                      "months": [months[0], months[-1]] if months else None, "monthCount": len(months)}
        ibs[cause]["difference"] = ibs[cause]["model"] - ibs[cause]["baseline"]
    out["integratedBrier"] = ibs

    # Cash flows over observed loan-months (unbiased under censoring independent of the loan's events).
    pm = [c["model"] for c in cash_actual]
    pb = [c["baseline"] for c in cash_actual]
    ac = [c["actual"] for c in cash_actual]
    cash = {}
    for h in protocol["horizons"]:
        sm = sum(x[h] for x in pm); sb = sum(x[h] for x in pb); sa = sum(x[h] for x in ac)
        cash[str(h)] = {"actualMinor": sa, "modelMinor": sm, "baselineMinor": sb,
                        "modelRelativeError": (sm - sa) / sa, "baselineRelativeError": (sb - sa) / sa}
    comp = {}
    for k in CASH:
        sa = sum(c["components"]["actual"][k] for c in cash_actual)
        sm = sum(c["components"]["model"][k] for c in cash_actual)
        sb = sum(c["components"]["baseline"][k] for c in cash_actual)
        comp[k] = {"actualMinor": sa, "modelMinor": sm, "baselineMinor": sb,
                   "modelRelativeError": (sm - sa) / sa if sa else None, "baselineRelativeError": (sb - sa) / sa if sa else None}
    out["cashFlows"] = {"cumulativeByHorizon": cash, "componentsAtHorizon": comp, "loanMonthsObserved": sum(min(x, horizon) for x, _ in rows)}
    H = horizon
    out["cashFlows"]["absErrorDifference"] = abs(cash[str(H)]["modelRelativeError"]) - abs(cash[str(H)]["baselineRelativeError"])

    if boot is not None:
        reps, seed, level = boot
        rng = random.Random(seed)
        n = len(members)
        draws = {"ibsDefault": [], "ibsPrepay": [], "cash": [], **{f"cal{h}{k}": [] for h in protocol["horizons"] for k in ("d", "p")},
                 **{f"aj{h}{k}": [] for h in protocol["horizons"] for k in ("d", "p")}}
        for _ in range(reps):
            idx = [rng.randrange(n) for _ in range(n)]
            draws["ibsDefault"].append(sum(contrib["default"][0][i] - contrib["default"][1][i] for i in idx) / n)
            draws["ibsPrepay"].append(sum(contrib["prepaid"][0][i] - contrib["prepaid"][1][i] for i in idx) / n)
            sa = sum(ac[i][H] for i in idx)
            draws["cash"].append(abs(sum(pm[i][H] for i in idx) - sa) / sa - abs(sum(pb[i][H] for i in idx) - sa) / sa)
            ajb = aalen_johansen([rows[i] for i in idx], horizon)
            for h in protocol["horizons"]:
                md = sum(preds_model[i][h - 1]["cumulativeDefault"] for i in idx) / n
                mp = sum(preds_model[i][h - 1]["cumulativePrepay"] for i in idx) / n
                draws[f"aj{h}d"].append(ajb[h - 1]["cumulativeDefault"]); draws[f"aj{h}p"].append(ajb[h - 1]["cumulativePrepay"])
                draws[f"cal{h}d"].append(md - ajb[h - 1]["cumulativeDefault"]); draws[f"cal{h}p"].append(mp - ajb[h - 1]["cumulativePrepay"])
        a = (1 - level) / 2

        def iv(key):
            return {"lower": percentile(draws[key], a), "upper": percentile(draws[key], 1 - a), "replications": reps}
        ibs["default"]["differenceInterval"] = iv("ibsDefault")
        ibs["prepaid"]["differenceInterval"] = iv("ibsPrepay")
        out["cashFlows"]["absErrorDifferenceInterval"] = iv("cash")
        for h in protocol["horizons"]:
            cal[str(h)]["observedInterval"] = {"cumulativeDefault": iv(f"aj{h}d"), "cumulativePrepay": iv(f"aj{h}p")}
            cal[str(h)]["modelErrorInterval"] = {"cumulativeDefault": iv(f"cal{h}d"), "cumulativePrepay": iv(f"cal{h}p")}
    for h in protocol["horizons"]:
        c = cal[str(h)]
        c["modelError"] = {k: c["model"][k] - c["observed"][k] for k in ("cumulativeDefault", "cumulativePrepay")}
        c["baselineError"] = {k: c["baseline"][k] - c["observed"][k] for k in ("cumulativeDefault", "cumulativePrepay")}
    return out


def subgroup(protocol, members, preds_model, preds_base, cash_actual, key):
    groups = {}
    for i, m in enumerate(members):
        groups.setdefault(m["loan"][key], []).append(i)
    out = {}
    for g, idx in sorted(groups.items()):
        out[g] = evaluate_population(protocol, [members[i] for i in idx], [preds_model[i] for i in idx],
                                     [preds_base[i] for i in idx], [cash_actual[i] for i in idx], None)
        for k in ("eventsByHorizon", "censoringSurvival"):
            out[g].pop(k, None)
    return out


# ----------------------------------------------------------------------------- canaries

def canaries(protocol, train_loans):
    undetected = 0

    def rejects(call, code):
        try:
            call()
        except NumericalError as error:
            return error.code == code
        return False

    base = [l for l in train_loans if any(r["status"] == "default" for r in l["history"])][:3] + \
           [l for l in train_loans if any(r["status"] == "prepaid" for r in l["history"])][:3] + train_loans[:6]
    seen, sample = set(), []
    for l in base:
        if l["loanId"] not in seen:
            seen.add(l["loanId"]); sample.append(l)
    victim = copy.deepcopy(next(l for l in sample if l["history"][-1]["status"] == "default"))
    after = dict(victim["history"][-1], period=dgp.period_of(dgp.month_index(victim["history"][-1]["period"]) + 1), status="current")
    victim["history"].append(after)
    undetected += not rejects(lambda: fit_hazards(fit_config(protocol, [v if v["loanId"] != victim["loanId"] else victim for v in sample])), "EVENT_AFTER_TERMINAL")
    gap = copy.deepcopy(next(l for l in sample if len(l["history"]) > 3))
    del gap["history"][1]
    undetected += not rejects(lambda: fit_hazards(fit_config(protocol, [v if v["loanId"] != gap["loanId"] else gap for v in sample])), "NON_CONSECUTIVE_PERIODS")
    quiet = [{**l, "history": [r for r in l["history"] if r["status"] == "current"][:3]} for l in sample]
    undetected += not rejects(lambda: fit_hazards(fit_config(protocol, [q for q in quiet if q["history"]])), "EVENT_CLASS_ABSENT")

    def ev(test_pred, train_servicer="S1", test_history=None):
        return {"registration": {"id": "canary", "registeredAt": protocol["registeredAt"], "splitId": "canary",
                                 "informationCutoff": "2029-12-31T00:00:00Z", "baselineId": "canary", "thresholds": {"x": "0"}},
                "split": {"testVintagesFrom": "2030", "testServicers": ["S5"], "testPeriodsFrom": "2030-01"}, "horizons": [12, 24],
                "loans": [{"loanId": "c-train", "servicerId": train_servicer, "vintage": "2027", "cohort": "train", "predicted": None,
                           "history": [{"period": "2027-01", "status": "current"}, {"period": "2027-02", "status": "current"}]},
                          {"loanId": "c-test", "servicerId": "S1", "vintage": "2030", "cohort": "test", "predicted": test_pred,
                           "history": test_history or [{"period": "2030-01", "status": "current"}, {"period": "2030-02", "status": "current"}]}],
                "cashFlows": []}
    ok = {"12": {"default": "0.1", "prepay": "0.2"}, "24": {"default": "0.2", "prepay": "0.3"}}
    undetected += not rejects(lambda: evaluate_hazards(ev(ok, train_servicer="S5")), "SPLIT_LEAKAGE")
    undetected += not rejects(lambda: evaluate_hazards(ev({"12": {"default": "0.6", "prepay": "0.5"}, "24": {"default": "0.6", "prepay": "0.5"}})), "DOUBLE_ALLOCATION")
    undetected += not rejects(lambda: evaluate_hazards(ev({"12": {"default": "0.2", "prepay": "0.2"}, "24": {"default": "0.1", "prepay": "0.3"}})), "CUMULATIVE_DECREASE")
    undetected += not rejects(lambda: evaluate_hazards(ev(ok, test_history=[{"period": "2030-01", "status": "default"},
                                                                         {"period": "2030-02", "status": "current"}])), "EVENT_AFTER_TERMINAL")
    return undetected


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


def run(protocol, stage, *, overrides=None):
    protocol = apply_overrides(protocol, overrides)
    started, cpu0 = time.perf_counter(), time.process_time()
    loans, market, hpi = dgp.generate(protocol["dgp"])
    dataset_digest = dgp.population_digest(loans)
    spec = stage_spec(protocol, stage)
    horizon = protocol["horizonMonths"]

    # Training loan-months: training servicers and vintages, months through the information cutoff only.
    train_spec = spec["train"]
    cutoff = dgp.month_index(train_spec["observedThrough"])
    train_loans = [strip_for_fit(l, cutoff) for l in loans if in_spec(protocol, train_spec, l)]
    without_months = sum(1 for l in train_loans if not l["history"])  # originated in the cutoff month: no month at risk yet
    train_loans = [l for l in train_loans if l["history"]]
    fitted = fit_hazards(fit_config(protocol, train_loans))
    refit = fit_hazards(fit_config(protocol, train_loans))
    reexecution = int(canonical(fitted) != canonical(refit))
    expected_months = sum(1 for l in train_loans for r in l["history"] if r["status"] != "censored")
    expected_censored = sum(1 for l in train_loans for r in l["history"] if r["status"] == "censored")
    censoring_violations = int(fitted["loanMonths"] != expected_months) + int(fitted["censoredMonthsExcluded"] != expected_censored)
    split_violations = 0
    held_out = set(protocol["partitions"]["heldOutServicers"])
    split_violations += len(set(fitted["servicers"]) & held_out)
    split_violations += sum(1 for l in train_loans for r in l["history"] if dgp.month_index(r["period"]) > cutoff)
    split_violations += sum(1 for v in fitted["vintages"] if not train_spec["vintages"][0] <= v <= train_spec["vintages"][1])
    # Nothing after a terminal event in the data the study reads.
    for l in loans:
        statuses = [r["status"] for r in l["history"]]
        terminal = [i for i, s in enumerate(statuses) if s in ("default", "prepaid", "censored")]
        if terminal and terminal[0] != len(statuses) - 1:
            censoring_violations += 1
    if fitted["model"] is None:
        return {"stage": stage, "fit": fitted, "metrics": {"fit-unavailable-count": {"value": 1, "unit": "fits"}}, "decision": {"status": "incomplete"}}
    model = fitted["model"]
    base = baseline_model(fitted, protocol["version"])
    # Loss severity for the projections: the mean realised severity of training defaults.
    sev_values = []
    for l in loans:
        if in_spec(protocol, train_spec, l):
            last = l["history"][-1]
            if last["status"] == "default" and dgp.month_index(last["period"]) <= cutoff:
                sev_values.append(F(last["cashMinor"]["loss"], last["openingBalanceMinor"]))
    severity = text(sum(sev_values, F(0)) / len(sev_values))[:8]

    populations, details, reconciliation, examples = {}, {}, 0, {}
    test_names = [n for n in spec if n != "train" and isinstance(spec[n], dict)]
    boot = (protocol["bootstrap"]["replications"], protocol["bootstrap"]["seed"], protocol["bootstrap"]["level"])
    for name in test_names:
        members, excluded = build_population(protocol, stage, name, loans, market, hpi)
        last = dgp.month_index(spec[name]["observedThrough"])
        preds_m, preds_b, cash_rows = [], [], []
        for i, m in enumerate(members):
            loan = m["loan"]
            m["hpiRatio"] = hpi[loan["region"]][m["start"]] / hpi[loan["region"]][dgp.month_index(loan["originationPeriod"])]
            scen = matched_scenario(protocol, m, market, hpi, last, severity)
            rm = project_mortgage(project_config(protocol, m, model, scen))
            rb = project_mortgage(project_config(protocol, m, base, scen))
            if i % 25 == 0:
                reexecution += int(canonical(rm) != canonical(project_mortgage(project_config(protocol, m, model, scen))))
            reconciliation += reconcile(rm) + reconcile(rb)
            pm = [{"survival": float(p["survival"]), "cumulativeDefault": float(p["cumulativeDefault"]),
                   "cumulativePrepay": float(p["cumulativePrepay"])} for p in rm["periods"]]
            pb = [{"survival": float(p["survival"]), "cumulativeDefault": float(p["cumulativeDefault"]),
                   "cumulativePrepay": float(p["cumulativePrepay"])} for p in rb["periods"]]
            preds_m.append(pm); preds_b.append(pb)
            # Cash over observed months 1..X (both sides); cumulative at each registered horizon.
            actual_by_month = {}
            for rec in loan["history"]:
                k = dgp.month_index(rec["period"]) - m["start"]
                if 1 <= k <= m["X"] and rec.get("cashMinor"):
                    actual_by_month[k] = rec["cashMinor"]
            entry = {"model": {}, "baseline": {}, "actual": {},
                     "components": {"model": dict.fromkeys(CASH, 0), "baseline": dict.fromkeys(CASH, 0), "actual": dict.fromkeys(CASH, 0)}}
            for h in protocol["horizons"]:
                upto = min(h, m["X"])
                entry["model"][h] = sum(int(rm["periods"][t - 1]["investorCashMinor"]) for t in range(1, upto + 1))
                entry["baseline"][h] = sum(int(rb["periods"][t - 1]["investorCashMinor"]) for t in range(1, upto + 1))
                entry["actual"][h] = sum(sum(actual_by_month[t][k] for k in CASH) for t in range(1, upto + 1) if t in actual_by_month)
            for t in range(1, min(horizon, m["X"]) + 1):
                for k in CASH:
                    entry["components"]["model"][k] += int(rm["periods"][t - 1]["cashFlowsMinor"][k])
                    entry["components"]["baseline"][k] += int(rb["periods"][t - 1]["cashFlowsMinor"][k])
                    if t in actual_by_month:
                        entry["components"]["actual"][k] += actual_by_month[t][k]
            cash_rows.append(entry)
            if name not in examples:
                examples[name] = {"loanId": loan["loanId"], "servicerId": loan["servicerId"], "vintage": loan["vintage"],
                                  "start": dgp.period_of(m["start"]), "loanAgeMonths": m["age0"], "scenario": scen,
                                  "observed": {"months": m["X"], "event": m["cause"]},
                                  "model": {k: rm["periods"][h - 1][k] for h in (12,) for k in ("survival", "cumulativeDefault", "cumulativePrepay")},
                                  "modelAt": {str(h): {k: rm["periods"][h - 1][k] for k in ("survival", "cumulativeDefault", "cumulativePrepay")}
                                              for h in protocol["horizons"]}}
        pop = evaluate_population(protocol, members, preds_m, preds_b, cash_rows, boot)
        pop["excluded"] = excluded
        pop["byVintage"] = subgroup(protocol, members, preds_m, preds_b, cash_rows, "vintage")
        pop["byServicer"] = subgroup(protocol, members, preds_m, preds_b, cash_rows, "servicerId")
        populations[name] = pop
        details[name] = (members, preds_m)
        reconciliation += pop["ajIdentityViolations"]

    # Producer cross-check on the first test population: complete-case rule of evaluate_hazards.
    first = "laterVintages" if "laterVintages" in details else test_names[0]
    cross = producer_cross_check(protocol, stage, first, details[first], loans, train_spec, cutoff)
    undetected = canaries(protocol, train_loans)

    metrics = {}
    parts = {name: name for name in POPULATION_SUFFIX} if stage == "final" else {"laterVintages": "validation"}
    for name, suffix in POPULATION_SUFFIX.items():
        part = parts.get(name)
        pop = populations.get(part)
        for cause, key in (("default", "ibs-default"), ("prepaid", "ibs-prepay")):
            metrics[f"{key}-difference-{suffix}"] = {"value": None if pop is None else pop["integratedBrier"][cause]["difference"],
                                                      "interval": None if pop is None else pop["integratedBrier"][cause].get("differenceInterval"),
                                                      "unit": "squared probability", "population": part}
        metrics[f"cash-flow-error-difference-{suffix}"] = {"value": None if pop is None else pop["cashFlows"]["absErrorDifference"],
                                                           "interval": None if pop is None else pop["cashFlows"].get("absErrorDifferenceInterval"),
                                                           "unit": "relative error", "population": part}
    metrics.update({
        "reconciliation-violation-count": {"value": reconciliation, "unit": "checks"},
        "censoring-accounting-violation-count": {"value": censoring_violations, "unit": "violations"},
        "undetected-canary-count": {"value": undetected, "unit": "canaries"},
        "split-violation-count": {"value": split_violations, "unit": "violations"},
        "reexecution-mismatch-count": {"value": reexecution, "unit": "executions"},
        "producer-cross-check-mismatch-count": {"value": len(cross["mismatches"]), "unit": "values", "mismatches": cross["mismatches"]},
        "fit-unavailable-count": {"value": int(fitted["computationStatus"] != "completed"), "unit": "fits"},
    })
    wall, cpu = time.perf_counter() - started, time.process_time() - cpu0
    result = {
        "experimentId": protocol["experimentId"], "protocolId": protocol["id"], "protocolVersion": protocol["version"],
        "protocolSha256": sha256(PROTOCOL.read_bytes()) if not overrides else None,
        "protocolCanonicalSha256": sha256(canonical(protocol)), "overrides": overrides or None, "stage": stage,
        "dataset": {"generator": protocol["dgp"]["version"], "seed": protocol["dgp"]["seed"], "loans": len(loans),
                    "loanMonths": sum(len(l["history"]) for l in loans), "sha256": dataset_digest},
        "producer": {"module": protocol["engine"]["module"], "version": mortgage_hazard.VERSION,
                     "files": {f: sha256((QUANT / f).read_bytes()) for f in PRODUCER_FILES}},
        "fit": {k: fitted[k] for k in ("fitStatus", "iterations", "loanMonths", "outcomeCounts", "censoredMonthsExcluded",
                                       "servicers", "vintages", "logLikelihood", "standardErrors", "model")},
        "training": {"loans": len(train_loans), "loansWithoutMonthsAtRisk": without_months,
                     "observedThrough": train_spec["observedThrough"]},
        "baseline": {"model": base, "lossSeverity": severity, "trainingDefaultsForSeverity": len(sev_values)},
        "populations": populations, "producerCrossCheck": cross["view"], "examples": examples, "metrics": metrics,
        "runtime": {"wallSeconds": round(wall, 3), "cpuSeconds": round(cpu, 3),
                    "maxRssBytes": resource.getrusage(resource.RUSAGE_SELF).ru_maxrss * 1024},
    }
    result["decision"] = decide(protocol, metrics, stage)
    return result


def producer_cross_check(protocol, stage, name, detail, loans, train_spec, cutoff):
    members, preds = detail
    horizons = protocol["horizons"]
    spec = stage_spec(protocol, stage)[name]
    last = dgp.month_index(spec["observedThrough"])
    rows, test = [], []
    for l in loans:
        if in_spec(protocol, train_spec, l):
            hist = [{"period": r["period"], "status": r["status"]} for r in l["history"] if dgp.month_index(r["period"]) <= cutoff]
            if hist:
                rows.append({"loanId": l["loanId"], "servicerId": l["servicerId"], "vintage": l["vintage"], "cohort": "train",
                             "predicted": None, "history": hist})
    cash = []
    for m, pm in zip(members, preds):
        loan = m["loan"]
        hist = [{"period": r["period"], "status": r["status"]} for r in loan["history"]
                if m["start"] <= dgp.month_index(r["period"]) <= min(last, m["start"] + protocol["horizonMonths"])]
        predicted = {str(h): {"default": f"{pm[h - 1]['cumulativeDefault']:.12f}", "prepay": f"{pm[h - 1]['cumulativePrepay']:.12f}"} for h in horizons}
        rows.append({"loanId": loan["loanId"], "servicerId": loan["servicerId"], "vintage": loan["vintage"], "cohort": "test",
                     "predicted": predicted, "history": hist})
        test.append({"pred": {h: (float(predicted[str(h)]["default"]), float(predicted[str(h)]["prepay"])) for h in horizons},
                     "months": len(hist) - 1, "last": hist[-1]["status"]})
    held_out = protocol["partitions"]["heldOutServicers"]
    config = {"registration": {"id": protocol["id"] + "-" + protocol["version"], "registeredAt": protocol["registeredAt"],
                               "splitId": name, "informationCutoff": dgp.period_of(cutoff + 1) + "-01T00:00:00Z",
                               "baselineId": protocol["baseline"]["id"], "thresholds": {"ipcwFloor": str(protocol["metrics"]["ipcwFloor"])}},
              "split": {"testVintagesFrom": spec["vintages"][0] if spec["start"] == "origination" else dgp.period_of(cutoff + 1)[:4],
                        "testServicers": held_out, "testPeriodsFrom": dgp.period_of(cutoff + 1)},
              "horizons": horizons, "loans": rows, "cashFlows": cash}
    out = evaluate_hazards(config)
    mine = complete_case(test, horizons)
    mismatches = []
    if out["testLoans"] != len(test):
        mismatches.append("testLoans")
    for h in horizons:
        p, q = out["byHorizon"][str(h)], mine[h]
        for k in ("included", "censoredBeforeHorizon"):
            if p[k] != q[k]:
                mismatches.append(f"{h}.{k}")
        for k in ("brierDefault", "brierPrepay"):
            if q[k] is not None and abs(float(p[k]) - q[k]) > 1e-9:
                mismatches.append(f"{h}.{k}")
    return {"mismatches": mismatches, "view": {"population": name, "testLoans": out["testLoans"], "byHorizon": out["byHorizon"],
                                               "integratedBrierCompleteCase": out["integratedBrier"]}}


def decide(protocol, metrics, stage):
    outcomes = {}
    for c in protocol["criteria"]:
        m = metrics.get(c["metricId"])
        if m is None or m.get("value") is None:
            outcomes[c["id"]] = "not_evaluated_in_stage" if stage == "development" and m is not None and m.get("population") is None else "missing"
            continue
        interval = m.get("interval")
        if c["operator"] == "eq":
            outcomes[c["id"]] = "passed" if m["value"] == c["threshold"] else "failed"
        elif c["operator"] == "interval_below_zero":
            outcomes[c["id"]] = ("missing" if interval is None else "passed" if interval["upper"] < 0
                                 else "failed" if interval["lower"] > 0 else "inconclusive")
        else:
            raise ValueError(f"unknown operator {c['operator']}")
    values = set(outcomes.values())
    status = ("incomplete" if "missing" in values else "failed" if "failed" in values
              else "inconclusive" if "inconclusive" in values else "passed")
    return {"status": ("development_" + status) if stage == "development" else status, "criteria": outcomes}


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
        if protocol["engine"]["version"] != mortgage_hazard.VERSION:
            raise SystemExit(f"protocol binds {protocol['engine']['version']}, code is {mortgage_hazard.VERSION}")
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
                      "criteria": result["decision"]["criteria"], "runtime": result["runtime"]}, indent=1))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
