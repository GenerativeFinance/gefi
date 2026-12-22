"""Evaluate ``fixtures/valuation-v1.json`` against the valuation oracle. No product kernel is imported."""

from __future__ import annotations

from fractions import Fraction
import hashlib
import json
from pathlib import Path

from . import valuation as v
from .money import OracleError

FIXTURE = Path(__file__).with_name("fixtures") / "valuation-v1.json"


def load(path: Path = FIXTURE) -> dict:
    raw = path.read_bytes()
    doc = json.loads(raw)
    if doc.get("contract") != v.CONTRACT:
        raise ValueError("fixture contract does not match the oracle contract")
    ids = [case["id"] for case in doc["cases"]]
    if len(ids) != len(set(ids)):
        raise ValueError("duplicate fixture case id")
    doc["_sha256"] = hashlib.sha256(raw).hexdigest()
    return doc


def q(value):
    """Fixture rational text to Fraction; other JSON values reach the oracle unchanged so it can refuse them."""
    return Fraction(value) if isinstance(value, str) else value


def text(value):
    return None if value is None else str(Fraction(value))


def _sign(poly: list[int], y: Fraction) -> int:
    total = sum(Fraction(c) * y**i for i, c in enumerate(poly))
    return (total > 0) - (total < 0)


def _irr_view(result: dict, expect: dict) -> dict:
    """Exact roots as text. Irrational roots: each bracket must show a sign change of the expected
    polynomial in y = 1 + r; the view then reports the polynomial so it compares equal to the fixture."""
    exact = [text(r["lower"]) for r in result["roots"] if r["exact"]]
    view = {"status": result["status"], "exact": exact}
    inexact = [r for r in result["roots"] if not r["exact"]]
    if "inY" in expect or inexact:
        polys = []
        for root, poly in zip(inexact, expect.get("inY", [])):
            lo, hi = 1 + root["lower"], 1 + root["upper"]
            if _sign(poly, lo) * _sign(poly, hi) >= 0 or root["upper"] - root["lower"] > Fraction(1, 10**12):
                return {**view, "inY": "bracket_does_not_isolate_expected_root"}
            polys.append(poly)
        view["inY"] = polys if len(polys) == len(inexact) else f"{len(inexact)} brackets"
    return view


def evaluate(case: dict):
    op, a = case["op"], case["args"]
    try:
        if op == "npv":
            return ("value", text(v.npv(a["flows"], q(a["rate"]))))
        if op == "irr":
            return ("value", _irr_view(v.irr(a["flows"]), case.get("expect", {})))
        if op == "wacc":
            return ("value", text(v.wacc(a["e"], a["d"], q(a["re"]), q(a["rd"]), q(a["t"]))))
        if op == "gordon":
            return ("value", text(v.gordon_terminal_value(a["flow"], q(a["r"]), q(a["g"]))))
        if op == "dcf":
            out = v.dcf(a["flows"], q(a["r"]), q(a["g"]), a["netDebt"])
            return ("value", {k: text(out[k]) for k in ("explicit", "terminalPresentValue", "enterpriseValue", "equityValue", "terminalShare")})
        if op == "static_runway":
            out = v.static_runway(a["cash"], a["receipts"], a["payments"])
            return ("value", {"status": out["status"], "months": text(out["months"])})
        if op == "zero_cash_month":
            return ("value", v.zero_cash_month(a["cash"], a["receipts"], a["payments"], a["horizon"]))
        if op == "days_ratio":
            out = v.days_ratio(a["opening"], a["closing"], a["flow"], a["days"])
            return ("value", {"status": out["status"], "days": text(out["days"])})
        if op == "working_capital":
            out = v.working_capital_period(a["opening"], a["flows"], a["days"])
            return ("value", {"closing": {k: text(x) for k, x in out["closing"].items()},
                              **{k: text(out[k]["days"]) for k in ("dso", "dio", "dpo", "ccc")},
                              **{k: text(out[k]) for k in ("change", "cash", "income")}})
    except OracleError as error:
        return ("refuse", error.code)
    raise ValueError(f"unknown fixture op {op!r}")


def check(doc: dict) -> dict:
    mismatches = []
    for case in doc["cases"]:
        got = evaluate(case)
        want = ("refuse", case["refuse"]) if "refuse" in case else ("value", case["expect"])
        if got != want:
            mismatches.append({"id": case["id"], "expected": list(want), "observed": list(got)})
    return {"cases": len(doc["cases"]), "mismatches": mismatches}
