"""Synthetic rolled futures series for the GF-M51 experiment (#163).

Each market is 1000 weekday closes of a quarterly-rolled futures contract. Two worlds share the same
volatility process and differ only in drift:

* `trend`: the daily drift follows a two-state Markov chain (+mu / -mu) with a mean regime length of
  about 60 bars, so returns are positively autocorrelated over weeks;
* `null`: drift is 0 throughout, so past returns carry no information about future ones.

Contracts roll every 63 bars. On a roll bar the outgoing contract's close is reported as
`rollFromClose` and the incoming contract trades at a basis to it, so a naive back-adjusted series would
book the basis gap as profit. Every random number comes from seeded Python generators keyed by
version, seed, world and market.
"""
from __future__ import annotations

import math
import random
from datetime import date, timedelta

VERSION = "synthetic-futures-trend-dgp-1.0.0"

PARAMS = {
    "bars": 1000,
    "start": "2016-01-04",
    "rollEveryBars": 63,
    "rollBasisSd": 0.01,
    "annualTrendDrift": [0.10, 0.30],
    "switchProbability": 1 / 60,
    "annualVol": [0.12, 0.35],
    "volPersistence": 0.98,
    "volShock": 0.05,
    "tailDf": 5,
    "startPrice": [20.0, 200.0],
}


def _weekdays(start, n):
    out, d = [], start
    while len(out) < n:
        if d.weekday() < 5:
            out.append(d.isoformat())
        d += timedelta(days=1)
    return out


def market(world, seed, market_id):
    """Bars in the producer's `explicit_roll_closes` format, plus the hidden drift states."""
    if world not in ("trend", "null"):
        raise ValueError(world)
    p = PARAMS
    rng = random.Random(f"{VERSION}/{seed}/{world}/{market_id}")
    mu = rng.uniform(*p["annualTrendDrift"]) / 252
    sigma = rng.uniform(*p["annualVol"]) / math.sqrt(252)
    df = p["tailDf"]
    state = 1 if rng.random() < 0.5 else -1
    logvol, price = 0.0, rng.uniform(*p["startPrice"])
    factor = 1.0  # incoming contract's price relative to the underlying
    when = _weekdays(date.fromisoformat(p["start"]), p["bars"])
    bars, states = [], []
    for t in range(p["bars"]):
        if t:
            if rng.random() < p["switchProbability"]:
                state = -state
            logvol = p["volPersistence"] * logvol + rng.gauss(0, p["volShock"])
            tail = math.sqrt((df - 2) / rng.gammavariate(df / 2, 2))
            drift = state * mu if world == "trend" else 0.0
            price *= max(0.05, 1 + drift + sigma * math.exp(logvol) * tail * rng.gauss(0, 1))
        contract = t // p["rollEveryBars"]
        roll_from = None
        if t and t % p["rollEveryBars"] == 0:
            roll_from = f"{price * factor:.6f}"
            factor *= math.exp(rng.gauss(0, p["rollBasisSd"]))
        bars.append({"date": when[t], "contractId": f"{market_id}-K{contract:02d}", "close": f"{price * factor:.6f}",
                     "rollFromClose": roll_from})
        states.append(state if world == "trend" else 0)
    return {"id": market_id, "world": world, "bars": bars, "driftStates": states,
            "structure": {"dailyDrift": mu if world == "trend" else 0.0, "dailyVol": sigma}}


def population(world, prefix, seed, n):
    return [market(world, seed, f"{prefix}-M{i:03d}") for i in range(n)]
