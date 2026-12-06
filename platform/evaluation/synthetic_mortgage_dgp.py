"""`synthetic-mortgage-dgp-1.0.0`: an explicit synthetic fixed-rate mortgage population for GF-M08 (#121).

Every value is simulated. There are no real borrowers, servicers or property records. The calendar is the generator's
own simulated calendar (originations 2027-01 to 2031-12, data as of 2033-12), which is after the protocol registration
date. The process and its parameters are declared in `protocols/gfm08-mortgage-competing-risk-v1.json` (`dgp`) before
any holdout loan is projected.

The market rate follows a declared monthly path: falling to 2029-12 and rising to 2031-06. House prices follow
declared regional monthly changes, with region R2 falling from 2030-01 to 2031-06. Each loan is a 30-year level-payment
mortgage with an instalment posted half-even in minor units. Its note rate is the origination-month market rate plus a
spread.

Each month at age a >= 1, the loan is current, defaults (90+ days past due, terminal) or prepays in full (terminal).
The monthly competing hazards are multinomial-logit in:
* loan age, with a hump for default and a ramp for prepayment;
* current LTV: the scheduled opening balance over the indexed house value;
* rate incentive: note rate minus the month's market rate, through an S-curve for prepayment;
* a servicer effect for each event.

The age hump, the S-curve and the servicer effects are not linear terms of the producer's model. Independently of the
loan's events, servicing transfer censors observation (the month's outcome is unknown). Observation also ends at the
data as-of month. Loss severity on default is drawn per loan.

Each monthly record carries the covariates the producer uses (age, ltv, incentive) and the realised investor cash flows
in minor units.
"""
from __future__ import annotations

import hashlib
import json
import math
import random
from fractions import Fraction as F

VERSION = "synthetic-mortgage-dgp-1.0.0"


def month_index(period: str) -> int:
    y, m = map(int, period.split("-"))
    return y * 12 + m - 1


def period_of(index: int) -> str:
    return f"{index // 12:04d}-{index % 12 + 1:02d}"


def half_even(x: F) -> int:
    q, r = divmod(x.numerator, x.denominator)
    twice = 2 * r
    if twice > x.denominator or (twice == x.denominator and q % 2):
        q += 1
    return q


def schedule(balance: int, note_percent: F, term: int):
    """Level instalment posted half-even; monthly interest posted half-even; the final instalment clears the balance."""
    r = note_percent / 1200
    payment = half_even(F(balance, term)) if r == 0 else half_even(balance * r / (1 - (1 + r) ** -term))
    balances, interest = [balance], []
    for t in range(term):
        b = balances[-1]
        i = half_even(b * r)
        principal = b if t == term - 1 else min(b, payment - i)
        interest.append(i)
        balances.append(b - principal)
    return payment, balances, interest


def piecewise_linear(knots, index):
    """knots: [(period, value)] sorted; linear between knots, flat outside."""
    pts = [(month_index(p), v) for p, v in knots]
    if index <= pts[0][0]:
        return pts[0][1]
    for (i0, v0), (i1, v1) in zip(pts, pts[1:]):
        if index <= i1:
            return v0 + (v1 - v0) * (index - i0) / (i1 - i0)
    return pts[-1][1]


def paths(params):
    """Market rate (percent, 3 dp) and regional HPI index (base 1 at the first month) for every calendar month."""
    start, end = month_index(params["calendar"]["start"]), month_index(params["calendar"]["end"])
    market = {i: round(piecewise_linear(params["marketRateKnots"], i), 3) for i in range(start, end + 1)}
    hpi = {}
    for region, segments in params["hpiMonthlyChangePercent"].items():
        # segments: [[fromPeriod, percent change per month], ...]; month i's change moves the index from i to i + 1.
        cuts = sorted((month_index(p), v) for p, v in segments)
        level, series = 1.0, {}
        for i in range(start, end + 1):
            series[i] = level
            change = [v for m, v in cuts if m <= i][-1] if cuts[0][0] <= i else cuts[0][1]
            level *= 1 + change / 100
        hpi[region] = series
    return market, hpi


