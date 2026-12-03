"""Explicit synthetic ledger and accrual inputs, not model-derived plugs."""

from copy import deepcopy
import json
from pathlib import Path


def reference_accrual():
    forecast = json.loads(Path(__file__).with_name("merger-forecast-fixtures.json").read_text())["cases"][0]["input"]
    source = "synthetic-accounting-reference-1"

    def account(identity, role, value, allocation=None):
        return {"id":identity,"role":role,"allocationItemId":allocation,"amountMinor":str(value),"sourceId":source}

    assets = [account("receivables","working_capital_asset",100),account("buyer_fixed_assets","other_buyer_asset",400),account("technology","acquired_amortizing_asset",100,"technology"),account("goodwill","goodwill",100)]
    liabilities = [account("payables","working_capital_liability",100),account("deferred_tax","acquired_deferred_tax",10),account("contingent","contingent_consideration",20)]
    debts = [{"id":"buyer_debt","role":"buyer_debt","facilityId":None,"amountMinor":"200","sourceId":source},{"id":"assumed_debt","role":"assumed_debt","facilityId":None,"amountMinor":"20","sourceId":source},{"id":"acquisition_loan","role":"acquisition_facility","facilityId":"loan","amountMinor":"100","sourceId":source}]
    # NI already contains standalone book amortization20. Each report has
    # revenue34 less full fair amortization33/34/33, plus cash synergy2 less
    # acquisition interest1/1/0. AR rises14: cash collections20 = revenue34-14.
    # These raw ledger changes are independently specified, not solved for from
    # the model's ending cash or a balance-sheet residual.
    bridges = []
    for period,charge in zip(forecast["periods"],(33,34,33)):
        def changes(accounts,values):
            return [{"id":a["id"],"changeMinor":str(values.get(a["id"],0)),"sourceId":source} for a in accounts]
        bridges.append({"startDate":period["startDate"],"endExclusive":period["endExclusive"],"assetChanges":changes(assets,{"receivables":14,"technology":-charge}),"liabilityChanges":changes(liabilities,{}),"existingDebtChanges":changes(debts[:2],{})})
    return {"forecast":deepcopy(forecast),"openingLedger":{"assets":assets,"liabilities":liabilities,"debts":debts,"shareCapitalMinor":"540","retainedEarningsMinor":"200","equitySourceId":source},"periodBridges":bridges,"accrualPolicy":"explicit_account_bridges_half_even_postclose_retained_earnings_no_equity_flows"}


def reference_accrual_cases():
    cases=[]
    def add(identity,c,expected): cases.append({"id":identity,"input":c,"expected":expected})
    add("three-statement-explicit-receivables-and-fair-charges",reference_accrual(),{"computationStatus":"computed_provisional","periods":[{"closingBalanceSheet":{"cashMinor":"481","otherAssetsMinor":"681","debtMinor":"290","equityMinor":"742","retainedEarningsMinor":"202","residualMinor":"0"}},{"closingBalanceSheet":{"cashMinor":"472","otherAssetsMinor":"661","debtMinor":"260","equityMinor":"743","retainedEarningsMinor":"203","residualMinor":"0"}},{"closingBalanceSheet":{"cashMinor":"454","otherAssetsMinor":"642","debtMinor":"220","equityMinor":"746","retainedEarningsMinor":"206","residualMinor":"0"}}]})
    c=reference_accrual();c["openingLedger"]=None
    add("missing-opening-ledger",c,{"computationStatus":"unavailable_accrual_balance_sheets","forecastBalanceSheetStatus":"unavailable_opening_and_accrual_bridges_required","periods":[]})
    c=reference_accrual();c["periodBridges"][1]["assetChanges"][0]["changeMinor"]="15"
    add("wrong-accrual-cannot-be-a-plug",c,{"computationStatus":"unavailable_accrual_balance_sheets","forecastBalanceSheetStatus":"unavailable_unreconciled_accrual_bridge","detail":{"periodIndex":1,"balanceSheetResidualMinor":"1","cashBridgeResidualMinor":"-1"},"uncomputedPeriodCount":2})
    c=reference_accrual();c["forecast"]["acquisitionDebt"]["periods"][0]["actions"][0]["drawMinor"]="1"
    add("new-borrowing-contract-required",c,{"forecastBalanceSheetStatus":"unavailable_new_borrowing_contract_required","periods":[]})
    c=reference_accrual();c["forecast"]["periods"][0]["incomeInterestTaxShieldPpm"]=500000
    add("half-even-postclose-income",c,{"computationStatus":"computed_provisional","periods":[{"postCloseRetainedEarningsAdditionMinor":"2","retainedEarningsPostingDifferenceExactMinor":{"numerator":"-1","denominator":"2"}},{"postCloseRetainedEarningsAdditionMinor":"1"},{"postCloseRetainedEarningsAdditionMinor":"3"}]})
    c=reference_accrual();c["forecast"]["periods"][0].update(incomeInterestTaxShieldPpm=500000,incomeAmortizationTaxShieldPpm=500000);c["periodBridges"][0]["liabilityChanges"][1]["changeMinor"]="-7"
    add("explicit-deferred-tax-benefit-not-cash",c,{"computationStatus":"computed_provisional","periods":[{"postCloseRetainedEarningsAdditionMinor":"9","closingBalanceSheet":{"cashMinor":"481","otherLiabilitiesMinor":"123","equityMinor":"749"}},{"postCloseRetainedEarningsAdditionMinor":"1"},{"postCloseRetainedEarningsAdditionMinor":"3"}]})
    c=reference_accrual()
    t=c["forecast"]["transaction"];t["closingDate"]="2026-01-16";t["allocation"].update(valuationDate="2026-01-16",amortizationStartDate="2026-02-01");c["forecast"]["stepup"]["allocation"]=deepcopy(t["allocation"])
    c["forecast"]["acquisitionDebt"]["periods"][0]["startDate"]="2026-01-16"
    c["forecast"]["periods"][0]["buyerPostCloseNetIncomeMinor"]="3"
    for p,b,book,fair,ar in zip(c["forecast"]["periods"],c["periodBridges"],(0,20,20),(0,33,34),(-13,14,14)):
        p["targetBookAmortizationIncludedMinor"]=str(book)
        b["assetChanges"][0]["changeMinor"]=str(ar)
        b["assetChanges"][2]["changeMinor"]=str(-fair)
    add("midperiod-postclose-retained-earnings-and-receivable-release",c,{"computationStatus":"computed_provisional","periods":[{"postCloseRetainedEarningsAdditionMinor":"7","retainedEarningsPostingDifferenceExactMinor":{"numerator":"-1","denominator":"31"},"closingBalanceSheet":{"cashMinor":"480","otherAssetsMinor":"687","equityMinor":"747"}},{"postCloseRetainedEarningsAdditionMinor":"2"},{"postCloseRetainedEarningsAdditionMinor":"2"}]})
    return {"cases":cases}
