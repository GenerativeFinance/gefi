"""Point-in-time bar validation and exact research-return accounting (GF-M51..M53).

Shared by research signal engines. It never places orders and never claims a
future-return property; outputs are labelled research simulations.
"""

from __future__ import annotations

from fractions import Fraction

from .cash import NumericalError, day
from .reference_common import decimal, fields, identity, integer

PLACES = 12


def dec(value, places: int = PLACES) -> str | None:
    """Half-even decimal string for an exact Fraction; None stays None."""
    if value is None:
        return None
    value = Fraction(value)
    scale = 10**places
    n, d = value.numerator * scale, value.denominator
    q, r = divmod(abs(n), d)
    q += int(2 * r > d or (2 * r == d and q % 2))
    sign = "-" if n < 0 and q else ""
    text = str(q).zfill(places + 1)
    return f"{sign}{text[:-places]}.{text[-places:]}"


def positive_price(value, field):
    result = decimal(value, field)
    if result <= 0:
        raise NumericalError("NONPOSITIVE_PRICE", field)
    return result


def dates(rows, field):
    previous, out = None, []
    for row in rows:
        current = day(row["date"], f"{field}.date")
        if previous is not None and current <= previous:
            raise NumericalError("BAR_ORDER", f"{field}.date")
        previous = current
        out.append(row["date"])
    return out


def roll_aware_bars(c: dict, limit: int = 1000):
    """Validate closes with explicit contract rolls; return dates, simple returns, index.

    returns[t] is the held contract's return over (t-1, t]. On a roll bar the
    outgoing contract's same-day close supplies that return, and the incoming
    close becomes the base for t+1, so a roll gap is never booked as P&L.
    """
    if c.get("priceAdjustmentPolicy") != "explicit_roll_closes":
        raise NumericalError("PRICE_ADJUSTMENT_POLICY", "priceAdjustmentPolicy")
    bars = c["bars"]
    if not isinstance(bars, list) or not 3 <= len(bars) <= limit:
        raise NumericalError("BAR_LIMIT", "bars")
    for row in bars:
        fields(row, "date contractId close rollFromClose", "bar")
        identity(row["contractId"], "bar.contractId")
    when = dates(bars, "bars")
    closes = [positive_price(b["close"], "bar.close") for b in bars]
    if bars[0]["rollFromClose"] is not None:
        raise NumericalError("ROLL_ON_FIRST_BAR", "bars[0]")
    returns, index = [None], [Fraction(1)]
    for t in range(1, len(bars)):
        rolled = bars[t]["contractId"] != bars[t - 1]["contractId"]
        if rolled != (bars[t]["rollFromClose"] is not None):
            raise NumericalError("ROLL_CLOSE_REQUIRED" if rolled else "UNEXPECTED_ROLL_CLOSE", f"bars[{t}]")
        end = positive_price(bars[t]["rollFromClose"], "rollFromClose") if rolled else closes[t]
        r = end / closes[t - 1] - 1
        returns.append(r)
        index.append(index[-1] * (1 + r))
    return when, returns, index, closes


def regimes(rows, when):
    if not isinstance(rows, list) or len(rows) > 24:
        raise NumericalError("REGIME_LIMIT", "regimes")
    out, seen = [], set()
    for row in rows:
        fields(row, "id startDate endDate", "regime")
        rid = identity(row["id"], "regime.id")
        if rid in seen or day(row["startDate"], "startDate") > day(row["endDate"], "endDate"):
            raise NumericalError("REGIME_TERMS", rid)
        seen.add(rid)
        out.append((rid, row["startDate"], row["endDate"]))
    return out


def cost_rate(value, field="costBpsPerUnitTurnover"):
    return Fraction(integer(value, 0, 10_000, field), 10_000)


