"""GF-M45 monthly completion, contract and collection ledger with debt."""

from copy import deepcopy
from fractions import Fraction
from .cash import NumericalError, checked, day, month
from .debt import _fields, _nonnegative, debt_schedule
from .cap_table import _id
from .discounting import ratio
from .sparse_dated_returns import sparse_dated_irrs


def re_development(c):
    _fields(c, {"debt", "phases", "months", "salesPolicy"}, "reDevelopment")
    if (
        c["salesPolicy"]
        != "completed_units_only_no_presales_no_terminal_inventory_value"
    ):
        raise NumericalError("DEVELOPMENT_SALES_POLICY", "salesPolicy")
    debt = deepcopy(c["debt"])
    phases = c["phases"]
    details = c["months"]
    if (
        not isinstance(phases, list)
        or not 1 <= len(phases) <= 100
        or not isinstance(debt, dict)
        or not isinstance(debt.get("periods"), list)
        or not isinstance(details, list)
        or len(details) != len(debt["periods"])
        or not 1 <= len(details) <= 120
    ):
        raise NumericalError("DEVELOPMENT_LIMIT", "records")
    if debt.get("openingCashMinor") != "0" or any(
        f["openingPrincipalMinor"] != "0"
        or f["openingUnpaidInterestMinor"] != "0"
        or f["openingUnpaidFeesMinor"] != "0"
        for f in debt["facilities"]
    ):
        raise NumericalError("DEVELOPMENT_OPENING_FINANCE", "debt")
    state = {}
    for x in phases:
        _fields(
            x, {"id", "units", "completionDate", "constructionBudgetMinor"}, "phase"
        )
        identity = _id(x["id"])
        units = _nonnegative(x["units"], "units")
        if identity in state or not units:
            raise NumericalError("PHASE_ID_UNITS", "phase")
        state[identity] = {
            "units": units,
            "sold": 0,
            "completion": day(x["completionDate"], "completionDate"),
            "budget": _nonnegative(
                x["constructionBudgetMinor"], "constructionBudgetMinor"
            ),
            "spent": 0,
        }
    contracts = {}
    receiptids = set()
    rows = []
    cashflows = {}
    totalcost = totalreceipts = totalequity = 0
    for period, x in zip(debt["periods"], details):
        _fields(
            x,
            {
                "landCostMinor",
                "otherCashCostsMinor",
                "phaseCosts",
                "equityContributionMinor",
                "contracts",
                "receipts",
            },
            "month",
        )
        a = day(period["startDate"], "startDate")
        b = day(period["endExclusive"], "endExclusive")
        if (
            a.day != 1
            or b.day != 1
            or (b.year - a.year) * 12 + b.month - a.month != 1
            or period["operatingCashFlowMinor"] != "0"
        ):
            raise NumericalError("DEVELOPMENT_MONTH_CONTEXT", "period")
        land = _nonnegative(x["landCostMinor"], "landCostMinor")
        other = _nonnegative(x["otherCashCostsMinor"], "otherCashCostsMinor")
        equity = _nonnegative(x["equityContributionMinor"], "equityContributionMinor")
        costs = x["phaseCosts"]
        sales = x["contracts"]
        receipts = x["receipts"]
        if (
            not isinstance(costs, list)
            or len(costs) != len(state)
            or not isinstance(sales, list)
            or len(sales) > 1000
            or not isinstance(receipts, list)
            or len(receipts) > 1000
        ):
            raise NumericalError("MONTH_RECORD_LIMIT", "month")
        seen = set()
        build = 0
        for z in costs:
            _fields(z, {"phaseId", "amountMinor"}, "phaseCost")
            identity = z["phaseId"]
            if (
                not isinstance(identity, str)
                or identity not in state
                or identity in seen
            ):
                raise NumericalError("PHASE_COST_ID", "phaseCosts")
            seen.add(identity)
            value = _nonnegative(z["amountMinor"], "amountMinor")
            state[identity]["spent"] = checked(state[identity]["spent"] + value)
            build = checked(build + value)
        for z in sales:
            _fields(z, {"id", "phaseId", "units", "priceMinorPerUnit"}, "contract")
            identity = _id(z["id"])
            phase = z["phaseId"]
            units = _nonnegative(z["units"], "units")
            price = _nonnegative(z["priceMinorPerUnit"], "priceMinorPerUnit")
            if (
                identity in contracts
                or not isinstance(phase, str)
                or phase not in state
                or not units
                or not price
            ):
                raise NumericalError("CONTRACT_ID_DOMAIN", "contract")
            s = state[phase]
            if s["completion"] > a or s["sold"] + units > s["units"]:
                raise NumericalError("SALE_BEFORE_AVAILABILITY_OR_OVERSELL", "contract")
            s["sold"] += units
            contracts[identity] = {"value": checked(units * price), "collected": 0}
        received = 0
        for z in receipts:
            _fields(z, {"id", "contractId", "amountMinor"}, "receipt")
            identity = _id(z["id"])
            contract = z["contractId"]
            value = _nonnegative(z["amountMinor"], "amountMinor")
            if (
                identity in receiptids
                or not isinstance(contract, str)
                or contract not in contracts
            ):
                raise NumericalError("RECEIPT_ID_CONTRACT", "receipt")
            receiptids.add(identity)
            record = contracts[contract]
            if record["collected"] + value > record["value"]:
                raise NumericalError("OVER_COLLECTION", "receipt")
            record["collected"] += value
            received = checked(received + value)
        cost = checked(land + other + build)
        period["operatingCashFlowMinor"] = str(checked(received - cost + equity))
        totalcost = checked(totalcost + cost)
        totalreceipts = checked(totalreceipts + received)
        totalequity = checked(totalequity + equity)
        cashflows[a] = checked(cashflows.get(a, 0) - equity)
        rows.append(
            {
                "endExclusive": b.isoformat(),
                "collectedCashMinor": str(received),
                "cashCostMinor": str(cost),
                "contractedValueToDateMinor": str(
                    checked(sum(z["value"] for z in contracts.values()))
                ),
                "receivableMinor": str(
                    checked(
                        sum(z["value"] - z["collected"] for z in contracts.values())
                    )
                ),
                "equityContributedToDateMinor": str(totalequity),
                "units": [
                    {
                        "phaseId": k,
                        "completedUnits": str(
                            s["units"] if s["completion"] <= b else 0
                        ),
                        "contractedUnits": str(s["sold"]),
                        "unsoldUnits": str(s["units"] - s["sold"]),
                        "unitResidual": "0",
                    }
                    for k, s in sorted(state.items())
                ],
            }
        )
    result = debt_schedule(debt)
    last = result["periods"][-1]
    tail = sum(
        int(z["closingPrincipalMinor"])
        + int(z["unpaidInterestMinor"])
        + int(z["unpaidFeesMinor"])
        for z in last["facilities"]
    )
    unsold = sum(s["units"] - s["sold"] for s in state.values())
    uncollected = sum(z["value"] - z["collected"] for z in contracts.values())
    complete = (
        result["fundingStatus"] == "covered"
        and len(result["periods"]) == len(rows)
        and tail == 0
        and not unsold
        and not uncollected
    )
    proceeds = (
        max(0, int(last["closingCashMinor"]) - int(debt["reserveCashMinor"]))
        if complete
        else None
    )
    end = day(last["endExclusive"], "exitDate")
    financing = sum(
        int(z["interestPaidMinor"]) + int(z["feesPaidMinor"])
        for period in result["periods"]
        for z in period["facilities"]
    )
    peak = max(
        0,
        max(
            int(row["equityContributedToDateMinor"])
            - int(actual["closingCashMinor"])
            + int(actual["unpaidMandatoryMinor"])
            + int(debt["reserveCashMinor"])
            for row, actual in zip(rows, result["periods"])
        ),
    )
    if proceeds is not None:
        cashflows[end] = checked(cashflows.get(end, 0) + proceeds)
    return {
        "model": "GF-M45",
        "modelVersion": "re-development-1.0.0",
        "experimentStatus": "not_run",
        "assurance": "unsupported_complete_workload",
        "currency": debt["currency"],
        "minorDigits": debt["minorDigits"],
        "computationStatus": (
            "computed" if result["fundingStatus"] == "covered" else "blocked_funding"
        ),
        "months": rows,
        "phaseBudgets": [
            {
                "phaseId": k,
                "spentMinor": str(s["spent"]),
                "budgetMinor": str(s["budget"]),
                "varianceMinor": str(s["spent"] - s["budget"]),
            }
            for k, s in sorted(state.items())
        ],
        "debtSchedule": result,
        "unsoldUnits": str(unsold),
        "uncollectedContractMinor": str(uncollected),
        "debtTailMinor": str(checked(tail)),
        "collectionResidualMinor": str(
            sum(z["value"] for z in contracts.values()) - totalreceipts - uncollected
        ),
        "peakEquityNeedAtScheduledServiceMinor": str(checked(peak)),
        "equityNeedCoverage": (
            "complete_path"
            if len(result["periods"]) == len(rows)
            else "partial_path_before_default"
        ),
        "realizationStatus": (
            "complete"
            if complete
            else "incomplete_no_inventory_or_receivable_mark_assumed"
        ),
        "developerProfitMinor": (
            str(checked(totalreceipts - totalcost - financing)) if complete else None
        ),
        "finalDistributionMinor": str(proceeds) if proceeds is not None else None,
        "developerMoic": (
            ratio(Fraction(proceeds, totalequity)) if complete and totalequity else None
        ),
        "developerIrr": sparse_dated_irrs(cashflows) if complete else None,
    }
