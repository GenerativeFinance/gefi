"""Group cash across legal entities and currencies, with transfers counted once. Synthetic reference (#1550).

Each entity keeps its own ledger, floor and need (`cash_need`). The group view only adds them up: money between accounts
is one in-transit line, payments between entities cancel, and a positive group total never hides an entity's shortfall.
It is a calculation reference: no payment, funding, rate lookup or model run.
"""
from __future__ import annotations

from datetime import timedelta
from fractions import Fraction
import re

from .cash import NumericalError, checked, day, integer, round_even
from .cash_order_gap import _identity, _keys, _positive, _unique, cash_need, closes

VERSION = "group-cash-reference-1.0.0"


def _currency(value, field):
    if not isinstance(value, str) or not re.fullmatch("[A-Z]{3}", value):
        raise NumericalError("INVALID_CURRENCY", field)
    return value


def _rates(rows, reporting):
    """{(currency, date): reporting units per one unit}. Every rate names its source; none is carried forward."""
    rates = {}
    for row in rows:
        _keys(row, ("currency", "date", "rate", "source"), "rate")
        key = (_currency(row["currency"], "rate.currency"), day(row["date"], "rate.date"))
        _identity(row["source"], "rate.source")
        if not isinstance(row["rate"], str) or not re.fullmatch(r"(0|[1-9][0-9]{0,8})(\.[0-9]{1,12})?", row["rate"]) or not Fraction(row["rate"]):
            raise NumericalError("INVALID_RATE", "rate.rate")
        if key[0] == reporting:
            raise NumericalError("INVALID_RATE", "rate.currency")
        if key in rates:
            raise NumericalError("DUPLICATE_RATE", "rate")
        rates[key] = Fraction(row["rate"])
    return rates


