"""ENG-28 (#87) conditional monthly operating cash-flow scenario generator.

Two methods share one interface so they are compared on identical inputs:

* ``seasonal_ar_bootstrap`` (the generator): per-entity least squares of log receipts on a
  linear trend, one annual harmonic and the stress condition, AR(1) residuals driven by
  bootstrapped fitted innovations, and payments as fixed plus variable cost of receipts with
  bootstrapped log-ratio residuals paired to the same draw.
* ``seasonal_naive_bootstrap`` (the preregistered baseline): each month repeats the last
  observed same calendar month, scaled by one bootstrapped year-over-year log change per path.
  It ignores the scenario condition.

Inputs are the entity's reported monthly history up to the month before the origin, the
observed opening cash at the origin and the scenario condition (stress flag per horizon month).
Generated amounts are integer minor units; closing cash is opening cash plus cumulative
receipts minus payments, exactly. Paths are labelled generated and exclude financing.

Static runway (opening cash / last observed monthly net burn, #65/#113 semantics) is reported
beside, and never in place of, the projected zero-cash crossing of the generated paths.
Explicit outcomes: ``computed``, ``insufficient_history``, ``infeasible`` and ``blocked``.
Floating-point fitting means bitwise reproducibility is claimed for one platform and Python
build only.
"""
from __future__ import annotations

from fractions import Fraction
import math
import random
import re

from .cash import NumericalError, amount, format_money, integer
from .reference_common import blocked, fields, metadata

VERSION = "cashflow-generator-1.0.0"
METHODS = ("seasonal_ar_bootstrap", "seasonal_naive_bootstrap")
MONTH = re.compile(r"(\d{4})-(0[1-9]|1[0-2])")
RHO_LIMIT = 0.95
LIMITATIONS = [
    "Generated paths are synthetic scenarios conditional on the supplied history and condition; they are not forecasts of record.",
    "Parameter uncertainty of the fitted trend, seasonality and cost model is not propagated.",
    "Paths exclude equity and debt financing; a zero-cash crossing means operating cash exhaustion absent new financing.",
    "Bitwise reproducibility holds for one platform and Python build; libm differences can move a rounded minor unit.",
]


def _month(value, field):
    if not isinstance(value, str) or not MONTH.fullmatch(value):
        raise NumericalError("INVALID_MONTH", field)
    return int(value[:4]) * 12 + int(value[5:]) - 1


def _label(index):
    return f"{index // 12:04d}-{index % 12 + 1:02d}"


def _solve(a, b):
    """Gaussian elimination with partial pivoting; None when (near) singular."""
    n = len(b)
    m = [row[:] + [b[i]] for i, row in enumerate(a)]
    for col in range(n):
        pivot = max(range(col, n), key=lambda r: abs(m[r][col]))
        if abs(m[pivot][col]) < 1e-9 * max(1.0, max(abs(x) for row in m for x in row[:n])):
            return None
        m[col], m[pivot] = m[pivot], m[col]
        for r in range(n):
            if r != col and m[r][col]:
                f = m[r][col] / m[col][col]
                m[r] = [x - f * y for x, y in zip(m[r], m[col])]
    return [m[i][n] / m[i][i] for i in range(n)]


def _ols(rows, ys):
    k = len(rows[0])
    xtx = [[math.fsum(r[i] * r[j] for r in rows) for j in range(k)] for i in range(k)]
    xty = [math.fsum(r[i] * y for r, y in zip(rows, ys)) for i in range(k)]
    return _solve(xtx, xty)


def _design(index, start, stress):
    angle = 2 * math.pi * (index % 12) / 12
    return [1.0, float(index - start), math.sin(angle), math.cos(angle), 1.0 if stress else 0.0]


def _quantile_label(samples, q):
    ordered = sorted(samples)
    return ordered[min(len(ordered) - 1, max(0, math.ceil(q * len(ordered)) - 1))]


def _static_runway(history, opening):
    last = history[-1]
    if last["receipts"] is None or last["payments"] is None:
        return {"status": "missing", "reason": "last_month_unreported", "numerator": None, "denominator": None, "unit": "months"}
    if opening <= 0:
        return {"status": "nonpositive_opening_cash", "numerator": str(opening), "denominator": None, "unit": "months"}
    burn = last["payments"] - last["receipts"]
    if burn <= 0:
        return {"status": "unbounded", "numerator": None, "denominator": None, "unit": "months"}
    r = Fraction(opening, burn)
    return {"status": "finite", "numerator": str(r.numerator), "denominator": str(r.denominator), "unit": "months"}


