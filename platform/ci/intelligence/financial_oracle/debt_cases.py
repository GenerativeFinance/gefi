"""Evaluate ``fixtures/debt-ledger-v1.json`` against the debt and ledger oracles. No product kernel is imported."""

from __future__ import annotations

from fractions import Fraction
import hashlib
import json
from pathlib import Path

from . import debt, ledger
from .money import Money, OracleError

FIXTURE = Path(__file__).with_name("fixtures") / "debt-ledger-v1.json"
CONTRACT = f"{debt.CONTRACT}+{ledger.CONTRACT}"


def load(path: Path = FIXTURE) -> dict:
    raw = path.read_bytes()
    doc = json.loads(raw)
    if doc.get("contract") != CONTRACT:
        raise ValueError("fixture contract does not match the oracle contracts")
    ids = [case["id"] for case in doc["cases"]]
    if len(ids) != len(set(ids)):
        raise ValueError("duplicate fixture case id")
    doc["_sha256"] = hashlib.sha256(raw).hexdigest()
    return doc


def q(value):
    return Fraction(value) if isinstance(value, str) else value


def text(value):
    return None if value is None else str(Fraction(value))


def run_schedule(a: dict) -> dict:
    # In the fixture a null fee list means "no fees", and every facility repays its balance in the last period.
    fees = [0] * len(a["cfads"]) if a["fees"] is None else a["fees"]
    return debt.schedule(principal=a["principal"], cash=a["cash"], cfads=a["cfads"], rates=[q(r) for r in a["rates"]],
                         scheduled_principal=a["scheduled"], fees=fees, balloon_final=True, grace_periods=a["grace"],
                         arrears_rate=q(a["arrearsRate"]), default_after=a["defaultAfter"], sweep=q(a["sweep"]),
                         reserve=a["reserve"], rounding=a["rounding"])


def build_ledger(a: dict) -> ledger.Ledger:
    book = ledger.Ledger(a["chart"], set(a["cash"]), a["retained"])
    for entry in a["entries"]:
        # Money accepts zero and negative amounts; post() must refuse them as line amounts.
        book.post([(acct, Money(cur, scale, minor), side) for acct, cur, scale, minor, side in entry["lines"]], entry["activity"])
    return book


def evaluate(case: dict):
    op, a = case["op"], case["args"]
    try:
        if op == "schedule":
            out = run_schedule(a)
            rows = [{"interest": r["interest"], "defaultInterest": r["defaultInterest"], "capitalised": r["capitalisedInterest"],
                     "paid": [r["paid"][b] for b in ("fees", "interest", "principal")],
                     "unpaid": [r["unpaid"][b] for b in ("fees", "interest", "principal")],
                     "closingCash": r["closingCash"], "closingPrincipal": r["closingPrincipal"], "dscr": text(r["dscr"]["value"])}
                    for r in out["periods"]]
            return ("value", {"status": out["status"], "defaultPeriod": out["defaultPeriod"], "accelerated": out["acceleratedAmount"], "periods": rows})
        if op == "ledger":
            book = build_ledger(a)
            if a["close"]:
                book.close_period()
            keys = sorted({(c, s) for (_, c, s) in book.balances})
            name = lambda k: f"{k[0]}/{k[1]}"  # noqa: E731
            flows = {}
            for k in keys:
                statement = book.cash_flow_statement(k[0], k[1], 0)
                flows[name(k)] = {**statement["activities"], "closing": statement["closingCash"], "reconciles": statement["reconciles"]}
            return ("value", {"trial": {name(k): [v["debit"], v["credit"]] for k, v in sorted(book.trial_balance().items())},
                              "byType": {name(k): book.by_type(*k) for k in keys},
                              "equation": {name(k): book.equation_holds(*k) for k in keys}, "cashFlow": flows})
        if op == "revalue":
            book = build_ledger(a)
            out = book.revaluation("USD", 2, {k: q(v) for k, v in a["rates"].items()}, set(a["monetary"]), "fx", a["carried"], a["rounding"])
            return ("value", {"translated": out["translated"], "gain": out["unrealisedGain"]})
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
