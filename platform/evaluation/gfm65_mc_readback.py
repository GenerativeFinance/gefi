"""Independent exact readback of the GF-M65 intensity Monte Carlo (``avellaneda-stoikov-intensity-mc-1.0.0``). Refs #177.

Scope (S10-T09): synthetic ledger conservation, fill-event causality and quote identities for
``gefi_quant.market_making_stochastic.market_making_stochastic``. Nothing here changes the producer.

What the producer emits, and what it does not
---------------------------------------------
The producer returns only per-strategy summary statistics (P&L, spread capture and terminal inventory
moments and quantiles, mean maximum absolute inventory, fills per path, fill rate per posted quote and
two conservation residuals) plus paired P&L differences. It emits **no per-step records**: no quotes,
no reservation prices or spreads, no fill events or fill times, no cash or inventory paths and no mid
path. ``ABSENT_PER_STEP_RECORDS`` names these; ``missing_per_step_records`` asserts their absence on a
real artifact. Consequently no property below can be read back from producer-emitted steps. Instead
this module:

1. rebuilds every path from the configuration alone (``reconstruct``), using the declared generator
   (``random.Random(f"{seed}:{pathIndex}")``, one Gaussian per step for an arithmetic Brownian mid, then
   two uniforms per step, bid first) and its own arithmetic: ``fractions.Fraction`` for the ledger and
   tick prices, ``decimal.Decimal`` (60 digits) for the logarithm and the fill probability. The Brownian
   mid recursion is replayed in binary floating point because the declared model *is* that float
   recursion; every mid is then taken exactly as a Fraction. The producer's helpers are not imported;
2. emits its own per-step records and checks them (``verify_records``): cash/inventory continuity,
   cash change = -sum(signed size x fill price) (the producer has no fees), inventory change = sum of
   signed sizes, exact per-step wealth decomposition ``W[t+1] - W[t] = capture[t] + inv'[t] (mid[t+1] -
   mid[t])`` with ``W = cash + inventory x mid`` (mark-to-mid, as the producer's P&L is), quote
   identities, fill causality and the inventory limit;
3. compares the reconstruction with every summary statistic the producer emits (``compare_with_producer``).

Quote identity (the producer's documented formula, via ``market_making.as_quotes``)
    r = s - q gamma sigma^2 tau,  delta_a + delta_b = gamma sigma^2 tau + (2/gamma) ln(1 + gamma/k),
    tau = horizonSeconds - step x stepSeconds (> 0 at every quoted step; the terminal instant is never quoted),
    bid = floor((r - spread/2)/tick) tick, ask = ceil((r + spread/2)/tick) tick, and ask = bid + tick if ask <= bid.
    This is the standard Avellaneda-Stoikov form with outward tick rounding. ``symmetric_fixed`` uses
    r = s and spread = 2 x halfSpread. Variant noted: under inventory skew r can sit outside
    [s - spread/2, s + spread/2], so bid < mid < ask does NOT hold whenever quoting; only bid < ask holds.
    Quotes are not floored at zero: a supplied path (or a Brownian path) that goes non-positive is
    quoted at non-positive prices.

Fill model: each posted side fills ``quoteSize`` iff ``u < 1 - exp(-A exp(-k delta) dt)`` with ``delta`` the
quote's distance from the quote-time mid ``mid[t]``; the mid then moves to ``mid[t+1]``.

Inventory-limit rule (characterised): the producer checks the ask's limit AFTER applying a same-step bid
fill, so whether an ask is posted can depend on the same step's bid uniform. ``reconstruct`` replays that
(``limit_rule="sequential"``); ``limit_rule="pre_step"`` decides both sides from the pre-step inventory,
which is the strictly causal reading of "quotes that would breach the inventory limit are not posted".

Near-ties (a rounding or fill decision within 1e-9 of its boundary, where float and exact arithmetic
could disagree) are refused with ``NEAR_TIE`` rather than guessed. All data are synthetic.
"""

from decimal import Context, Decimal, ROUND_CEILING, ROUND_FLOOR
from fractions import Fraction
import math
import random

VERSION = "avellaneda-stoikov-intensity-mc-1.0.0"
CTX = Context(prec=60)
TIE = Decimal("1e-9")
TOLERANCE = 1e-9
ABSENT_PER_STEP_RECORDS = ("quotes", "reservationPrice", "optimalSpread", "fills", "fillTimes", "cashPath",
                           "inventoryPath", "midPath", "steps", "paths_detail")
