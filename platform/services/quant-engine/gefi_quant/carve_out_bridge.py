"""GF-M26 carve-out-1.1.0: monthly standalone P&L, working-capital and accrual-to-cash bridge.

The carve-out-1.0.0 output is returned unchanged under ``carveOut``; this module only adds a monthly
bridge from supplied month-end balances. No balance, collection pattern or payment term is inferred.
"""

from .cash import NumericalError, amount, checked, day
from .carve_out import carve_out
from .debt import _fields, _nonnegative

VERSION = "carve-out-1.1.0"
BALANCES = ("receivablesMinor", "inventoryMinor", "payablesMinor", "accruedExpensesMinor")


def _balances(value, field):
    """Supplied month-end balances; a null is an explicit missing value, never a zero."""
    _fields(value, set(BALANCES), field)
    return {k: None if value[k] is None else _nonnegative(value[k], k) for k in BALANCES}


def _net(b):
    return checked(
        b["receivablesMinor"] + b["inventoryMinor"] - b["payablesMinor"] - b["accruedExpensesMinor"],
        "netWorkingCapitalMinor",
    )


def _next_month(d):
    return d.replace(year=d.year + d.month // 12, month=d.month % 12 + 1, day=1)


def carve_out_monthly_bridge(c):
    _fields(
        c,
        {"separation", "ledgerLines", "dependencies", "unmappedPolicy", "monthlyBridge"},
        "carveOut",
    )
    # The 1.0.0 producer sees exactly its own input and its output is carried through verbatim.
    base = carve_out({k: c[k] for k in ("separation", "ledgerLines", "dependencies", "unmappedPolicy")})
    meta = {
        "model": "GF-M26",
        "modelVersion": VERSION,
        "experimentStatus": "not_run",
        "assurance": "unsupported_complete_workload",
        "currency": base["currency"],
        "minorDigits": base["minorDigits"],
        "carveOut": base,
    }
    bridge = c["monthlyBridge"]
    if bridge is None:
        return {**meta, "bridgeStatus": "not_supplied", "missingBalances": [],
                "firstMissingPeriodIndex": None, "openingNetWorkingCapitalMinor": None, "months": None}

    # Structural checks run whatever the ledger outcome, so a refusal depends on the input alone.
    _fields(bridge, {"openingBalances", "periods"}, "monthlyBridge")
    periods = c["separation"]["periods"]
    supplied = bridge["periods"]
    if not isinstance(supplied, list) or len(supplied) != len(periods):
        raise NumericalError("BRIDGE_PERIOD_COUNT", "monthlyBridge.periods")
    for p in periods:
        start = day(p["startDate"], "startDate")
        if start.day != 1 or day(p["endExclusive"], "endExclusive") != _next_month(start):
            raise NumericalError("BRIDGE_PERIOD_NOT_MONTH", "periods")
    missing = []
    opening = _balances(bridge["openingBalances"], "monthlyBridge.openingBalances")
    missing += [{"periodIndex": None, "field": k} for k in BALANCES if opening[k] is None]
    closing = []
    for i, (p, s) in enumerate(zip(periods, supplied)):
        _fields(s, {"endExclusive", "closingBalances"}, "monthlyBridge.period")
        if s["endExclusive"] != p["endExclusive"]:
            raise NumericalError("BRIDGE_PERIOD_ALIGNMENT", "monthlyBridge.periods")
        b = _balances(s["closingBalances"], "monthlyBridge.closingBalances")
        missing += [{"periodIndex": i, "field": k} for k in BALANCES if b[k] is None]
        closing.append(b)

    first = None
    if missing:
        first = 0 if missing[0]["periodIndex"] is None else missing[0]["periodIndex"]
    common = {"missingBalances": missing, "firstMissingPeriodIndex": first}
    if base["columns"] is None:
        return {**meta, **common, "bridgeStatus": "blocked_carve_out",
                "openingNetWorkingCapitalMinor": None, "months": None}
    if first is not None and missing[0]["periodIndex"] is None:
        return {**meta, **common, "bridgeStatus": "blocked_missing_balance",
                "openingNetWorkingCapitalMinor": None, "months": []}

    forecast = base["separation"]["periods"]
    prior = _net(opening)
    cash = amount(c["separation"]["spinOpeningCashMinor"], "spinOpeningCashMinor")
    cumulative = 0
    months = []
    for i, (p, out) in enumerate(zip(periods, forecast)):
        if first is not None and i >= first:
            break
        shared = sum(int(x["spinCostMinor"]) for x in p["poolOutcomes"])
        fee = int(out["transitionFeeMinor"])
        contribution = checked(
            int(p["spinRevenueMinor"]) - int(p["spinDirectCostMinor"]) - shared
            - int(p["spinNewCostMinor"]) - int(p["spinOneTimeCostMinor"]) - fee,
            "contributionMinor",
        )
        pnl_residual = contribution - int(out["spinOperatingCashMinor"])
        net = _net(closing[i])
        change = checked(net - prior, "changeMinor")
        flow = checked(contribution - change, "cashFlowMinor")
        cash = checked(cash + flow, "cashBasisClosingCashMinor")
        cumulative = checked(cumulative + change, "cumulativeWorkingCapitalChangeMinor")
        accrual = int(out["spinClosingCashMinor"])
        accrual_residual = accrual - cash - cumulative
        if pnl_residual or accrual_residual:
            raise NumericalError("BRIDGE_RECONCILIATION", "months")
        prior = net
        months.append({
            "startDate": p["startDate"],
            "endExclusive": p["endExclusive"],
            "pnl": {
                "revenueMinor": str(int(p["spinRevenueMinor"])),
                "directCostMinor": str(int(p["spinDirectCostMinor"])),
                "standaloneSharedCostMinor": str(shared),
                "newStandaloneCostMinor": str(int(p["spinNewCostMinor"])),
                "oneTimeCostMinor": str(int(p["spinOneTimeCostMinor"])),
                "transitionFeeMinor": str(fee),
                "contributionMinor": str(contribution),
            },
            "pnlResidualMinor": str(pnl_residual),
            "workingCapital": {
                **{k: str(closing[i][k]) for k in BALANCES},
                "netWorkingCapitalMinor": str(net),
                "changeMinor": str(change),
            },
            "cashFlowMinor": str(flow),
            "cashBasisClosingCashMinor": str(cash),
            "accrualBasisClosingCashMinor": str(accrual),
            "cumulativeWorkingCapitalChangeMinor": str(cumulative),
            "accrualToCashResidualMinor": str(accrual_residual),
            "cashFundingGapMinor": str(max(0, -cash)),
        })
    if first is not None:
        status = "blocked_missing_balance"
    elif any(int(m["cashFundingGapMinor"]) for m in months):
        status = "computed_with_cash_funding_gap"
    else:
        status = "computed"
    return {**meta, **common, "bridgeStatus": status,
            "openingNetWorkingCapitalMinor": str(_net(opening)), "months": months}
