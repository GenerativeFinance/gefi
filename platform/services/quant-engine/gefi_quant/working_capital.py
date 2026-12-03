"""GF-M49 deterministic accounting baseline; no fitted forecast is implied."""

from __future__ import annotations
from datetime import timedelta
from fractions import Fraction
import re
from .cash import NumericalError, amount, checked, day, format_money, integer


def ratio_days(
    opening: str | None, closing: str | None, flow: str | None, period_days: int
) -> dict:
    integer(period_days, 1, 366, "periodDays")
    values = []
    for name, value in [
        ("opening", opening),
        ("closing", closing),
        ("denominatorFlow", flow),
    ]:
        n = None if value is None else amount(value, name)
        if n is not None and n < 0:
            raise NumericalError("NEGATIVE_DOMAIN", name)
        values.append(n)
    if None in values:
        return {
            "status": "unavailable",
            "reason": "missing_observation",
            "numerator": None,
            "denominator": None,
            "unit": "days",
        }
    a, b, f = values
    if f == 0:
        return {
            "status": "undefined",
            "reason": "zero_denominator",
            "numerator": None,
            "denominator": None,
            "unit": "days",
        }
    value = Fraction((a + b) * period_days, 2 * f)
    return {
        "status": "finite",
        "numerator": str(value.numerator),
        "denominator": str(value.denominator),
        "unit": "days",
    }


FLOWS = (
    "creditSalesMinor",
    "collectionsMinor",
    "receivableWriteoffsMinor",
    "inventoryPurchasesMinor",
    "costOfSalesMinor",
    "inventoryWritedownsMinor",
    "creditPurchasesMinor",
    "supplierPaymentsMinor",
)
BALANCES = ("receivablesMinor", "inventoryMinor", "payablesMinor")


def working_capital_period(config: dict) -> dict:
    required = {
        "currency",
        "minorDigits",
        "startDate",
        "endExclusive",
        "opening",
        *FLOWS,
    }
    if not isinstance(config, dict) or set(config) != required:
        raise NumericalError("INPUT_FIELDS", "workingCapital")
    format_money("0", config["currency"], config["minorDigits"])
    a, b = day(config["startDate"], "startDate"), day(
        config["endExclusive"], "endExclusive"
    )
    days = integer((b - a).days, 1, 366, "periodDays")
    if not isinstance(config["opening"], dict) or set(config["opening"]) != set(
        BALANCES
    ):
        raise NumericalError("INPUT_FIELDS", "opening")
    values = {}
    for name in FLOWS + BALANCES:
        raw = config[name] if name in FLOWS else config["opening"][name]
        if raw is None:
            raise NumericalError("MISSING_OBSERVATION", name)
        values[name] = amount(raw, name)
        if values[name] < 0:
            raise NumericalError("NEGATIVE_DOMAIN", name)
    v = values
    if v["creditPurchasesMinor"] > v["inventoryPurchasesMinor"]:
        raise NumericalError("CREDIT_PURCHASES_EXCEED_TOTAL", "creditPurchasesMinor")
    ar = checked(
        v["receivablesMinor"]
        + v["creditSalesMinor"]
        - v["collectionsMinor"]
        - v["receivableWriteoffsMinor"]
    )
    inv = checked(
        v["inventoryMinor"]
        + v["inventoryPurchasesMinor"]
        - v["costOfSalesMinor"]
        - v["inventoryWritedownsMinor"]
    )
    ap = checked(
        v["payablesMinor"] + v["creditPurchasesMinor"] - v["supplierPaymentsMinor"]
    )
    if min(ar, inv, ap) < 0:
        raise NumericalError("NEGATIVE_CLOSING_BALANCE", "closing")
    dso = ratio_days(
        str(v["receivablesMinor"]), str(ar), str(v["creditSalesMinor"]), days
    )
    dio = ratio_days(
        str(v["inventoryMinor"]), str(inv), str(v["costOfSalesMinor"]), days
    )
    dpo = ratio_days(
        str(v["payablesMinor"]), str(ap), str(v["creditPurchasesMinor"]), days
    )
    if all(r["status"] == "finite" for r in [dso, dio, dpo]):
        cycle = (
            Fraction(int(dso["numerator"]), int(dso["denominator"]))
            + Fraction(int(dio["numerator"]), int(dio["denominator"]))
            - Fraction(int(dpo["numerator"]), int(dpo["denominator"]))
        )
        ccc = {
            "status": "finite",
            "numerator": str(cycle.numerator),
            "denominator": str(cycle.denominator),
            "unit": "days",
        }
    else:
        ccc = {
            "status": "undefined",
            "reason": "component_undefined",
            "numerator": None,
            "denominator": None,
            "unit": "days",
        }
    opening_wc = checked(
        v["receivablesMinor"] + v["inventoryMinor"] - v["payablesMinor"]
    )
    closing_wc = checked(ar + inv - ap)
    delta = checked(closing_wc - opening_wc)
    cash_purchases = v["inventoryPurchasesMinor"] - v["creditPurchasesMinor"]
    cash = checked(v["collectionsMinor"] - v["supplierPaymentsMinor"] - cash_purchases)
    income = checked(
        v["creditSalesMinor"]
        - v["costOfSalesMinor"]
        - v["receivableWriteoffsMinor"]
        - v["inventoryWritedownsMinor"]
    )
    residual = checked(cash - income + delta)
    return {
        "model": "GF-M49",
        "modelVersion": "working-capital-1.0.0",
        "method": "deterministic_operating_cycle_baseline",
        "experimentStatus": "not_run",
        "currency": config["currency"],
        "minorDigits": config["minorDigits"],
        "startDate": a.isoformat(),
        "endExclusive": b.isoformat(),
        "periodDays": days,
        "closing": {
            "receivablesMinor": str(ar),
            "inventoryMinor": str(inv),
            "payablesMinor": str(ap),
        },
        "ratios": {"dso": dso, "dio": dio, "dpo": dpo, "cashConversionCycle": ccc},
        "denominators": {
            "dso": "creditSalesMinor",
            "dio": "costOfSalesMinor",
            "dpo": "creditPurchasesMinor",
        },
        "openingWorkingCapitalMinor": str(opening_wc),
        "closingWorkingCapitalMinor": str(closing_wc),
        "changeWorkingCapitalMinor": str(delta),
        "workingCapitalCashEffectMinor": str(-delta),
        "cashGeneratedMinor": str(cash),
        "operatingIncomeBeforeOtherExpensesMinor": str(income),
        "fundingGapLevelMinor": str(max(0, closing_wc)),
        "incrementalFundingNeedMinor": str(max(0, delta)),
        "reconciliationResidualMinor": str(residual),
        "cashEvent": {
            "date": (b - timedelta(days=1)).isoformat(),
            "amountMinor": str(cash),
            "currency": config["currency"],
        },
    }