def _hazards(params, servicer, age, ltv, incentive):
    d, p = params["default"], params["prepay"]
    zd = (d["intercept"] + d["agePerMonthTo30"] * min(age, 30) + d["agePerMonthAfter30"] * max(0, age - 30)
          + d["ltv"] * (ltv - 0.8) + params["servicers"][servicer]["defaultEffect"])
    zp = (p["intercept"] + p["agePerMonthTo30"] * min(age, 30)
          + p["incentiveScale"] * math.tanh(incentive / p["incentiveWidth"]) + p["ltv"] * (ltv - 0.8)
          + params["servicers"][servicer]["prepayEffect"])
    ed, ep = math.exp(zd), math.exp(zp)
    return ed / (1 + ed + ep), ep / (1 + ed + ep)


def _loan(rng, params, market, hpi, servicer, orig, seq, as_of):
    s = params["servicers"][servicer]
    region = rng.choices(sorted(s["regionMix"]), weights=[s["regionMix"][r] for r in sorted(s["regionMix"])])[0]
    balance = int(round(math.exp(rng.gauss(math.log(params["balanceMedianMinor"]), 0.35)), -3))
    ltv0 = round(rng.uniform(*params["originationLtvRange"]), 3)
    value = int(round(balance / ltv0, -2))
    note = F(str(round(market[orig] + min(1.5, max(0.0, rng.gauss(0.5, 0.25))), 3)))
    term = params["termMonths"]
    _, balances, interest = schedule(balance, note, term)
    severity = round(min(0.9, max(0.05, rng.gauss(params["severityMean"], params["severitySd"]))), 4)
    records = [{"period": period_of(orig), "status": "current", "age": 0, "openingBalanceMinor": balance}]
    status, a = "current", 0
    while status == "current" and orig + a < as_of and a < term:
        a += 1
        month = orig + a
        b0 = balances[a - 1]
        house = value * hpi[region][month - 1] / hpi[region][orig]
        ltv = b0 / house
        incentive = float(note) - market[month]
        hd, hp = _hazards(params, servicer, a, ltv, incentive)
        rec = {"period": period_of(month), "age": a, "ltv": f"{ltv:.6f}", "incentive": f"{incentive:.3f}", "openingBalanceMinor": b0}
        if rng.random() < params["servicingTransferMonthly"]:
            rec.update(status="censored", cashMinor=None)
            records.append(rec)
            status = "censored"
            break
        u = rng.random()
        zero = {"interest": 0, "scheduledPrincipal": 0, "prepaidPrincipal": 0, "recovery": 0, "loss": 0}
        if u < hd:
            recovery = half_even(F(b0) * (1 - F(str(severity))))
            rec.update(status="default", cashMinor={**zero, "recovery": recovery, "loss": b0 - recovery})
            status = "default"
        elif u < hd + hp:
            rec.update(status="prepaid", cashMinor={**zero, "interest": interest[a - 1], "prepaidPrincipal": b0})
            status = "prepaid"
        else:
            rec.update(status="current", cashMinor={**zero, "interest": interest[a - 1], "scheduledPrincipal": b0 - balances[a]})
        records.append(rec)
    return {"loanId": f"{servicer}-{period_of(orig).replace('-', '')}-{seq:04d}", "servicerId": servicer, "region": region,
            "vintage": period_of(orig)[:4], "originationPeriod": period_of(orig), "balanceMinor": balance,
            "propertyValueMinor": value, "noteRatePercent": f"{float(note):.3f}",
            "termMonths": term, "lossSeverity": severity, "history": records}


def generate(params):
    market, hpi = paths(params)
    as_of = month_index(params["asOf"])
    loans = []
    for servicer in sorted(params["servicers"]):
        volume = params["servicers"][servicer]["monthlyVolume"]
        for orig in range(month_index(params["originations"]["start"]), month_index(params["originations"]["end"]) + 1):
            rng = random.Random(f"{params['seed']}:{servicer}:{period_of(orig)}")
            for seq in range(volume):
                loans.append(_loan(rng, params, market, hpi, servicer, orig, seq, as_of))
    return loans, market, hpi


def population_digest(loans) -> str:
    """sha256 over the canonical JSON of each loan, one per line, in generation order (the dataset identity)."""
    h = hashlib.sha256()
    for loan in loans:
        h.update(json.dumps(loan, sort_keys=True, separators=(",", ":"), allow_nan=False).encode())
        h.update(b"\n")
    return h.hexdigest()
