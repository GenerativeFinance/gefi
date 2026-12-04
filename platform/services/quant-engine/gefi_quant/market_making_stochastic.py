"""Seeded intensity-based fill Monte Carlo for market-making quotes (GF-M65).

This variant of the Avellaneda-Stoikov baseline works on a discrete time grid:
1. At each step a strategy posts a bid and an ask, rounded outward to the tick.
2. Each side fills one `quoteSize` with probability
   1 - exp(-A exp(-k delta) dt), where delta is the quote's distance from mid.
3. The mid then moves, either as a seeded arithmetic Brownian step or along a
   supplied path.

Strategies are compared on common random numbers, so path i uses the same mid
moves and the same fill uniforms for every strategy, and the paired
differences are reported. Quotes that would breach the inventory limit are
not posted. Cash and inventory are re-derived from the fill log on every
path, so conservation is checked rather than assumed.
"""
from copy import deepcopy
import math
import random

from .market_making import as_quotes
from .reference_common import NumericalError, blocked, decimal, fields, identity, integer, metadata

VERSION = "avellaneda-stoikov-intensity-mc-1.0.0"
LIMITATIONS = [
    "fill arrivals follow the declared exponential intensity A*exp(-k*delta), at most one fill per side per step; no queue or depth model",
    "the Brownian mid is a model assumption; a supplied path is replayed without regard to how quotes would affect it",
    "Monte Carlo statistics carry sampling error; the reported standard errors are the only uncertainty shown",
    "simulation only: no order is transmitted",
]


def _round(value, tick, up):
    units = value / tick
    return (math.ceil(units - 1e-12) if up else math.floor(units + 1e-12)) * tick


def _quantile(sorted_values, q):
    h = (len(sorted_values) - 1) * q
    lo = math.floor(h)
    hi = min(lo + 1, len(sorted_values) - 1)
    return sorted_values[lo] + (h - lo) * (sorted_values[hi] - sorted_values[lo])


def _stats(values):
    n = len(values)
    mean = math.fsum(values) / n
    sd = math.sqrt(math.fsum((v - mean) ** 2 for v in values) / (n - 1)) if n > 1 else 0.0
    s = sorted(values)
    return {"mean": mean, "standardDeviation": sd, "standardError": sd / math.sqrt(n), "min": s[0], "max": s[-1],
            "quantiles": {"p05": _quantile(s, 0.05), "p50": _quantile(s, 0.5), "p95": _quantile(s, 0.95)}}


def _quotes(strategy, p, mid, inventory, tau):
    if strategy["type"] == "avellaneda_stoikov":
        reservation, spread = as_quotes(mid, inventory, tau, p["gamma"], p["sigma"], p["k"])
    else:
        reservation, spread = mid, 2 * strategy["halfSpread"]
    bid, ask = _round(reservation - spread / 2, p["tick"], False), _round(reservation + spread / 2, p["tick"], True)
    if ask <= bid:
        ask = bid + p["tick"]
    return bid, ask


def _path(p, strategies, mids, uniforms):
    out = []
    for s in strategies:
        cash, inv, fills, posted = p["cash"], p["inventory"], [], 0
        max_inv = abs(inv)
        for step in range(p["steps"]):
            mid, tau = mids[step], p["horizon"] - step * p["dt"]
            bid, ask = _quotes(s, p, mid, inv, tau)
            for side, price, u in (("bid", bid, uniforms[step][0]), ("ask", ask, uniforms[step][1])):
                signed = p["size"] if side == "bid" else -p["size"]
                if abs(inv + signed) > p["limit"]:
                    continue  # suppressed: would breach the inventory limit if filled
                posted += 1
                delta = mid - price if side == "bid" else price - mid
                prob = -math.expm1(-p["A"] * math.exp(-p["k"] * delta) * p["dt"])
                if u < prob:
                    inv += signed; cash -= signed * price
                    fills.append((side, price, mid))
            max_inv = max(max_inv, abs(inv))
        final = mids[-1]
        flows = math.fsum(-p["size"] * f[1] if f[0] == "bid" else p["size"] * f[1] for f in fills)
        bought = sum(f[0] == "bid" for f in fills) * p["size"]; sold = sum(f[0] == "ask" for f in fills) * p["size"]
        capture = math.fsum(p["size"] * ((m - px) if side == "bid" else (px - m)) for side, px, m in fills)
        pnl = cash + inv * final - (p["cash"] + p["inventory"] * mids[0])
        out.append({"pnl": pnl, "capture": capture, "terminalInventory": inv, "maxAbsInventory": max_inv, "fills": len(fills),
                    "posted": posted, "cashResidual": cash - p["cash"] - flows, "inventoryResidual": inv - p["inventory"] - bought + sold})
    return out


