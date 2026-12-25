"""Accounting identities for a shared schedule, and the inflation index lag (#1564). Synthetic, exact arithmetic.

`project` builds a small three-statement schedule whose interest is charged on the average debt balance, so that debt and
interest depend on each other. `failures` recomputes every identity from the statements alone. `lbo_statements` rebuilds the
balance sheet behind GF-M23 output from its cash and accrual records, so the same check runs on the producer.
"""
from __future__ import annotations

import calendar
from datetime import date
from fractions import Fraction as F


class ReferenceRefusal(ValueError):
    """A refused input; the message is the reason code."""


def _exact(value, name):
    if isinstance(value, (float, bool)):
        raise ReferenceRefusal(f"inexact_input:{name}")
    return F(value)


# ------------------------------------------------------------------------------------ schedule with circular interest
def closing_debt(opening_debt, cash_before_debt, minimum_cash, after_tax_rate):
    """Closing revolver that leaves exactly the minimum cash, with interest on the average balance, solved directly.

    cash_before_debt holds everything except debt: cash_before_debt - k * (opening + closing) + closing - opening = minimum,
    where k is half the after-tax rate. A result below zero means that nothing is drawn.
    """
    k = after_tax_rate / 2
    if not 0 <= k < 1:
        raise ReferenceRefusal("circularity_not_contracting")  # each unit borrowed would cost a unit or more of cash
    return max(F(0), (minimum_cash - cash_before_debt + opening_debt * (1 + k)) / (1 - k))


def iterate_closing_debt(opening_debt, cash_before_debt, minimum_cash, after_tax_rate, tolerance, limit):
    """The spreadsheet way: repeat until the balance stops moving. Returns the balance and the steps, or refuses."""
    closing = opening_debt
    for step in range(1, limit + 1):
        interest = after_tax_rate * (opening_debt + closing) / 2
        following = max(F(0), minimum_cash - cash_before_debt + opening_debt + interest)
        if abs(following - closing) <= tolerance:
            return following, step
        closing = following
    raise ReferenceRefusal("circularity_limit_reached")


def project(opening, years, rate, tax_rate, minimum_cash):
    """opening: cash, workingCapital, fixedAssets, debt, equity. Each year: ebitda, depreciation, capex, workingCapitalIncrease, dividends."""
    state = {k: _exact(opening[k], k) for k in ("cash", "workingCapital", "fixedAssets", "debt", "equity")}
    rate, tax_rate, minimum = _exact(rate, "rate"), _exact(tax_rate, "taxRate"), _exact(minimum_cash, "minimumCash")
    if not 0 <= tax_rate < 1 or state["debt"] < 0:
        raise ReferenceRefusal("terms_domain")
    if state["cash"] + state["workingCapital"] + state["fixedAssets"] != state["debt"] + state["equity"]:
        raise ReferenceRefusal("opening_balance_sheet")
    out = []
    for year in years:
        y = {k: _exact(year[k], k) for k in ("ebitda", "depreciation", "capex", "workingCapitalIncrease", "dividends")}
        operating = y["ebitda"] - y["depreciation"]
        before = state["cash"] + y["ebitda"] - tax_rate * operating - y["capex"] - y["workingCapitalIncrease"] - y["dividends"]
        debt = closing_debt(state["debt"], before, minimum, rate * (1 - tax_rate))
        interest = rate * (state["debt"] + debt) / 2
        if operating < interest:
            raise ReferenceRefusal("tax_loss_needs_terms")
        tax = tax_rate * (operating - interest)
        closing = {"cash": state["cash"] + y["ebitda"] - tax - interest - y["capex"] - y["workingCapitalIncrease"] - y["dividends"] + debt - state["debt"],
                   "workingCapital": state["workingCapital"] + y["workingCapitalIncrease"],
                   "fixedAssets": state["fixedAssets"] + y["capex"] - y["depreciation"], "debt": debt,
                   "equity": state["equity"] + operating - interest - tax - y["dividends"]}
        flows = {"operating": y["ebitda"] - tax - interest - y["workingCapitalIncrease"], "investing": -y["capex"],
                 "financing": debt - state["debt"] - y["dividends"]}
        out.append({"opening": state, "closing": closing, "flows": flows, "interest": interest, "tax": tax,
                    "profit": operating - interest - tax, "dividends": y["dividends"]})
        state = closing
    return out


ASSETS, CLAIMS = ("cash", "workingCapital", "fixedAssets"), ("debt", "equity")


