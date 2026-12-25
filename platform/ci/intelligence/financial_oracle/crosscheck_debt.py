"""Compare the debt and ledger oracles with the product kernels where their contracts overlap.

* ``gefi_quant.debt.debt_schedule`` (GF-M48): one term facility, constant rate, ACT/365F, no draws,
  fixed fees, optional sweep and reserve, balloon at maturity. The kernel has no arrears or default
  terms: when a mandatory amount is missed before the final period it stops with
  ``DEFAULT_OR_ARREARS_TERMS_REQUIRED``. The comparison therefore checks every period up to and
  including the first shortfall, and checks that the kernel blocks exactly when the oracle (with no
  default clause) reports arrears before the final period.
* ``gefi_quant.purchase_journals``: every journal the reference cases produce is posted into the
  ledger oracle, which refuses any line or entry that does not balance per currency.

No TypeScript debt or ledger kernel exists (see README), so there is no cross-language run here.
"""

from __future__ import annotations

from datetime import date, timedelta
from fractions import Fraction
import importlib.util
from pathlib import Path
import random
import sys

from . import debt
from .ledger import Ledger
from .money import Money, OracleError

HERE = Path(__file__).resolve().parent
QUANT = HERE.parents[2] / "services" / "quant-engine"
START = date(2027, 1, 1)


