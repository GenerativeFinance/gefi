"""Exact calendar cash projection. Domain interface, not a second service schema."""
from __future__ import annotations

from datetime import date, timedelta
import re

VERSION = "cashflow-1.0.0"
I64_MIN, I64_MAX = -(2**63), 2**63 - 1


class NumericalError(ValueError):
    def __init__(self, code: str, field: str):
        self.code, self.field = code, field
        super().__init__(f"{code}: {field}")


def amount(value: object, field: str = "amountMinor") -> int:
    if not isinstance(value, str) or not re.fullmatch(r"0|-?[1-9][0-9]{0,18}", value):
        raise NumericalError("INVALID_AMOUNT", field)
    return checked(int(value), field)


def checked(value: int, field: str = "amountMinor") -> int:
    if not I64_MIN <= value <= I64_MAX:
        raise NumericalError("AMOUNT_RANGE", field)
    return value


def integer(value: object, lower: int, upper: int, field: str) -> int:
    if type(value) is not int or not lower <= value <= upper:
        raise NumericalError("INVALID_INTEGER", field)
    return value


def day(value: object, field: str) -> date:
    if not isinstance(value, str) or not re.fullmatch(r"[0-9]{4}-[0-9]{2}-[0-9]{2}", value):
        raise NumericalError("INVALID_DATE", field)
    try:
        return date.fromisoformat(value)
    except ValueError as error:
        raise NumericalError("INVALID_DATE", field) from error


def round_even(numerator: int, denominator: int) -> int:
    if denominator <= 0:
        raise NumericalError("INVALID_DENOMINATOR", "denominator")
    q, r = divmod(numerator, denominator)
    return q + int(2 * r > denominator or (2 * r == denominator and q % 2 != 0))


def month(start: date, offset: int) -> date:
    year, m = divmod(start.year * 12 + start.month - 1 + offset, 12)
    if not 1 <= year <= 9999:
        raise NumericalError("DATE_RANGE", "horizonMonths")
    return date(year, m + 1, 1)


def format_money(value: str, currency: str, minor_digits: int, display_currency: str | None = None) -> str:
    n = amount(value)
    integer(minor_digits, 0, 6, "minorDigits")
    if not isinstance(currency, str) or not re.fullmatch("[A-Z]{3}", currency):
        raise NumericalError("INVALID_CURRENCY", "currency")
    if display_currency is not None and display_currency != currency:
        raise NumericalError("FX_REQUIRED", "displayCurrency")
    digits = str(abs(n)).zfill(minor_digits + 1)
    text = digits if minor_digits == 0 else digits[:-minor_digits] + "." + digits[-minor_digits:]
    return f"{currency} {'-' if n < 0 else ''}{text}"


