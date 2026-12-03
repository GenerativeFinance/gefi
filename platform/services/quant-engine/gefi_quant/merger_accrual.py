"""Reconciled future balance sheets from explicit supplied accrual bridges.

This is a model-local numerical adapter, not a shared production schema. It
never derives an account change from the amount needed to balance the books.
New borrowing, refinancing and equity flows need separately specified terms.
"""

from copy import deepcopy
from .cap_table import _id
from .cash import NumericalError, amount, checked, day
from .debt import _fields, _nonnegative
from .merger_forecast import merger_forecast, _fraction, _post

POLICY = "explicit_account_bridges_half_even_postclose_retained_earnings_no_equity_flows"
ASSET_ROLES = {
    "working_capital_asset", "other_accrual_asset", "other_buyer_asset",
    "acquired_amortizing_asset", "acquired_nonamortizing_asset", "goodwill",
}
LIABILITY_ROLES = {
    "working_capital_liability", "other_accrual_liability", "assumed_liability",
    "acquired_deferred_tax", "contingent_consideration",
}


class _Unavailable(Exception):
    def __init__(self, reason, detail):
        self.reason, self.detail = reason, detail


def _require(condition, reason, detail):
    if not condition:
        raise _Unavailable(reason, detail)


def _money(value, field, nonnegative=False):
    if value is None:
        raise _Unavailable("unavailable_missing_accrual_input", field)
    return _nonnegative(value, field) if nonnegative else amount(value, field)


def _ledger(entries, roles, group):
    if not isinstance(entries, list) or len(entries) > 100:
        raise NumericalError("ACCRUAL_ACCOUNT_LIMIT", group)
    result = {}
    for entry in entries:
        _fields(entry, {"id", "role", "allocationItemId", "amountMinor", "sourceId"}, group)
        identity = _id(entry["id"])
        if identity in result or not isinstance(entry["role"], str) or entry["role"] not in roles:
            raise NumericalError("ACCRUAL_ACCOUNT_ID_OR_ROLE", group)
        allocation = entry["allocationItemId"]
        if allocation is not None:
            _id(allocation)
        result[identity] = {
            **entry, "amount": _money(entry["amountMinor"], group, True),
            "sourceId": _id(entry["sourceId"]),
        }
    return result


def _changes(entries, accounts, group):
    if not isinstance(entries, list) or len(entries) != len(accounts):
        raise _Unavailable("unavailable_complete_account_bridge_required", group)
    result = {}
    for entry in entries:
        _fields(entry, {"id", "changeMinor", "sourceId"}, group)
        identity = _id(entry["id"])
        if identity in result or identity not in accounts:
            raise NumericalError("ACCRUAL_BRIDGE_ACCOUNT_ID", group)
        result[identity] = {
            "change": _money(entry["changeMinor"], group),
            "sourceId": _id(entry["sourceId"]),
        }
    return result