def scenarios(seed: int = 1641, count: int = 400) -> list[dict]:
    rng = random.Random(seed)
    rows = []
    for i in range(count):
        n = rng.randint(1, 12)
        principal = rng.choice([0, rng.randint(1, 10**4), rng.randint(10**6, 10**10)])
        cuts = sorted(rng.randint(0, principal) for _ in range(n - 1)) if n > 1 else []
        scheduled = [b - a for a, b in zip([0, *cuts], [*cuts, principal])][: n - 1] + [0]
        if rng.random() < 0.3:
            scheduled = [rng.randint(0, principal // n + 1) if k < n - 1 else 0 for k in range(n)]
            while sum(scheduled) > principal:
                scheduled[rng.randrange(n)] //= 2
        service = principal // max(n, 1) + principal // 10
        stress = rng.random()
        cfads = [rng.randint(-service, 3 * service + 10) if stress < 0.4 else rng.randint(service, 4 * service + 10) for _ in range(n)]
        rows.append({"principal": principal, "cash": rng.choice([0, rng.randint(0, service + 1)]), "cfads": cfads,
                     "days": [rng.randint(28, 31) for _ in range(n)], "ratePpm": rng.choice([0, rng.randint(1, 200_000), 50_000]),
                     "scheduled": scheduled, "fees": [rng.choice([0, 0, rng.randint(0, 500)]) for _ in range(n)],
                     "sweepPpm": rng.choice([0, 0, 500_000, rng.randint(0, 1_000_000)]), "reserve": rng.choice([0, 0, rng.randint(0, service + 1)])})
    return rows


def kernel_config(s: dict) -> dict:
    ends, cursor = [], START
    for d in s["days"]:
        cursor = cursor + timedelta(days=d)
        ends.append(cursor)
    starts = [START, *ends[:-1]]
    return {"currency": "USD", "minorDigits": 2, "openingCashMinor": str(s["cash"]), "reserveCashMinor": str(s["reserve"]),
            "sweepPpm": s["sweepPpm"], "waterfall": "facility_priority_fees_interest_principal_then_sweep",
            "facilities": [{"id": "term", "kind": "term", "priority": 0, "commitmentMinor": str(s["principal"]),
                            "openingPrincipalMinor": str(s["principal"]), "openingUnpaidInterestMinor": "0", "openingUnpaidFeesMinor": "0",
                            "drawPolicy": "none", "prepayAllowed": True, "maturityDate": ends[-1].isoformat(), "referenceFloorPpm": -1_000_000,
                            "spreadPpm": 0, "undrawnFeePpm": 0, "dayCount": "ACT/365F",
                            "ratePath": [{"effectiveDate": START.isoformat(), "referenceRatePpm": s["ratePpm"]}],
                            "prepaymentFeePolicy": "none", "interestCapitalization": "none", "arrearsPolicy": "stop_on_missed_mandatory"}],
            "periods": [{"startDate": a.isoformat(), "endExclusive": b.isoformat(), "operatingCashFlowMinor": str(c),
                         "actions": [{"facilityId": "term", "drawMinor": "0", "scheduledPrincipalMinor": str(p), "fixedFeeMinor": str(f)}]}
                        for a, b, c, p, f in zip(starts, ends, s["cfads"], s["scheduled"], s["fees"])]}


def oracle_run(s: dict) -> dict:
    rates = [Fraction(s["ratePpm"], 10**6) * Fraction(d, 365) for d in s["days"]]
    return debt.schedule(principal=s["principal"], cash=s["cash"], cfads=s["cfads"], rates=rates, scheduled_principal=s["scheduled"],
                         fees=s["fees"], balloon_final=True, grace_periods=0, arrears_rate=Fraction(0), default_after=None,
                         sweep=Fraction(s["sweepPpm"], 10**6), reserve=s["reserve"], rounding="half_even")


def compare(s: dict, kernel: dict) -> str | None:
    oracle = oracle_run(s)
    first_short = next((r["period"] for r in oracle["periods"] if any(r["unpaid"].values())), None)
    must_block = first_short is not None and first_short < len(s["cfads"]) - 1
    if must_block != (kernel["computationStatus"] == "blocked"):
        return f"blocking:{kernel['computationStatus']}"
    if must_block and (kernel.get("reason") != "DEFAULT_OR_ARREARS_TERMS_REQUIRED" or kernel["blockedPeriodIndex"] != first_short + 1):
        return "block_reason"
    if len(kernel["periods"]) != (first_short + 1 if must_block else len(s["cfads"])):
        return "period_count"
    for o, k in zip(oracle["periods"], kernel["periods"]):
        row = k["facilities"][0]
        pairs = [(o["interest"], row["accruedInterestMinor"]), (o["paid"]["fees"], row["feesPaidMinor"]),
                 (o["paid"]["interest"], row["interestPaidMinor"]), (o["paid"]["principal"], row["mandatoryPrincipalPaidMinor"]),
                 (o["sweep"], row["sweepPrincipalPaidMinor"]), (o["closingPrincipal"], row["closingPrincipalMinor"]),
                 (o["unpaid"]["interest"], row["unpaidInterestMinor"]), (o["unpaid"]["fees"], row["unpaidFeesMinor"]),
                 (o["closingCash"], k["closingCashMinor"]), (sum(o["unpaid"].values()), k["unpaidMandatoryMinor"]),
                 (sum(o["unpaid"].values()) + o["reserveShortfall"], k["fundingShortfallMinor"]), (0, k["cashResidualMinor"])]
        for i, (want, got) in enumerate(pairs):
            if want != int(got):
                return f"period{o['period']}:field{i}:{want}!={got}"
    return None


def python_kernels() -> dict:
    if str(QUANT) not in sys.path:
        sys.path.append(str(QUANT))
    from gefi_quant import debt as kernel_debt  # product kernel under test
    from gefi_quant.purchase_journals import purchase_accounting_journals

    failures, blocked = [], 0
    rows = scenarios()
    for s in rows:
        result = kernel_debt.debt_schedule(kernel_config(s))
        blocked += result["computationStatus"] == "blocked"
        problem = compare(s, result)
        if problem:
            failures.append({"check": "debt_schedule", "scenario": s, "problem": problem})
    spec = importlib.util.spec_from_file_location("gefi_oracle_purchase_journal_cases", QUANT / "tests" / "purchase_journal_cases.py")
    cases = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(cases)  # type: ignore[union-attr]
    journals = 0
    for case in cases.reference_journal_cases()["cases"]:
        result = purchase_accounting_journals(case["input"])
        entries = [result.get("openingAdjustmentJournal"), *(result.get("closingExpenseJournals") or []), *(result.get("incrementalAmortizationJournals") or [])]
        for entry in entries:
            if not entry or not entry.get("lines"):
                continue
            journals += 1
            accounts = {line["account"] for line in entry["lines"]}
            book = Ledger({a: "asset" for a in accounts} | {"_re": "equity"}, set(), "_re")
            try:
                book.post([(line["account"], Money("USD", 2, int(line["debitMinor"]) or int(line["creditMinor"])),
                            "debit" if int(line["debitMinor"]) else "credit") for line in entry["lines"]])
                if int(entry["debitTotalMinor"]) != sum(int(line["debitMinor"]) for line in entry["lines"]):
                    raise OracleError("TOTAL", "debitTotalMinor")
            except OracleError as error:
                failures.append({"check": "purchase_journal", "case": case["id"], "journal": entry.get("id"), "problem": error.code})
    return {"status": "fail" if failures else "pass", "checks": {"debt_schedule": len(rows), "purchase_journals": journals},
            "kernelBlockedOnArrears": blocked, "failures": failures[:20], "failureCount": len(failures)}


def typescript_kernels(node: str | None = None) -> dict:
    return {"status": "not_applicable", "reason": "no TypeScript debt or ledger kernel exists at this revision"}
