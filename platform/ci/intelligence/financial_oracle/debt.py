"""Independent debt-service oracle: ``gefi.financial-oracle.debt.v1``.

One amortizing facility serviced from CFADS (cash flow available for debt service), period by
period, with every contractual choice an explicit input. Standard library only; amounts are
integer minor units and rates exact ratios per period (``money.rate``).

Per period ``k`` (0-based):

1. ``available = cash_k + cfads_k``. CFADS may be negative; a negative available amount pays
   nothing and is carried as negative cash (an overdraft is reported, never hidden or clipped).
2. Accruals: ``interest = round(principal * rate_k)`` and, when there are overdue amounts,
   ``default interest = round((overdue interest + overdue principal) * arrears_rate)``, both with
   the named rounding mode. Overdue amounts are those unpaid at the end of the previous period.
3. Due, in payment priority: fees (overdue first), interest (overdue, default, current), then
   principal (overdue, then this period's scheduled amount; the whole balance in a balloon period).
4. Pay in that order from ``max(0, available)``; whatever is unpaid becomes overdue.
5. Grace: in the first ``grace_periods`` periods scheduled principal must be 0, and unpaid
   *current* interest is capitalised into principal instead of becoming overdue (PIK). A grace
   period never counts towards default.
6. Default: ``default_after`` consecutive periods with an unpaid mandatory amount is an event of
   default in the last of them. The schedule stops there and the outstanding balance is
   accelerated; no later period is computed. ``default_after = None`` means no default clause:
   arrears simply accumulate, and that is reported as ``arrears``.
7. Cash sweep: after mandatory payments, ``round(max(0, cash - reserve) * sweep)`` prepays
   principal. The reserve is a target only; a reserve shortfall is reported, not taken from debt.

Invariants checked on every period: cash conservation, principal roll-forward, and
due = paid + unpaid for each bucket.
"""

from __future__ import annotations

from fractions import Fraction

from .money import OracleError, check_mode, round_rational

CONTRACT = "gefi.financial-oracle.debt.v1"
MAX_PERIODS = 600


def _int(value: object, field: str, minimum: int | None = 0) -> int:
    if type(value) is not int:
        raise OracleError("NOT_INTEGER", field)
    if minimum is not None and value < minimum:
        raise OracleError("NEGATIVE_DOMAIN", field)
    return value


def _ratio(value: object, field: str) -> Fraction:
    if type(value) is int:
        value = Fraction(value)
    if type(value) is not Fraction:
        raise OracleError("NOT_EXACT", field)
    if value < 0:
        raise OracleError("NEGATIVE_DOMAIN", field)
    return value


