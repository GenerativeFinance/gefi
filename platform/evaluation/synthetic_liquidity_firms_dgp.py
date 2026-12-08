"""Synthetic treasury ladders and realised stress paths for the GF-M07 experiment (#120).

Each firm has opening free and restricted cash, a 90-day contractual schedule (receipts, payroll,
supplier runs, debt service, restricted releases) and a small collateral book. On day 0 a stress event
of hidden severity hits. `realise` plays the 90 days forward in a world the ladder never sees:

* contractual receipts default or arrive late, more so under higher severity;
* unscheduled outflows (credit-line draws, deposit withdrawals, margin calls) arrive at random;
* collateral sells at a severity-dependent haircut after a settlement lag; pledged collateral is unusable;
* restricted releases can slip.

The realised path stops before the first obligation the free (or restricted) balance cannot pay, the
same indivisible-obligation rule the ladder declares. Every random number comes from seeded Python
generators keyed by version, seed and firm.
"""
from __future__ import annotations

import math
import random
from datetime import date, timedelta

VERSION = "synthetic-liquidity-firms-dgp-1.0.0"

PARAMS = {
    "horizonDays": 90,
    "asOf": "2027-03-01",
    "dailyOutflowMajor": [20000, 400000],
    "bufferDays": [5, 60],
    "restrictedShare": [0.0, 0.3],
    "receiptCoverage": [0.85, 1.15],
    "payrollShare": 0.35, "supplierShare": 0.35, "debtShare": 0.15, "otherShare": 0.15,
    "receiptsPerWeek": [2, 6],
    "collateralCount": [0, 4],
    "collateralFaceDays": [3, 20],
    "pledgedShare": 0.3,
    "severityMix": {"mild": 0.55, "moderate": 0.3, "severe": 0.15},
    "severity": {
        "mild": {"defaultProb": 0.03, "lateProb": 0.15, "lateMeanDays": 3, "drawRatePerWeek": 0.3,
                 "drawSizeDays": 2, "haircut": [0.02, 0.08], "saleLagDays": [1, 3], "releaseSlipProb": 0.05},
        "moderate": {"defaultProb": 0.10, "lateProb": 0.35, "lateMeanDays": 7, "drawRatePerWeek": 0.8,
                     "drawSizeDays": 4, "haircut": [0.08, 0.20], "saleLagDays": [2, 7], "releaseSlipProb": 0.15},
        "severe": {"defaultProb": 0.25, "lateProb": 0.6, "lateMeanDays": 14, "drawRatePerWeek": 1.5,
                   "drawSizeDays": 7, "haircut": [0.20, 0.45], "saleLagDays": [5, 15], "releaseSlipProb": 0.35},
    },
}


def _d(start, k):
    return (start + timedelta(days=k)).isoformat()


