"""GF-M23 cash-free/debt-free entry with debt-engine holding periods."""

from copy import deepcopy
from fractions import Fraction
from .cash import NumericalError, checked, day, integer
from .debt import _fields, _nonnegative, debt_schedule
from .discounting import ratio
from .sparse_dated_returns import sparse_dated_irrs


def lbo(c):
    _fields(
        c,
        {
            "debt",
            "entryEnterpriseValueMinor",
            "entryFeesMinor",
            "equityInvestmentMinor",
            "exitPeriodCount",
            "exitEnterpriseValueMinor",
            "exitFeesMinor",
            "exitPrepaymentFeesMinor",
            "transactionPolicy",
        },
        "lbo",
    )
    if c["transactionPolicy"] != "cash_free_debt_free_no_interim_equity_flows":
        raise NumericalError("LBO_POLICY", "transactionPolicy")
    d = deepcopy(c["debt"])
    count = integer(c["exitPeriodCount"], 1, 120, "exitPeriodCount")
    if (
        not isinstance(d, dict)
        or not isinstance(d.get("periods"), list)
        or count > len(d["periods"])
    ):
        raise NumericalError("EXIT_PERIOD", "exitPeriodCount")
    d["periods"] = d["periods"][:count]
    schedule = debt_schedule(d)
    if any(
        f["openingUnpaidInterestMinor"] != "0" or f["openingUnpaidFeesMinor"] != "0"
        for f in d["facilities"]
    ):
        raise NumericalError("ENTRY_DEBT_ARREARS", "debt")
    principal = checked(sum(int(f["openingPrincipalMinor"]) for f in d["facilities"]))
    equity = _nonnegative(c["equityInvestmentMinor"], "equityInvestmentMinor")
    entry = _nonnegative(c["entryEnterpriseValueMinor"], "entryEnterpriseValueMinor")
    fees = _nonnegative(c["entryFeesMinor"], "entryFeesMinor")
    cash = int(d["openingCashMinor"])
    sources = checked(principal + equity)
    uses = checked(entry + fees + cash)
    meta = {
        "model": "GF-M23",
        "modelVersion": "lbo-1.0.0",
        "experimentStatus": "not_run",
        "assurance": "unsupported_complete_workload",
        "currency": d["currency"],
        "minorDigits": d["minorDigits"],
        "sourcesMinor": str(sources),
        "usesMinor": str(uses),
        "entryFundingResidualMinor": str(sources - uses),
        "debtSchedule": schedule,
    }
    ev = _nonnegative(c["exitEnterpriseValueMinor"], "exitEnterpriseValueMinor")
    exitfees = _nonnegative(c["exitFeesMinor"], "exitFeesMinor")
    penalty = _nonnegative(c["exitPrepaymentFeesMinor"], "exitPrepaymentFeesMinor")
    if (
        sources != uses
        or schedule["fundingStatus"] != "covered"
        or len(schedule["periods"]) != count
    ):
        return {
            **meta,
            "computationStatus": (
                "blocked_entry_funding" if sources != uses else "blocked_debt_funding"
            ),
            "equityProceedsMinor": None,
            "irr": None,
        }
    last = schedule["periods"][-1]
    owed = checked(
        sum(
            int(x["closingPrincipalMinor"])
            + int(x["unpaidInterestMinor"])
            + int(x["unpaidFeesMinor"])
            for x in last["facilities"]
        )
    )
    available = checked(ev + int(last["closingCashMinor"]))
    costpaid = min(available, exitfees + penalty)
    creditors = min(owed, available - costpaid)
    proceeds = max(0, available - costpaid - creditors)
    unpaid = owed - creditors
    unpaidcosts = exitfees + penalty - costpaid
    opening = day(d["periods"][0]["startDate"], "entryDate")
    exitday = day(last["endExclusive"], "exitDate")
    dscr = []
    for period, actual in zip(d["periods"], schedule["periods"]):
        service = sum(
            int(f["interestPaidMinor"])
            + int(f["mandatoryPrincipalPaidMinor"])
            + int(f["feesPaidMinor"])
            for f in actual["facilities"]
        )
        dscr.append(
            ratio(Fraction(int(period["operatingCashFlowMinor"]), service))
            if service
            else None
        )
    return {
        **meta,
        "computationStatus": "computed",
        "exitDate": exitday.isoformat(),
        "exitAvailableMinor": str(available),
        "exitCostsPaidMinor": str(costpaid),
        "creditorPayoutMinor": str(creditors),
        "unpaidCreditorMinor": str(unpaid),
        "unpaidExitCostsMinor": str(unpaidcosts),
        "equityProceedsMinor": str(proceeds),
        "exitResidualMinor": str(available - costpaid - creditors - proceeds),
        "solvencyStatus": "insolvent" if unpaid or unpaidcosts else "covered",
        "sponsorCashFlows": [
            {"date": opening.isoformat(), "amountMinor": str(-equity)},
            {"date": exitday.isoformat(), "amountMinor": str(proceeds)},
        ],
        "moic": ratio(Fraction(proceeds, equity)) if equity else None,
        "irr": sparse_dated_irrs({opening: -equity, exitday: proceeds}),
        "debtServiceCoverage": dscr,
        "returnInterpretation": "unobserved_scenario_not_investment_utility",
    }