def _fit_generator(history, start, min_months):
    obs = [h for h in history if h["receipts"] is not None and h["payments"] is not None]
    if len(obs) < min_months:
        return None, ("insufficient_history", f"{len(obs)} observed months < {min_months}")
    if any(h["receipts"] <= 0 or h["payments"] <= 0 for h in obs):
        return None, ("infeasible", "nonpositive_reported_amount")
    stress_n = sum(h["stress"] for h in obs)
    if stress_n == 0 or stress_n == len(obs):
        return None, ("insufficient_history", "stress_condition_not_identified")
    rows = [_design(h["index"], start, h["stress"]) for h in obs]
    beta = _ols(rows, [math.log(h["receipts"]) for h in obs])
    cost = _ols([[1.0, float(h["receipts"])] for h in obs], [float(h["payments"]) for h in obs])
    if beta is None or cost is None:
        return None, ("infeasible", "singular_design")
    resid = {h["index"]: math.log(h["receipts"]) - math.fsum(b * x for b, x in zip(beta, row)) for h, row in zip(obs, rows)}
    expected = {h["index"]: cost[0] + cost[1] * h["receipts"] for h in obs}
    if min(expected.values()) <= 0:
        return None, ("infeasible", "payment_model_nonpositive")
    pairs = [(i, i - 1) for i in sorted(resid) if i - 1 in resid]
    if len(pairs) < 12:
        return None, ("insufficient_history", "fewer than 12 consecutive observed months")
    den = math.fsum(resid[p] ** 2 for _, p in pairs)
    rho = 0.0 if den == 0 else max(-RHO_LIMIT, min(RHO_LIMIT, math.fsum(resid[i] * resid[p] for i, p in pairs) / den))
    paid = {h["index"]: h["payments"] for h in obs}
    draws = [(resid[i] - rho * resid[p], math.log(paid[i] / expected[i])) for i, p in pairs]
    last = max(resid)
    return {"beta": beta, "cost": cost, "rho": rho, "draws": draws, "lastIndex": last, "lastResidual": resid[last],
            "observedMonths": len(obs), "stressMonths": stress_n}, None


def _fit_baseline(history, min_months):
    obs = {h["index"]: h for h in history if h["receipts"] is not None and h["payments"] is not None}
    if len(obs) < min_months:
        return None, ("insufficient_history", f"{len(obs)} observed months < {min_months}")
    if any(h["receipts"] <= 0 or h["payments"] <= 0 for h in obs.values()):
        return None, ("infeasible", "nonpositive_reported_amount")
    yoy = [(math.log(obs[i]["receipts"] / obs[i - 12]["receipts"]), math.log(obs[i]["payments"] / obs[i - 12]["payments"]))
           for i in sorted(obs) if i - 12 in obs]
    if len(yoy) < 12:
        return None, ("insufficient_history", "fewer than 12 year-over-year pairs")
    return {"observed": obs, "draws": yoy, "observedMonths": len(obs)}, None


