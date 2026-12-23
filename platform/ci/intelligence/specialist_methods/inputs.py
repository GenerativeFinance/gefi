"""Exact input parsing shared by the specialist methods.

Amounts and rates arrive as decimal text, never as JSON numbers, and stay exact `Fraction` values. Every
rejection is a `Refusal` with a stable reason code. This file is identical in the #1651, #1652, #1653 and #1654
changes, so they can merge in any order.
"""
from datetime import datetime, timezone
from fractions import Fraction
import re

from ..local_runtime.common import Refusal, require_str

NAME = re.compile(r"[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}")
CURRENCY = re.compile(r"[A-Z]{3}")
DECIMAL = re.compile(r"-?(?:0|[1-9][0-9]{0,17})(?:\.[0-9]{1,12})?")
STAMP = re.compile(r"[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}Z")


def fields(raw, *names):
    """Require exactly these keys: a missing or an unknown field refuses."""
    if not isinstance(raw, dict) or set(raw) != set(names):
        raise Refusal("input_shape_invalid")
    return [raw[name] for name in names]


def rows(raw, limit, reason="population_size_invalid"):
    if not isinstance(raw, list) or not 1 <= len(raw) <= limit:
        raise Refusal(reason)
    return raw


def name(value, label="name"):
    return require_str(value, label, NAME)


def currency(value):
    return require_str(value, "currency", CURRENCY)


def exact(value):
    if not isinstance(value, str) or not DECIMAL.fullmatch(value):
        raise Refusal("exact_decimal_required")
    return Fraction(value)


def minor(value):
    """A whole number of minor currency units."""
    amount = exact(value)
    if "." in value:
        raise Refusal("whole_minor_units_required")
    return amount


def instant(value):
    require_str(value, "timestamp", STAMP)
    try:
        return datetime.fromisoformat(value[:-1]).replace(tzinfo=timezone.utc)
    except ValueError:
        raise Refusal("timestamp_invalid") from None


def ratio(value):
    value = Fraction(value)
    return {"numerator": str(value.numerator), "denominator": str(value.denominator)}
