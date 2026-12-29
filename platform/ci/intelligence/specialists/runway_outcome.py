"""What a stored GF-M38 run says about its runway: a number of months, no current net burn, or nothing usable (#2314).

The engine stores no months when the recurring payments do not exceed the recurring receipts. That is a known answer, and
it is not the same as a field that is absent or damaged. `outcome` returns one of three states:

    finite               months as an exact fraction, opening cash / net burn
    no_current_net_burn  the payments are not above the receipts today, so no number of months exists
    unavailable          with one stable reason. A missing or malformed field never becomes "no burn"

The dated projection is a separate fact. A run without current net burn can still reach zero cash, for example through a
dated payment or falling receipts, so `zero_cash` is always reported beside the state and only within `horizon`.

The caller must check access first; `field_mapping.run` does. That mapping still refuses a run without a finite fraction
(`value_absent:static_runway`), because no reviewed tool accepts another state yet. No model is called here.

`packages/schemas/src/domain/runway-outcome.ts` is a separate implementation. Both are held to
`fixtures/runway-outcome-v1.json`.
"""
from datetime import date
import re

from ..local_runtime.common import Refusal
from . import field_mapping

OUTCOME = "gefi.intel.runway-outcome.v1"
PINNED = {"model": "GF-M38", "modelVersion": "runway-1.0.0", "staticRunwayBasis": "base_recurring_inputs_excludes_hiring_and_funding"}
PINNED_PROJECTION = {"numericsVersion": "cashflow-1.0.0", "method": "deterministic_calendar_cash"}
_CURRENCY = re.compile(r"[A-Z]{3}")


def _money(value):
    return isinstance(value, str) and field_mapping._MONEY.fullmatch(value) is not None


def _amount(value):
    return _money(value) and not value.startswith("-")


def _day(value):
    try:
        return isinstance(value, str) and field_mapping._DATE.fullmatch(value) is not None and bool(date.fromisoformat(value))
    except ValueError:
        return False


def _static(value):
    if not isinstance(value, dict) or set(value) != {"status", "numerator", "denominator", "unit"} or value["unit"] != "months":
        return False
    if value["status"] == "unbounded":
        return value["numerator"] is None and value["denominator"] is None
    return value["status"] == "finite" and _amount(value["numerator"]) and _amount(value["denominator"]) and value["denominator"] != "0"


def _points(value):
    return isinstance(value, list) and len(value) > 0 and all(
        isinstance(row, dict) and _day(row.get("date")) and _money(row.get("openingMinor")) and _money(row.get("closingMinor")) for row in value)


def _crossing(value):
    return isinstance(value, dict) and (value.get("status") == "observed" and _day(value.get("date"))
                                        or value.get("status") == "not_reached" and value.get("date", "") is None)


def _scale(value):
    return type(value) is int and 0 <= value <= 6


def _take(source, fields):
    for name, valid in fields.items():
        if name not in source:
            raise Refusal(f"missing:{name}")
        if not valid(source[name]):
            raise Refusal(f"invalid:{name}")
    return [source[name] for name in fields]


def _projected(output):
    if not isinstance(output, dict) or not isinstance(output.get("projection"), dict):
        raise Refusal("missing:projection")
    projection = output["projection"]
    if any(output.get(key) != value for key, value in PINNED.items()) or any(projection.get(key) != value for key, value in PINNED_PROJECTION.items()):
        raise Refusal("version_unsupported")
    currency, scale, start, end, burn, static, points, crossing = _take(projection, {
        "currency": lambda value: isinstance(value, str) and _CURRENCY.fullmatch(value) is not None, "minorDigits": _scale, "startDate": _day,
        "endExclusive": _day, "currentNetBurnMinor": _money, "staticRunway": _static, "points": _points, "zeroCashCrossing": _crossing})
    dates = [row["date"] for row in points]
    if dates[0] != start or dates != sorted(dates) or not dates[-1] < end:
        raise Refusal("period_mismatch")
    if (int(burn) > 0) != (static["status"] == "finite"):
        raise Refusal("status_contradicts_net_burn")
    if static["status"] == "finite" and (static["numerator"], static["denominator"]) != (points[0]["openingMinor"], burn):
        raise Refusal("ratio_mismatch")
    if crossing["date"] != next((row["date"] for row in points if int(row["closingMinor"]) <= 0), None):
        raise Refusal("zero_cash_mismatch")
    finite = static["status"] == "finite"
    return {"schema": OUTCOME, "state": "finite" if finite else "no_current_net_burn", "reason": None,
            "months": {"numerator": static["numerator"], "denominator": static["denominator"]} if finite else None,
            "net_burn": {"value": burn, "scale": scale, "currency": currency}, "as_of": start, "horizon": f"{start}/{end}",
            "zero_cash": {"state": crossing["status"], "date": crossing["date"]}}, points[0]["openingMinor"]


def _unavailable(reason):
    return {"schema": OUTCOME, "state": "unavailable", "reason": reason, "months": None, "net_burn": None, "as_of": None, "horizon": None,
            "zero_cash": None}


def _recorded(record):
    if not field_mapping.sealed(record):
        raise Refusal("record_damaged")
    if record["model"] != field_mapping.MODEL:
        raise Refusal("version_unsupported")
    found, opened = _projected(record["output"])
    cash = record["input"].get("cash")
    if not isinstance(cash, dict):
        raise Refusal("missing:cash")
    currency, scale, start, months, opening, receipts, payments = _take(cash, {
        "currency": lambda value: isinstance(value, str), "minorDigits": _scale, "startDate": _day,
        "horizonMonths": lambda value: type(value) is int and 1 <= value <= 120, "openingCashMinor": _amount, "monthlyReceiptsMinor": _amount,
        "monthlyPaymentsMinor": _amount})
    if (currency, scale) != (found["net_burn"]["currency"], found["net_burn"]["scale"]):
        raise Refusal("currency_mismatch")
    first, last = (date.fromisoformat(value) for value in found["horizon"].split("/"))
    if start != found["as_of"] or (last.year * 12 + last.month) - (first.year * 12 + first.month) != months or (first.day, last.day) != (1, 1):
        raise Refusal("period_mismatch")
    if opening != opened:
        raise Refusal("opening_cash_mismatch")
    if int(payments) - int(receipts) != int(found["net_burn"]["value"]):
        raise Refusal("net_burn_mismatch")
    return found


def of_output(output):
    """The outcome of one GF-M38 output, checked against itself. The caller has verified where the output comes from."""
    try:
        return _projected(output)[0]
    except Refusal as refusal:
        return _unavailable(refusal.reason)


def outcome(record):
    """The outcome of one admitted record, also checked against its seal, its version and its inputs."""
    digest = record.get("record_digest") if isinstance(record, dict) else None
    try:
        return {**_recorded(record), "record_digest": digest}
    except Refusal as refusal:
        return {**_unavailable(refusal.reason), "record_digest": digest}
