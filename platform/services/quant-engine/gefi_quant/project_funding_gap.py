"""Exact funding-gap reference over prequalified cash schedules. No execution or funding actions."""

from datetime import timedelta
import hashlib
import json
import re

from .cash import NumericalError, amount, checked, day, integer, month

VERSION = "project-funding-gap-reference-1.0.0"
SCOPE = ("projectId", "entityId", "scenarioId", "cutoff", "currency", "minorDigits")
RECEIPT_STATES = {"settled", "scheduled", "conditional", "hypothetical", "unawarded"}
INSTRUMENTS = {"operating", "grant", "credit", "equity", "other"}


def _nonnegative(value, field):
    number = amount(value, field)
    if number < 0:
        raise NumericalError("NEGATIVE_AMOUNT", field)
    return number


def _id(value, field):
    if not isinstance(value, str) or not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9._:-]{0,127}", value):
        raise NumericalError("INVALID_IDENTITY", field)
    return value


def _source(source):
    scope = {key: source[key] for key in SCOPE}
    for key in ("projectId", "entityId", "scenarioId"):
        _id(scope[key], key)
    day(scope["cutoff"], "cutoff")
    if not isinstance(scope["currency"], str) or not re.fullmatch("[A-Z]{3}", scope["currency"]):
        raise NumericalError("INVALID_CURRENCY", "currency")
    integer(scope["minorDigits"], 0, 6, "minorDigits")
    digest = source["artifactSha256"]
    if not isinstance(digest, str) or not re.fullmatch("[0-9a-f]{64}", digest):
        raise NumericalError("INVALID_SOURCE_DIGEST", "artifactSha256")
    return {**scope, "runId": _id(source["runId"], "runId"), "artifactSha256": digest}


def _entry(event, start, end):
    identifier = _id(event["id"], "event.id")
    when = day(event["date"], "event.date")
    if not start <= when < end:
        raise NumericalError("EVENT_OUTSIDE_HORIZON", "event.date")
    order = integer(event["order"], 1, 10_000, "event.order")
    face_value = _nonnegative(event["amountMinor"], "event.amountMinor")
    if face_value == 0:
        raise NumericalError("ZERO_EVENT", "event.amountMinor")
    kind, state = event["kind"], event["state"]
    restriction, instrument = event["restriction"], event["instrument"]
    if restriction not in ("unrestricted", "restricted") or instrument not in INSTRUMENTS:
        raise NumericalError("INVALID_EVENT_CLASSIFICATION", "event")
    if kind == "payment" and state in ("due", "settled"):
        delta = -face_value
    elif kind == "receipt" and state in RECEIPT_STATES:
        ordinary_schedule = instrument == "operating" and state == "scheduled"
        delta = face_value if state == "settled" or ordinary_schedule else 0
    else:
        raise NumericalError("INVALID_EVENT_CLASSIFICATION", "event")
    if restriction == "restricted":
        delta = 0
    return {
        "id": identifier, "date": when.isoformat(), "order": order,
        "kind": kind, "state": state, "restriction": restriction, "instrument": instrument,
        "amountMinor": str(face_value), "cashDeltaMinor": str(delta),
        "sourceRef": _id(event["sourceRef"], "event.sourceRef"),
    }


def _ordered(entries):
    ordered = sorted(entries, key=lambda row: (row["date"], row["order"]))
    if len({row["id"] for row in ordered}) != len(ordered):
        raise NumericalError("DUPLICATE_EVENT_ID", "events")
    if len({(row["date"], row["order"]) for row in ordered}) != len(ordered):
        raise NumericalError("AMBIGUOUS_INTRADAY_ORDER", "events")
    return ordered


def _reconcile(plan, entries, start, end):
    """Match gross receipts and payments over only the overlapping calendar slices."""
    rows = []
    position = start
    for expected in plan:
        if position >= end:
            raise NumericalError("MONTHLY_OVERLAP_COVERAGE", "monthlySlices")
        until = min(month(position, 1), end)
        if (day(expected["start"], "slice.start") != position or
                day(expected["endExclusive"], "slice.endExclusive") != until):
            raise NumericalError("MONTHLY_OVERLAP_COVERAGE", "monthlySlices")
        deltas = [
            int(row["cashDeltaMinor"]) for row in entries
            if position.isoformat() <= row["date"] < until.isoformat()
        ]
        receipts = checked(sum(value for value in deltas if value > 0))
        payments = checked(-sum(value for value in deltas if value < 0))
        expected_receipts = _nonnegative(expected["receiptsMinor"], "slice.receiptsMinor")
        expected_payments = _nonnegative(expected["paymentsMinor"], "slice.paymentsMinor")
        if (receipts, payments) != (expected_receipts, expected_payments):
            raise NumericalError("MONTHLY_OVERLAP_MISMATCH", "monthlySlices")
        rows.append({
            "start": position.isoformat(), "endExclusive": until.isoformat(),
            "receiptsMinor": str(receipts), "paymentsMinor": str(payments),
            "netMinor": str(checked(receipts - payments)),
        })
        position = until
    if position != end:
        raise NumericalError("MONTHLY_OVERLAP_COVERAGE", "monthlySlices")
    return rows