def schedule(*, principal: int, cash: int, cfads: list[int], rates: list[Fraction], scheduled_principal: list[int],
             fees: list[int], balloon_final: bool, grace_periods: int, arrears_rate: Fraction,
             default_after: int | None, sweep: Fraction, reserve: int, rounding: str) -> dict:
    """No argument has a default: an omitted term is a ``TypeError``, never an assumed convention."""
    principal = _int(principal, "principal")
    cash = _int(cash, "cash", None)
    n = len(cfads) if isinstance(cfads, list) else -1
    if not 1 <= n <= MAX_PERIODS:
        raise OracleError("PERIODS", "cfads")
    for name, values in (("rates", rates), ("scheduledPrincipal", scheduled_principal), ("fees", fees)):
        if not isinstance(values, list) or len(values) != n:
            raise OracleError("SCHEDULE_LENGTH", name)
    cfads = [_int(c, "cfads", None) for c in cfads]
    rates = [_ratio(r, "rate") for r in rates]
    scheduled_principal = [_int(s, "scheduledPrincipal") for s in scheduled_principal]
    fees = [_int(f, "fees") for f in fees]
    grace_periods = _int(grace_periods, "gracePeriods")
    arrears_rate, sweep = _ratio(arrears_rate, "arrearsRate"), _ratio(sweep, "sweep")
    reserve = _int(reserve, "reserve")
    check_mode(rounding)
    if type(balloon_final) is not bool:
        raise OracleError("NOT_BOOLEAN", "balloonFinal")
    if sweep > 1:
        raise OracleError("SWEEP_DOMAIN", "sweep")
    if default_after is not None and _int(default_after, "defaultAfter") < 1:
        raise OracleError("DEFAULT_TRIGGER", "defaultAfter")
    if any(scheduled_principal[k] for k in range(min(grace_periods, n))):
        raise OracleError("PRINCIPAL_IN_GRACE", "scheduledPrincipal")
    if sum(scheduled_principal) > principal:
        raise OracleError("SCHEDULE_EXCEEDS_PRINCIPAL", "scheduledPrincipal")

    overdue = {"fees": 0, "interest": 0, "principal": 0}
    consecutive, periods = 0, []
    for k in range(n):
        opening_cash, opening_principal = cash, principal
        available = cash + cfads[k]
        grace = k < grace_periods
        interest = round_rational(principal * rates[k], rounding)
        overdue_base = overdue["interest"] + overdue["principal"]
        default_interest = round_rational(overdue_base * arrears_rate, rounding) if overdue_base else 0
        if balloon_final and k == n - 1:
            scheduled = principal - overdue["principal"]  # the whole balance not already overdue
        else:
            scheduled = min(scheduled_principal[k], principal - overdue["principal"])
        due = [("fees", overdue["fees"] + fees[k]), ("interest", overdue["interest"] + default_interest + interest),
               ("principal", overdue["principal"] + scheduled)]
        budget, paid, unpaid = max(0, available), {}, {}
        for bucket, amount in due:
            paid[bucket] = min(amount, budget)
            unpaid[bucket] = amount - paid[bucket]
            budget -= paid[bucket]
        cash = available - sum(paid.values())
        principal -= paid["principal"]
        capitalised = 0
        if grace and unpaid["interest"]:
            # Only this period's interest can be capitalised; overdue interest stays overdue.
            capitalised = min(unpaid["interest"], interest)
            principal += capitalised
            unpaid["interest"] -= capitalised
        swept = 0
        if not any(unpaid.values()) and sweep:
            swept = min(principal, round_rational(max(0, cash - reserve) * sweep, rounding))
            principal -= swept
            cash -= swept
        overdue = dict(unpaid)
        missed = sum(unpaid.values())
        consecutive = consecutive + 1 if missed and not grace else 0
        row = {"period": k, "openingCash": opening_cash, "cfads": cfads[k], "openingPrincipal": opening_principal,
               "interest": interest, "defaultInterest": default_interest, "capitalisedInterest": capitalised,
               "due": dict(due), "paid": paid, "unpaid": dict(unpaid), "sweep": swept, "closingCash": cash,
               "closingPrincipal": principal, "reserveShortfall": max(0, reserve - cash),
               "dscr": _dscr(cfads[k], fees[k] + interest + scheduled)}
        _check(row)
        periods.append(row)
        if default_after is not None and consecutive >= default_after:
            accelerated = principal + overdue["interest"] + overdue["fees"]
            return {"status": "defaulted", "defaultPeriod": k, "acceleratedAmount": accelerated, "periods": periods}
    status = ("repaid" if principal == 0 and not any(overdue.values())
              else "arrears" if any(overdue.values()) else "outstanding")
    return {"status": status, "defaultPeriod": None, "acceleratedAmount": None, "periods": periods,
            "closingPrincipal": principal, "overdue": overdue}


def _dscr(cfads: int, service: int) -> dict:
    """CFADS / scheduled service. Negative CFADS gives a negative ratio, labelled; zero service is undefined."""
    if service == 0:
        return {"status": "undefined", "value": None}
    return {"status": "negative" if cfads < 0 else "finite", "value": Fraction(cfads, service)}


def _check(row: dict) -> None:
    paid = sum(row["paid"].values())
    if row["openingCash"] + row["cfads"] - paid - row["sweep"] != row["closingCash"]:
        raise OracleError("CASH_CONSERVATION", "period")  # pragma: no cover - invariant
    if row["openingPrincipal"] - row["paid"]["principal"] - row["sweep"] + row["capitalisedInterest"] != row["closingPrincipal"]:
        raise OracleError("PRINCIPAL_ROLLFORWARD", "period")  # pragma: no cover - invariant
    for bucket, amount in row["due"].items():
        if row["paid"][bucket] + row["unpaid"][bucket] + (row["capitalisedInterest"] if bucket == "interest" else 0) != amount:
            raise OracleError("BUCKET_CONSERVATION", bucket)  # pragma: no cover - invariant
