"""Read-only reconciliation of accepted GF-M45 results and dated financing evidence."""

from collections import Counter
from datetime import date


class ResultMismatch(ValueError):
    """The result cannot be reconciled with its recorded inputs or dated rows."""


def require(condition, label):
    if not condition:
        raise ResultMismatch(label)


def expect_fields(row, label, **expected):
    for field, value in expected.items():
        require(row.get(field) == value, f"{label}.{field}")


def keyed(rows, key):
    result = {row[key]: row for row in rows}
    require(len(result) == len(rows), f"duplicate {key}")
    return result


def sum_field(rows, field):
    return sum(int(row[field]) for row in rows)


def dated(amount, boundary):
    return {"minor": str(amount), "periodEndExclusive": boundary}


def trace_financing(debt, planned, result):
    """Use only the emitted financing prefix, with ties dated to the first closing boundary."""
    money_context = {key: debt[key] for key in ("currency", "minorDigits")}
    expect_fields(result, "development", model="GF-M45", modelVersion="re-development-1.0.0", **money_context)
    schedule = result["debtSchedule"]
    expect_fields(schedule, "debt", modelVersion="debt-1.0.0", **money_context)
    rows = schedule["periods"]
    require([row["endExclusive"] for row in planned] == [row["endExclusive"] for row in debt["periods"]],
            "planned financing horizon mismatch")
    require(0 < len(rows) <= len(planned), "invalid financing prefix")
    complete_path = len(rows) == len(planned)
    coverage = "complete_path" if complete_path else "partial_path_before_default"
    expect_fields(result, "funding", equityNeedCoverage=coverage)
    if not complete_path:
        expect_fields(schedule, "debt", blockedPeriodIndex=len(rows), fundingStatus="shortfall")

    cash = int(debt["openingCashMinor"])
    reserve = int(debt["reserveCashMinor"])
    principal = {row["id"]: int(row["openingPrincipalMinor"]) for row in debt["facilities"]}
    trace = []
    prior_equity = financing_paid = 0
    for flow, period, source in zip(planned[:len(rows)], rows, debt["periods"][:len(rows)], strict=True):
        boundary = source["endExclusive"]
        equity = int(flow["equityContributedToDateMinor"])
        operating = int(flow["collectedCashMinor"]) - int(flow["cashCostMinor"]) + equity - prior_equity
        facilities = keyed(period["facilities"], "facilityId")
        require(facilities.keys() == principal.keys(), f"{boundary} financing facilities")
        draws = paid = arrears = exposure = principal_exposure = 0
        for facility_id, row in facilities.items():
            label = f"{boundary}.{facility_id}"
            draw = int(row["drawMinor"])
            mandatory_paid = int(row["mandatoryPrincipalPaidMinor"])
            interest_paid = int(row["interestPaidMinor"])
            fees_paid = int(row["feesPaidMinor"])
            closing = principal[facility_id] + draw - mandatory_paid - int(row["sweepPrincipalPaidMinor"])
            unpaid_interest = int(row["interestDueMinor"]) - interest_paid
            unpaid_fees = int(row["feesDueMinor"]) - fees_paid
            unpaid_principal = int(row["mandatoryPrincipalDueMinor"]) - mandatory_paid
            require(min(closing, unpaid_interest, unpaid_fees, unpaid_principal) >= 0, f"{label} negative exposure")
            expect_fields(row, label, openingPrincipalMinor=str(principal[facility_id]),
                          closingPrincipalMinor=str(closing), unpaidInterestMinor=str(unpaid_interest),
                          unpaidFeesMinor=str(unpaid_fees), principalResidualMinor="0")
            principal[facility_id] = closing
            draws += draw
            paid += fees_paid + interest_paid + mandatory_paid + int(row["sweepPrincipalPaidMinor"])
            financing_paid += fees_paid + interest_paid
            arrears += unpaid_interest + unpaid_fees + unpaid_principal
            principal_exposure += closing
            exposure += closing + unpaid_interest + unpaid_fees
        closing_cash = cash + operating + draws - paid
        shortfall = arrears + max(0, reserve - closing_cash)
        expect_fields(period, f"funding {boundary}", startDate=source["startDate"], endExclusive=flow["endExclusive"],
                      openingCashMinor=str(cash), operatingCashFlowMinor=str(operating), drawsMinor=str(draws),
                      cashPaidMinor=str(paid), closingCashMinor=str(closing_cash),
                      cashResidualMinor="0", unpaidMandatoryMinor=str(arrears), fundingShortfallMinor=str(shortfall))
        require(period["endExclusive"] == boundary, f"{boundary} financing date")
        cash = closing_cash
        prior_equity = equity
        trace.append({"periodEndExclusive": boundary, "closingCashMinor": str(cash), "fundingShortfallMinor": str(shortfall),
                      "equityNeedMinor": str(max(0, equity - cash + arrears + reserve)),
                      "closingPrincipalMinor": str(principal_exposure), "debtExposureMinor": str(exposure)})

    last = trace[-1]
    peak_equity = max(trace, key=lambda row: int(row["equityNeedMinor"]))
    peak_debt = max(trace, key=lambda row: int(row["debtExposureMinor"]))
    funded = complete_path and not any(int(row["fundingShortfallMinor"]) for row in trace)
    expect_fields(schedule, "debt", fundingStatus="covered" if funded else "shortfall")
    realized = funded and result["unsoldUnits"] == "0" and result["uncollectedContractMinor"] == "0" and last["debtExposureMinor"] == "0"
    expect_fields(result, "summary", peakEquityNeedAtScheduledServiceMinor=peak_equity["equityNeedMinor"],
                  debtTailMinor=last["debtExposureMinor"],
                  computationStatus="computed" if funded else "blocked_funding",
                  realizationStatus="complete" if realized else "incomplete_no_inventory_or_receivable_mark_assumed")
    if realized:
        profit = sum_field(planned, "collectedCashMinor") - sum_field(planned, "cashCostMinor") - financing_paid
        expect_fields(result, "returns", developerProfitMinor=str(profit), finalDistributionMinor=str(max(0, cash - reserve)))
    else:
        require(all(key in result and result[key] is None for key in (
            "developerProfitMinor", "finalDistributionMinor", "developerMoic", "developerIrr",
        )), "incomplete returns must be explicitly unavailable")
    return {
        "coverage": coverage,
        "plannedEndExclusive": planned[-1]["endExclusive"],
        "peakEquity": dated(peak_equity["equityNeedMinor"], peak_equity["periodEndExclusive"]),
        "peakDebtExposure": dated(peak_debt["debtExposureMinor"], peak_debt["periodEndExclusive"]),
        "debtTail": dated(last["debtExposureMinor"], last["periodEndExclusive"]),
        "observedPeriods": trace,
    }


