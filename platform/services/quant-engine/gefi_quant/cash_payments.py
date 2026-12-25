"""Payments with their approvals and settlements, as events for the cash comparison. Synthetic reference (#1550).

An approval is permission and a settlement is an observation. Only the second moves money, so a payment stays an obligation
until its settlement is observed, approved or not. This prepares and compares records; it approves and pays nothing.
"""
from __future__ import annotations

from .cash import NumericalError, amount, checked, day
from .cash_order_gap import _unique, payment_status

VERSION = "cash-payments-reference-1.0.0"
STATES = ("settled", "approved", "awaiting_approval")


def _known(payments, cutoff):
    if not isinstance(payments, list):
        raise NumericalError("INPUT_FIELDS", "payments")
    rows = [(payment, payment_status(payment, cutoff)) for payment in payments]
    _unique(payments, "payments")
    refs = [evidence["ref"] for payment in payments for evidence in (payment["approval"], payment["settlement"]) if evidence is not None]
    # One approval may cover several payments of a run; a settlement observation belongs to one payment only.
    settled = [payment["settlement"]["ref"] for payment in payments if payment["settlement"] is not None]
    if any(refs.count(ref) != 1 for ref in settled):
        raise NumericalError("OBSERVATION_REUSED", "settlement.ref")
    return rows


def payment_events(payments, start):
    """Events for `cash_need` or the ledger route of `cash_bridge`, from what was known on `start`.

    `start` is the date of the opening cash, which must already reflect every settlement observed by then. A payment past
    its due date is still owed: it is placed on the start date and named, since its real date is not known.
    """
    first = day(start, "startDate")
    events, overdue, totals = [], [], dict.fromkeys(STATES, 0)
    for payment, status in _known(payments, start):
        value, due = amount(payment["amountMinor"]), day(payment["dueOn"], "payment.dueOn")
        totals[status] += value
        if status == "settled":
            continue
        if due < first:
            overdue.append(payment["id"])
        events.append({"id": payment["id"], "date": max(due, first).isoformat(), "kind": "payment", "amountMinor": payment["amountMinor"], "order": None})
    return {"version": VERSION, "startDate": start, "events": events, "overdueIds": sorted(overdue),
            "amountByStatusMinor": {status: str(checked(total, "totalMinor")) for status, total in totals.items()}}


def compare_settlements(payments, start, cutoff):
    """What the forecast made on `start` expected to be paid by `cutoff`, against what was observed settling after it.

    A payment first observed later is not used, whatever its settlement date. Nothing is called late or early without an
    observation: an unobserved payment past its expected date is `not_observed`, which is not the same as unpaid.
    """
    first, cut = day(start, "startDate"), day(cutoff, "cutoff")
    if cut < first:
        raise NumericalError("INVALID_CUTOFFS", "cutoff")
    now = {payment["id"]: status for payment, status in _known(payments, cutoff)}
    by_id = {payment["id"]: payment for payment in payments}
    rows, expected, observed = [], 0, 0
    for event in payment_events(payments, start)["events"]:
        value, settled = amount(event["amountMinor"]), now[event["id"]] == "settled"
        due, when = day(event["date"], "date"), by_id[event["id"]]["settlement"]["settledOn"] if settled else None
        expected += value if due <= cut else 0
        observed += value if settled else 0
        if settled:
            paid = day(when, "settledOn")
            # Paid before the start and seen only later: the opening cash already missed it.
            state = "before_start" if paid < first else "as_expected" if paid == due else "late" if paid > due else "early"
        elif due <= cut:
            state = "not_observed"
        else:
            continue
        rows.append({"id": event["id"], "expectedOn": event["date"], "settledOn": when, "status": state, "approvalStatus": now[event["id"]], "amountMinor": event["amountMinor"]})
    return {"version": VERSION, "startDate": start, "cutoff": cutoff, "payments": rows, "expectedMinor": str(checked(expected, "expectedMinor")),
            "observedMinor": str(checked(observed, "observedMinor")), "differenceMinor": str(checked(observed - expected, "differenceMinor"))}