def _ladder(entries, opening, reserve, start):
    closing = minimum = opening
    minimum_at = {"date": start.isoformat(), "order": 0, "eventId": None}
    first_breach = {**minimum_at, "shortfallMinor": str(reserve - opening)} if opening < reserve else None
    steps = []
    for row in entries:
        closing = checked(closing + int(row["cashDeltaMinor"]))
        at = {"date": row["date"], "order": row["order"], "eventId": row["id"]}
        steps.append({**row, "closingMinor": str(closing)})
        if closing < minimum:
            minimum, minimum_at = closing, at
        if first_breach is None and closing < reserve:
            first_breach = {**at, "shortfallMinor": str(checked(reserve - closing))}
    return {
        "eventReconciliation": steps, "closingMinor": str(closing),
        "minimum": {**minimum_at, "balanceMinor": str(minimum)},
        "firstReserveBreach": first_breach,
        "minimumTimelyContributionMinor": str(checked(max(0, reserve - minimum))),
    }


def project_funding_gap(config):
    """Return the exact reference and independent contribution sensitivities.

    Monthly amounts are independently prepared overlap slices. They are
    reconciliation targets and are never added to the dated events.
    """
    dated = _source(config["datedSource"])
    plan = _source(config["monthlySource"])
    if any(dated[key] != plan[key] for key in SCOPE):
        raise NumericalError("SOURCE_CONTEXT_MISMATCH", "monthlySource")
    start = day(config["start"], "start")
    try:
        end = start + timedelta(weeks=13)
    except OverflowError as exc:
        raise NumericalError("DATE_RANGE", "start") from exc
    if day(dated["cutoff"], "cutoff") > start:
        raise NumericalError("LOOK_AHEAD_CUTOFF", "cutoff")
    opening = _nonnegative(config["openingSpendableMinor"], "openingSpendableMinor")
    reserve = _nonnegative(config["reserveMinor"], "reserveMinor")
    events = config["events"]
    monthly = config["monthlySlices"]
    candidates = config.get("contributionScenarios", [])
    if not isinstance(events, list) or len(events) > 10_000:
        raise NumericalError("EVENT_LIMIT", "events")
    if not isinstance(monthly, list) or len(monthly) > 5:
        raise NumericalError("MONTHLY_OVERLAP_COVERAGE", "monthlySlices")
    if not isinstance(candidates, list) or len(candidates) > 12:
        raise NumericalError("SCENARIO_LIMIT", "contributionScenarios")
    entries = _ordered([_entry(event, start, end) for event in events])
    overlap = _reconcile(monthly, entries, start, end)
    base = _ladder(entries, opening, reserve, start)
    scenarios = {}
    for candidate in candidates:
        row = _entry({**candidate, "kind": "receipt", "state": "hypothetical", "restriction": "unrestricted"}, start, end)
        identifier = row["id"]
        if identifier in scenarios:
            raise NumericalError("DUPLICATE_SCENARIO_ID", "contributionScenarios")
        counterfactual = {**row, "cashDeltaMinor": row["amountMinor"]}
        scenarios[identifier] = _ladder(_ordered([*entries, counterfactual]), opening, reserve, start)
    result = {
        "version": VERSION, "sources": {"dated": dated, "monthly": plan},
        "start": start.isoformat(), "endExclusive": end.isoformat(),
        "openingSpendableMinor": str(opening), "reserveMinor": str(reserve),
        "monthlyOverlap": overlap, "base": base, "hypotheticalScenarios": scenarios,
    }
    payload = json.dumps(result, sort_keys=True, separators=(",", ":")).encode()
    return {**result, "calculationSha256": hashlib.sha256(payload).hexdigest()}
