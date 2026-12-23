"""Synthetic reconciliation checks between ownership, waterfall and fund-performance records (#1563).

The checks run the existing GF-M34 cap table and GF-M35 waterfall producers and never change their results. Amounts are
integer minor units, and anything the input does not determine is withheld with a reason instead of being guessed.
Nothing here pays, converts, exports or stores, and this is not a registered model.
"""
from __future__ import annotations

from copy import deepcopy
from decimal import Decimal, localcontext
from fractions import Fraction
from itertools import permutations, product
import json
from math import factorial

from .cap_table import _id, cap_table
from .cash import NumericalError, amount, checked, day
from .dated_returns import dated_irr
from .debt import _fields, _nonnegative
from .discounting import ratio
from .waterfall import distribute_waterfall

MAX_SEQUENCES = 720


def _day_sequences(events, order):
    """Every sequence of one day's events that keeps the declared order. `None` means the order is not known."""
    ranks = [order[e["id"]] for e in events if order[e["id"]] is not None]
    if any(type(r) is not int or r < 0 for r in ranks) or len(set(ranks)) != len(ranks):
        raise NumericalError("EFFECTIVE_ORDER", events[0]["date"])
    if len(ranks) == len(events):
        return [sorted(events, key=lambda e: order[e["id"]])]
    if factorial(len(events)) > MAX_SEQUENCES:
        raise NumericalError("TOO_MANY_UNORDERED_EVENTS", events[0]["date"])
    kept = []
    for sequence in permutations(events):
        known = [order[e["id"]] for e in sequence if order[e["id"]] is not None]
        if known == sorted(known):
            kept.append(list(sequence))
    return kept


def ownership_by_effective_order(config: dict, effective_order: dict) -> dict:
    """GF-M34 holdings under every same-day order the input allows; a holding that depends on the order is withheld."""
    unique = {}
    for event in config["events"]:
        if unique.setdefault(event["id"], event) != event:
            raise NumericalError("EVENT_ID_CONFLICT", event["id"])
    if set(effective_order) != set(unique):
        raise NumericalError("EFFECTIVE_ORDER_COVERAGE", "effectiveOrder")
    days = {}
    for event in unique.values():
        days.setdefault(day(event["date"], "date"), []).append(event)
    choices = [_day_sequences(days[d], effective_order) for d in sorted(days)]
    total = 1
    for options in choices:
        total *= len(options)
    if total > MAX_SEQUENCES:
        raise NumericalError("TOO_MANY_UNORDERED_EVENTS", "events")
    outcomes, refusals = [], set()
    for sequence in product(*choices):
        attempt = {**deepcopy(config), "events": [deepcopy(e) for group in sequence for e in group]}
        try:
            result = cap_table(attempt)
        except NumericalError as error:
            refusals.add(error.code)
            continue
        outcomes.append({**{("holder", h): n for h, n in result["positions"].items()},
                         **{("award", a["id"]): json.dumps(a, sort_keys=True) for a in result["awards"]},
                         ("pool", "unallocated"): result["unallocatedPoolShares"]})
    if not outcomes:
        raise NumericalError(sorted(refusals)[0], "events")
    keys = sorted({k for o in outcomes for k in o})
    stated, withheld = {}, []
    for key in keys:
        seen = {o.get(key) for o in outcomes}
        # When one permitted order is refused by the ledger, no holding is established.
        if len(seen) == 1 and not refusals:
            stated[key] = seen.pop()
        else:
            withheld.append({"kind": key[0], "id": key[1]})
    return {"status": "withheld" if withheld else "established", "sequencesTried": total,
            "refusedOrders": sorted(refusals), "withheld": withheld,
            "holdings": {name: shares for (kind, name), shares in stated.items() if kind == "holder"}}


