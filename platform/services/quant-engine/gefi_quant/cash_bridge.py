"""One company's cash from three models, compared at the same 13 week ends and 24 month ends. Synthetic reference (#1550).

Three routes are run from their own inputs: dated events with GF-M49 collections, the GF-M38 runway and the GF-M31 plan.
Nothing is copied between them, so agreement means the inputs agree and a break shows where they first part.
It makes no payment and no forecast claim; the three models keep their own versions and are unchanged.
"""
from __future__ import annotations

import hashlib
import json

from .cash import NumericalError, amount, checked, day, month
from .cash_order_gap import MONTHS, _identity, _keys, _positive, _unique, cash_need, closes, month_ends, receivable_at, reconcile, weekly_ends
from .runway import plan_runway
from .startup import startup_model
from .working_capital import schedule_collections

VERSION = "cash-bridge-reference-1.0.0"
NOT_CASH = ("deferred", "overdue_unresolved", "missing_due_date")


def _digest(value):
    return hashlib.sha256(json.dumps(value, sort_keys=True, separators=(",", ":"), ensure_ascii=False, allow_nan=False).encode()).hexdigest()


def open_receivables(invoices, cutoff, currency):
    """GF-M49 invoice rows for what is still owed, from records known by the cutoff.

    Each current promise is one row at its due date. What no promise covers is a row with no due date, so GF-M49 shows it
    and collects nothing. Written-off amounts are gone from both.
    """
    if not isinstance(invoices, list):
        raise NumericalError("INPUT_FIELDS", "invoices")
    rows, states = [], []
    for number, invoice in enumerate(invoices):
        state = receivable_at(invoice, cutoff)
        states.append(state)
        parts = [(row["dueOn"], row["amountMinor"]) for row in state["expected"]] + [(None, state["unresolvedMinor"])]
        rows += [{"id": f"open_{number}_{part}", "dueDate": due, "unpaidMinor": value, "currency": currency}
                 for part, (due, value) in enumerate(parts) if value != "0"]
    _unique(invoices, "invoices")
    return rows, states


def _route(posted, dates, restricted):
    """Close, and money in and out since the start, at each date. `posted` is the opening cash and its (date, in, out) rows."""
    opening, points = posted
    rows = []
    for cut in dates:
        known = [p for p in points if p[0] <= cut]
        money_in, money_out = sum(p[1] for p in known), sum(p[2] for p in known)
        rows.append({"date": cut, "closeMinor": str(checked(opening - restricted + money_in - money_out)), "in": money_in, "out": money_out})
    return rows


def _posted(projection):
    return amount(projection["points"][0]["closingMinor"]), [(p["date"], int(p["inflowsMinor"]), int(p["outflowsMinor"])) for p in projection["points"]]


