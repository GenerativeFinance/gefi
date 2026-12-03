"""GF-M48 explicit-contract debt/cash kernel. No inferred lender definitions."""

from __future__ import annotations

import calendar
from copy import deepcopy
from datetime import date
from fractions import Fraction
import re

from .cash import (
    NumericalError,
    amount,
    checked,
    day,
    format_money,
    integer,
    round_even,
)


def year_fraction(start: str, end: str, convention: str) -> Fraction:
    a, b = day(start, "startDate"), day(end, "endExclusive")
    if b < a:
        raise NumericalError("DATE_ORDER", "endExclusive")
    if convention == "ACT/365F":
        return Fraction((b - a).days, 365)
    if convention == "ACT/360":
        return Fraction((b - a).days, 360)
    if convention != "ACT/ACT_ISDA":
        raise NumericalError("UNSUPPORTED_DAY_COUNT", "dayCount")
    result = Fraction(0)
    while a < b:
        boundary = min(b, date(a.year + 1, 1, 1)) if a.year < 9999 else b
        result += Fraction((boundary - a).days, 366 if calendar.isleap(a.year) else 365)
        a = boundary
    return result


def _fields(value: object, keys: set[str], field: str) -> dict:
    if not isinstance(value, dict) or set(value) != keys:
        raise NumericalError("INPUT_FIELDS", field)
    return value


def _nonnegative(value: object, field: str) -> int:
    result = amount(value, field)
    if result < 0:
        raise NumericalError("NEGATIVE_DOMAIN", field)
    return result


FACILITY_FIELDS = {
    "id",
    "kind",
    "priority",
    "commitmentMinor",
    "openingPrincipalMinor",
    "openingUnpaidInterestMinor",
    "openingUnpaidFeesMinor",
    "drawPolicy",
    "prepayAllowed",
    "maturityDate",
    "referenceFloorPpm",
    "spreadPpm",
    "undrawnFeePpm",
    "dayCount",
    "ratePath",
    "prepaymentFeePolicy",
    "interestCapitalization",
    "arrearsPolicy",
}


def _interest(
    principal: int, start: date, end: date, facility: dict
) -> tuple[int, list[dict]]:
    path = [
        (day(r["effectiveDate"], "effectiveDate"), r["referenceRatePpm"])
        for r in facility["ratePath"]
    ]
    known = [(d, r) for d, r in path if d <= start]
    if not known:
        raise NumericalError("MISSING_OPENING_RATE", facility["id"])
    current = known[-1][1]
    boundaries = [(d, r) for d, r in path if start < d < end] + [(end, current)]
    cursor, accrued, rows = start, Fraction(0), []
    for boundary, next_rate in boundaries:
        effective = max(current, facility["referenceFloorPpm"]) + facility["spreadPpm"]
        if effective < 0:
            raise NumericalError("NEGATIVE_COUPON_TERMS_REQUIRED", facility["id"])
        fraction = year_fraction(
            cursor.isoformat(), boundary.isoformat(), facility["dayCount"]
        )
        value = Fraction(principal * effective, 1_000_000) * fraction
        accrued += value
        rows.append(
            {
                "startDate": cursor.isoformat(),
                "endExclusive": boundary.isoformat(),
                "referenceRatePpm": current,
                "effectiveRatePpm": effective,
                "yearFractionNumerator": str(fraction.numerator),
                "yearFractionDenominator": str(fraction.denominator),
            }
        )
        cursor, current = boundary, next_rate
    return (
        checked(round_even(accrued.numerator, accrued.denominator), "interestMinor"),
        rows,
    )