def market_making_stochastic(c):
    if not isinstance(c, dict):
        raise NumericalError("INPUT_FIELDS", "market_making_stochastic")
    meta = metadata(c, "GF-M65", VERSION)
    if c.get("requestedAssurance") == "proof_required":
        return blocked(meta)
    fields(c, "instrumentId tickSize quoteSize inventoryLimit riskAversion volatility intensityA liquidityK horizonSeconds steps "
              "initialCash initialInventory midModel paths seed strategies requestedAssurance", "market_making_stochastic")
    identity(c["instrumentId"], "instrumentId")
    p = {"tick": float(decimal(c["tickSize"], "tickSize")), "size": integer(c["quoteSize"], 1, 1_000_000, "quoteSize"),
         "limit": integer(c["inventoryLimit"], 0, 10_000_000, "inventoryLimit"),
         "gamma": float(decimal(c["riskAversion"], "riskAversion")), "sigma": float(decimal(c["volatility"], "volatility")),
         "A": float(decimal(c["intensityA"], "intensityA")), "k": float(decimal(c["liquidityK"], "liquidityK")),
         "horizon": float(decimal(c["horizonSeconds"], "horizonSeconds")), "steps": integer(c["steps"], 1, 5_000, "steps"),
         "cash": float(decimal(c["initialCash"], "initialCash")),
         "inventory": integer(c["initialInventory"], -10_000_000, 10_000_000, "initialInventory")}
    if not (p["tick"] > 0 and p["gamma"] > 0 and p["sigma"] >= 0 and p["A"] >= 0 and p["k"] > 0 and p["horizon"] > 0):
        raise NumericalError("PARAMETER_DOMAIN", "market_making_stochastic")
    if abs(p["inventory"]) > p["limit"]:
        raise NumericalError("INITIAL_INVENTORY_LIMIT", "initialInventory")
    p["dt"] = p["horizon"] / p["steps"]
    paths, seed = integer(c["paths"], 1, 20_000, "paths"), integer(c["seed"], 0, 2**63 - 1, "seed")
    if not isinstance(c["strategies"], list) or not 1 <= len(c["strategies"]) <= 4:
        raise NumericalError("STRATEGY_LIMIT", "strategies")
    strategies, ids = [], set()
    for s in c["strategies"]:
        kind = s.get("type") if isinstance(s, dict) else None
        if kind == "avellaneda_stoikov":
            fields(s, "id type", "strategies")
            row = {"id": s["id"], "type": kind}
        elif kind == "symmetric_fixed":
            fields(s, "id type halfSpread", "strategies")
            row = {"id": s["id"], "type": kind, "halfSpread": float(decimal(s["halfSpread"], "halfSpread"))}
            if row["halfSpread"] < 0:
                raise NumericalError("STRATEGY_DOMAIN", "halfSpread")
        else:
            raise NumericalError("STRATEGY_TYPE", "strategies.type")
        identity(s["id"], "strategies.id")
        if s["id"] in ids:
            raise NumericalError("DUPLICATE_ID", "strategies.id")
        ids.add(s["id"]); strategies.append(row)
    if paths * p["steps"] * len(strategies) > 2_000_000:
        raise NumericalError("WORK_LIMIT", "paths*steps*strategies")
    model = c["midModel"]
    kind = model.get("type") if isinstance(model, dict) else None
    if kind == "arithmetic_brownian":
        fields(model, "type startMid", "midModel")
        start = float(decimal(model["startMid"], "midModel.startMid"))
        supplied = None
    elif kind == "supplied_path":
        fields(model, "type prices sourceId", "midModel")
        identity(model["sourceId"], "midModel.sourceId")
        if not isinstance(model["prices"], list) or len(model["prices"]) != p["steps"] + 1:
            raise NumericalError("PATH_LENGTH", "midModel.prices")
        supplied = [float(decimal(x, "midModel.prices")) for x in model["prices"]]
        start = supplied[0]
    else:
        raise NumericalError("MID_MODEL", "midModel.type")
    if start <= 0:
        raise NumericalError("PARAMETER_DOMAIN", "startMid")

    results = {s["id"]: [] for s in strategies}
    for i in range(paths):
        rng = random.Random(f"{seed}:{i}")  # string seeds hash deterministically across platforms
        if supplied is None:
            mids, step_sd = [start], p["sigma"] * math.sqrt(p["dt"])
            for _ in range(p["steps"]):
                mids.append(mids[-1] + rng.gauss(0.0, step_sd))
        else:
            mids = supplied
        uniforms = [(rng.random(), rng.random()) for _ in range(p["steps"])]
        for s, r in zip(strategies, _path(p, strategies, mids, uniforms)):
            results[s["id"]].append(r)

    def summary(rows):
        fills, posted = sum(r["fills"] for r in rows), sum(r["posted"] for r in rows)
        return {"pnl": _stats([r["pnl"] for r in rows]), "spreadCapture": _stats([r["capture"] for r in rows]),
                "terminalInventory": _stats([float(r["terminalInventory"]) for r in rows]),
                "meanMaxAbsInventory": sum(r["maxAbsInventory"] for r in rows) / len(rows),
                "fillsPerPath": fills / len(rows), "fillRatePerPostedQuote": fills / posted if posted else None,
                "maxAbsCashConservationResidual": max(abs(r["cashResidual"]) for r in rows),
                "maxAbsInventoryConservationResidual": max(abs(r["inventoryResidual"]) for r in rows)}
    out = [{"id": s["id"], "type": s["type"], **summary(results[s["id"]])} for s in strategies]
    paired = []
    for a in strategies[1:]:
        diff = [x["pnl"] - y["pnl"] for x, y in zip(results[a["id"]], results[strategies[0]["id"]])]
        paired.append({"strategyId": a["id"], "minusStrategyId": strategies[0]["id"], "pnlDifference": _stats(diff)})
    return {**meta, "artifactType": "market_making_intensity_monte_carlo", "artifactVersion": 1,
            "executionStatus": "simulated_no_orders_transmitted", "computationStatus": "computed_provisional",
            "priceUnit": "currency_per_unit", "timeUnit": "seconds", "stepSeconds": p["dt"], "paths": paths,
            "randomness": {"generator": "python_mersenne_twister", "seedDerivation": "random.Random(f'{seed}:{pathIndex}')",
                           "commonRandomNumbersAcrossStrategies": True},
            "fillModel": "per_step_bernoulli_1_minus_exp_minus_A_exp_minus_k_delta_dt",
            "midModel": kind, "strategies": out, "pairedDifferences": paired,
            "permittedUse": "research_simulation_only", "limitations": LIMITATIONS, "input": deepcopy(c)}
