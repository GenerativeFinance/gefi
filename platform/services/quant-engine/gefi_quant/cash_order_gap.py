"""Exact cash-gap range when same-day payment order is unknown, and promise-aware receipts. Synthetic reference (#1550).

`project_funding_gap` refuses an ambiguous same-day order. This module answers the question it leaves open: what range
of funding need is consistent with what is known? It is a calculation reference only: no payment, funding or model run.
"""
from __future__ import annotations

from datetime import timedelta
import re

from .cash import NumericalError, amount, checked, day, integer

VERSION = "cash-order-gap-reference-1.0.0"
WEEKS = 13
MONTHS = 24


def _keys(value, keys, field):
    if not isinstance(value, dict) or set(value) != set(keys):
        raise NumericalError("INPUT_FIELDS", field)
    return value


def _identity(value, field):
    if not isinstance(value, str) or not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9._:-]{0,127}", value):
        raise NumericalError("INVALID_IDENTITY", field)
    return value


def _positive(value, field, allow_zero=False):
    number = amount(value, field)
    if number < 0 or (number == 0 and not allow_zero):
        raise NumericalError("NON_POSITIVE_AMOUNT", field)
    return number


def _unique(rows, field):
    if len({row["id"] for row in rows}) != len(rows):
        raise NumericalError("DUPLICATE_ID", field)
    return rows


def _day_range(balance, events):
    """Lowest intraday balance in the best and worst order consistent with the known positions.

    Events with an `order` keep it; events with `order` None may fall anywhere in the day.
    Worst: every free payment first, every free receipt last. Best: the reverse. Each is an attainable order.
    """
    known = sorted((e for e in events if e["order"] is not None), key=lambda e: e["order"])
    if len({e["order"] for e in known}) != len(known):
        raise NumericalError("CONFLICTING_ORDER", "event.order")
    free = [e["delta"] for e in events if e["order"] is None]
    receipts, payments = sum(d for d in free if d > 0), sum(d for d in free if d < 0)
    close = balance + sum(e["delta"] for e in events)
    worst, best, running = balance + payments, balance + receipts, balance
    for event in known:
        running += event["delta"]
        worst, best = min(worst, running + payments), min(best, running + receipts)
    # The opening and the close are balances in every order.
    return min(balance, best, close), min(balance, worst, close), close


def cash_need(book):
    """Funding need above the floor, as a range over every same-day order consistent with the input.

    `bridgeMinor` is unrestricted funding available before the first event. All money is integer minor units.
    """
    _keys(book, ("currency", "minorDigits", "entityId", "scenarioId", "startDate", "endDate", "bookCashMinor",
                 "restrictedCashMinor", "floorMinor", "bridgeMinor", "events"), "book")
    if not isinstance(book["currency"], str) or not re.fullmatch("[A-Z]{3}", book["currency"]):
        raise NumericalError("INVALID_CURRENCY", "currency")
    integer(book["minorDigits"], 0, 6, "minorDigits")
    start, end = day(book["startDate"], "startDate"), day(book["endDate"], "endDate")
    if end < start:
        raise NumericalError("DATE_RANGE", "endDate")
    cash, restricted = amount(book["bookCashMinor"], "bookCashMinor"), _positive(book["restrictedCashMinor"], "restrictedCashMinor", True)
    floor, bridge = _positive(book["floorMinor"], "floorMinor", True), _positive(book["bridgeMinor"], "bridgeMinor", True)
    if not isinstance(book["events"], list):
        raise NumericalError("INPUT_FIELDS", "events")
    days = {}
    for raw in book["events"]:
        _keys(raw, ("id", "date", "kind", "amountMinor", "order"), "event")
        _identity(raw["id"], "event.id")
        when = day(raw["date"], "event.date")
        if not start <= when <= end:
            raise NumericalError("EVENT_OUTSIDE_HORIZON", "event.date")
        if raw["kind"] not in ("receipt", "payment"):
            raise NumericalError("INVALID_EVENT_CLASSIFICATION", "event.kind")
        order = None if raw["order"] is None else integer(raw["order"], 1, 10_000, "event.order")
        value = _positive(raw["amountMinor"], "event.amountMinor")
        days.setdefault(when, []).append({"order": order, "delta": value if raw["kind"] == "receipt" else -value})
    _unique(book["events"], "events")

    spendable = checked(cash - restricted, "spendableCashMinor")
    balance = best = worst = spendable
    best_day = worst_day = start
    rows = []
    for when in sorted(days):
        day_best, day_worst, balance = _day_range(balance, days[when])
        for value in (day_best, day_worst, balance):
            checked(value, "balanceMinor")
        if day_best < best:
            best, best_day = day_best, when
        if day_worst < worst:
            worst, worst_day = day_worst, when
        rows.append({"date": when.isoformat(), "bestLowMinor": str(day_best), "worstLowMinor": str(day_worst),
                     "closeMinor": str(balance)})
    low, high = (checked(max(0, floor - value), "needMinor") for value in (best, worst))
    return {
        "version": VERSION, "entityId": _identity(book["entityId"], "entityId"),
        "scenarioId": _identity(book["scenarioId"], "scenarioId"), "currency": book["currency"],
        "minorDigits": book["minorDigits"], "openingSpendableMinor": str(spendable), "closingMinor": str(balance),
        "days": rows, "orderKnown": low == high,
        "need": {"minimumMinor": str(low), "maximumMinor": str(high),
                 "minimumDate": best_day.isoformat() if low else None, "maximumDate": worst_day.isoformat() if high else None},
        "uncoveredAfterBridge": {"minimumMinor": str(max(0, low - bridge)), "maximumMinor": str(max(0, high - bridge))},
    }