def convert_note(note: dict, requests: list) -> dict:
    """Use one conversion entitlement. A request is accepted or refused whole, and a repeated request changes nothing."""
    _fields(note, {"id", "principalMinor", "priceMinorPerShare", "fractionPolicy"}, "note")
    principal, price = amount(note["principalMinor"], "principalMinor"), amount(note["priceMinorPerShare"], "priceMinorPerShare")
    if principal <= 0 or price <= 0:
        raise NumericalError("POSITIVE_CONVERSION_TERMS", _id(note["id"]))
    if note["fractionPolicy"] not in ("cash_in_lieu", "not_agreed"):
        raise NumericalError("FRACTION_POLICY", note["id"])
    entitlement, fraction_minor = divmod(principal, price)
    remaining, results, seen = entitlement, [], {}
    for request in requests:
        _fields(request, {"id", "noteId", "allocations"}, "request")
        encoded = json.dumps(request, sort_keys=True)
        identity = _id(request["id"])
        if identity in seen:
            if seen[identity][0] != encoded:
                raise NumericalError("REQUEST_ID_CONFLICT", identity)
            results.append({**seen[identity][1], "delivery": "repeated"})
            continue
        if request["noteId"] != note["id"]:
            raise NumericalError("OTHER_NOTE", identity)
        shares = []
        for allocation in request["allocations"]:
            _fields(allocation, {"holder", "shares"}, "allocation")
            _id(allocation["holder"])
            shares.append(_nonnegative(allocation["shares"], "shares"))
        if not shares or 0 in shares:
            raise NumericalError("POSITIVE_ALLOCATION", identity)
        wanted = checked(sum(shares))
        accepted = wanted <= remaining
        if accepted:
            remaining -= wanted
        outcome = {"id": identity, "status": "accepted" if accepted else "refused_exceeds_entitlement",
                   "shares": str(wanted), "remainingShares": str(remaining)}
        seen[identity] = (encoded, outcome)
        results.append({**outcome, "delivery": "first"})
    retired = remaining == 0
    pays = note["fractionPolicy"] == "cash_in_lieu"
    return {"entitlementShares": str(entitlement), "issuedShares": str(entitlement - remaining),
            "remainingShares": str(remaining), "status": "retired" if retired else "open", "requests": results,
            # Owed once, when the last whole share is issued. Without an agreed policy it stays an open amount.
            "cashInLieuMinor": str(fraction_minor) if retired and pays else "0",
            "unresolvedFractionMinor": "0" if pays else str(fraction_minor)}


def reconcile_installments(terms: dict, installments: list) -> dict:
    """Pay each installment as the change in the GF-M35 payout on cumulative proceeds, and show every rounding effect.

    Whole-unit rounding can lower a displayed cumulative payout when proceeds rise. Whether that is allowed is an open
    owner decision (#1242), so such an installment is `withheld_rounding_policy` and is never silently adjusted.
    """
    if not installments:
        raise NumericalError("INSTALLMENTS_REQUIRED", "installments")
    total, previous, rows, status = 0, None, [], "reconciled"
    for index, proceeds in enumerate(installments):
        proceeds = _nonnegative(proceeds, "proceedsMinor")
        total = checked(total + proceeds)
        result = distribute_waterfall({**deepcopy(terms), "proceedsMinor": str(total)})
        classes = {c["classId"]: (int(c["payoutMinor"]), Fraction(int(c["payoutExactMinor"]["numerator"]), int(c["payoutExactMinor"]["denominator"])))
                   for c in result["classes"]}
        before = previous or {key: (0, Fraction(0)) for key in classes}
        change = {key: classes[key][0] - before[key][0] for key in classes}
        if sum(change.values()) != proceeds:
            raise NumericalError("INSTALLMENT_CONSERVATION", str(index))
        falls = sorted(key for key, value in change.items() if value < 0)
        # A fall in the exact entitlement comes from the agreement terms, not from rounding.
        exact_falls = [key for key in falls if classes[key][1] < before[key][1]]
        row_status = ("withheld_entitlement_fall" if exact_falls else "withheld_rounding_policy" if falls else "payable")
        if falls:
            status = "withheld"
        rows.append({"installment": index + 1, "proceedsMinor": str(proceeds), "cumulativeProceedsMinor": str(total),
                     "changeMinor": {k: str(v) for k, v in sorted(change.items())}, "fallingClasses": falls,
                     "roundingResidual": {k: ratio(classes[k][0] - classes[k][1]) for k in sorted(classes)}, "status": row_status})
        previous = classes
    return {"status": status, "cumulativeProceedsMinor": str(total), "installments": rows,
            "cumulativePayoutMinor": {k: str(v[0]) for k, v in sorted(previous.items())}}


def perspective_bridge(gross: str, fees: str, carry: str, net: str) -> dict:
    """Gross and net payouts stay separate and must be joined exactly by stated fees and carry."""
    values = [_nonnegative(v, k) for k, v in (("gross", gross), ("fees", fees), ("carry", carry), ("net", net))]
    residual = values[0] - values[1] - values[2] - values[3]
    if residual:
        raise NumericalError("PERSPECTIVE_BRIDGE", str(residual))
    return dict(zip(("grossMinor", "feesMinor", "carryMinor", "netMinor"), map(str, values)))