def audit_core(config, result):
    """Reconcile units, period costs and contract collections to recorded source records."""
    phases = keyed(config["phases"], "id")
    costs_to_date = Counter()
    contracted_units = Counter()
    contract_values = {}
    collected = Counter()
    receipt_ids = set()
    total_equity = 0
    planned = []
    for source, terms, row in zip(config["months"], config["debt"]["periods"], result["months"], strict=True):
        start, end = map(date.fromisoformat, (terms["startDate"], terms["endExclusive"]))
        require(start < end and (not planned or planned[-1]["endExclusive"] == terms["startDate"]), "nonconsecutive plan")
        label = end.isoformat()
        costs = keyed(source["phaseCosts"], "phaseId")
        require(costs.keys() == phases.keys(), f"{label} phase cost identities")
        costs_to_date.update({key: int(cost["amountMinor"]) for key, cost in costs.items()})
        cash_cost = int(source["landCostMinor"]) + int(source["otherCashCostsMinor"]) + sum_field(source["phaseCosts"], "amountMinor")
        for contract in source["contracts"]:
            key = contract["phaseId"]
            require(contract["id"] not in contract_values, "duplicate contract")
            require(date.fromisoformat(phases[key]["completionDate"]) <= start, "sale before availability")
            contracted_units[key] += int(contract["units"])
            require(contracted_units[key] <= int(phases[key]["units"]), f"{label}.{key} oversold units")
            contract_values[contract["id"]] = int(contract["units"]) * int(contract["priceMinorPerUnit"])
        for receipt in source["receipts"]:
            key = receipt["contractId"]
            require(receipt["id"] not in receipt_ids and key in contract_values, "unbound or duplicate receipt")
            receipt_ids.add(receipt["id"])
            collected[key] += int(receipt["amountMinor"])
            require(collected[key] <= contract_values[key], "over-collected contract")
        total_equity += int(source["equityContributionMinor"])
        receivable = sum(contract_values.values()) - collected.total()
        expect_fields(row, label, endExclusive=label, cashCostMinor=str(cash_cost),
                      collectedCashMinor=str(sum_field(source["receipts"], "amountMinor")),
                      contractedValueToDateMinor=str(sum(contract_values.values())), receivableMinor=str(receivable),
                      equityContributedToDateMinor=str(total_equity))
        unit_rows = keyed(row["units"], "phaseId")
        require(unit_rows.keys() == phases.keys(), f"{label} phase unit identities")
        for key, phase in phases.items():
            total = int(phase["units"])
            completion = date.fromisoformat(phase["completionDate"])
            expect_fields(unit_rows[key], f"{label}.{key}", completedUnits=str(total if completion <= end else 0),
                          contractedUnits=str(contracted_units[key]), unsoldUnits=str(total - contracted_units[key]), unitResidual="0")
        planned.append(row)

    budget_rows = keyed(result["phaseBudgets"], "phaseId")
    require(budget_rows.keys() == phases.keys(), "phase budget identities")
    for key, phase in phases.items():
        budget = int(phase["constructionBudgetMinor"])
        expect_fields(budget_rows[key], f"budget.{key}", budgetMinor=str(budget), spentMinor=str(costs_to_date[key]),
                      varianceMinor=str(costs_to_date[key] - budget))
    unsold = sum_field(config["phases"], "units") - contracted_units.total()
    expect_fields(result, "inventory", unsoldUnits=str(unsold),
                  uncollectedContractMinor=str(sum(contract_values.values()) - collected.total()), collectionResidualMinor="0")
    return trace_financing(config["debt"], planned, result)


