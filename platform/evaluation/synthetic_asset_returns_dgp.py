"""Synthetic four-asset monthly return universes for the GF-M02 experiment (#115).

Each universe has four assets driven by a market factor, a sector factor shared by two of them and
idiosyncratic noise. Three things change over time and are never told to the optimiser:

* a two-state Markov regime (calm / stress) that raises factor volatility and so correlation;
* per-asset volatility multipliers following a log AR(1);
* fat tails, via a Student-t scale mixture shared by all assets in a month.

Every random number comes from seeded Python generators keyed by version, seed and universe.
"""
from __future__ import annotations

import math
import random

VERSION = "synthetic-asset-returns-dgp-1.0.0"

PARAMS = {
    "assets": 4,
    "months": 300,
    "annualIdioVol": [0.05, 0.30],
    "marketBeta": [0.3, 1.4],
    "sectorLoading": [0.0, 0.8],
    "annualMarketVol": 0.15,
    "annualSectorVol": 0.10,
    "stressFactorMultiplier": 2.2,
    "calmToStress": 0.03,
    "stressToCalm": 0.15,
    "volPersistence": 0.9,
    "volShock": 0.15,
    "tailDf": 5,
    "annualDrift": [0.02, 0.08],
}


def universe(seed, index):
    """Monthly simple returns (list of months, each a list of 4) and the universe's declared structure."""
    p = PARAMS
    rng = random.Random(f"{VERSION}/{seed}/{index}")
    n = p["assets"]
    m = lambda annual: annual / math.sqrt(12)
    beta = [rng.uniform(*p["marketBeta"]) for _ in range(n)]
    sector = [rng.uniform(*p["sectorLoading"]) if i < 2 else 0.0 for i in range(n)]
    idio = [m(rng.uniform(*p["annualIdioVol"])) for _ in range(n)]
    drift = [rng.uniform(*p["annualDrift"]) / 12 for _ in range(n)]
    state, logvol = 0, [0.0] * n
    months, regimes = [], []
    for _ in range(p["months"]):
        if rng.random() < (p["calmToStress"] if state == 0 else p["stressToCalm"]):
            state = 1 - state
        mult = p["stressFactorMultiplier"] if state else 1.0
        logvol = [p["volPersistence"] * v + rng.gauss(0, p["volShock"]) for v in logvol]
        scale = math.sqrt(p["tailDf"] / rng.gammavariate(p["tailDf"] / 2, 2)) * math.sqrt((p["tailDf"] - 2) / p["tailDf"])
        f_mkt = rng.gauss(0, m(p["annualMarketVol"]) * mult)
        f_sec = rng.gauss(0, m(p["annualSectorVol"]) * mult)
        r = [drift[i] + scale * (beta[i] * f_mkt + sector[i] * f_sec + idio[i] * math.exp(logvol[i]) * rng.gauss(0, 1))
             for i in range(n)]
        months.append([max(-0.95, x) for x in r])
        regimes.append(state)
    return {"returns": months, "regimes": regimes,
            "structure": {"beta": beta, "sector": sector, "idioMonthlyVol": idio, "monthlyDrift": drift}}


def population(seed, universes):
    return [universe(seed, u) for u in range(universes)]