def group_cash(book, cutoffs):
    """Entity needs, and the group position at each cutoff in the reporting currency.

    A transfer leaves the payer on `sentOn` and reaches the payee on `settledOn`; between them it is in transit, valued
    at the amount the payee is owed. Same-day order is unknown for transfers, as for any event without an `order`.
    """
    _keys(book, ("groupId", "scenarioId", "reportingCurrency", "reportingMinorDigits", "startDate", "endDate", "entities", "transfers", "rates"), "book")
    reporting = _currency(book["reportingCurrency"], "reportingCurrency")
    digits = integer(book["reportingMinorDigits"], 0, 6, "reportingMinorDigits")
    start, end = day(book["startDate"], "startDate"), day(book["endDate"], "endDate")
    entities, scales = {}, {reporting: digits}
    for raw in book["entities"]:
        _keys(raw, ("entityId", "currency", "minorDigits", "bookCashMinor", "restrictedCashMinor", "floorMinor", "events"), "entity")
        if raw["entityId"] in entities:
            raise NumericalError("DUPLICATE_ID", "entities")
        if scales.setdefault(_currency(raw["currency"], "entity.currency"), raw["minorDigits"]) != raw["minorDigits"]:
            raise NumericalError("CURRENCY_SCALE", "entity.minorDigits")
        if any(str(event.get("id", "")).startswith("transfer:") for event in raw["events"] if isinstance(event, dict)):
            raise NumericalError("INVALID_IDENTITY", "event.id")
        entities[_identity(raw["entityId"], "entityId")] = raw
    if len(entities) < 2:
        raise NumericalError("INPUT_FIELDS", "entities")

    transfers, legs = [], {identifier: [] for identifier in entities}
    for raw in book["transfers"]:
        _keys(raw, ("id", "kind", "fromEntityId", "toEntityId", "sentMinor", "receivedMinor", "sentOn", "settledOn"), "transfer")
        _identity(raw["id"], "transfer.id")
        payer, payee = raw["fromEntityId"], raw["toEntityId"]
        if raw["kind"] not in ("funding", "fee"):
            raise NumericalError("INVALID_EVENT_CLASSIFICATION", "transfer.kind")
        if payer not in entities or payee not in entities or payer == payee:
            raise NumericalError("UNKNOWN_ENTITY", "transfer")
        sent, received = _positive(raw["sentMinor"], "transfer.sentMinor"), _positive(raw["receivedMinor"], "transfer.receivedMinor")
        left, landed = day(raw["sentOn"], "transfer.sentOn"), day(raw["settledOn"], "transfer.settledOn")
        if landed < left:
            raise NumericalError("SETTLED_BEFORE_SENT", "transfer.settledOn")
        if landed.weekday() > 4:
            raise NumericalError("SETTLEMENT_ON_WEEKEND", "transfer.settledOn")
        if not start <= left <= end:
            raise NumericalError("EVENT_OUTSIDE_HORIZON", "transfer.sentOn")
        same = entities[payer]["currency"] == entities[payee]["currency"]
        if same and sent != received:
            raise NumericalError("TRANSFER_UNBALANCED", "transfer.receivedMinor")
        transfers.append({"id": raw["id"], "kind": raw["kind"], "payer": payer, "payee": payee, "sent": sent, "received": received, "left": left, "landed": landed})
        legs[payer].append({"id": f"transfer:{len(transfers)}:out", "date": raw["sentOn"], "kind": "payment", "amountMinor": raw["sentMinor"], "order": None})
        if landed <= end:
            legs[payee].append({"id": f"transfer:{len(transfers)}:in", "date": raw["settledOn"], "kind": "receipt", "amountMinor": raw["receivedMinor"], "order": None})
    _unique(book["transfers"], "transfers")

    books = {identifier: {**{k: raw[k] for k in ("currency", "minorDigits", "entityId", "bookCashMinor", "restrictedCashMinor", "floorMinor")},
                          "scenarioId": book["scenarioId"], "startDate": book["startDate"], "endDate": book["endDate"], "bridgeMinor": "0",
                          "events": [*raw["events"], *legs[identifier]]} for identifier, raw in entities.items()}
    results = {identifier: cash_need(own) for identifier, own in books.items()}
    balances = {identifier: closes(own, cutoffs) for identifier, own in books.items()}
    external = {identifier: closes({**books[identifier], "events": raw["events"]}, cutoffs) for identifier, raw in entities.items()}
    rates = _rates(book["rates"], reporting)

    def translate(minor, currency, when):
        if currency != reporting and (currency, when) not in rates:
            raise NumericalError("RATE_MISSING", f"{currency}@{when.isoformat()}")
        rate = Fraction(1) if currency == reporting else rates[currency, when]
        return minor * rate * Fraction(10) ** (digits - scales[currency])

    def shown(value):
        return checked(round_even(value.numerator, value.denominator), "translatedMinor")

    rows = []
    for index, cutoff in enumerate(cutoffs):
        when = day(cutoff, "cutoffs")
        if when < start:
            raise NumericalError("INVALID_CUTOFFS", "cutoffs")
        value = lambda table: {i: translate(int(table[i][index]["closeMinor"]), entities[i]["currency"], when) for i in entities}
        own, outside = value(balances), value(external)
        moving = [t for t in transfers if t["left"] <= when < t["landed"]]
        transit = sum((translate(t["received"], entities[t["payee"]]["currency"], when) for t in moving), Fraction(0))
        paid = sum((translate(t["sent"], entities[t["payer"]]["currency"], when) for t in transfers if t["left"] <= when), Fraction(0))
        landed = sum((translate(t["received"], entities[t["payee"]]["currency"], when) for t in transfers if t["landed"] <= when), Fraction(0))
        group, conversion = sum(own.values()) + transit, landed + transit - paid
        # The elimination: what outsiders paid and received, plus only the conversion result of the group's own transfers.
        if group != sum(outside.values()) + conversion:
            raise NumericalError("ELIMINATION_BREAK", "transfers")
        lines = [shown(v) for v in own.values()] + [shown(transit)]
        rows.append({
            "date": when.isoformat(), "entities": [{"entityId": i, "currency": entities[i]["currency"], "closeMinor": balances[i][index]["closeMinor"],
                                                    "translatedMinor": str(shown(own[i]))} for i in entities],
            "inTransitMinor": str(shown(transit)), "inTransitIds": [t["id"] for t in moving],
            "groupMinor": str(shown(group)), "roundingMinor": str(shown(group) - sum(lines)),
            "eliminated": {"paidMinor": str(shown(paid)), "receivedMinor": str(shown(landed)), "conversionMinor": str(shown(conversion))},
        })
    breaches = [{"entityId": i, "currency": r["currency"], **r["need"]} for i, r in results.items() if r["need"]["maximumMinor"] != "0"]
    return {"version": VERSION, "groupId": _identity(book["groupId"], "groupId"), "scenarioId": book["scenarioId"], "reportingCurrency": reporting,
            "reportingMinorDigits": digits, "entities": list(results.values()), "cutoffs": rows, "breaches": breaches,
            "status": "entity_breach" if breaches else "within_floors",
            "groupPositive": all(int(row["groupMinor"]) > 0 for row in rows),
            "rateSources": sorted({row["source"] for row in book["rates"]})}


def daily(start, end):
    first, last = day(start, "startDate"), day(end, "endDate")
    return [(first + timedelta(days=n)).isoformat() for n in range((last - first).days + 1)]