def bridge(request):
    """`ledger`, `runway` and `plan` are three separate inputs for one entity and scenario, starting on the same date."""
    _keys(request, ("entityId", "scenarioId", "currency", "minorDigits", "startDate", "bookCashMinor", "restrictedCashMinor", "floorMinor", "ledger", "runway", "plan"), "request")
    ledger, runway, plan = request["ledger"], request["runway"], request["plan"]
    _keys(ledger, ("openInvoices", "expectedBillings", "delayDays", "events"), "ledger")
    if not isinstance(runway, dict) or not isinstance(runway.get("cash"), dict) or not isinstance(plan, dict) or not isinstance(plan.get("periods"), list):
        raise NumericalError("INPUT_FIELDS", "routes")
    start = day(request["startDate"], "startDate")
    if start.day != 1:
        raise NumericalError("INVALID_CUTOFFS", "startDate")
    stop = month(start, MONTHS).isoformat()
    restricted = _positive(request["restrictedCashMinor"], "restrictedCashMinor", True)

    # Different facts under one name would be compared as if they were the same, so these are settled first.
    ours = {"currency": request["currency"], "minorDigits": request["minorDigits"], "startDate": request["startDate"], "openingCashMinor": request["bookCashMinor"],
            "scenarioId": request["scenarioId"], "sourceObservedOn": request["startDate"], "horizonMonths": MONTHS}
    theirs = {"runway": {**runway["cash"], "scenarioId": runway.get("fundingScenarioId"), "sourceObservedOn": runway.get("sourceObservedOn")},
              "plan": {**plan, "horizonMonths": len(plan["periods"])}}
    differs = [{"route": route, "field": field, "ledger": ours[field], "found": values.get(field)}
               for route, values in theirs.items() for field in ours if values.get(field) != ours[field]]
    common = {"version": VERSION, "entityId": _identity(request["entityId"], "entityId"), "scenarioId": _identity(request["scenarioId"], "scenarioId"),
              "currency": request["currency"], "minorDigits": request["minorDigits"], "startDate": request["startDate"], "endExclusive": stop}
    if differs:
        return {**common, "status": "not_comparable", "differences": differs}

    opened, states = open_receivables(ledger["openInvoices"], request["startDate"], request["currency"])
    if not isinstance(ledger["expectedBillings"], list) or not isinstance(ledger["events"], list):
        raise NumericalError("INPUT_FIELDS", "ledger")
    billings = []
    for row in ledger["expectedBillings"]:
        _keys(row, ("id", "dueDate", "unpaidMinor"), "billing")
        billings.append({**row, "id": f"billing_{row['id']}", "currency": request["currency"]})
    collections = schedule_collections({"currency": request["currency"], "minorDigits": request["minorDigits"], "asOfDate": request["startDate"], "endExclusive": stop,
                                        "delayDays": ledger["delayDays"], "invoices": opened + billings})
    if any(str(event.get("id", "")).startswith("collection:") for event in ledger["events"] if isinstance(event, dict)):
        raise NumericalError("INVALID_IDENTITY", "event.id")
    received = [{"id": f"collection:{row['id']}", "date": row["collectionDate"], "kind": "receipt", "amountMinor": row["unpaidMinor"], "order": None}
                for row in collections["rows"] if row["status"] == "scheduled"]
    months = month_ends(request["startDate"])
    book = {"currency": request["currency"], "minorDigits": request["minorDigits"], "entityId": request["entityId"], "scenarioId": request["scenarioId"], "startDate": request["startDate"],
            "endDate": months[-1], "bookCashMinor": request["bookCashMinor"], "restrictedCashMinor": request["restrictedCashMinor"], "floorMinor": request["floorMinor"],
            "bridgeMinor": "0", "events": [*ledger["events"], *received]}
    need = cash_need(book)
    weeks = weekly_ends(request["startDate"])
    dates = sorted({*weeks, *months})
    dated = [(e["date"], amount(e["amountMinor"]) if e["kind"] == "receipt" else 0, amount(e["amountMinor"]) if e["kind"] == "payment" else 0) for e in book["events"]]
    ran, planned = plan_runway(runway), startup_model(plan)
    routes = {"ledger": _route((amount(request["bookCashMinor"]), dated), dates, restricted),
              "runway": _route(_posted(ran["projection"]), dates, restricted), "plan": _route(_posted(planned["projection"]), dates, restricted)}
    if [row["closeMinor"] for row in closes(book, dates)] != [row["closeMinor"] for row in routes["ledger"]]:
        raise NumericalError("LEDGER_NOT_RECONCILED", "ledger")
    compared = reconcile(routes)
    first = []
    for left, right in (("ledger", "plan"), ("ledger", "runway"), ("plan", "runway")):
        # Money in and out decide it, since closes differ only when these do and equal closes can hide a receipt and a payment missing together.
        for a, b in zip(routes[left], routes[right]):
            if (a["in"], a["out"]) != (b["in"], b["out"]):
                first.append({"left": left, "right": right, "date": a["date"], "moneyInDeltaMinor": str(a["in"] - b["in"]), "moneyOutDeltaMinor": str(a["out"] - b["out"]),
                              "closeDeltaMinor": str(int(a["closeMinor"]) - int(b["closeMinor"]))})
                break
    table = lambda wanted: [{"date": cut, **{f"{name}Minor": next(row["closeMinor"] for row in rows if row["date"] == cut) for name, rows in routes.items()}} for cut in wanted]
    return {**common, "status": "breaks" if first else "reconciled", "weekly": table(weeks), "monthly": table(months), "comparisons": compared["comparisons"],
            "breaks": compared["breaks"], "firstDifferences": first, "need": need["need"], "orderKnown": need["orderKnown"],
            "receivables": {"openMinor": str(sum(int(s["outstandingMinor"]) for s in states)), "writtenOffMinor": str(sum(int(s["writtenOffMinor"]) for s in states)),
                            "unresolvedMinor": str(sum(int(s["unresolvedMinor"]) for s in states)), "notCollectedMinor": {name: collections["amountByStatusMinor"][name] for name in NOT_CASH}},
            "models": [{"route": "ledger", "model": "GF-M49", "method": collections["method"], "inputSha256": _digest(ledger)},
                       {"route": "runway", "model": ran["model"], "modelVersion": ran["modelVersion"], "inputSha256": _digest(runway)},
                       {"route": "plan", "model": planned["model"], "modelVersion": planned["modelVersion"], "inputSha256": _digest(plan)}],
            "accuracy": {"status": "unassessed", "reason": "no_forecast_before_outcome"}}