def firm(prefix, seed, index):
    """Declared ladder inputs (what the treasurer would supply) and the hidden stress severity."""
    p = PARAMS
    rng = random.Random(f"{VERSION}/firm/{seed}/{prefix}/{index}")
    fid = f"{prefix}-F{index:04d}"
    start = date.fromisoformat(p["asOf"])
    h = p["horizonDays"]
    daily = rng.uniform(*p["dailyOutflowMajor"]) * 100  # minor units
    flows, k = [], 0

    def add(kind, account, day, amount, source):
        nonlocal k
        k += 1
        flows.append({"id": f"{fid}-E{k:04d}", "currency": "USD", "settlementDate": _d(start, day), "kind": kind,
                      "account": account, "amountMinor": str(max(1, int(amount))), "sourceId": f"{fid}-{source}",
                      "collateralId": None})

    for day in range(h):
        wd = (start + timedelta(days=day)).weekday()
        if day % 14 == 13:
            add("outflow", "free", day, daily * 14 * p["payrollShare"] * rng.uniform(0.95, 1.05), "payroll")
        if wd == 3:
            add("outflow", "free", day, daily * 7 * p["supplierShare"] * rng.uniform(0.7, 1.3), "suppliers")
        if wd < 5 and rng.random() < 0.5:
            add("outflow", "free", day, daily * 2 * p["otherShare"] * rng.uniform(0.5, 1.5), "other")
    for day in sorted(rng.sample(range(5, h), 3)):
        add("outflow", "free", day, daily * 30 * p["debtShare"] * rng.uniform(0.8, 1.2), "debt-service")
    total_out = sum(int(f["amountMinor"]) for f in flows)
    coverage = rng.uniform(*p["receiptCoverage"])
    per_week = rng.randint(*p["receiptsPerWeek"])
    receipt_days = sorted(rng.choice(range(h)) for _ in range(per_week * h // 7))
    weights = [rng.lognormvariate(0, 0.8) for _ in receipt_days]
    for day, w in zip(receipt_days, weights):
        add("inflow", "free", day, total_out * coverage * w / sum(weights), "customers")
    restricted = daily * rng.uniform(0, 30) * rng.uniform(*p["restrictedShare"]) / 0.3
    if restricted >= 1:
        add("release_restricted", "restricted", rng.randint(10, h - 1), restricted * rng.uniform(0.3, 0.8), "escrow")
    collateral = []
    for j in range(rng.randint(*p["collateralCount"])):
        maturity = rng.randint(0, h + 30)
        monetize = maturity + rng.randint(0, 5) if rng.random() < 0.8 else None
        collateral.append({"id": f"{fid}-C{j}", "currency": "USD", "faceMinor": str(int(daily * rng.uniform(*p["collateralFaceDays"]))),
                           "pledged": rng.random() < p["pledgedShare"], "maturityDate": _d(start, maturity),
                           "monetizationDate": None if monetize is None else _d(start, monetize),
                           "fundingSourceId": f"{fid}-repo{j}"})
    cash = int(daily * rng.uniform(*p["bufferDays"]))
    mix = p["severityMix"]
    u, acc, severity = rng.random(), 0.0, "severe"
    for name, w in mix.items():
        acc += w
        if u < acc:
            severity = name
            break
    return {"id": fid, "openingCashMinor": str(cash), "openingRestrictedMinor": str(int(restricted)),
            "flows": flows, "collateral": collateral, "severity": severity, "dailyOutflowMinor": int(daily)}


def population(prefix, seed, n):
    return [firm(prefix, seed, i) for i in range(n)]


def realise(seed, f, settlement="inflows_before_outflows"):
    """Play the firm's 90 days in the stressed world. Returns realised days covered and event counts."""
    p = PARAMS
    s = p["severity"][f["severity"]]
    rng = random.Random(f"{VERSION}/realise/{seed}/{f['id']}")
    start = date.fromisoformat(p["asOf"])
    h = p["horizonDays"]
    events, counts = [], {"defaults": 0, "late": 0, "draws": 0, "collateralSold": 0, "releaseSlips": 0}
    for e in f["flows"]:
        day = (date.fromisoformat(e["settlementDate"]) - start).days
        amount = int(e["amountMinor"])
        if e["kind"] == "inflow":
            if rng.random() < s["defaultProb"]:
                counts["defaults"] += 1
                continue
            if rng.random() < s["lateProb"]:
                counts["late"] += 1
                day += 1 + int(rng.expovariate(1 / s["lateMeanDays"]))
        elif e["kind"] == "release_restricted" and rng.random() < s["releaseSlipProb"]:
            counts["releaseSlips"] += 1
            day += rng.randint(5, 30)
        events.append((day, e["kind"], e["account"], amount, e["id"]))
    for c in f["collateral"]:
        if c["pledged"] or c["monetizationDate"] is None:
            continue
        day = (date.fromisoformat(c["monetizationDate"]) - start).days + rng.randint(*s["saleLagDays"])
        proceeds = int(int(c["faceMinor"]) * (1 - rng.uniform(*s["haircut"])))
        events.append((day, "inflow", "free", proceeds, c["id"]))
        counts["collateralSold"] += 1
    for day in range(h):
        if rng.random() < s["drawRatePerWeek"] / 7:
            counts["draws"] += 1
            events.append((day, "outflow", "free", int(f["dailyOutflowMinor"] * s["drawSizeDays"] * rng.lognormvariate(0, 0.5)),
                           f"{f['id']}-draw{day}"))
    order = {"inflow": 0, "release_restricted": 1, "outflow": 2} if settlement == "inflows_before_outflows" \
        else {"outflow": 0, "release_restricted": 1, "inflow": 2}
    events.sort(key=lambda e: (e[0], order[e[1]], e[4]))
    free, restricted = int(f["openingCashMinor"]), int(f["openingRestrictedMinor"])
    for day, kind, account, amount, _ in events:
        if day >= h:
            break
        if kind == "inflow":
            if account == "free":
                free += amount
            else:
                restricted += amount
        elif kind == "release_restricted":
            if amount > restricted:
                return {"daysCovered": day, "failedAccount": "restricted", "counts": counts}
            restricted -= amount
            free += amount
        else:
            bal = free if account == "free" else restricted
            if amount > bal:
                return {"daysCovered": day, "failedAccount": account, "counts": counts}
            if account == "free":
                free -= amount
            else:
                restricted -= amount
    return {"daysCovered": h, "failedAccount": None, "counts": counts}