def audit_deferred_events(config, scenario, result):
    """Check the stress adapter's retained events without rescheduling any dates or costs."""
    end = config["debt"]["periods"][-1]["endExclusive"]
    contracts = keyed([row for period in config["months"] for row in period["contracts"]], "id")
    receipts = keyed([row for period in config["months"] for row in period["receipts"]], "id")
    target = scenario["phaseId"]
    expect_fields(result, "stress scenario", id=scenario["id"], phaseId=target)

    deferred_contracts = keyed(result["outsideHorizonContracts"], "id")
    deferred_receipts = keyed(result["outsideHorizonReceipts"], "id")
    for deferred, source in ((deferred_contracts, contracts), (deferred_receipts, receipts)):
        for key, row in deferred.items():
            original = source.get(key)
            require(original is not None and {k: v for k, v in row.items() if k != "scheduledMonth"} == original,
                    f"{key} deferred source identity or amount")
            require(date.fromisoformat(row["scheduledMonth"]) >= date.fromisoformat(end), f"{key} deferred date inside horizon")
            origin = contracts[row["contractId"]] if "contractId" in row else row
            require(origin["phaseId"] == target, f"{key} not in stressed phase")
    for row in receipts.values():
        if row["contractId"] in deferred_contracts:
            require(row["id"] in deferred_receipts, f"{row['id']} receipts for deferred contract must also be deferred")

    outcome = result["outcome"]
    planned = outcome["months"]
    budget_rows = keyed(outcome["phaseBudgets"], "phaseId")
    phases = keyed(config["phases"], "id")
    original_spend = Counter()
    for period in config["months"]:
        original_spend.update({row["phaseId"]: int(row["amountMinor"]) for row in period["phaseCosts"]})
    expect_fields(result, "stress cost", originalPhaseSpendMinor=str(original_spend[target]),
                  stressedPhaseSpendMinor=budget_rows[target]["spentMinor"])
    require(budget_rows.keys() == phases.keys(), "stress budget identities")
    for key, phase in phases.items():
        spent = int(result["stressedPhaseSpendMinor"]) if key == target else original_spend[key]
        budget = int(phase["constructionBudgetMinor"])
        expect_fields(budget_rows[key], f"stress budget.{key}", spentMinor=str(spent), budgetMinor=str(budget),
                      varianceMinor=str(spent - budget))
    other = sum_field(config["months"], "landCostMinor") + sum_field(config["months"], "otherCashCostsMinor")
    require(sum_field(planned, "cashCostMinor") == other + sum_field(budget_rows.values(), "spentMinor"), "stress plan cash costs")

    active_contracts = [row for key, row in contracts.items() if key not in deferred_contracts]
    active_receipts = [row for key, row in receipts.items() if key not in deferred_receipts]
    contract_value = sum(int(row["units"]) * int(row["priceMinorPerUnit"]) for row in active_contracts)
    in_horizon_cash = sum_field(active_receipts, "amountMinor")
    require(sum_field(planned, "collectedCashMinor") == in_horizon_cash, "deferred cash entered the in-horizon ledger")
    expect_fields(planned[-1], "stress horizon", endExclusive=end, contractedValueToDateMinor=str(contract_value),
                  receivableMinor=str(contract_value - in_horizon_cash))
    booked = Counter()
    for row in active_contracts:
        booked[row["phaseId"]] += int(row["units"])
    final_units = keyed(planned[-1]["units"], "phaseId")
    require(final_units.keys() == phases.keys(), "stress final unit identities")
    for key, phase in phases.items():
        expect_fields(final_units[key], f"stress horizon.{key}", contractedUnits=str(booked[key]),
                      unsoldUnits=str(int(phase["units"]) - booked[key]))
    expect_fields(outcome, "stress inventory", unsoldUnits=str(sum_field(phases.values(), "units") - booked.total()),
                  uncollectedContractMinor=str(contract_value - in_horizon_cash), collectionResidualMinor="0")
    funding = trace_financing(config["debt"], planned, outcome)
    return {**funding, "inHorizonCollectedMinor": str(in_horizon_cash),
            "outsideHorizonContracts": list(deferred_contracts.values()),
            "outsideHorizonReceipts": list(deferred_receipts.values())}