def failures(statements, rate=None, minimum_cash=None):
    """Names of the identities that do not hold, one entry per period and identity."""
    found = []
    for i, s in enumerate(statements):
        opened, closed = s["opening"], s["closing"]
        checks = {"balance_sheet": sum(closed[k] for k in ASSETS) == sum(closed[k] for k in CLAIMS),
                  "cash_roll_forward": opened["cash"] + sum(s["flows"].values()) == closed["cash"],
                  "equity_roll_forward": opened["equity"] + s["profit"] - s["dividends"] == closed["equity"],
                  "opening_equals_prior_closing": i == 0 or opened == statements[i - 1]["closing"]}
        if rate is not None:
            checks["average_balance_interest"] = s["interest"] == _exact(rate, "rate") * (opened["debt"] + closed["debt"]) / 2
        if minimum_cash is not None:
            checks["minimum_cash"] = closed["cash"] >= minimum_cash and (closed["debt"] == 0 or closed["cash"] == minimum_cash)
        found += [(i, name) for name, held in checks.items() if not held]
    return found


# ------------------------------------------------------------------------------------------------ GF-M23 output
def lbo_statements(config, result):
    """Statements behind a GF-M23 result. The business and the entry fees stay at cost; unpaid interest and fees are debt."""
    fees, value = int(config["entryFeesMinor"]), int(config["entryEnterpriseValueMinor"])
    debt = sum(int(f["openingPrincipalMinor"]) for f in config["debt"]["facilities"])
    cash, equity = int(config["debt"]["openingCashMinor"]), int(config["equityInvestmentMinor"])
    state, out = {"cash": cash, "workingCapital": 0, "fixedAssets": value + fees, "debt": debt, "equity": equity}, []
    for supplied, period in zip(config["debt"]["periods"], result["debtSchedule"]["periods"]):
        rows = period["facilities"]
        def total(*names):
            return sum(int(row[name]) for row in rows for name in names)
        operating, cost = int(supplied["operatingCashFlowMinor"]), total("accruedInterestMinor", "accruedFeesMinor")
        closing = {**state, "cash": int(period["closingCashMinor"]), "debt": total("closingPrincipalMinor", "unpaidInterestMinor", "unpaidFeesMinor"),
                   "equity": state["equity"] + operating - cost}
        paid_costs = total("interestPaidMinor", "feesPaidMinor")
        out.append({"opening": state, "closing": closing, "interest": cost, "tax": 0, "profit": operating - cost, "dividends": 0,
                    "flows": {"operating": operating - paid_costs, "investing": 0,
                              "financing": total("drawMinor") - total("mandatoryPrincipalPaidMinor", "sweepPrincipalPaidMinor")}})
        state = closing
    return out


def sources_less_uses(config):
    debt = config["debt"]
    return (sum(int(f["openingPrincipalMinor"]) for f in debt["facilities"]) + int(config["equityInvestmentMinor"])
            - int(config["entryEnterpriseValueMinor"]) - int(config["entryFeesMinor"]) - int(debt["openingCashMinor"]))


# ------------------------------------------------------------------------------------------------ inflation index lag
def _month_before(year, month, count):
    index = year * 12 + month - 1 - count
    return index // 12, index % 12 + 1


def reference_index(prices, settlement, known_on, lag_months=3):
    """Daily reference index: the level `lag_months` back, moved in a straight line towards the following month's level.

    prices: {(year, month): (level, publication date)}. A level published after `known_on` is not used.
    """
    if type(lag_months) is not int or lag_months < 2:
        raise ReferenceRefusal("index_lag")  # a shorter lag needs a level that is not published yet
    def level(month):
        if month not in prices:
            raise ReferenceRefusal("index_missing")
        value, published = prices[month]
        if published > known_on:
            raise ReferenceRefusal("index_not_published")
        value = _exact(value, "index")
        if value <= 0:
            raise ReferenceRefusal("index_domain")
        return value
    first = level(_month_before(settlement.year, settlement.month, lag_months))
    if settlement.day == 1:
        return first  # the following month's level is not needed on the first day
    following = level(_month_before(settlement.year, settlement.month, lag_months - 1))
    return first + F(settlement.day - 1, calendar.monthrange(settlement.year, settlement.month)[1]) * (following - first)


def indexed_principal(face, prices, issue, settlement, known_on, lag_months=3):
    """Face value times the ratio of reference indexes, before any rounding rule."""
    if settlement < issue:
        raise ReferenceRefusal("settlement_before_issue")
    return _exact(face, "face") * reference_index(prices, settlement, known_on, lag_months) / reference_index(prices, issue, known_on, lag_months)
