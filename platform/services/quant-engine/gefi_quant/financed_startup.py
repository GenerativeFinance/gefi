"""GF-M31 explicit monthly debt settlement over the existing operating model."""

from __future__ import annotations

from copy import deepcopy
from datetime import timedelta

from .cash import NumericalError, amount, checked, day, project_cash
from .debt import FACILITY_FIELDS, _fields, _nonnegative, debt_schedule
from .startup import startup_model


SETTLEMENT_POLICY = "full_period_accrual_then_last_day_cash_settlement"


def financed_startup_model(config: dict) -> dict:
    _fields(
        config,
        {
            "operating",
            "facilities",
            "debtActionsByPeriod",
            "reserveCashMinor",
            "debtSettlementPolicy",
        },
        "financedStartup",
    )
    if config["debtSettlementPolicy"] != SETTLEMENT_POLICY:
        raise NumericalError(
            "UNRESOLVED_DEBT_SETTLEMENT_POLICY", "debtSettlementPolicy"
        )
    operating_config = deepcopy(config["operating"])
    if (
        not isinstance(operating_config, dict)
        or operating_config.get("financingPolicy") != "scheduled_debt_and_equity"
    ):
        raise NumericalError("FINANCING_POLICY_REQUIRED", "operating.financingPolicy")
    # The existing producer supplies only operating/AR/hiring/equity movements;
    # the explicit scheduled-debt policy is applied by this composition below.
    operating_config["financingPolicy"] = "equity_only_no_debt"
    operating = startup_model(operating_config)
    base = operating["projection"]
    reserve = _nonnegative(config["reserveCashMinor"], "reserveCashMinor")
    facilities = deepcopy(config["facilities"])
    if not isinstance(facilities, list) or not 1 <= len(facilities) <= 20:
        raise NumericalError("FACILITY_LIMIT", "facilities")
    opening_liabilities = 0
    for facility in facilities:
        _fields(facility, FACILITY_FIELDS, "facility")
        for field in (
            "openingPrincipalMinor",
            "openingUnpaidInterestMinor",
            "openingUnpaidFeesMinor",
        ):
            opening_liabilities = checked(
                opening_liabilities + _nonnegative(facility[field], field),
                "openingLiabilitiesMinor",
            )
    actions = config["debtActionsByPeriod"]
    if not isinstance(actions, list) or len(actions) != len(operating["periods"]):
        raise NumericalError(
            "ONE_DEBT_ACTION_SET_PER_PERIOD_REQUIRED", "debtActionsByPeriod"
        )
    opening_cash = amount(config["operating"]["openingCashMinor"])
    cash = opening_cash
    equity = checked(
        opening_cash
        + amount(operating["openingInvoiceStates"]["openingReceivablesMinor"])
        - opening_liabilities
    )
    rows, cash_events = [], []
    status, blocked_index = "computed", None
    for i, (statement, period) in enumerate(zip(operating["periods"], base["periods"])):
        # All dated operating/equity events in this month precede the end-of-day
        # debt settlement. Intramonth deficits are retained by the dated ledger.
        debt = debt_schedule(
            {
                "currency": operating["currency"],
                "minorDigits": operating["minorDigits"],
                "openingCashMinor": str(cash),
                "reserveCashMinor": str(reserve),
                "sweepPpm": 0,
                "waterfall": "facility_priority_fees_interest_principal_then_sweep",
                "facilities": facilities,
                "periods": [
                    {
                        "startDate": period["startDate"],
                        "endExclusive": period["endExclusive"],
                        "operatingCashFlowMinor": str(
                            checked(
                                int(period["inflowsMinor"])
                                - int(period["outflowsMinor"])
                            )
                        ),
                        "actions": actions[i],
                    }
                ],
            }
        )["periods"][0]
        settlement_date = (
            day(period["endExclusive"], "endExclusive") - timedelta(days=1)
        ).isoformat()
        boundary_events = debt["cashEvents"]
        settled_events = []
        for j, event in enumerate(boundary_events):
            adapted = {
                **event,
                "id": f"debt_{i}_{j}",
                "date": (
                    settlement_date
                    if event["id"].startswith("service_")
                    else event["date"]
                ),
            }
            settled_events.append(adapted)
            if int(adapted["amountMinor"]):
                cash_events.append(adapted)
        debt = {
            **debt,
            "kernelBoundaryCashEvents": boundary_events,
            "cashEvents": settled_events,
            "cashSettlementPolicy": SETTLEMENT_POLICY,
            "settlementDate": settlement_date,
            "cashEventAdapterVersion": "month-end-settlement-1.0.0",
        }
        accrued_interest = checked(
            sum(int(f["accruedInterestMinor"]) for f in debt["facilities"])
        )
        accrued_fees = checked(
            sum(int(f["accruedFeesMinor"]) for f in debt["facilities"])
        )
        closing_principal = checked(
            sum(int(f["closingPrincipalMinor"]) for f in debt["facilities"])
        )
        closing_interest = checked(
            sum(int(f["unpaidInterestMinor"]) for f in debt["facilities"])
        )
        closing_fees = checked(
            sum(int(f["unpaidFeesMinor"]) for f in debt["facilities"])
        )
        income = checked(
            int(statement["netIncomeMinor"]) - accrued_interest - accrued_fees
        )
        equity = checked(equity + income + int(statement["equityFundingMinor"]))
        cash = int(debt["closingCashMinor"])
        liabilities = checked(closing_principal + closing_interest + closing_fees)
        row = {
            **statement,
            "operatingNetIncomeBeforeFinancingMinor": statement["netIncomeMinor"],
            "netIncomeMinor": str(income),
            "interestExpenseMinor": str(accrued_interest),
            "debtFeeExpenseMinor": str(accrued_fees),
            "debtDrawsMinor": debt["drawsMinor"],
            "debtServiceCashPaidMinor": debt["cashPaidMinor"],
            "closingCashMinor": str(cash),
            "closingEquityMinor": str(equity),
            "closingDebtPrincipalMinor": str(closing_principal),
            "closingUnpaidInterestMinor": str(closing_interest),
            "closingUnpaidFeesMinor": str(closing_fees),
            "closingTotalDebtLiabilitiesMinor": str(liabilities),
            "debtFundingShortfallMinor": debt["fundingShortfallMinor"],
            "balanceSheetResidualMinor": str(
                cash + int(statement["closingReceivablesMinor"]) - liabilities - equity
            ),
            "debt": debt,
        }
        rows.append(row)
        by_id = {f["facilityId"]: f for f in debt["facilities"]}
        for facility in facilities:
            state = by_id[facility["id"]]
            facility.update(
                openingPrincipalMinor=state["closingPrincipalMinor"],
                openingUnpaidInterestMinor=state["unpaidInterestMinor"],
                openingUnpaidFeesMinor=state["unpaidFeesMinor"],
            )
        if int(debt["unpaidMandatoryMinor"]) and i + 1 < len(actions):
            status, blocked_index = "blocked_default_terms_required", i + 1
            break
    end = rows[-1]["endExclusive"]
    # Reuse each operating point's gross sides, not its net amount, so receipts,
    # funding and payments remain traceable after same-date netting with debt.
    for i, point in enumerate(base["points"]):
        if point["kind"] != "posting" or point["date"] >= end:
            continue
        for side, sign in (("inflowsMinor", 1), ("outflowsMinor", -1)):
            cash_events.append(
                {
                    "id": f"operating_{i}_{side}",
                    "date": point["date"],
                    "amountMinor": str(sign * int(point[side])),
                    "currency": operating["currency"],
                }
            )
    projection = project_cash(
        {
            "currency": operating["currency"],
            "minorDigits": operating["minorDigits"],
            "startDate": config["operating"]["startDate"],
            "horizonMonths": len(rows),
            "openingCashMinor": str(opening_cash),
            "thresholdMinor": config["operating"]["thresholdMinor"],
            "monthlyReceiptsMinor": "0",
            "monthlyPaymentsMinor": "0",
            "growthPpm": 0,
            "collectionDelayDays": 0,
            "events": cash_events,
        }
    )
    projection["staticRunway"] = base["staticRunway"]
    projection["currentNetBurnMinor"] = base["currentNetBurnMinor"]
    for row, cash_period in zip(rows, projection["periods"]):
        closing = int(cash_period["closingMinor"])
        row["cashResidualMinor"] = str(
            int(cash_period["openingMinor"])
            + int(cash_period["inflowsMinor"])
            - int(cash_period["outflowsMinor"])
            - closing
        )
        row["debtCashToProjectionResidualMinor"] = str(
            int(row["closingCashMinor"]) - closing
        )
    minimum = min(int(p["closingMinor"]) for p in projection["points"])
    return {
        "model": "GF-M31",
        "modelVersion": "financed-startup-1.0.0",
        "experimentStatus": "not_run",
        "assurance": "unsupported_complete_workload",
        "currency": operating["currency"],
        "minorDigits": operating["minorDigits"],
        "scenarioId": operating["scenarioId"],
        "debtSettlementPolicy": SETTLEMENT_POLICY,
        "financingPolicy": "scheduled_debt_and_equity",
        "operatingKernelVersion": operating["modelVersion"],
        "computationStatus": status,
        "blockedPeriodIndex": blocked_index,
        "requestedHorizonMonths": len(actions),
        "computedHorizonMonths": len(rows),
        "periods": rows,
        "projection": projection,
        "openingDebtLiabilitiesMinor": str(opening_liabilities),
        "staticRunwayBasis": "first_projected_operating_month_excludes_equity_and_debt_financing",
        "additionalFundingToThresholdMinor": str(
            checked(max(0, amount(config["operating"]["thresholdMinor"]) - minimum))
        ),
        "dataFreshness": operating["dataFreshness"],
        "warnings": operating["warnings"],
        "forecastError": operating["forecastError"],
    }