SUMMARY_KEYS = {"id", "type", "pnl", "spreadCapture", "terminalInventory", "meanMaxAbsInventory", "fillsPerPath",
                "fillRatePerPostedQuote", "maxAbsCashConservationResidual", "maxAbsInventoryConservationResidual"}


class ReadbackRefusal(ValueError):
    def __init__(self, reason, detail):
        super().__init__(f"{reason}: {detail}")
        self.reason, self.detail = reason, detail


def _dec(x):
    x = Fraction(x)
    return CTX.divide(Decimal(x.numerator), Decimal(x.denominator))


def _frac(d):
    return Fraction(d)


def params(c):
    """Exact parameters from the configuration strings (the producer's float conversion is not used)."""
    p = {"tick": Fraction(c["tickSize"]), "size": c["quoteSize"], "limit": c["inventoryLimit"],
         "gamma": Fraction(c["riskAversion"]), "sigma": Fraction(c["volatility"]), "A": Fraction(c["intensityA"]),
         "k": Fraction(c["liquidityK"]), "horizon": Fraction(c["horizonSeconds"]), "steps": c["steps"],
         "cash": Fraction(c["initialCash"]), "inventory": c["initialInventory"], "paths": c["paths"], "seed": c["seed"]}
    p["dt"] = p["horizon"] / p["steps"]
    return p


def quote(strategy, p, mid, inventory, step):
    """Independent quote: (reservation, spread, bid, ask, tau) as (Decimal, Decimal, Fraction, Fraction, Fraction)."""
    tau = p["horizon"] - step * p["dt"]
    if strategy["type"] == "avellaneda_stoikov":
        g, s2 = p["gamma"], p["sigma"] ** 2
        reservation = _dec(mid - inventory * g * s2 * tau)
        spread = CTX.add(_dec(g * s2 * tau), CTX.multiply(_dec(2 / g), CTX.ln(_dec(1 + g / p["k"]))))
        exact = False
    else:
        reservation, spread, exact = _dec(mid), _dec(2 * Fraction(strategy["halfSpread"])), True
    if exact:
        lo_units = (mid - Fraction(strategy["halfSpread"])) / p["tick"]
        hi_units = (mid + Fraction(strategy["halfSpread"])) / p["tick"]
        bid_u, ask_u = math.floor(lo_units), math.ceil(hi_units)
        margins = [abs(_dec(u) - _dec(round(u))) for u in (lo_units, hi_units) if u.denominator != 1]
    else:
        lo = CTX.divide(CTX.subtract(reservation, CTX.divide(spread, 2)), _dec(p["tick"]))
        hi = CTX.divide(CTX.add(reservation, CTX.divide(spread, 2)), _dec(p["tick"]))
        bid_u, ask_u = int(lo.to_integral_value(ROUND_FLOOR)), int(hi.to_integral_value(ROUND_CEILING))
        margins = [abs(CTX.subtract(v, v.to_integral_value())) for v in (lo, hi)]
    if any(m < TIE for m in margins):
        raise ReadbackRefusal("NEAR_TIE", f"tick rounding within {TIE} at step {step}")
    bid, ask = bid_u * p["tick"], ask_u * p["tick"]
    if ask <= bid:
        ask = bid + p["tick"]
    return reservation, spread, bid, ask, tau


def fill_probability(p, delta):
    """1 - exp(-A exp(-k delta) dt), 60 digits."""
    intensity = CTX.multiply(_dec(p["A"]), CTX.exp(_dec(-p["k"] * delta)))
    return CTX.subtract(Decimal(1), CTX.exp(CTX.minus(CTX.multiply(intensity, _dec(p["dt"])))))


def _draws(c, p, path_index):
    """Declared generator: mids (exact Fractions of the float recursion) and per-step uniform pairs."""
    rng = random.Random(f"{p['seed']}:{path_index}")
    model = c["midModel"]
    if model["type"] == "arithmetic_brownian":
        mids, sd = [float(Fraction(model["startMid"]))], float(p["sigma"]) * math.sqrt(float(p["horizon"]) / p["steps"])
        for _ in range(p["steps"]):
            mids.append(mids[-1] + rng.gauss(0.0, sd))
        mids = [Fraction(m) for m in mids]
    else:
        mids = [Fraction(x) for x in model["prices"]]
    return mids, [(rng.random(), rng.random()) for _ in range(p["steps"])]