def closes(book, ends):
    """Closing spendable balance at each date in `ends`, summed directly from the events."""
    cash_need(book)
    opening = amount(book["bookCashMinor"]) - amount(book["restrictedCashMinor"])
    dates = [day(end, "ends") for end in ends]
    if dates != sorted(set(dates)) or not dates or dates[-1] > day(book["endDate"], "endDate"):
        raise NumericalError("INVALID_CUTOFFS", "ends")
    return [{"date": cut.isoformat(), "closeMinor": str(checked(opening + sum(
        amount(e["amountMinor"]) * (1 if e["kind"] == "receipt" else -1) for e in book["events"]
        if day(e["date"], "event.date") <= cut)))} for cut in dates]


def weekly_ends(start):
    first = day(start, "startDate")
    return [(first + timedelta(days=7 * n + 6)).isoformat() for n in range(WEEKS)]


def month_ends(start):
    first = day(start, "startDate")
    if first.day != 1:
        raise NumericalError("INVALID_CUTOFFS", "startDate")
    serial = first.year * 12 + first.month - 1
    return [(first.replace(year=n // 12, month=n % 12 + 1) - timedelta(days=1)).isoformat()
            for n in range(serial + 1, serial + MONTHS + 1)]


def reconcile(routes):
    """Compare routes (name -> closes) at every date two or more share. Any non-zero delta is a break."""
    if not isinstance(routes, dict) or len(routes) < 2:
        raise NumericalError("INPUT_FIELDS", "routes")
    tables = {name: {row["date"]: amount(row["closeMinor"], "closeMinor") for row in rows} for name, rows in routes.items()}
    names, shared, breaks = sorted(tables), 0, []
    for index, left in enumerate(names):
        for right in names[index + 1:]:
            for cut in sorted(set(tables[left]) & set(tables[right])):
                shared += 1
                delta = tables[left][cut] - tables[right][cut]
                if delta:
                    breaks.append({"date": cut, "left": left, "right": right, "deltaMinor": str(delta)})
    if not shared:
        raise NumericalError("NO_COMMON_CUTOFF", "routes")
    return {"comparisons": shared, "breaks": breaks, "reconciled": not breaks}


def receivable_at(invoice, cutoff):
    """One receivable using only records known by `cutoff`.

    The latest promise revision known at the cutoff applies once, less anything already settled under it. A settlement
    is cash only with its own observation; a write-off lowers the receivable and never creates cash.
    """
    _keys(invoice, ("id", "faceMinor", "issuedOn", "promises", "settlements", "writeOffs"), "invoice")
    cut, face = day(cutoff, "cutoff"), _positive(invoice["faceMinor"], "faceMinor")
    _identity(invoice["id"], "invoice.id")
    if day(invoice["issuedOn"], "issuedOn") > cut:
        raise NumericalError("INVOICE_AFTER_CUTOFF", "issuedOn")
    chains = {}
    for row in invoice["promises"]:
        _keys(row, ("id", "revision", "knownOn", "dueOn", "amountMinor"), "promise")
        _identity(row["id"], "promise.id")
        integer(row["revision"], 1, 10_000, "promise.revision")
        value = _positive(row["amountMinor"], "promise.amountMinor", True)  # zero is a withdrawn promise
        due, known = day(row["dueOn"], "promise.dueOn"), day(row["knownOn"], "promise.knownOn")
        chains.setdefault(row["id"], []).append((row["revision"], known, due, value))
    for chain in chains.values():
        chain.sort()
        if len({r[0] for r in chain}) != len(chain) or [r[1] for r in chain] != sorted(r[1] for r in chain):
            raise NumericalError("PROMISE_REVISION_ORDER", "promise.revision")
    settled, paid = 0, {}
    for row in _unique(invoice["settlements"], "settlements"):
        _keys(row, ("id", "promiseId", "settledOn", "observedOn", "observationRef", "amountMinor"), "settlement")
        _identity(row["observationRef"], "settlement.observationRef")
        if row["promiseId"] is not None and row["promiseId"] not in chains:
            raise NumericalError("UNKNOWN_PROMISE", "settlement.promiseId")
        if day(row["observedOn"], "observedOn") < day(row["settledOn"], "settledOn"):
            raise NumericalError("OBSERVED_BEFORE_SETTLED", "settlement.observedOn")
        value = _positive(row["amountMinor"], "settlement.amountMinor")
        if day(row["observedOn"], "observedOn") <= cut:
            settled += value
            paid[row["promiseId"]] = paid.get(row["promiseId"], 0) + value
    if len({r["observationRef"] for r in invoice["settlements"]}) != len(invoice["settlements"]):
        raise NumericalError("OBSERVATION_REUSED", "settlement.observationRef")
    written = 0
    for row in _unique(invoice["writeOffs"], "writeOffs"):
        _keys(row, ("id", "knownOn", "amountMinor"), "writeOff")
        value = _positive(row["amountMinor"], "writeOff.amountMinor")
        written += value if day(row["knownOn"], "writeOff.knownOn") <= cut else 0
    outstanding = face - settled - written
    if outstanding < 0:
        raise NumericalError("OVER_APPLIED", "faceMinor")
    expected, applied = [], 0
    for identifier, chain in sorted(chains.items()):
        current = [r for r in chain if r[1] <= cut]
        if current:
            revision, _, due, value = current[-1]
            remaining = max(0, value - paid.get(identifier, 0))
            if remaining:
                applied += remaining
                expected.append({"promiseId": identifier, "revision": revision, "dueOn": due.isoformat(),
                                 "amountMinor": str(remaining), "overdue": due < cut})
    if applied > outstanding:
        raise NumericalError("PROMISES_EXCEED_BALANCE", "promises")
    return {"version": VERSION, "invoiceId": invoice["id"], "cutoff": cut.isoformat(), "faceMinor": str(face),
            "cashReceivedMinor": str(settled), "writtenOffMinor": str(written), "outstandingMinor": str(outstanding),
            "expected": expected, "unresolvedMinor": str(outstanding - applied)}


def payment_status(payment, cutoff):
    """A payment is `settled` only with a dated approval and a separate, later settlement observation."""
    _keys(payment, ("id", "dueOn", "amountMinor", "approval", "settlement"), "payment")
    cut = day(cutoff, "cutoff")
    _identity(payment["id"], "payment.id")
    _positive(payment["amountMinor"], "payment.amountMinor")
    day(payment["dueOn"], "payment.dueOn")
    approval, settlement = payment["approval"], payment["settlement"]
    approved = settled = None
    if approval is not None:
        _keys(approval, ("ref", "approvedOn"), "approval")
        _identity(approval["ref"], "approval.ref")
        approved = day(approval["approvedOn"], "approval.approvedOn")
    if settlement is not None:
        _keys(settlement, ("ref", "settledOn", "observedOn"), "settlement")
        _identity(settlement["ref"], "settlement.ref")
        settled, observed = day(settlement["settledOn"], "settlement.settledOn"), day(settlement["observedOn"], "settlement.observedOn")
        if approved is None or approved > settled:
            raise NumericalError("SETTLED_WITHOUT_APPROVAL", "payment.settlement")
        if settlement["ref"] == approval["ref"]:
            raise NumericalError("OBSERVATION_NOT_INDEPENDENT", "settlement.ref")
        if observed < settled:
            raise NumericalError("OBSERVED_BEFORE_SETTLED", "settlement.observedOn")
        if observed <= cut:
            return "settled"
    return "approved" if approved is not None and approved <= cut else "awaiting_approval"


def accuracy_basis(forecast_cutoffs, outcome_observed_on):
    """Accuracy needs a forecast frozen before the outcome was observed; a current snapshot alone cannot supply one."""
    observed = day(outcome_observed_on, "outcomeObservedOn")
    prior = [c for c in sorted({day(c, "forecastCutoff") for c in forecast_cutoffs}) if c < observed]
    return {"status": "assessable" if prior else "unassessed", "reason": None if prior else "no_forecast_before_outcome",
            "forecastCutoffs": [c.isoformat() for c in prior]}
