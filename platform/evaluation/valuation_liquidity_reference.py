"""Exact synthetic reference cases for the model family checks (#1564): E01 identity, E02, E08 and shared-depth redemptions.

Written from the textbook identities, with rational arithmetic. Nothing here imports a producer, registers a model or
says anything about forecast or investment performance. The inputs behind the E01 figure 136.672483 are not in the
repository, so this module checks the E01 identity on its own inputs and does not claim that number.
"""
from __future__ import annotations

from fractions import Fraction as F


class ReferenceRefusal(ValueError):
    """A refused input; the message is the reason code."""


def _rate(value, name):
    if isinstance(value, (float, bool)):
        raise ReferenceRefusal(f"inexact_input:{name}")  # floats are refused so every comparison stays exact
    return F(value)


def _spread(cost, growth):
    if cost <= -1:
        raise ReferenceRefusal("discount_rate_invalid")
    if growth >= cost:
        raise ReferenceRefusal("growth_not_below_discount_rate")
    return cost - growth


# ------------------------------------------------------------------ E01: distributions against residual income
def equity_values(book, earnings, distributions, cost, growth, terminal_earnings):
    """Equity value by discounted distributions and by residual income, from one clean-surplus schedule.

    After the last explicit year T, book value and residual income grow at `growth`. The first terminal distribution is
    therefore `terminal_earnings - growth * book_T`. The two terminal values differ by exactly book_T, the bridge.
    """
    book, cost, growth, final = (_rate(v, n) for v, n in ((book, "book"), (cost, "cost"), (growth, "growth"), (terminal_earnings, "terminal_earnings")))
    if len(earnings) != len(distributions) or not earnings:
        raise ReferenceRefusal("schedule_shape")
    spread, opening, factor = _spread(cost, growth), book, F(1)
    paid = residual = F(0)
    for earned, distributed in zip(earnings, distributions):
        earned, distributed = _rate(earned, "earnings"), _rate(distributed, "distributions")
        factor /= 1 + cost
        paid += distributed * factor
        residual += (earned - cost * opening) * factor
        opening += earned - distributed
    residual_terminal = (final - cost * opening) / spread * factor
    distribution_terminal = (final - growth * opening) / spread * factor
    return {"distribution": paid + distribution_terminal, "residualIncome": book + residual + residual_terminal,
            "terminalBook": opening, "terminalBridge": opening * factor,
            "distributionWithoutBridge": paid + residual_terminal}


# ------------------------------------------------------------------ E02: research expense reclassification
def research_reclassification(operating_profit_after_tax, net_investment, research_expense, amortization):
    """Capitalize research with cash taxes unchanged: profit and investment rise together, so cash flow cannot move."""
    profit, investment, expense, amortized = (_rate(v, n) for v, n in (
        (operating_profit_after_tax, "profit"), (net_investment, "investment"), (research_expense, "expense"), (amortization, "amortization")))
    if expense < 0 or amortized < 0:
        raise ReferenceRefusal("research_amount_negative")
    step = expense - amortized
    return {"reportedCashFlow": profit - investment, "adjustedProfit": profit + step,
            "adjustedInvestment": investment + step, "adjustedCashFlow": (profit + step) - (investment + step)}


# ------------------------------------------------------------------ E08: growth at a return equal to the cost of capital
def value_driver(next_profit, cost, reinvestment_return, growth):
    """Perpetuity value with reinvestment growth / return. Growth at or above the discount rate is refused."""
    profit, cost, earned, growth = (_rate(v, n) for v, n in (
        (next_profit, "next_profit"), (cost, "cost"), (reinvestment_return, "return"), (growth, "growth")))
    spread = _spread(cost, growth)
    if earned <= 0:
        raise ReferenceRefusal("reinvestment_return_not_positive")
    return profit * (1 - growth / earned) / spread