def account(weights: list, returns: list, cost: Fraction, first: int):
    """weights[t] is exposure held over (t, t+1]; costs charged on |change| at t.

    Returns per-interval rows keyed by the end bar t+1, starting after `first`.
    """
    gross_curve, net_curve, rows = Fraction(1), Fraction(1), []
    peak, max_dd, turnover, previous = Fraction(1), Fraction(0), Fraction(0), Fraction(0)
    abs_exposure = net_exposure = Fraction(0)
    for t in range(first, len(returns) - 1):
        w = weights[t]
        trade = abs(w - previous)
        turnover += trade
        gross = w * returns[t + 1]
        charge = trade * cost
        net = gross - charge
        gross_curve *= 1 + gross
        net_curve *= 1 + net
        if net_curve <= 0:
            raise NumericalError("RESEARCH_EQUITY_EXHAUSTED", f"bars[{t + 1}]")
        peak = max(peak, net_curve)
        max_dd = max(max_dd, 1 - net_curve / peak)
        abs_exposure += abs(w)
        net_exposure += w
        previous = w
        rows.append({"t": t + 1, "weight": w, "trade": trade, "gross": gross, "cost": charge, "net": net, "netCurve": net_curve})
    n = len(rows)
    return {
        "rows": rows,
        "grossReturn": gross_curve - 1,
        "netReturn": net_curve - 1,
        "maxDrawdown": max_dd,
        "turnover": turnover,
        "averageAbsoluteExposure": None if n == 0 else abs_exposure / n,
        "averageNetExposure": None if n == 0 else net_exposure / n,
        "intervals": n,
    }


def compound(rows, when, start, end):
    value, count = Fraction(1), 0
    for row in rows:
        if start <= when[row["t"]] <= end:
            value *= 1 + row["net"]
            count += 1
    return (value - 1 if count else None), count


def summary(acc):
    return {k: dec(acc[k]) for k in ("grossReturn", "netReturn", "maxDrawdown", "turnover",
                                     "averageAbsoluteExposure", "averageNetExposure")} | {"intervals": acc["intervals"]}


def break_even_cost(intervals, cap_bps: int = 10_000):
    """Cost rate per unit turnover at which compounded net return crosses zero.

    `intervals` are (factor_without_cost, turnover, extra_multiplier) where the
    net factor is extra * (factor - rate * turnover) for trend-style accounting.
    Net return is non-increasing in the rate, so bisection on floats is sound;
    the result is a reported diagnostic with its declared tolerance, not exact.
    """
    def net(rate):
        value = 1.0
        for base, trade, extra in intervals:
            f = extra * (base - rate * trade)
            if f <= 0:
                return -1.0
            value *= f
        return value - 1

    if net(0.0) <= 0:
        return {"status": "no_positive_return_before_costs", "breakEvenBps": None}
    hi = cap_bps / 10_000
    if net(hi) > 0:
        return {"status": "above_declared_cap", "breakEvenBps": None, "capBps": cap_bps}
    lo = 0.0
    for _ in range(80):
        mid = (lo + hi) / 2
        lo, hi = (mid, hi) if net(mid) > 0 else (lo, mid)
    return {"status": "computed", "breakEvenBps": round((lo + hi) / 2 * 10_000, 6),
            "method": "float_bisection_monotone_in_cost", "toleranceBps": "1e-6"}


def cost_grid(values, field="costGridBps"):
    if not isinstance(values, list) or not 1 <= len(values) <= 40:
        raise NumericalError("GRID_LIMIT", field)
    out = [integer(v, 0, 10_000, field) for v in values]
    if out != sorted(set(out)):
        raise NumericalError("GRID_ORDER", field)
    return out


def walk_forward_summary(folds, windows, return_key):
    """Aggregate retained folds; compounding only when test windows are ordered and disjoint.

    windows[i] is fold i's inclusive (first, last) test date.
    """
    usable = [f for f in folds if f[return_key] is not None]
    losing = sum(1 for f in usable if Fraction(f[return_key]) < 0)
    selections = {repr(sorted(f["selected"].items())) for f in folds}
    ordered = all(a[1] < b[0] for a, b in zip(windows, windows[1:]))
    compounded = None
    if ordered and usable:
        value = Fraction(1)
        for f in usable:
            value *= 1 + Fraction(f[return_key])
        compounded = dec(value - 1)
    return {"folds": len(folds), "foldsWithTestReturn": len(usable), "losingFolds": losing,
            "losingFoldShare": None if not usable else dec(Fraction(losing, len(usable))),
            "distinctSelections": len(selections),
            "compoundedTestNetReturn": compounded,
            "compounding": "ordered_disjoint_test_windows" if ordered else "not_compounded_overlapping_or_unordered"}
