"""GF-M31 monthly subscription/all-equity planning, with connected statements."""

from __future__ import annotations

from datetime import timedelta

from .cash import NumericalError, amount, checked, day, integer, month, round_even
from .debt import _fields, _nonnegative
from .runway import plan_runway
from .working_capital import schedule_collections, working_capital_period


def startup_model(config: dict) -> dict:
    _fields(
        config,
        {
            "currency",
            "minorDigits",
            "startDate",
            "openingCashMinor",
            "thresholdMinor",
            "openingInvoices",
            "openingCustomers",
            "monthlyPriceMinor",
            "churnPpm",
            "grossMarginPpm",
            "collectionDelayDays",
            "periods",
            "hires",
            "funding",
            "scenarioId",
            "sourceObservedOn",
            "maxAgeDays",
            "stalePolicy",
            "contractPolicy",
            "financingPolicy",
        },
        "startup",
    )
    if (
        config["contractPolicy"] != "monthly_postpaid_no_deferred_revenue"
        or config["financingPolicy"] != "equity_only_no_debt"
    ):
        raise NumericalError("UNSUPPORTED_STARTUP_POLICY", "policy")
    if (
        not isinstance(config["periods"], list)
        or not 1 <= len(config["periods"]) <= 120
    ):
        raise NumericalError("PERIOD_LIMIT", "periods")
    start = day(config["startDate"], "startDate")
    if start.day != 1:
        raise NumericalError("PERIOD_START_REQUIRED", "startDate")
    count = len(config["periods"])
    end = month(start, count)
    price = _nonnegative(config["monthlyPriceMinor"], "monthlyPriceMinor")
    churn = integer(config["churnPpm"], 0, 1_000_000, "churnPpm")
    margin = integer(config["grossMarginPpm"], 0, 1_000_000, "grossMarginPpm")
    cohorts = [
        {
            "cohort": "opening",
            "customers": integer(
                config["openingCustomers"], 0, 1_000_000_000, "openingCustomers"
            ),
        }
    ]
    opening = schedule_collections(
        {
            "currency": config["currency"],
            "minorDigits": config["minorDigits"],
            "asOfDate": start.isoformat(),
            "endExclusive": end.isoformat(),
            "delayDays": config["collectionDelayDays"],
            "invoices": config["openingInvoices"],
        }
    )
    events, invoice_inputs, rows = [], [], []
    for row in opening["rows"]:
        if row["status"] == "scheduled":
            events.append(
                {
                    "id": "opening_" + row["id"],
                    "date": row["collectionDate"],
                    "amountMinor": row["unpaidMinor"],
                    "currency": config["currency"],
                }
            )
    for i, driver in enumerate(config["periods"]):
        _fields(driver, {"leads", "conversionPpm", "operatingExpenseMinor"}, "period")
        leads = integer(driver["leads"], 0, 1_000_000_000, "leads")
        conversion = integer(driver["conversionPpm"], 0, 1_000_000, "conversionPpm")
        if i:
            for cohort in cohorts:
                cohort["customers"] = round_even(
                    cohort["customers"] * (1_000_000 - churn), 1_000_000
                )
        new = round_even(leads * conversion, 1_000_000)
        cohorts.append({"cohort": str(i), "customers": new})
        active = sum(c["customers"] for c in cohorts)
        revenue = checked(active * price, "revenueMinor")
        cogs = checked(round_even(revenue * (1_000_000 - margin), 1_000_000))
        opex = _nonnegative(driver["operatingExpenseMinor"], "operatingExpenseMinor")
        closing = month(start, i + 1) - timedelta(days=1)
        invoice_inputs.append(
            {
                "id": "revenue_" + str(i),
                "dueDate": closing.isoformat(),
                "unpaidMinor": str(revenue),
                "currency": config["currency"],
            }
        )
        events.append(
            {
                "id": "cost_" + str(i),
                "date": closing.isoformat(),
                "amountMinor": str(-checked(cogs + opex)),
                "currency": config["currency"],
            }
        )
        rows.append(
            {
                "newCustomers": new,
                "activeCustomers": active,
                "cohorts": [dict(c) for c in cohorts],
                "bookingsMinor": str(checked(new * price)),
                "recognizedRevenueMinor": str(revenue),
                "costOfRevenueMinor": str(cogs),
                "operatingExpenseMinor": str(opex),
            }
        )
    generated = schedule_collections(
        {
            "currency": config["currency"],
            "minorDigits": config["minorDigits"],
            "asOfDate": start.isoformat(),
            "endExclusive": end.isoformat(),
            "delayDays": config["collectionDelayDays"],
            "invoices": invoice_inputs,
        }
    )
    for row in generated["rows"]:
        if row["status"] == "scheduled":
            events.append(
                {
                    "id": row["id"],
                    "date": row["collectionDate"],
                    "amountMinor": row["unpaidMinor"],
                    "currency": config["currency"],
                }
            )
    result = plan_runway(
        {
            "cash": {
                "currency": config["currency"],
                "minorDigits": config["minorDigits"],
                "startDate": start.isoformat(),
                "horizonMonths": count,
                "openingCashMinor": config["openingCashMinor"],
                "thresholdMinor": config["thresholdMinor"],
                "monthlyReceiptsMinor": "0",
                "monthlyPaymentsMinor": "0",
                "growthPpm": 0,
                "collectionDelayDays": 0,
                "events": events,
            },
            "hires": config["hires"],
            "funding": config["funding"],
            "fundingScenarioId": config["scenarioId"],
            "sourceObservedOn": config["sourceObservedOn"],
            "maxAgeDays": config["maxAgeDays"],
            "stalePolicy": config["stalePolicy"],
        }
    )
    projection = result["projection"]
    opening_ar = amount(opening["openingReceivablesMinor"])
    equity = checked(amount(config["openingCashMinor"]) + opening_ar)
    wc_open = {
        "receivablesMinor": str(opening_ar),
        "inventoryMinor": "0",
        "payablesMinor": "0",
    }
    all_collections = opening["rows"] + generated["rows"]
    for i, (row, cash_period) in enumerate(zip(rows, projection["periods"])):
        a, b = cash_period["startDate"], cash_period["endExclusive"]
        receipts = checked(
            sum(
                amount(c["unpaidMinor"])
                for c in all_collections
                if c["collectionDate"] is not None and a <= c["collectionDate"] < b
            )
        )
        funding = checked(
            sum(
                amount(f["amountMinor"])
                for f in config["funding"]
                if a <= f["date"] < b
            )
        )
        salary = amount(result["hiringCostByPeriodMinor"][i])
        profit = checked(
            amount(row["recognizedRevenueMinor"])
            - amount(row["costOfRevenueMinor"])
            - amount(row["operatingExpenseMinor"])
            - salary
        )
        prior_ar = wc_open["receivablesMinor"]
        wc = working_capital_period(
            {
                "currency": config["currency"],
                "minorDigits": config["minorDigits"],
                "startDate": a,
                "endExclusive": b,
                "opening": wc_open,
                "creditSalesMinor": row["recognizedRevenueMinor"],
                "collectionsMinor": str(receipts),
                "receivableWriteoffsMinor": "0",
                "inventoryPurchasesMinor": "0",
                "costOfSalesMinor": "0",
                "inventoryWritedownsMinor": "0",
                "creditPurchasesMinor": "0",
                "supplierPaymentsMinor": "0",
            }
        )
        wc_open = wc["closing"]
        closing_ar = amount(wc_open["receivablesMinor"])
        equity = checked(equity + profit + funding)
        cost = checked(
            amount(row["costOfRevenueMinor"])
            + amount(row["operatingExpenseMinor"])
            + salary
        )
        row.update(
            startDate=a,
            endExclusive=b,
            receiptsMinor=str(receipts),
            hiringCostMinor=str(salary),
            netIncomeMinor=str(profit),
            equityFundingMinor=str(funding),
            openingReceivablesMinor=prior_ar,
            closingReceivablesMinor=str(closing_ar),
            closingCashMinor=cash_period["closingMinor"],
            closingEquityMinor=str(equity),
            operatingNetBurnMinor=str(checked(cost - receipts)),
            receivableResidualMinor=str(
                amount(prior_ar)
                + amount(row["recognizedRevenueMinor"])
                - receipts
                - closing_ar
            ),
            balanceSheetResidualMinor=str(
                amount(cash_period["closingMinor"]) + closing_ar - equity
            ),
            cashResidualMinor=str(
                amount(cash_period["openingMinor"])
                + receipts
                + funding
                - cost
                - amount(cash_period["closingMinor"])
            ),
        )
    burn = amount(rows[0]["operatingNetBurnMinor"])
    projection["staticRunway"] = (
        {
            "status": "finite",
            "numerator": config["openingCashMinor"],
            "denominator": str(burn),
            "unit": "months",
        }
        if burn > 0
        else {
            "status": "unbounded",
            "numerator": None,
            "denominator": None,
            "unit": "months",
        }
    )
    projection["currentNetBurnMinor"] = str(burn)
    minimum = min(amount(p["closingMinor"]) for p in projection["points"])
    return {
        "model": "GF-M31",
        "modelVersion": "startup-1.0.0",
        "experimentStatus": "not_run",
        "assurance": "unsupported_complete_workload",
        "scenarioId": config["scenarioId"],
        "currency": config["currency"],
        "minorDigits": config["minorDigits"],
        "periods": rows,
        "projection": projection,
        "staticRunwayBasis": "first_projected_month_operating_cash_excludes_equity",
        "additionalFundingToThresholdMinor": str(
            checked(max(0, amount(config["thresholdMinor"]) - minimum))
        ),
        "openingInvoiceStates": opening,
        "generatedInvoiceStates": generated,
        "dataFreshness": result["dataFreshness"],
        "warnings": result["warnings"],
        "forecastError": {"status": "unavailable", "reason": "no_actual_observations"},
    }