def debt_schedule(config: dict) -> dict:
    _fields(
        config,
        {
            "currency",
            "minorDigits",
            "openingCashMinor",
            "reserveCashMinor",
            "sweepPpm",
            "facilities",
            "periods",
            "waterfall",
        },
        "debt",
    )
    if config["waterfall"] != "facility_priority_fees_interest_principal_then_sweep":
        raise NumericalError("UNSUPPORTED_WATERFALL", "waterfall")
    format_money("0", config["currency"], config["minorDigits"])
    cash = amount(config["openingCashMinor"], "openingCashMinor")
    reserve = _nonnegative(config["reserveCashMinor"], "reserveCashMinor")
    sweep = integer(config["sweepPpm"], 0, 1_000_000, "sweepPpm")
    if (
        not isinstance(config["facilities"], list)
        or not 1 <= len(config["facilities"]) <= 20
    ):
        raise NumericalError("FACILITY_LIMIT", "facilities")
    if (
        not isinstance(config["periods"], list)
        or not 1 <= len(config["periods"]) <= 120
    ):
        raise NumericalError("PERIOD_LIMIT", "periods")
    facilities = deepcopy(config["facilities"])
    ids, priorities, states = set(), set(), {}
    for f in facilities:
        _fields(f, FACILITY_FIELDS, "facility")
        identity = f["id"]
        if (
            not isinstance(identity, str)
            or not re.fullmatch(r"[A-Za-z0-9_-]{1,64}", identity)
            or identity in ids
        ):
            raise NumericalError("FACILITY_ID", "facilities")
        ids.add(identity)
        priority = integer(f["priority"], 0, 19, "priority")
        if priority in priorities:
            raise NumericalError("AMBIGUOUS_PRIORITY", identity)
        priorities.add(priority)
        if (
            f["kind"] not in ("term", "revolver", "note")
            or f["drawPolicy"] not in ("none", "up_to_commitment")
            or type(f["prepayAllowed"]) is not bool
        ):
            raise NumericalError("FACILITY_TERMS", identity)
        if (
            f["prepaymentFeePolicy"] != "none"
            or f["interestCapitalization"] != "none"
            or f["arrearsPolicy"] != "stop_on_missed_mandatory"
        ):
            raise NumericalError("UNSUPPORTED_FACILITY_CLAUSE", identity)
        principal = _nonnegative(f["openingPrincipalMinor"], identity)
        commitment = _nonnegative(f["commitmentMinor"], "commitmentMinor")
        if principal > commitment:
            raise NumericalError("COMMITMENT_EXCEEDED", identity)
        states[identity] = {
            "principal": principal,
            "interest": _nonnegative(f["openingUnpaidInterestMinor"], identity),
            "fees": _nonnegative(f["openingUnpaidFeesMinor"], identity),
        }
        day(f["maturityDate"], "maturityDate")
        integer(f["referenceFloorPpm"], -1_000_000, 1_000_000, "referenceFloorPpm")
        integer(f["spreadPpm"], 0, 1_000_000, "spreadPpm")
        integer(f["undrawnFeePpm"], 0, 1_000_000, "undrawnFeePpm")
        year_fraction("2026-01-01", "2026-01-02", f["dayCount"])
        if not isinstance(f["ratePath"], list) or not 1 <= len(f["ratePath"]) <= 1200:
            raise NumericalError("RATE_PATH_LIMIT", identity)
        previous = None
        for quote in f["ratePath"]:
            _fields(quote, {"effectiveDate", "referenceRatePpm"}, "ratePath")
            effective = day(quote["effectiveDate"], "effectiveDate")
            integer(
                quote["referenceRatePpm"], -1_000_000, 1_000_000, "referenceRatePpm"
            )
            if previous is not None and effective <= previous:
                raise NumericalError("RATE_PATH_ORDER", identity)
            previous = effective
    facilities.sort(key=lambda f: f["priority"])
    results, prior_end = [], None
    for index, period in enumerate(config["periods"]):
        _fields(
            period,
            {"startDate", "endExclusive", "operatingCashFlowMinor", "actions"},
            "period",
        )
        start, end = day(period["startDate"], "startDate"), day(
            period["endExclusive"], "endExclusive"
        )
        integer((end - start).days, 1, 366, "periodDays")
        if prior_end is not None and start != prior_end:
            raise NumericalError("NONCONTIGUOUS_PERIODS", "startDate")
        prior_end = end
        if not isinstance(period["actions"], list) or len(period["actions"]) != len(
            facilities
        ):
            raise NumericalError("FACILITY_ACTIONS_REQUIRED", "actions")
        actions = {}
        for action in period["actions"]:
            _fields(
                action,
                {"facilityId", "drawMinor", "scheduledPrincipalMinor", "fixedFeeMinor"},
                "action",
            )
            identity = action["facilityId"]
            if (
                not isinstance(identity, str)
                or identity not in ids
                or identity in actions
            ):
                raise NumericalError("FACILITY_ACTION_ID", "actions")
            actions[identity] = {
                k: _nonnegative(action[k], k)
                for k in ["drawMinor", "scheduledPrincipalMinor", "fixedFeeMinor"]
            }
        opening_cash = cash
        operating = amount(period["operatingCashFlowMinor"], "operatingCashFlowMinor")
        cash = checked(cash + operating, "availableCashMinor")
        rows, total_draw = [], 0
        for f in facilities:
            identity, state, action = f["id"], states[f["id"]], actions[f["id"]]
            maturity = day(f["maturityDate"], "maturityDate")
            if start < maturity < end:
                raise NumericalError("MATURITY_PERIOD_BOUNDARY_REQUIRED", identity)
            if maturity <= start and (
                state["principal"] or state["interest"] or state["fees"]
            ):
                raise NumericalError("DEFAULT_TERMS_REQUIRED", identity)
            if action["drawMinor"] and (f["drawPolicy"] == "none" or maturity <= start):
                raise NumericalError("DRAW_NOT_PERMITTED", identity)
            capacity = (
                max(0, amount(f["commitmentMinor"]) - state["principal"])
                if maturity > start
                else 0
            )
            draw = min(action["drawMinor"], capacity)
            total_draw = checked(total_draw + draw)
            principal = checked(state["principal"] + draw)
            interest, segments = _interest(principal, start, end, f)
            year = year_fraction(start.isoformat(), end.isoformat(), f["dayCount"])
            undrawn = (
                amount(f["commitmentMinor"]) - principal if maturity > start else 0
            )
            raw_fee = Fraction(undrawn * f["undrawnFeePpm"], 1_000_000) * year
            fee = checked(
                round_even(raw_fee.numerator, raw_fee.denominator)
                + action["fixedFeeMinor"],
                "feesMinor",
            )
            basis = principal * year
            cost = Fraction(interest + fee) / basis if basis else None
            due_principal = (
                principal
                if maturity == end
                else min(action["scheduledPrincipalMinor"], principal)
            )
            rows.append(
                {
                    "facilityId": identity,
                    "kind": f["kind"],
                    "priority": f["priority"],
                    "openingPrincipalMinor": str(state["principal"]),
                    "drawMinor": str(draw),
                    "deniedDrawMinor": str(action["drawMinor"] - draw),
                    "accruedInterestMinor": str(interest),
                    "accruedFeesMinor": str(fee),
                    "interestDueMinor": str(checked(state["interest"] + interest)),
                    "feesDueMinor": str(checked(state["fees"] + fee)),
                    "mandatoryPrincipalDueMinor": str(due_principal),
                    "principalBeforePaymentMinor": str(principal),
                    "maturityDate": f["maturityDate"],
                    "segments": segments,
                    "annualizedAccrualCost": (
                        {
                            "status": "finite",
                            "numerator": str(cost.numerator),
                            "denominator": str(cost.denominator),
                            "unit": "annual_ratio",
                        }
                        if cost is not None
                        else {
                            "status": "undefined",
                            "reason": "no_borrowed_principal",
                            "numerator": None,
                            "denominator": None,
                            "unit": "annual_ratio",
                        }
                    ),
                }
            )
        cash = checked(cash + total_draw, "availableCashMinor")
        total_paid, mandatory_unpaid = 0, 0
        for row in rows:
            for due, paid in [
                ("feesDueMinor", "feesPaidMinor"),
                ("interestDueMinor", "interestPaidMinor"),
                ("mandatoryPrincipalDueMinor", "mandatoryPrincipalPaidMinor"),
            ]:
                value = min(int(row[due]), max(0, cash))
                row[paid] = str(value)
                cash -= value
                total_paid = checked(total_paid + value)
                mandatory_unpaid = checked(mandatory_unpaid + int(row[due]) - value)
        budget = round_even(max(0, cash - reserve) * sweep, 1_000_000)
        for f, row in zip(facilities, rows):
            principal = int(row["principalBeforePaymentMinor"]) - int(
                row["mandatoryPrincipalPaidMinor"]
            )
            optional = min(principal, budget) if f["prepayAllowed"] else 0
            budget -= optional
            cash -= optional
            total_paid = checked(total_paid + optional)
            closing = checked(principal - optional)
            states[f["id"]] = {
                "principal": closing,
                "interest": int(row["interestDueMinor"])
                - int(row["interestPaidMinor"]),
                "fees": int(row["feesDueMinor"]) - int(row["feesPaidMinor"]),
            }
            row.update(
                sweepPrincipalPaidMinor=str(optional),
                closingPrincipalMinor=str(closing),
                unpaidInterestMinor=str(states[f["id"]]["interest"]),
                unpaidFeesMinor=str(states[f["id"]]["fees"]),
                undrawnCapacityMinor=str(
                    amount(f["commitmentMinor"]) - closing
                    if day(f["maturityDate"], "maturityDate") > end
                    else 0
                ),
                principalResidualMinor=str(
                    int(row["openingPrincipalMinor"])
                    + int(row["drawMinor"])
                    - int(row["mandatoryPrincipalPaidMinor"])
                    - optional
                    - closing
                ),
            )
        shortfall = checked(
            mandatory_unpaid + max(0, reserve - cash), "fundingShortfallMinor"
        )
        buckets = {}
        for row in rows:
            key = row["maturityDate"]
            buckets[key] = checked(
                buckets.get(key, 0) + int(row["closingPrincipalMinor"]),
                "maturityConcentrationMinor",
            )
        cash_events = [
            {
                "id": f"draw_{row['facilityId']}_{index}",
                "date": start.isoformat(),
                "amountMinor": row["drawMinor"],
                "currency": config["currency"],
            }
            for row in rows
        ]
        cash_events += [
            {
                "id": f"service_{row['facilityId']}_{index}",
                "date": end.isoformat(),
                "amountMinor": str(
                    -sum(
                        int(row[k])
                        for k in [
                            "feesPaidMinor",
                            "interestPaidMinor",
                            "mandatoryPrincipalPaidMinor",
                            "sweepPrincipalPaidMinor",
                        ]
                    )
                ),
                "currency": config["currency"],
            }
            for row in rows
        ]
        result = {
            "startDate": start.isoformat(),
            "endExclusive": end.isoformat(),
            "openingCashMinor": str(opening_cash),
            "operatingCashFlowMinor": str(operating),
            "drawsMinor": str(total_draw),
            "cashPaidMinor": str(total_paid),
            "closingCashMinor": str(checked(cash)),
            "fundingShortfallMinor": str(shortfall),
            "unpaidMandatoryMinor": str(mandatory_unpaid),
            "cashResidualMinor": str(
                opening_cash + operating + total_draw - total_paid - cash
            ),
            "facilities": rows,
            "remainingMaturityConcentrationMinor": {
                k: str(v) for k, v in sorted(buckets.items())
            },
            "cashEvents": cash_events,
        }
        results.append(result)
        if mandatory_unpaid and index + 1 < len(config["periods"]):
            return {
                "model": "GF-M48",
                "modelVersion": "debt-1.0.0",
                "experimentStatus": "not_run",
                "computationStatus": "blocked",
                "reason": "DEFAULT_OR_ARREARS_TERMS_REQUIRED",
                "blockedPeriodIndex": index + 1,
                "fundingStatus": "shortfall",
                "covenantStatus": "not_evaluated_definitions_required",
                "currency": config["currency"],
                "minorDigits": config["minorDigits"],
                "periods": results,
            }
    return {
        "model": "GF-M48",
        "modelVersion": "debt-1.0.0",
        "experimentStatus": "not_run",
        "computationStatus": "computed",
        "fundingStatus": (
            "shortfall"
            if any(int(p["fundingShortfallMinor"]) for p in results)
            else "covered"
        ),
        "covenantStatus": "not_evaluated_definitions_required",
        "currency": config["currency"],
        "minorDigits": config["minorDigits"],
        "periods": results,
    }