def generate_cash_flow_scenarios(c: dict) -> dict:
    fields(c, "requestedAssurance method currency minorDigits origin history openingCashMinor condition paths seed minHistoryMonths",
           "cashFlowScenarios")
    meta = metadata(c, "ENG-28", VERSION)
    if c["requestedAssurance"] == "proof_required":
        return blocked(meta)
    if c["method"] not in METHODS:
        raise NumericalError("UNKNOWN_METHOD", "method")
    currency, digits = c["currency"], c["minorDigits"]
    format_money("0", currency, digits)
    origin = _month(c["origin"], "origin")
    paths = integer(c["paths"], 1, 5000, "paths")
    seed = integer(c["seed"], 0, 2 ** 63 - 1, "seed")
    min_months = integer(c["minHistoryMonths"], 13, 240, "minHistoryMonths")
    opening = amount(c["openingCashMinor"], "openingCashMinor")
    condition = c["condition"]
    if not isinstance(condition, list) or not 1 <= len(condition) <= 24 or any(type(x) is not bool for x in condition):
        raise NumericalError("CONDITION_TERMS", "condition")
    raw = c["history"]
    if not isinstance(raw, list) or not 1 <= len(raw) <= 240:
        raise NumericalError("HISTORY_LIMIT", "history")
    history = []
    for k, h in enumerate(raw):
        fields(h, "month receiptsMinor paymentsMinor stress", "historyMonth")
        index = _month(h["month"], f"history.{k}.month")
        if history and index != history[-1]["index"] + 1:
            raise NumericalError("HISTORY_NOT_CONSECUTIVE", h["month"])
        if type(h["stress"]) is not bool:
            raise NumericalError("CONDITION_TERMS", f"history.{k}.stress")
        values = [None if h[f] is None else amount(h[f], f"history.{k}.{f}") for f in ("receiptsMinor", "paymentsMinor")]
        history.append({"index": index, "receipts": values[0], "payments": values[1], "stress": h["stress"]})
    # Information cutoff: the history must end with the month before the origin, and nothing later is accepted.
    if history[-1]["index"] != origin - 1:
        raise NumericalError("HISTORY_CUTOFF", "history")
    start = history[0]["index"]
    horizon = [origin + h for h in range(len(condition))]

    base = {**meta, "method": c["method"], "currency": currency, "minorDigits": digits, "origin": c["origin"],
            "horizonMonths": [_label(i) for i in horizon], "condition": condition,
            "staticRunway": _static_runway(history, opening),
            "staticRunwayBasis": "opening_cash_over_last_observed_month_net_burn_excludes_financing",
            "limitations": LIMITATIONS}
    fit, failure = (_fit_generator(history, start, min_months) if c["method"] == METHODS[0]
                    else _fit_baseline(history, min_months))
    if failure:
        return {**base, "computationStatus": failure[0], "reason": failure[1], "paths": [], "projectedZeroCash": None}

    rng = random.Random(seed)
    out = []
    for _ in range(paths):
        receipts, payments = [], []
        if c["method"] == METHODS[0]:
            e = fit["lastResidual"] * fit["rho"] ** (origin - 1 - fit["lastIndex"])
            for i, stressed in zip(horizon, condition):
                a, u = fit["draws"][rng.randrange(len(fit["draws"]))]
                e = fit["rho"] * e + a
                r = math.exp(math.fsum(b * x for b, x in zip(fit["beta"], _design(i, start, stressed))) + e)
                expected = fit["cost"][0] + fit["cost"][1] * r
                if expected <= 0:
                    return {**base, "computationStatus": "infeasible", "reason": "payment_model_nonpositive_in_horizon",
                            "paths": [], "projectedZeroCash": None}
                receipts.append(round(r))
                payments.append(round(expected * math.exp(u)))
        else:
            gr, gp = fit["draws"][rng.randrange(len(fit["draws"]))]
            for i in horizon:
                years = next((y for y in range(1, 4) if i - 12 * y in fit["observed"] and i - 12 * y < origin), None)
                if years is None:
                    return {**base, "computationStatus": "insufficient_history", "reason": f"no same-month anchor for {_label(i)}",
                            "paths": [], "projectedZeroCash": None}
                anchor = fit["observed"][i - 12 * years]
                receipts.append(round(anchor["receipts"] * math.exp(gr * years)))
                payments.append(round(anchor["payments"] * math.exp(gp * years)))
        closing, balance = [], opening
        for r, p in zip(receipts, payments):
            balance += r - p
            closing.append(balance)
        out.append((receipts, payments, closing))

    crossings = [next((k for k, v in enumerate(cl) if v <= 0), None) for _, _, cl in out]
    hit = sum(k is not None for k in crossings)
    cumulative = [cl[-1] - opening for _, _, cl in out]
    return {**base, "computationStatus": "computed", "pathLabel": "generated_synthetic_scenario",
            "fit": {"observedMonths": fit["observedMonths"], "draws": len(fit["draws"]),
                    **({"rho": fit["rho"], "stressLogEffect": fit["beta"][4], "stressMonths": fit["stressMonths"]}
                       if c["method"] == METHODS[0] else {})},
            "paths": [{"receiptsMinor": [str(x) for x in r], "paymentsMinor": [str(x) for x in p],
                       "closingCashMinor": [str(x) for x in cl]} for r, p, cl in out],
            "cumulativeNetMinorQuantiles": {q: str(_quantile_label(cumulative, float(q))) for q in ("0.05", "0.5", "0.95")},
            "projectedZeroCash": {"pathsCrossing": hit, "paths": paths, "probability": {"numerator": str(hit), "denominator": str(paths)},
                                  "firstCrossingMonthCounts": {_label(horizon[k]): crossings.count(k) for k in sorted({k for k in crossings if k is not None})},
                                  "definition": "closing operating cash <= 0 in any horizon month, absent new financing"}}