def reconstruct_path(c, p, strategy, mids, uniforms, limit_rule="sequential"):
    """Per-step exact records for one strategy on one path."""
    cash, inv, steps, fills = p["cash"], p["inventory"], [], []
    for t in range(p["steps"]):
        mid = mids[t]
        reservation, spread, bid, ask, tau = quote(strategy, p, mid, inv, t)
        row = {"step": t, "time": t * p["dt"], "tau": tau, "mid": mid, "midNext": mids[t + 1], "cashBefore": cash,
               "inventoryBefore": inv, "reservation": reservation, "spread": spread, "bid": bid, "ask": ask, "sides": []}
        pre = inv
        for side, price, u in (("bid", bid, uniforms[t][0]), ("ask", ask, uniforms[t][1])):
            signed = p["size"] if side == "bid" else -p["size"]
            basis = inv if limit_rule == "sequential" else pre
            posted = abs(basis + signed) <= p["limit"]
            entry = {"side": side, "price": price, "posted": posted, "quoteId": f"{strategy['id']}:{t}:{side}", "u": u}
            if posted:
                delta = mid - price if side == "bid" else price - mid
                prob = fill_probability(p, delta)
                if abs(CTX.subtract(Decimal(u), prob)) < TIE:
                    raise ReadbackRefusal("NEAR_TIE", f"fill decision within {TIE} at step {t} {side}")
                entry.update(delta=delta, probability=prob, filled=Decimal(u) < prob)
                if entry["filled"]:
                    inv += signed
                    cash -= signed * price
                    fills.append({"step": t, "time": t * p["dt"], "side": side, "price": price, "size": p["size"],
                                  "quoteId": entry["quoteId"], "inventoryAfter": inv})
            row["sides"].append(entry)
        row.update(cashAfter=cash, inventoryAfter=inv)
        steps.append(row)
    return {"strategy": dict(strategy), "initialMid": mids[0], "finalMid": mids[-1], "steps": steps, "fills": fills,
            **ledger_summary(p, mids, steps, fills)}


def ledger_summary(p, mids, steps, fills):
    cash = steps[-1]["cashAfter"] if steps else p["cash"]
    inv = steps[-1]["inventoryAfter"] if steps else p["inventory"]
    capture = sum((f["size"] * ((steps[f["step"]]["mid"] - f["price"]) if f["side"] == "bid" else
                                (f["price"] - steps[f["step"]]["mid"])) for f in fills), Fraction(0))
    inventory_pnl = sum((r["inventoryAfter"] * (r["midNext"] - r["mid"]) for r in steps), Fraction(0))
    pnl = cash + inv * mids[-1] - (p["cash"] + p["inventory"] * mids[0])
    return {"pnl": pnl, "capture": capture, "inventoryPnl": inventory_pnl, "terminalInventory": inv,
            "maxAbsInventory": max([abs(p["inventory"])] + [abs(r["inventoryAfter"]) for r in steps]),
            "fillCount": len(fills), "postedCount": sum(e["posted"] for r in steps for e in r["sides"])}


def reconstruct(c, limit_rule="sequential"):
    """{strategyId: [path record, ...]} rebuilt from the configuration alone."""
    p = params(c)
    out = {s["id"]: [] for s in c["strategies"]}
    for i in range(p["paths"]):
        mids, uniforms = _draws(c, p, i)
        for s in c["strategies"]:
            out[s["id"]].append(reconstruct_path(c, p, s, mids, uniforms, limit_rule))
    return out