def schedule_collections(config: dict) -> dict:
    if not isinstance(config, dict) or set(config) != {
        "currency",
        "minorDigits",
        "asOfDate",
        "endExclusive",
        "delayDays",
        "invoices",
    }:
        raise NumericalError("INPUT_FIELDS", "collections")
    format_money("0", config["currency"], config["minorDigits"])
    start, end = day(config["asOfDate"], "asOfDate"), day(
        config["endExclusive"], "endExclusive"
    )
    if end <= start:
        raise NumericalError("INVALID_HORIZON", "endExclusive")
    delay = integer(config["delayDays"], 0, 3660, "delayDays")
    if not isinstance(config["invoices"], list) or len(config["invoices"]) > 10000:
        raise NumericalError("INVOICE_LIMIT", "invoices")
    rows, seen, total = [], set(), 0
    amounts = {
        "scheduled": 0,
        "deferred": 0,
        "overdue_unresolved": 0,
        "missing_due_date": 0,
        "settled": 0,
    }
    for invoice in config["invoices"]:
        if not isinstance(invoice, dict) or set(invoice) != {
            "id",
            "dueDate",
            "unpaidMinor",
            "currency",
        }:
            raise NumericalError("INVOICE_FIELDS", "invoices")
        identity = invoice["id"]
        if (
            not isinstance(identity, str)
            or not re.fullmatch(r"[A-Za-z0-9_-]{1,128}", identity)
            or identity in seen
        ):
            raise NumericalError("INVOICE_ID", "invoices")
        seen.add(identity)
        if invoice["currency"] != config["currency"]:
            raise NumericalError("CURRENCY_MISMATCH", identity)
        value = amount(invoice["unpaidMinor"], identity)
        if value < 0:
            raise NumericalError("NEGATIVE_DOMAIN", identity)
        total = checked(total + value)
        due = None if invoice["dueDate"] is None else day(invoice["dueDate"], identity)
        try:
            collection = None if due is None else due + timedelta(days=delay)
        except OverflowError as error:
            raise NumericalError("DATE_RANGE", identity) from error
        status = (
            "settled"
            if value == 0
            else (
                "missing_due_date"
                if collection is None
                else (
                    "overdue_unresolved"
                    if collection < start
                    else "deferred" if collection >= end else "scheduled"
                )
            )
        )
        amounts[status] = checked(amounts[status] + value)
        rows.append(
            {
                "id": identity,
                "status": status,
                "collectionDate": (
                    collection.isoformat() if status == "scheduled" else None
                ),
                "unpaidMinor": str(value),
                "assumedCollectionDate": (
                    collection.isoformat() if collection is not None else None
                ),
                "ageDaysPastDue": (
                    max(0, (start - due).days) if due is not None else None
                ),
            }
        )
    return {
        "method": "explicit_delay_scenario",
        "experimentStatus": "not_run",
        "rows": rows,
        "amountByStatusMinor": {key: str(value) for key, value in amounts.items()},
        "openingReceivablesMinor": str(total),
        "ageingReconciliationResidualMinor": str(total - sum(amounts.values())),
    }


def forecast_working_capital(config: dict) -> dict:
    if not isinstance(config, dict) or set(config) != {
        "currency",
        "minorDigits",
        "opening",
        "periods",
    }:
        raise NumericalError("INPUT_FIELDS", "workingCapitalForecast")
    if (
        not isinstance(config["periods"], list)
        or not 1 <= len(config["periods"]) <= 120
    ):
        raise NumericalError("PERIOD_LIMIT", "periods")
    opening, results, prior_end = config["opening"], [], None
    for period in config["periods"]:
        if not isinstance(period, dict) or set(period) != {
            "startDate",
            "endExclusive",
            *FLOWS,
        }:
            raise NumericalError("INPUT_FIELDS", "period")
        if prior_end is not None and period["startDate"] != prior_end:
            raise NumericalError("NONCONTIGUOUS_PERIODS", "startDate")
        result = working_capital_period(
            {
                **period,
                "currency": config["currency"],
                "minorDigits": config["minorDigits"],
                "opening": opening,
            }
        )
        results.append(result)
        opening, prior_end = result["closing"], result["endExclusive"]
    return {
        "model": "GF-M49",
        "modelVersion": "working-capital-1.0.0",
        "experimentStatus": "not_run",
        "method": "explicit_driver_accounting_baseline",
        "periods": results,
        "closing": opening,
    }
