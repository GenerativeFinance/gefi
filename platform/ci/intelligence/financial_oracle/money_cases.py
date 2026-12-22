"""Evaluate ``fixtures/money-v1.json`` cases against the money oracle. No product kernel is imported."""

from __future__ import annotations

from fractions import Fraction
import hashlib
import json
from pathlib import Path

from . import money as m

FIXTURE = Path(__file__).with_name("fixtures") / "money-v1.json"


def load(path: Path = FIXTURE) -> dict:
    raw = path.read_bytes()
    doc = json.loads(raw)
    if doc.get("contract") != m.CONTRACT:
        raise ValueError("fixture contract does not match the oracle contract")
    ids = [case["id"] for case in doc["cases"]]
    if len(ids) != len(set(ids)):
        raise ValueError("duplicate fixture case id")
    doc["_sha256"] = hashlib.sha256(raw).hexdigest()
    return doc


def _money(row: list) -> m.Money:
    currency, scale, minor = row
    return m.Money.parse_minor(minor, currency, scale)


def _fraction(value):
    if value is None:
        return None
    if isinstance(value, list):
        return Fraction(int(value[0]), int(value[1]))
    return value  # floats/bools reach the oracle unchanged so it can refuse them


def evaluate(case: dict):
    """Return ``("value", result)`` or ``("refuse", code)`` for one case."""
    op, a = case["op"], case["args"]
    try:
        if op == "round":
            n, d = int(a["numerator"]), int(a["denominator"])
            rational = m.round_rational(Fraction(n, d), a["mode"])
            decimal_path = m.round_decimal(n, d, a["mode"])
            if rational != decimal_path:
                return ("disagree", f"rational={rational} decimal={decimal_path}")
            return ("value", str(rational))
        if op == "parse_minor":
            return ("value", m.Money.parse_minor(a["text"], a["currency"], a["scale"]).minor_text())
        if op == "parse_decimal":
            return ("value", m.Money.parse_decimal(a["text"], a["currency"], a["scale"], a["rounding"]).minor_text())
        if op == "display":
            return ("value", m.Money.parse_minor(a["minor"], a["currency"], a["scale"]).display())
        if op in ("add", "subtract"):
            return ("value", getattr(_money(a["a"]), op)(_money(a["b"])).minor_text())
        if op == "negate":
            return ("value", _money(a["a"]).negate().minor_text())
        if op == "multiply":
            return ("value", _money(a["a"]).multiply(_fraction(a["factor"]), a["mode"]).minor_text())
        if op == "rescale":
            return ("value", _money(a["a"]).rescale(a["scale"], a["mode"]).minor_text())
        if op == "total":
            return ("value", m.total([_money(r) for r in a["items"]]).minor_text())
        if op == "totals_by_currency":
            out = m.totals_by_currency([_money(r) for r in a["items"]])
            return ("value", {f"{c}/{s}": v.minor_text() for (c, s), v in sorted(out.items())})
        if op == "allocate":
            return ("value", [x.minor_text() for x in m.allocate(_money(a["a"]), a["weights"])])
        if op == "rate":
            value = m.rate(a["value"], a["unit"])
            return ("value", [str(value.numerator), str(value.denominator)])
        if op == "convert":
            return ("value", m.convert(_money(a["a"]), a["target"], a["scale"], _fraction(a["fx"]), a["mode"]).minor_text())
    except m.OracleError as error:
        return ("refuse", error.code)
    raise ValueError(f"unknown fixture op {op!r}")


def check(doc: dict) -> dict:
    """Compare every case with its hand-entered expectation. Returns a machine-readable summary."""
    mismatches = []
    for case in doc["cases"]:
        got = evaluate(case)
        want = ("refuse", case["refuse"]) if "refuse" in case else ("value", case["expect"])
        if got != want:
            mismatches.append({"id": case["id"], "expected": list(want), "observed": list(got)})
    return {"cases": len(doc["cases"]), "mismatches": mismatches}
