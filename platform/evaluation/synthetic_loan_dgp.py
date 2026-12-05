"""`synthetic-loan-dgp-1.0.0`: an explicit synthetic consumer-instalment loan population for GF-M06 (#119).

Every value here is simulated. There are no real borrowers, lenders or bureau records. The calendar is the
generator's own simulated calendar (originations 2027-2031, labels observed through 2032-06-30), which is after the
protocol registration date. The process and all its parameters are declared in the protocol
`protocols/gfm06-credit-calibration-v1.json` (`dgp`) before any holdout loan is scored.

Per loan, at the decision (origination) date:
* six applicant features observed on or before the decision date: debt-to-income, revolving utilisation (absent for
  applicants with no revolving lines), delinquencies in the last 24 months, credit-history length in years, credit
  inquiries in the last 6 months and loan-to-income;
* channel (`online` or `branch`) and term in months. Neither is a model input.

The true 12-month default probability is a logistic function of the features plus four components the scorecard
cannot see: a utilisation kink above 0.8, a channel effect, a per-lender effect and a macro drift that starts in
July 2029 and reaches its cap in 2030. Lender heterogeneity and drift are deliberate parts of the declared process, so
the study can show whether later-period and held-out-lender evaluation detect them.

Outcomes within the 12-month window: default (90+ days past due) in month k, full early repayment, or censoring by a
servicing transfer that ends observation. Observation also ends at the data as-of date.
"""
from __future__ import annotations

import hashlib
import json
import math
import random
from datetime import date, timedelta

VERSION = "synthetic-loan-dgp-1.0.0"
FEATURES = ("dti", "utilization", "delinquencies_24m", "history_years", "inquiries_6m", "loan_to_income")


def add_months(start: date, months: int) -> date:
    """Same rule as gefi_quant.forecast_common.add_months: same day-of-month, clamped to month end."""
    year, month = divmod(start.year * 12 + start.month - 1 + months, 12)
    month += 1
    nxt = date(year + (month == 12), month % 12 + 1, 1)
    return date(year, month, min(start.day, (nxt - timedelta(days=1)).day))


def months_between(start: str, end_exclusive: str):
    y, m = map(int, start.split("-"))
    ye, me = map(int, end_exclusive.split("-"))
    while (y, m) < (ye, me):
        yield y, m
        y, m = (y + 1, 1) if m == 12 else (y, m + 1)


def _poisson(rng: random.Random, mean: float, cap: int) -> int:
    k, p, threshold = 0, 1.0, math.exp(-mean)
    while True:
        p *= rng.random()
        if p <= threshold or k == cap:
            return k
        k += 1


def _clip(value: float, lo: float, hi: float) -> float:
    return min(hi, max(lo, value))


def true_logit(params: dict, features: dict, channel: str, lender: str, origination: date) -> float:
    c = params["coefficients"]
    u = features["utilization"]
    z = (c["intercept"] + c["dti"] * features["dti"] + c["utilization"] * u
         + c["utilizationAbove08"] * max(0.0, u - 0.8)
         + c["delinquencies_24m"] * features["delinquencies_24m"] + c["history_years"] * features["history_years"]
         + c["inquiries_6m"] * features["inquiries_6m"] + c["loan_to_income"] * features["loan_to_income"]
         + (c["online"] if channel == "online" else 0.0) + params["lenders"][lender]["effect"])
    drift = params["macroDrift"]
    start = date.fromisoformat(drift["start"])
    months = (origination.year - start.year) * 12 + origination.month - start.month
    return z + min(drift["cap"], max(0, months) * drift["perMonth"])


def _loan(rng: random.Random, params: dict, lender: str, year: int, month: int, seq: int, as_of: date) -> dict:
    profile = params["lenders"][lender]
    origination = date(year, month, 1 + rng.randrange(28))
    channel = "online" if rng.random() < profile["onlineShare"] else "branch"
    raw = {
        "dti": round(_clip(rng.gauss(0.30 + profile["dtiShift"], 0.10), 0.01, 0.65), 3),
        "utilization": round(_clip(rng.gauss(0.45 + profile["utilizationShift"], 0.22), 0.0, 1.0), 3),
        "delinquencies_24m": _poisson(rng, 0.35, 6),
        "history_years": round(min(40.0, 0.5 + rng.expovariate(1 / 9)), 1),
        "inquiries_6m": _poisson(rng, 1.0 + (0.5 if channel == "online" else 0.0), 10),
        "loan_to_income": round(_clip(math.exp(rng.gauss(math.log(0.22), 0.45)), 0.02, 0.9), 3),
    }
    no_revolving = rng.random() < params["missingUtilizationShare"]
    term = 6 if rng.random() < params["shortTermShare"] else rng.choice((12, 24, 36, 60))
    p = 1 / (1 + math.exp(-true_logit(params, raw, channel, lender, origination)))
    horizon = params["horizonMonths"]
    end = add_months(origination, horizon)
    # Event times within the window, drawn independently: default month, early repayment month, censoring month.
    default_day = None
    if rng.random() < p:
        k = rng.randint(1, horizon)
        default_day = add_months(origination, k) - timedelta(days=rng.randrange(20))
    repay_day = None
    if rng.random() < params["earlyRepaymentShare"]:
        repay_day = add_months(origination, rng.randint(2, horizon - 1))
    censor_day = None
    if rng.random() < params["servicingTransferShare"]:
        censor_day = add_months(origination, rng.randint(1, horizon - 1))
    observed_through = min(end, as_of)
    candidates = [(d, kind) for d, kind in ((default_day, "defaulted"), (repay_day, "repaid"), (censor_day, "censored"))
                  if d is not None and d <= observed_through]
    if candidates:
        when, status = min(candidates)
    else:
        when, status = None, ("no_default_through_horizon" if end <= as_of else "open_at_as_of")
    lag = rng.randrange(1, 15)
    features = {name: (None if name == "utilization" and no_revolving else raw[name]) for name in FEATURES}
    return {
        "loanId": f"{lender}-{year:04d}{month:02d}-{seq:04d}", "lenderId": lender, "channel": channel,
        "originationDate": origination.isoformat(), "termMonths": term,
        "featuresObservedBy": (origination - timedelta(days=lag)).isoformat(), "features": features,
        "outcome": {"status": status, "date": None if when is None else when.isoformat(),
                    "observedThrough": observed_through.isoformat()},
        "trueProbability": round(p, 12),
    }


def generate(params: dict) -> list[dict]:
    """All loans of the declared process, in a fixed order (lender, month, sequence)."""
    as_of = date.fromisoformat(params["asOf"])
    loans = []
    for lender in sorted(params["lenders"]):
        volume = params["lenders"][lender]["monthlyVolume"]
        for year, month in months_between(params["originations"]["start"], params["originations"]["endExclusive"]):
            rng = random.Random(f"{params['seed']}:{lender}:{year:04d}-{month:02d}")
            for seq in range(volume):
                loans.append(_loan(rng, params, lender, year, month, seq, as_of))
    return loans


def population_digest(loans: list[dict]) -> str:
    """sha256 of the canonical JSON array of the generated loans (the dataset identity)."""
    text = json.dumps(loans, sort_keys=True, separators=(",", ":"), allow_nan=False)
    return hashlib.sha256(text.encode()).hexdigest()
