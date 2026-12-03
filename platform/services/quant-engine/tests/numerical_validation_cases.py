"""Explicit malformed-input expectations for newly added numerical adapters."""

from copy import deepcopy
from merger_accrual_cases import reference_accrual
from dated_share_cases import reference_dated_cases


def validation_cases():
    cases=[]
    def add(identity,model,supplied,code):cases.append({"id":identity,"model":model,"input":supplied,"expectedErrorCode":code})
    for group in ("assets","liabilities","debts"):
        for label,value in (("array",[]),("object",{})):
            c=reference_accrual();c["openingLedger"][group][0]["role"]=value
            add(group+"-role-"+label,"accrual",c,"ACCRUAL_DEBT_ACCOUNT" if group=="debts" else "ACCRUAL_ACCOUNT_ID_OR_ROLE")
    for label,value in (("null",None),("integer",0),("empty",[])):
        c=reference_accrual();c["forecast"]["acquisitionDebt"]["periods"]=value
        add("debt-periods-"+label,"accrual",c,"FORECAST_PERIOD_LIMIT")
    for label,value in (("array",[]),("object",{}),("null",None),("integer",1)):
        c=reference_accrual();c["openingLedger"]["debts"][2]["facilityId"]=value
        add("facility-id-"+label,"accrual",c,"LEDGER_ID")
    for label,value in (("null",None),("array",[]),("object",{}),("string","not-a-period")):
        c=deepcopy(reference_dated_cases()[0]["input"])
        c["forecast"]["transaction"]["allocation"]["cashConsiderationMinor"]="200"
        c["forecast"]["stepup"]["allocation"]=deepcopy(c["forecast"]["transaction"]["allocation"])
        c["forecast"]["periods"][0]=value
        add("blocked-forecast-period-"+label,"dated",c,"FORECAST_PERIOD_CONTEXT")
    for key in ("startDate","endExclusive"):
        c=deepcopy(reference_dated_cases()[0]["input"])
        c["forecast"]["transaction"]["allocation"]["cashConsiderationMinor"]="200"
        c["forecast"]["stepup"]["allocation"]=deepcopy(c["forecast"]["transaction"]["allocation"])
        del c["forecast"]["periods"][0][key]
        add("blocked-forecast-missing-"+key,"dated",c,"FORECAST_PERIOD_CONTEXT")
    return cases


def action_validation_cases():
    cases=[]
    for model in ("merger","dated","accrual"):
        for label,value in (("null",None),("array",[]),("string","invalid-action"),("boolean",True)):
            c=reference_accrual() if model=="accrual" else deepcopy(reference_dated_cases()[0]["input"]) if model=="dated" else reference_accrual()["forecast"]
            f=c if model=="merger" else c["forecast"]
            f["acquisitionDebt"]["periods"][0]["actions"][0]=value
            cases.append({"id":model+"-debt-action-"+label,"model":model,"input":c,"expectedErrorCode":"FORECAST_DEBT_ACTION_REQUIRED"})
    return cases