def verify_records(c, path):
    """Check one path's per-step records against the ledger, quote and causality identities. Returns mismatches."""
    p, bad = params(c), []
    steps, fills, strategy = path["steps"], path["fills"], path["strategy"]
    by_step = {}
    for f in fills:
        by_step.setdefault(f["step"], []).append(f)
    cash, inv = p["cash"], p["inventory"]
    wealth0 = p["cash"] + p["inventory"] * path["initialMid"]
    capture_total, inventory_total = Fraction(0), Fraction(0)
    for t, r in enumerate(steps):
        if r["step"] != t or r["time"] != t * p["dt"]:
            bad.append(f"step {t}: clock")
        if (r["cashBefore"], r["inventoryBefore"]) != (cash, inv):
            bad.append(f"step {t}: ledger continuity")
        if t + 1 < len(steps) and r["midNext"] != steps[t + 1]["mid"]:
            bad.append(f"step {t}: mid continuity")
        reservation, spread, bid, ask, tau = quote(strategy, p, r["mid"], r["inventoryBefore"], t)
        if not tau > 0 or r["tau"] != tau:
            bad.append(f"step {t}: tau")
        if (r["reservation"], r["spread"], r["bid"], r["ask"]) != (reservation, spread, bid, ask):
            bad.append(f"step {t}: quote identity")
        if not r["bid"] < r["ask"]:
            bad.append(f"step {t}: crossed quote")
        quoted = {e["side"]: e for e in r["sides"]}
        if set(quoted) != {"bid", "ask"} or quoted["bid"]["price"] != r["bid"] or quoted["ask"]["price"] != r["ask"]:
            bad.append(f"step {t}: posted price differs from quote")
        dcash, dinv, capture, running = Fraction(0), 0, Fraction(0), r["inventoryBefore"]
        expected_ids = []
        for e in r["sides"]:
            signed = p["size"] if e["side"] == "bid" else -p["size"]
            if e["posted"] != (abs(running + signed) <= p["limit"]):
                bad.append(f"step {t}: {e['side']} posting vs inventory limit")
            if not e["posted"]:
                continue
            delta = r["mid"] - e["price"] if e["side"] == "bid" else e["price"] - r["mid"]  # quote-time mid only
            if e["delta"] != delta or e["probability"] != fill_probability(p, delta):
                bad.append(f"step {t}: {e['side']} fill probability not from quote-time distance")
            if e["filled"] != (Decimal(e["u"]) < e["probability"]):
                bad.append(f"step {t}: {e['side']} fill decision")
            if e["filled"]:
                running += signed
                expected_ids.append(e["quoteId"])
                if abs(running) > p["limit"]:
                    bad.append(f"step {t}: inventory limit breached")
        got = by_step.get(t, [])
        if [f["quoteId"] for f in got] != expected_ids:
            bad.append(f"step {t}: fill events do not match filled quotes")
        for f in got:
            q = quoted.get(f["side"])
            if (q is None or f["quoteId"] != q["quoteId"] or f["price"] != q["price"] or f["time"] != r["time"]
                    or f["quoteId"].split(":")[-2] != str(t)):
                bad.append(f"step {t}: fill not against the quote posted at its own step")
            signed = f["size"] if f["side"] == "bid" else -f["size"]
            dcash -= signed * f["price"]
            dinv += signed
            capture += f["size"] * ((r["mid"] - f["price"]) if f["side"] == "bid" else (f["price"] - r["mid"]))
        if r["cashAfter"] - r["cashBefore"] != dcash:
            bad.append(f"step {t}: cash change != -sum(signed size x price)")
        if r["inventoryAfter"] - r["inventoryBefore"] != dinv:
            bad.append(f"step {t}: inventory change != sum(signed size)")
        w_before = r["cashBefore"] + r["inventoryBefore"] * r["mid"]
        w_after = r["cashAfter"] + r["inventoryAfter"] * r["midNext"]
        inv_pnl = r["inventoryAfter"] * (r["midNext"] - r["mid"])
        if w_after - w_before != capture + inv_pnl:
            bad.append(f"step {t}: wealth decomposition")
        capture_total += capture
        inventory_total += inv_pnl
        cash, inv = r["cashAfter"], r["inventoryAfter"]
    stray = set(by_step) - set(range(len(steps)))
    if stray:
        bad.append(f"fills at steps without quotes: {sorted(stray)}")
    final = cash + inv * path["finalMid"]
    if final - wealth0 != path["pnl"] or path["pnl"] != capture_total + inventory_total:
        bad.append("final P&L decomposition")
    if (path["capture"], path["inventoryPnl"], path["terminalInventory"], path["fillCount"]) != (
            capture_total, inventory_total, inv, len(fills)):
        bad.append("path summary")
    return bad


def _quantile(sorted_values, q):
    h = (len(sorted_values) - 1) * Fraction(q)
    lo = math.floor(h)
    hi = min(lo + 1, len(sorted_values) - 1)
    return sorted_values[lo] + (h - lo) * (sorted_values[hi] - sorted_values[lo])