def project_cash(config: dict) -> dict:
    required = {"currency", "minorDigits", "startDate", "horizonMonths", "openingCashMinor", "thresholdMinor", "monthlyReceiptsMinor", "monthlyPaymentsMinor", "growthPpm", "collectionDelayDays", "events"}
    if not isinstance(config, dict) or set(config) != required:
        raise NumericalError("INPUT_FIELDS", "config")
    currency = config["currency"]
    format_money("0", currency, config["minorDigits"])
    start = day(config["startDate"], "startDate")
    if start.day != 1:
        raise NumericalError("PERIOD_START_REQUIRED", "startDate")
    horizon = integer(config["horizonMonths"], 1, 600, "horizonMonths")
    end = month(start, horizon)
    growth = integer(config["growthPpm"], -1_000_000, 1_000_000, "growthPpm")
    delay = integer(config["collectionDelayDays"], 0, 3660, "collectionDelayDays")
    amounts = {}
    for field in ("openingCashMinor", "thresholdMinor", "monthlyReceiptsMinor", "monthlyPaymentsMinor"):
        amounts[field] = amount(config[field], field)
        if amounts[field] < 0:
            raise NumericalError("NEGATIVE_DOMAIN", field)
    if not isinstance(config["events"], list) or len(config["events"]) > 10_000:
        raise NumericalError("EVENT_LIMIT", "events")
    ledger: dict[date, list[int]] = {}

    def post(when: date, value: int):
        checked(value)
        row = ledger.setdefault(when, [0, 0])
        side = 0 if value >= 0 else 1
        row[side] = checked(row[side] + abs(value), "dailyFlowMinor")

    seen = set()
    for event in config["events"]:
        if not isinstance(event, dict) or set(event) != {"id", "date", "amountMinor", "currency"}:
            raise NumericalError("EVENT_FIELDS", "events")
        identity = event["id"]
        if not isinstance(identity, str) or not re.fullmatch(r"[A-Za-z0-9_-]{1,128}", identity) or identity in seen:
            raise NumericalError("EVENT_ID", "events")
        seen.add(identity)
        if event["currency"] != currency:
            raise NumericalError("CURRENCY_MISMATCH", identity)
        when = day(event["date"], identity)
        if not start <= when < end:
            raise NumericalError("EVENT_OUTSIDE_HORIZON", identity)
        post(when, amount(event["amountMinor"], identity))

    receipts = amounts["monthlyReceiptsMinor"]
    pending = 0
    for i in range(horizon):
        closing = month(start, i + 1) - timedelta(days=1)
        post(closing, -amounts["monthlyPaymentsMinor"])
        try:
            collection = closing + timedelta(days=delay)
        except OverflowError as error:
            raise NumericalError("DATE_RANGE", "collectionDelayDays") from error
        if collection < end:
            post(collection, receipts)
        else:
            pending = checked(pending + receipts, "pendingReceiptsMinor")
        if i + 1 < horizon:
            receipts = checked(round_even(receipts * (1_000_000 + growth), 1_000_000), "monthlyReceiptsMinor")

    balance = amounts["openingCashMinor"]
    points = [{"date": start.isoformat(), "kind": "opening", "openingMinor": str(balance), "inflowsMinor": "0", "outflowsMinor": "0", "closingMinor": str(balance)}]
    for when in sorted(ledger):
        inflows, outflows = ledger[when]
        closing = checked(balance + inflows - outflows, "closingMinor")
        points.append({"date": when.isoformat(), "kind": "posting", "openingMinor": str(balance), "inflowsMinor": str(inflows), "outflowsMinor": str(outflows), "closingMinor": str(closing)})
        balance = closing

    def crossing(threshold: int, inclusive: bool) -> dict:
        for i, point in enumerate(points):
            n = int(point["closingMinor"])
            if n < threshold or (inclusive and n == threshold):
                return {"status": "observed", "date": point["date"], "pointIndex": i}
        return {"status": "not_reached", "date": None, "pointIndex": None}

    net = checked(amounts["monthlyPaymentsMinor"] - amounts["monthlyReceiptsMinor"], "currentNetBurnMinor")
    periods = []
    opening = amounts["openingCashMinor"]
    for i in range(horizon):
        a, b = month(start, i), month(start, i + 1)
        rows = [p for p in points if p["kind"] == "posting" and a.isoformat() <= p["date"] < b.isoformat()]
        inflows, outflows = sum(int(p["inflowsMinor"]) for p in rows), sum(int(p["outflowsMinor"]) for p in rows)
        closing = checked(opening + inflows - outflows, "periodClosingMinor")
        periods.append({"startDate": a.isoformat(), "endExclusive": b.isoformat(), "openingMinor": str(opening), "inflowsMinor": str(checked(inflows)), "outflowsMinor": str(checked(outflows)), "closingMinor": str(closing)})
        opening = closing
    residual = balance - amounts["openingCashMinor"] - sum(int(p["inflowsMinor"]) - int(p["outflowsMinor"]) for p in points)
    return {"numericsVersion": VERSION, "method": "deterministic_calendar_cash", "currency": currency, "minorDigits": config["minorDigits"], "startDate": start.isoformat(), "endExclusive": end.isoformat(), "currentNetBurnMinor": str(net),
            "staticRunway": {"status": "finite", "numerator": str(amounts["openingCashMinor"]), "denominator": str(net), "unit": "months"} if net > 0 else {"status": "unbounded", "numerator": None, "denominator": None, "unit": "months"},
            "thresholdCrossing": crossing(amounts["thresholdMinor"], False), "zeroCashCrossing": crossing(0, True), "points": points, "periods": periods, "pendingReceiptsMinor": str(pending), "reconciliationResidualMinor": str(residual)}