def roll_value_forward(mark: dict, movements: list, as_of: str, reported_residual: str) -> dict:
    """Carry a mark past later cash and refuse a residual value that later cash does not explain."""
    _fields(mark, {"date", "valueMinor", "paidInMinor", "distributedMinor"}, "mark")
    start, end = day(mark["date"], "date"), day(as_of, "asOf")
    value, paid, distributed = (_nonnegative(mark[k], k) for k in ("valueMinor", "paidInMinor", "distributedMinor"))
    seen = set()
    for row in movements:
        _fields(row, {"id", "date", "kind", "amountMinor", "evidenceId"}, "movement")
        if _id(row["id"]) in seen:
            raise NumericalError("DUPLICATE_MOVEMENT", row["id"])
        seen.add(row["id"])
        when, change = day(row["date"], "date"), amount(row["amountMinor"], "amountMinor")
        # Cash on the mark date may or may not already be in the mark, so it has to be resolved first.
        if when == start:
            raise NumericalError("MOVEMENT_ON_MARK_DATE", row["id"])
        if not start < when <= end:
            raise NumericalError("MOVEMENT_DATE", row["id"])
        if row["kind"] == "payout_from_marked_assets" and change > 0:
            value, distributed = value - change, distributed + change
        elif row["kind"] == "contribution_invested" and change > 0:
            value, paid = value + change, paid + change
        elif row["kind"] == "revaluation" and change:
            if not row["evidenceId"]:
                raise NumericalError("REVALUATION_EVIDENCE", row["id"])
            value += change
        else:
            raise NumericalError("MOVEMENT_KIND", row["id"])
        if value < 0:
            raise NumericalError("PAYOUT_EXCEEDS_MARK", row["id"])
        checked(value), checked(paid), checked(distributed)
    reported = _nonnegative(reported_residual, "reportedResidual")
    explained = reported == value
    tvpi = ratio(Fraction(distributed + value, paid)) if paid and explained else None
    return {"status": "explained" if explained else "blocked_unexplained_residual", "expectedResidualMinor": str(value),
            "reportedResidualMinor": str(reported), "unexplainedMinor": str(reported - value),
            "paidInMinor": str(paid), "distributedMinor": str(distributed), "tvpi": tvpi}


def check_rate(flows: list, exported_rate, tolerance_minor: str) -> dict:
    """Recompute the present value at the rate as exported. An absent or ambiguous rate is never read as zero."""
    tolerance = _nonnegative(tolerance_minor, "tolerance")
    cash = {}
    for when, value in flows:
        when = day(when, "date")
        cash[when] = checked(cash.get(when, 0) + amount(value, "flow"))
    gain = checked(sum(cash.values()))
    solved = dated_irr(cash)
    out = {"cashGainMinor": str(gain), "annualRate": None, "residualMinor": None, "toleranceMinor": str(tolerance)}
    if solved["status"] != "unique":
        return {**out, "status": "unavailable", "reason": solved["reason"]}
    if exported_rate is None:
        return {**out, "status": "unavailable", "reason": "rate_not_exported"}
    try:
        rate = Decimal(exported_rate) if isinstance(exported_rate, str) else Decimal(repr(exported_rate)) if type(exported_rate) is float else None
    except ArithmeticError:
        rate = None
    if rate is None or not rate.is_finite() or rate <= -1:
        raise NumericalError("EXPORTED_RATE", "annualRate")
    with localcontext() as context:
        context.prec = 60
        origin = min(d for d, value in cash.items() if value)
        residual = sum((Decimal(v) * (-(1 + rate).ln() * (d - origin).days / 365).exp() for d, v in cash.items() if v), Decimal(0))
        ok = abs(residual) <= tolerance
        return {**out, "residualMinor": str(residual), "status": "verified" if ok else "failed_residual",
                "reason": None, "annualRate": str(rate) if ok else None}


def facility_comparison(without: dict, with_facility: dict, tolerance_minor: str) -> dict:
    """Investor cash gain beside the annualized rate, with and without a facility that delays the capital call."""
    rows = {name: check_rate(side["flows"], side["annualRate"], tolerance_minor)
            for name, side in (("withoutFacility", without), ("withFacility", with_facility))}
    return {**rows, "gainChangeMinor": str(int(rows["withFacility"]["cashGainMinor"]) - int(rows["withoutFacility"]["cashGainMinor"])),
            "ratesComparable": all(r["status"] == "verified" for r in rows.values())}
