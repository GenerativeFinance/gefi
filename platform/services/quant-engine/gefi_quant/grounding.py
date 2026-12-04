"""GroundingPayload projections for the GF-M77..M80 engine-side producers.

The shape mirrors the private TypeScript ``GroundingPayload`` consumed by the
Session 01 citation/review components: decimal-string facts with explicit unit,
currency, basis, severity, missing reason and qualifiers. Producers compute the
figures here; the language/citation layer only copies them. This is a projection
of engine output, not a new shared result envelope.
"""

from __future__ import annotations

from fractions import Fraction
from hashlib import sha256
import json
import re

from .cash import NumericalError, day, round_even

GROUNDING_VERSION = "grounding-payload-projection-1.0.0"
ID = re.compile(r"[A-Za-z0-9_-]{1,128}")
BASES = ("historical", "forecast", "scenario", "requirement")
MAX_FACTS, MAX_PARAGRAPHS = 256, 128


def gid(value, field="id"):
    if not isinstance(value, str) or not ID.fullmatch(value):
        raise NumericalError("INVALID_ID", field)
    return value


def period(value, field="period"):
    if not isinstance(value, dict) or set(value) != {"start", "end"}:
        raise NumericalError("INPUT_FIELDS", field)
    start, end = day(value["start"], field + ".start"), day(value["end"], field + ".end")
    if end < start:
        raise NumericalError("INVALID_PERIOD", field)
    return {"start": start.isoformat(), "end": end.isoformat()}


def decimal_text(value: Fraction, places: int) -> tuple[str, bool]:
    """Exact decimal if it terminates within ``places``; otherwise half-even."""
    value = Fraction(value)
    scale = 10**places
    scaled = value * scale
    exact = scaled.denominator == 1
    n = scaled.numerator if exact else round_even(scaled.numerator, scaled.denominator)
    sign = "-" if n < 0 else ""
    digits = str(abs(n)).zfill(places + 1)
    whole, frac = (digits[:-places], digits[-places:]) if places else (digits, "")
    frac = frac.rstrip("0")
    text = sign + whole + ("." + frac if frac else "")
    return ("0" if text == "-0" else text), exact


def money_text(minor: int, minor_digits: int) -> str:
    return decimal_text(Fraction(minor, 10**minor_digits), minor_digits)[0]


def fact(
    identity,
    metric,
    value,
    unit,
    currency,
    basis,
    *,
    severity="normal",
    missing=None,
    qualifiers=(),
):
    if basis not in BASES or severity not in ("normal", "critical"):
        raise NumericalError("FACT_BASIS", identity)
    if (value is None) != (missing is not None):
        raise NumericalError("MISSING_REASON_REQUIRED", identity)
    if currency is not None and not re.fullmatch("[A-Z]{3}", currency):
        raise NumericalError("INVALID_CURRENCY", identity)
    qualifiers = sorted(set(qualifiers))
    if len(qualifiers) > 16:
        raise NumericalError("QUALIFIER_LIMIT", identity)
    return {
        "id": gid(identity),
        "metric": gid(metric),
        "value": value,
        "unit": gid(unit),
        "currency": currency,
        "basis": basis,
        "severity": severity,
        "missingReason": missing,
        "qualifiers": [gid(q) for q in qualifiers],
    }


def payload(reporting_period, facts, paragraphs, limitations):
    if len(facts) > MAX_FACTS or len(paragraphs) > MAX_PARAGRAPHS:
        raise NumericalError("GROUNDING_LIMIT", "facts")
    if len({f["id"] for f in facts}) != len(facts) or len(
        {p["id"] for p in paragraphs}
    ) != len(paragraphs):
        raise NumericalError("DUPLICATE_SOURCE_IDENTITY", "facts")
    if not limitations or len(limitations) > 64:
        raise NumericalError("LIMITATIONS_REQUIRED", "limitations")
    return {
        "period": reporting_period,
        "facts": facts,
        "paragraphs": paragraphs,
        "limitations": list(limitations),
    }


def canonical(value) -> str:
    """Python twin of the TypeScript domain canonical JSON v1 for str/int data."""

    def check(v):
        if isinstance(v, float) or (isinstance(v, int) and not isinstance(v, bool) and abs(v) > 2**53 - 1):
            raise NumericalError("NONCANONICAL_NUMBER", "canonical")
        if isinstance(v, dict):
            for k, x in v.items():
                if not isinstance(k, str):
                    raise NumericalError("NONCANONICAL_KEY", "canonical")
                check(x)
        elif isinstance(v, list):
            for x in v:
                check(x)
        elif not (v is None or isinstance(v, (str, bool, int))):
            raise NumericalError("NONCANONICAL_VALUE", "canonical")

    check(value)
    return json.dumps(value, sort_keys=True, separators=(",", ":"), ensure_ascii=False)


def domain_digest(domain: str, value) -> str:
    return sha256(f"gefi/domain/v1/{domain}\0{canonical(value)}".encode()).hexdigest()


def text_digest(text: str) -> str:
    return sha256(text.encode("utf-8")).hexdigest()