# ------------------------------------------------------------------ redemption stress over one common market depth
def _whole(value, name, positive=False):
    if type(value) is not int or value < (1 if positive else 0):
        raise ReferenceRefusal(f"whole_number_required:{name}")
    return value


def share_depth(demand, depth):
    """Split `depth` units pro rata to demand; whole units by largest remainder, ties by id. Never exceeds either cap."""
    total = sum(demand.values())
    if total <= depth:
        return dict(demand)
    exact = {key: F(units * depth, total) for key, units in demand.items()}
    out = {key: int(value) for key, value in exact.items()}
    for key in sorted(exact, key=lambda k: (out[k] - exact[k], k))[:depth - sum(out.values())]:
        out[key] += 1
    return out


def redemption_stress(funds, depth, price, settlement_days):
    """Dated unmet redemptions for funds selling one asset into one shared daily depth.

    funds: id -> {"cash", "eligible", "restricted", "redemptions": {day: amount}}; money and units are whole numbers.
    depth: units the whole market absorbs on day 0, 1, ...; its length is the horizon.
    Every redemption is known on day 0. A fund sells until cash plus unsettled proceeds covers what it still owes.
    Restricted units are never sold. Proceeds arrive `settlement_days` later and pay the oldest obligation first.
    """
    _whole(price, "price", True)
    _whole(settlement_days, "settlement_days")
    for units in depth:
        _whole(units, "depth")
    if not depth or not funds:
        raise ReferenceRefusal("empty_case")
    state = {}
    for name, fund in sorted(funds.items()):
        if set(fund) != {"cash", "eligible", "restricted", "redemptions"}:
            raise ReferenceRefusal("fund_shape")
        for field in ("cash", "eligible", "restricted"):
            _whole(fund[field], field)
        for when, owed in fund["redemptions"].items():
            _whole(owed, "redemption")
            if type(when) is not int or not 0 <= when < len(depth):
                raise ReferenceRefusal("redemption_outside_horizon")
        state[name] = {"cash": fund["cash"], "eligible": fund["eligible"], "due": 0, "pending": {}, "sold": [], "unmet": []}
    used = []
    for today, capacity in enumerate(depth):
        demand = {}
        for name, s in state.items():
            s["cash"] += s["pending"].pop(today, 0)
            ahead = sum(v for d, v in funds[name]["redemptions"].items() if d >= today)
            short = s["due"] + ahead - s["cash"] - sum(s["pending"].values())
            demand[name] = min(s["eligible"], -(-short // price)) if short > 0 else 0
        sold = share_depth(demand, capacity)
        used.append(sum(sold.values()))
        for name, s in state.items():
            s["eligible"] -= sold[name]
            s["sold"].append(sold[name])
            arrival = today + settlement_days
            if arrival == today:
                s["cash"] += sold[name] * price
            elif sold[name]:
                s["pending"][arrival] = s["pending"].get(arrival, 0) + sold[name] * price
            s["due"] += funds[name]["redemptions"].get(today, 0)
            paid = min(s["due"], s["cash"])
            s["due"] -= paid
            s["cash"] -= paid
            s["unmet"].append(s["due"])
    return {"depthUsed": used, "funds": {name: {
        "unitsSold": s["sold"], "unmetByDay": s["unmet"], "eligibleLeft": s["eligible"], "cash": s["cash"],
        "unsettledProceeds": sum(s["pending"].values())} for name, s in state.items()}}


def redemption_range(funds, depth, price_low, price_high, settlement_days):
    """Unmet cash by day at both ends of an uncertain price proxy; the range is reported, never a midpoint."""
    if _whole(price_low, "price_low", True) > _whole(price_high, "price_high", True):
        raise ReferenceRefusal("price_range_reversed")
    ends = [redemption_stress(funds, depth, price, settlement_days)["funds"] for price in (price_low, price_high)]
    return {name: [tuple(sorted(pair)) for pair in zip(*(end[name]["unmetByDay"] for end in ends))] for name in sorted(funds)}