def _stats(values):
    n, s = len(values), sorted(values)
    mean = sum(values, Fraction(0)) / n
    var = sum(((v - mean) ** 2 for v in values), Fraction(0)) / (n - 1) if n > 1 else Fraction(0)
    sd = math.sqrt(var)
    return {"mean": mean, "standardDeviation": sd, "standardError": sd / math.sqrt(n), "min": s[0], "max": s[-1],
            "quantiles": {"p05": _quantile(s, "0.05"), "p50": _quantile(s, "0.5"), "p95": _quantile(s, "0.95")}}


def _close(name, expected, got, bad, scale=1.0):
    if not isinstance(got, (int, float)) or not math.isfinite(got) or abs(float(expected) - got) > TOLERANCE * max(1.0, scale):
        bad.append(f"{name}: readback {float(expected)!r} vs producer {got!r}")


def compare_stats(name, mine, theirs, bad, scale):
    for key in ("mean", "standardDeviation", "standardError", "min", "max"):
        _close(f"{name}.{key}", mine[key], theirs.get(key), bad, scale)
    for key in ("p05", "p50", "p95"):
        _close(f"{name}.quantiles.{key}", mine["quantiles"][key], theirs.get("quantiles", {}).get(key), bad, scale)


def compare_with_producer(c, output, rebuilt):
    """Every producer-emitted summary against the exact reconstruction. Returns mismatches."""
    bad = []
    if output.get("modelVersion") != VERSION:
        bad.append("modelVersion")
    p = params(c)
    strategies = output.get("strategies", [])
    if [s.get("id") for s in strategies] != [s["id"] for s in c["strategies"]]:
        return bad + ["strategy ids"]
    if output.get("stepSeconds") != float(p["dt"]):
        bad.append("stepSeconds")
    for s in strategies:
        rows = rebuilt[s["id"]]
        scale = float(max(abs(p["cash"]), max(abs(r["initialMid"]) for r in rows)) * max(1, p["size"]) * max(1, p["limit"]))
        compare_stats(f"{s['id']}.pnl", _stats([r["pnl"] for r in rows]), s["pnl"], bad, scale)
        compare_stats(f"{s['id']}.spreadCapture", _stats([r["capture"] for r in rows]), s["spreadCapture"], bad, scale)
        compare_stats(f"{s['id']}.terminalInventory", _stats([Fraction(r["terminalInventory"]) for r in rows]),
                      s["terminalInventory"], bad, 1.0)
        fills, posted = sum(r["fillCount"] for r in rows), sum(r["postedCount"] for r in rows)
        exact = {"meanMaxAbsInventory": float(Fraction(sum(r["maxAbsInventory"] for r in rows), len(rows))),
                 "fillsPerPath": float(Fraction(fills, len(rows))),
                 "fillRatePerPostedQuote": float(Fraction(fills, posted)) if posted else None}
        for key, value in exact.items():
            if s.get(key) != value:
                bad.append(f"{s['id']}.{key}: readback {value!r} vs producer {s.get(key)!r}")
        if s.get("maxAbsInventoryConservationResidual") != 0:
            bad.append(f"{s['id']}.maxAbsInventoryConservationResidual")
        _close(f"{s['id']}.maxAbsCashConservationResidual", 0, s.get("maxAbsCashConservationResidual"), bad, scale)
    first = c["strategies"][0]["id"]
    for d in output.get("pairedDifferences", []):
        diffs = [a["pnl"] - b["pnl"] for a, b in zip(rebuilt[d["strategyId"]], rebuilt[first])]
        scale = float(max(abs(r["initialMid"]) for r in rebuilt[first]) * max(1, p["limit"]))
        compare_stats(f"paired.{d['strategyId']}", _stats(diffs), d["pnlDifference"], bad, scale)
    return bad


def missing_per_step_records(output):
    """Names of per-step record families the artifact does not carry (the documented limitation)."""
    keys = set(output)
    for s in output.get("strategies", []):
        keys |= set(s)
    return [name for name in ABSENT_PER_STEP_RECORDS if name not in keys]


def readback(c, output, limit_rule="sequential"):
    """Full readback: rebuild, verify every path's records, compare with the producer's summaries."""
    rebuilt = reconstruct(c, limit_rule)
    bad = [f"{sid}[{i}] {m}" for sid, rows in rebuilt.items() for i, row in enumerate(rows) for m in verify_records(c, row)]
    bad += compare_with_producer(c, output, rebuilt)
    return {"mismatches": bad, "rebuilt": rebuilt, "missingPerStepRecords": missing_per_step_records(output)}
