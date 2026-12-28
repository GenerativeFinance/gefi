"""GF-M38 diagnostic: cash inside the month when payments have a payment day.

runway-1.0.0 posts recurring payments and hire costs on the last day of the
month and nets same-day flows. This diagnostic keeps every amount and every
month-end balance of that projection, moves those payments to declared days in
the same month, and reports the path under both same-day orders. It is not a
new runway version and does not choose an order.
"""
from datetime import timedelta

from .cash import NumericalError, amount, checked, day, integer, month, project_cash
from .reference_common import blocked, fields, metadata
from .runway import plan_runway

VERSION = "runway-payment-timing-1.0.0"


def _payment_date(first, following, payment_day):
    """The payment day in this month, or the month's last day when it is shorter."""
    return min(first + timedelta(days=payment_day - 1), following - timedelta(days=1))


def _path(name, points, threshold):
    """points: (date, balance) sorted by date, first the opening balance."""
    lowest = min(points, key=lambda p: (p[1], p[0]))

    def first_below(limit):
        return next((when.isoformat() for when, balance in points if balance < limit), None)

    return {"sameDayOrder": name, "lowestBalanceMinor": str(checked(lowest[1], "lowestBalanceMinor")),
            "lowestBalanceDate": lowest[0].isoformat(), "firstBelowZeroDate": first_below(0),
            "firstBelowThresholdDate": first_below(threshold)}


def runway_payment_timing(config):
    fields(config, "runway recurringPaymentDay hirePaymentDays requestedAssurance", "paymentTiming")
    meta = metadata(config, "GF-M38", VERSION)
    if config["requestedAssurance"] == "proof_required":
        return blocked(meta)
    runway = config["runway"]
    baseline = plan_runway(runway)  # every runway-1.0.0 refusal keeps its precedence
    cash = runway["cash"]
    start, horizon = day(cash["startDate"], "startDate"), cash["horizonMonths"]
    end = month(start, horizon)
    recurring_day = integer(config["recurringPaymentDay"], 1, 31, "recurringPaymentDay")
    hire_days = config["hirePaymentDays"]
    if not isinstance(hire_days, dict) or set(hire_days) != {hire["id"] for hire in runway["hires"]}:
        raise NumericalError("HIRE_PAYMENT_DAY_COVERAGE", "hirePaymentDays")
    for identity, value in hire_days.items():
        integer(value, 1, 31, "hirePaymentDays." + identity)

    ledger = {}

    def post(when, value):
        row = ledger.setdefault(when, [0, 0])
        side = 0 if value >= 0 else 1
        row[side] = checked(row[side] + abs(value), "dailyFlowMinor")

    # Recurring receipts keep the producer's own growth, rounding and collection delay.
    receipts = project_cash({**cash, "openingCashMinor": "0", "monthlyPaymentsMinor": "0", "events": []})
    for point in receipts["points"]:
        if point["kind"] == "posting":
            post(day(point["date"], "date"), int(point["inflowsMinor"]))
    for event in cash["events"]:
        post(day(event["date"], "date"), amount(event["amountMinor"]))
    for funding in runway["funding"]:
        post(day(funding["date"], "date"), amount(funding["amountMinor"]))
    recurring = amount(cash["monthlyPaymentsMinor"])
    for i in range(horizon):
        post(_payment_date(month(start, i), month(start, i + 1), recurring_day), -recurring)
    for hire in runway["hires"]:
        # One hire at a time gives that hire's own prorated and rounded monthly charges.
        charges = plan_runway({**runway, "hires": [hire], "funding": []})["hiringCostByPeriodMinor"]
        hired = day(hire["startDate"], hire["id"])
        for i, charge in enumerate(charges):
            if int(charge):
                due = _payment_date(month(start, i), month(start, i + 1), hire_days[hire["id"]])
                post(max(due, hired), -int(charge))  # never before the hire starts

    opening = amount(cash["openingCashMinor"])
    balance, closes, lows = opening, [(start, opening)], [(start, opening)]
    negative_days, by_month = 0, [opening] * horizon
    dates = sorted(ledger)
    for index, when in enumerate(dates):
        inflows, outflows = ledger[when]
        lows.append((when, checked(balance - outflows, "outflowsFirstMinor")))
        balance = checked(balance + inflows - outflows, "closingMinor")
        closes.append((when, balance))
        following = dates[index + 1] if index + 1 < len(dates) else end
        if balance < 0:
            negative_days += (following - when).days
        first = (when.year - start.year) * 12 + when.month - start.month
        by_month[first:] = [balance] * (horizon - first)
    expected = [int(period["closingMinor"]) for period in baseline["projection"]["periods"]]
    if by_month != expected:
        raise NumericalError("MONTH_END_RECONCILIATION", "projection.periods")

    threshold = amount(cash["thresholdMinor"])
    month_ends = [(start, opening)] + [(month(start, i + 1) - timedelta(days=1), value) for i, value in enumerate(expected)]
    return {**meta, "computationStatus": "computed_provisional", "comparedModelVersion": baseline["modelVersion"],
            "currency": cash["currency"], "minorDigits": cash["minorDigits"],
            "startDate": start.isoformat(), "endExclusive": end.isoformat(),
            "monthEndOnly": _path("month_end_balances_only", month_ends, threshold),
            "paths": [_path("same_day_flows_netted", closes, threshold),
                      _path("outflows_before_inflows", lows, threshold)],
            "daysWithNegativeClose": negative_days,
            "monthEndBalancesMinor": [str(value) for value in by_month], "monthEndResidualMinor": "0",
            "sameDayPolicyStatus": "not_selected_owner_decision",
            "warnings": list(baseline["warnings"]),
            "limitations": ["payment days are caller-declared; weekends, holidays and bank cut-offs are not modelled",
                            "a payment day after the month's last day falls on the last day",
                            "recurring receipts keep the runway-1.0.0 month-end basis plus the declared collection delay",
                            "below zero is strict; runway-1.0.0 zeroCashCrossing also counts exactly zero"]}