def merger_accrual_forecast(c):
    _fields(c, {"forecast", "openingLedger", "periodBridges", "accrualPolicy"}, "mergerAccrual")
    meta = {
        "model": "GF-M21", "modelVersion": "merger-accrual-1.0.0",
        "experimentStatus": "not_run", "assurance": "unsupported_complete_workload",
        "accountingPolicyStatus": "supplied_numerical_policy_not_professional_approval",
        "sourceIdentityStatus": "caller_declared_not_registry_verified",
    }
    rows = []
    forecast = None
    try:
        if c["accrualPolicy"] is None:
            raise _Unavailable("unavailable_accrual_policy_required", "accrualPolicy")
        if c["accrualPolicy"] != POLICY:
            raise NumericalError("ACCRUAL_POLICY", "accrualPolicy")
        f = c["forecast"]
        if isinstance(f, dict) and isinstance(f.get("acquisitionDebt"), dict):
            raw_periods = f["acquisitionDebt"].get("periods")
            for p in raw_periods if isinstance(raw_periods, list) else []:
                if isinstance(p, dict) and isinstance(p.get("actions"), list):
                    _require(not any(isinstance(a, dict) and a.get("drawMinor") != "0" for a in p["actions"]), "unavailable_new_borrowing_contract_required", "acquisitionDebt.actions")
        forecast = merger_forecast(f)
        meta.update(currency=forecast["currency"], minorDigits=forecast["minorDigits"], forecast=forecast)
        _require(forecast["computationStatus"] == "computed_provisional", "unavailable_forecast_or_funding", forecast["computationStatus"])
        _require(c["openingLedger"] is not None and c["periodBridges"] is not None, "unavailable_opening_and_accrual_bridges_required", "openingLedger/periodBridges")
        opening = c["openingLedger"]
        _fields(opening, {"assets", "liabilities", "debts", "shareCapitalMinor", "retainedEarningsMinor", "equitySourceId"}, "openingLedger")
        assets = _ledger(opening["assets"], ASSET_ROLES, "assets")
        liabilities = _ledger(opening["liabilities"], LIABILITY_ROLES, "liabilities")
        sharecapital = _money(opening["shareCapitalMinor"], "shareCapitalMinor", True)
        retained = _money(opening["retainedEarningsMinor"], "retainedEarningsMinor")
        _id(opening["equitySourceId"])
        tx = f["transaction"]
        closing = forecast["closing"]["closingBalanceSheet"]
        pa = forecast["purchaseAccountingStepup"]["purchaseAllocation"]
        fair_assets = {x["id"]: x for x in pa["assets"] if x["id"] not in tx["cashAssetIds"]}
        fair_terms = {x["id"]: x for x in tx["allocation"]["assets"]}
        allocated = {}
        for identity, account in assets.items():
            role, item = account["role"], account["allocationItemId"]
            if role.startswith("acquired_"):
                _require(item in fair_assets and item not in allocated, "unavailable_acquired_asset_perimeter", identity)
                _require(account["amount"] == int(fair_assets[item]["fairValueMinor"]), "unavailable_acquired_asset_opening", identity)
                expected_role = "acquired_amortizing_asset" if fair_terms[item]["amortizationPolicy"] == "straight_line_month_end" else "acquired_nonamortizing_asset"
                _require(role == expected_role, "unavailable_acquired_asset_classification", identity)
                allocated[item] = identity
            elif item is not None:
                raise NumericalError("ACCRUAL_UNEXPECTED_ALLOCATION_ID", identity)
        _require(set(allocated) == set(fair_assets), "unavailable_acquired_asset_perimeter", "assets")
        goodwill = [x for x in assets.values() if x["role"] == "goodwill"]
        _require(len(goodwill) <= 1 and sum(x["amount"] for x in goodwill) == int(pa["goodwillMinor"]), "unavailable_goodwill_opening", "assets")
        _require(sum(x["amount"] for x in assets.values()) == int(closing["otherAssetsMinor"]), "unavailable_opening_asset_reconciliation", "assets")
        _require(sum(x["amount"] for x in liabilities.values()) == int(closing["otherLiabilitiesMinor"]), "unavailable_opening_liability_reconciliation", "liabilities")
        _require(checked(sharecapital + retained) == int(closing["equityMinor"]), "unavailable_opening_equity_reconciliation", "equity")

        # Acquired non-debt liabilities, deferred tax and contingent claims
        # cannot be relabelled as working capital to hide their terms.
        expected_liabilities = {x["id"]: int(x["fairValueMinor"]) for x in tx["allocation"]["liabilities"] if x["id"] not in tx["debtLiabilityIds"]}
        matched = {}
        for identity, account in liabilities.items():
            role, item = account["role"], account["allocationItemId"]
            if role == "assumed_liability":
                _require(item in expected_liabilities and item not in matched and account["amount"] == expected_liabilities[item], "unavailable_assumed_liability_perimeter", identity)
                matched[item] = identity
            elif item is not None:
                raise NumericalError("ACCRUAL_UNEXPECTED_ALLOCATION_ID", identity)
        _require(set(matched) == set(expected_liabilities), "unavailable_assumed_liability_perimeter", "liabilities")
        for role, key in [("acquired_deferred_tax", "deferredTaxLiabilityMinor"), ("contingent_consideration", "contingentFairValueMinor")]:
            accounts = [x for x in liabilities.values() if x["role"] == role]
            _require(len(accounts) <= 1 and sum(x["amount"] for x in accounts) == int(tx["allocation"][key]), "unavailable_acquired_liability_opening", role)

        debts = opening["debts"]
        if not isinstance(debts, list) or not 1 <= len(debts) <= 22:
            raise NumericalError("ACCRUAL_DEBT_LIMIT", "debts")
        static_debts, facility_accounts, all_ids = {}, {}, set(assets) | set(liabilities)
        if len(all_ids) != len(assets) + len(liabilities):
            raise NumericalError("ACCRUAL_DUPLICATE_ACCOUNT", "openingLedger")
        facilities = {x["id"]: x for x in f["acquisitionDebt"]["facilities"]}
        for entry in debts:
            _fields(entry, {"id", "role", "facilityId", "amountMinor", "sourceId"}, "debtAccount")
            identity = _id(entry["id"])
            if identity in all_ids or entry["role"] not in ("buyer_debt", "assumed_debt", "acquisition_facility"):
                raise NumericalError("ACCRUAL_DEBT_ACCOUNT", identity)
            all_ids.add(identity)
            _id(entry["sourceId"])
            value = _money(entry["amountMinor"], identity, True)
            if entry["role"] == "acquisition_facility":
                facility = _id(entry["facilityId"])
                _require(facility in facilities and facility not in facility_accounts and value == int(facilities[facility]["openingPrincipalMinor"]), "unavailable_facility_opening_reconciliation", identity)
                facility_accounts[facility] = identity
            else:
                if entry["facilityId"] is not None:
                    raise NumericalError("ACCRUAL_STATIC_DEBT_FACILITY", identity)
                static_debts[identity] = {**entry, "amount": value}
        _require(set(facility_accounts) == set(facilities), "unavailable_facility_perimeter", "debts")
        for role, expected in [("buyer_debt", int(tx["buyer"]["debtMinor"])), ("assumed_debt", sum(int(x["fairValueMinor"]) for x in tx["allocation"]["liabilities"] if x["id"] in tx["debtLiabilityIds"]))]:
            _require(sum(x["amount"] for x in static_debts.values() if x["role"] == role) == expected, "unavailable_static_debt_opening", role)
        bridges = c["periodBridges"]
        _require(isinstance(bridges, list) and len(bridges) == len(forecast["periods"]), "unavailable_complete_period_bridges_required", "periodBridges")
        previous = deepcopy(closing)
        for index, (period, bridge) in enumerate(zip(forecast["periods"], bridges)):
            _fields(bridge, {"startDate", "endExclusive", "assetChanges", "liabilityChanges", "existingDebtChanges"}, "periodBridge")
            if any(bridge[k] != period[k] for k in ("startDate", "endExclusive")):
                raise NumericalError("ACCRUAL_PERIOD_CONTEXT", "periodBridge")
            ac = _changes(bridge["assetChanges"], assets, "assetChanges")
            lc = _changes(bridge["liabilityChanges"], liabilities, "liabilityChanges")
            dc = _changes(bridge["existingDebtChanges"], static_debts, "existingDebtChanges")
            _require(not any(x["change"] for x in dc.values()), "unavailable_existing_debt_contract_required", "existingDebtChanges")
            start = max(day(period["startDate"], "startDate"), day(tx["closingDate"], "closingDate"))
            end = day(period["endExclusive"], "endExclusive")
            for item, identity in allocated.items():
                charge = sum(int(x["chargeMinor"]) for x in fair_assets[item]["schedule"] if start <= day(x["date"], "date") < end)
                _require(ac[identity]["change"] == -charge, "unavailable_acquired_asset_change_contract_required", identity)
            for identity, account in assets.items():
                if account["role"] == "goodwill":
                    _require(ac[identity]["change"] == 0, "unavailable_goodwill_impairment_policy_required", identity)
            for identity, account in liabilities.items():
                if account["role"] in ("contingent_consideration", "assumed_liability"):
                    _require(lc[identity]["change"] == 0, "unavailable_acquired_claim_settlement_contract_required", identity)
            next_assets = {k: checked(v["amount"] + ac[k]["change"]) for k, v in assets.items()}
            next_liabilities = {k: checked(v["amount"] + lc[k]["change"]) for k, v in liabilities.items()}
            _require(all(v >= 0 for v in [*next_assets.values(), *next_liabilities.values()]), "unavailable_negative_account_balance_policy", "closingLedger")
            post_income = _fraction(period["postCloseNetIncomeExcludingAlreadyBookedClosingFeesExactMinor"])
            posted_income = _post(post_income)
            next_retained = checked(retained + posted_income)
            debt_period = forecast["acquisitionDebtSchedule"]["periods"][index]
            acquisition = {facility_accounts[x["facilityId"]]: x["closingPrincipalMinor"] for x in debt_period["facilities"]}
            total_debt = checked(sum(x["amount"] for x in static_debts.values()) + sum(map(int, acquisition.values())))
            cash = int(period["closingCashMinor"])
            other_assets = checked(sum(next_assets.values()))
            other_liabilities = checked(sum(next_liabilities.values()))
            equity = checked(sharecapital + next_retained)
            residual = checked(cash + other_assets - total_debt - other_liabilities - equity)
            asset_change = checked(sum(x["change"] for x in ac.values()))
            liability_change = checked(sum(x["change"] for x in lc.values()))
            debt_change = checked(total_debt - int(previous["debtMinor"]))
            cash_change = checked(cash - int(previous["cashMinor"]))
            cash_bridge = checked(posted_income - asset_change + liability_change + debt_change - cash_change)
            _require(residual == 0 and cash_bridge == 0, "unavailable_unreconciled_accrual_bridge", {"periodIndex": index, "balanceSheetResidualMinor": str(residual), "cashBridgeResidualMinor": str(cash_bridge)})
            statement = {"cashMinor": str(cash), "otherAssetsMinor": str(other_assets), "debtMinor": str(total_debt), "otherLiabilitiesMinor": str(other_liabilities), "shareCapitalMinor": str(sharecapital), "retainedEarningsMinor": str(next_retained), "equityMinor": str(equity), "residualMinor": "0"}
            rows.append({"startDate": period["startDate"], "endExclusive": period["endExclusive"], "openingBalanceSheet": previous, "assetChanges": bridge["assetChanges"], "liabilityChanges": bridge["liabilityChanges"], "workingCapitalAssetChangeMinor":str(checked(sum(ac[k]["change"] for k,v in assets.items() if v["role"]=="working_capital_asset"))),"workingCapitalLiabilityChangeMinor":str(checked(sum(lc[k]["change"] for k,v in liabilities.items() if v["role"]=="working_capital_liability"))),"otherAccrualAssetChangeMinor":str(checked(sum(ac[k]["change"] for k,v in assets.items() if v["role"]=="other_accrual_asset"))),"otherAccrualLiabilityChangeMinor":str(checked(sum(lc[k]["change"] for k,v in liabilities.items() if v["role"]!="working_capital_liability"))), "closingAssetsMinor": {k: str(v) for k, v in next_assets.items()}, "closingLiabilitiesMinor": {k: str(v) for k, v in next_liabilities.items()}, "acquisitionDebtAccountsMinor": acquisition, "postCloseRetainedEarningsAdditionMinor": str(posted_income), "retainedEarningsPostingDifferenceExactMinor": {"numerator": str((posted_income-post_income).numerator), "denominator": str((posted_income-post_income).denominator)}, "cashChangeMinor": str(cash_change), "noncashAssetChangeMinor": str(asset_change), "nondebtLiabilityChangeMinor": str(liability_change), "debtChangeMinor": str(debt_change), "cashBridgeResidualMinor": "0", "closingBalanceSheet": statement})
            for k, value in next_assets.items(): assets[k]["amount"] = value
            for k, value in next_liabilities.items(): liabilities[k]["amount"] = value
            retained, previous = next_retained, statement
        return {**meta, "computationStatus": "computed_provisional", "forecastBalanceSheetStatus": "reconciled_supplied_accrual_bridges", "openingLedger": opening, "periods": rows, "uncomputedPeriodCount": 0, "newBorrowingAndRefinancingStatus": "not_supported_requires_explicit_contract", "equityFlowPolicy": "no_postclose_contributions_distributions_or_oci"}
    except _Unavailable as unavailable:
        return {**meta, "computationStatus": "unavailable_accrual_balance_sheets", "forecastBalanceSheetStatus": unavailable.reason, "detail": unavailable.detail, "periods": rows, "uncomputedPeriodCount": len(forecast["periods"])-len(rows) if forecast and forecast["periods"] is not None else None}
