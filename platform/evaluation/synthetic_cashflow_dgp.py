"""Explicit synthetic generating process for the ENG-28 (#87) cash-flow generator experiment.

Monthly operating receipts and payments, in USD minor units, for independent synthetic entities.
Every parameter is declared in the experiment protocol. Two-element fields are [low, high] ranges
drawn uniformly (receiptsLevelMinor log-uniformly), except `trend`, which is a Gaussian
[mean, sd]: N(0.003, 0.004) per month. Under the registered seed the 240 entity trends run from
-0.0094 to +0.0142 and 44 are negative. The process is designed so the generator is close to,
but not exactly, well specified: the generator does not model the quarterly harmonic or December
payment bonuses, approximates lump receipts only by an empirical jump draw of detected outlier
months (1.1.0 onwards), and does not model cost noise structure. Results on this population
support claims about this synthetic population only.

Per entity e and month t (from its start month to the last month):
  log R_t = log R0 + g (t - start) + a1 sin(2 pi (m - phi1) / 12) + a4 sin(2 pi (m - phi4) / 3)
            + eps_t + [stress_t] log(1 - s)
  eps_t = rho eps_{t-1} + sigma z_t, with eps at the start month drawn from the stationary law
  R_t *= (1 + U(lumpLow, lumpHigh)) with probability lumpProbability
  P_t = F + v R_t exp(sigmaP z'_t), times decemberBonus in December for bonus entities
  Cash is opening cash plus receipts minus payments. Financing of injectionMonths x R0 is added
  when month-end cash would be negative. Financing is never part of the operating flows.
Reported values are missing at random with probability missingRate (receipts and payments
together). Truth (unreported values, parameters, cash) is retained for labels and checks only.
"""
from __future__ import annotations

import hashlib
import json
import math
import random

VERSION = "synthetic-cashflow-dgp-1.0.0"


def month_index(label: str) -> int:
    return int(label[:4]) * 12 + int(label[5:7]) - 1


def month_label(index: int) -> str:
    return f"{index // 12:04d}-{index % 12 + 1:02d}"


def digest(value) -> str:
    return hashlib.sha256(json.dumps(value, sort_keys=True, separators=(",", ":"), allow_nan=False).encode()).hexdigest()


def generate(spec: dict) -> dict:
    keys = ("seed firstMonth lastMonth entities lateStartShare lateStartFirst lateStartLast stressMonths missingRate "
            "receiptsLevelMinor trend annualAmplitude quarterlyAmplitude rho sigma stressEffect lumpProbability lumpSize "
            "fixedCostShare variableCostRatio costNoise bonusShare decemberBonus openingCashMonths injectionMonths").split()
    if set(spec) != set(keys):
        raise ValueError("dgp spec: exact fields required")
    rng = random.Random(spec["seed"])
    first, last = month_index(spec["firstMonth"]), month_index(spec["lastMonth"])
    stress = {month_index(m) for m in spec["stressMonths"]}
    u = lambda pair: rng.uniform(*pair)
    entities = []
    for k in range(spec["entities"]):
        late = rng.random() < spec["lateStartShare"]
        start = rng.randint(month_index(spec["lateStartFirst"]), month_index(spec["lateStartLast"])) if late else first
        p = {
            "level": math.exp(rng.uniform(*map(math.log, spec["receiptsLevelMinor"]))),
            "trend": rng.gauss(*spec["trend"]),
            "a1": u(spec["annualAmplitude"]), "phi1": rng.uniform(0, 12),
            "a4": u(spec["quarterlyAmplitude"]), "phi4": rng.uniform(0, 3),
            "rho": u(spec["rho"]), "sigma": u(spec["sigma"]), "stressEffect": u(spec["stressEffect"]),
            "fixedShare": u(spec["fixedCostShare"]), "variable": u(spec["variableCostRatio"]),
            "costNoise": u(spec["costNoise"]), "bonus": rng.random() < spec["bonusShare"],
            "openingMonths": u(spec["openingCashMonths"]),
        }
        receipts, payments, reported_r, reported_p, cash, financing = {}, {}, {}, {}, {}, {}
        balance = round(p["openingMonths"] * p["level"])
        eps = rng.gauss(0, p["sigma"] / math.sqrt(1 - p["rho"] ** 2))
        for t in range(start, last + 1):
            if t > start:
                eps = p["rho"] * eps + rng.gauss(0, p["sigma"])
            m = t % 12 + 1
            log_r = (math.log(p["level"]) + p["trend"] * (t - start) + p["a1"] * math.sin(2 * math.pi * (m - p["phi1"]) / 12)
                     + p["a4"] * math.sin(2 * math.pi * (m - p["phi4"]) / 3) + eps
                     + (math.log(1 - p["stressEffect"]) if t in stress else 0.0))
            r = math.exp(log_r)
            if rng.random() < spec["lumpProbability"]:
                r *= 1 + u(spec["lumpSize"])
            pay = p["fixedShare"] * p["level"] + p["variable"] * r * math.exp(rng.gauss(0, p["costNoise"]))
            if p["bonus"] and m == 12:
                pay *= spec["decemberBonus"]
            receipts[t], payments[t] = round(r), round(pay)
            cash[t] = balance  # observed opening cash at the start of month t
            balance += receipts[t] - payments[t]
            financing[t] = 0
            if balance < 0:
                financing[t] = round(spec["injectionMonths"] * p["level"])
                balance += financing[t]
            missing = rng.random() < spec["missingRate"]
            reported_r[t] = None if missing else receipts[t]
            reported_p[t] = None if missing else payments[t]
        entities.append({"id": f"e{k:03d}", "start": start, "params": p, "receipts": receipts, "payments": payments,
                         "reportedReceipts": reported_r, "reportedPayments": reported_p, "openingCash": cash,
                         "financing": financing})
    data = {"version": VERSION, "first": first, "last": last, "stress": sorted(stress), "entities": entities}
    data["digest"] = digest({"version": VERSION, "spec": spec, "entities": [
        {"id": e["id"], "start": e["start"], "r": [e["receipts"][t] for t in sorted(e["receipts"])],
         "p": [e["payments"][t] for t in sorted(e["payments"])],
         "missing": [t for t in sorted(e["reportedReceipts"]) if e["reportedReceipts"][t] is None]} for e in entities]})
    return data
