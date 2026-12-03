"""Synthetic policy documents and independent journal reference expectations."""

from copy import deepcopy
import hashlib
import json
from pathlib import Path


def bind_documents(c):
    s,p=c["stepup"],c["policy"];a=s["allocation"]
    # Contract contexts are raw input records, never calculated journal values.
    contexts={
        "carrying_values:transaction":{k:s[k] for k in ("bookAssets","bookLiabilities","bookDeferredTaxLiabilityMinor","bookEquityMinor")},
        "accounting_policy:transaction":p,
        "consideration:transaction":{k:a[k] for k in ("cashConsiderationMinor","stockFairValueMinor","contingentFairValueMinor","transactionExpenseMinor")},
        "tax_policy:transaction":{"fairDeferredTaxLiabilityMinor":a["deferredTaxLiabilityMinor"],"bookDeferredTaxLiabilityMinor":s["bookDeferredTaxLiabilityMinor"],"taxBases":[{"id":x["id"],"taxBaseMinor":x["taxBaseMinor"]} for x in a["assets"]]},
    }
    for x in a["assets"]:
        contexts["fair_value:"+x["id"]]=x
        if x["amortizationPolicy"]=="straight_line_month_end": contexts["useful_life:"+x["id"]]={"amortizationPolicy":x["amortizationPolicy"],"usefulLifeMonths":x["usefulLifeMonths"]}
    for x in a["liabilities"]:contexts["liability_value:"+x["id"]]=x
    docs=[]
    for i,(key,value) in enumerate(contexts.items()):
        body="Synthetic reference: "+key+"\n"+json.dumps(value,sort_keys=True)+"\nNot a professional valuation, tax opinion or approval."
        kind,subject=key.split(":")
        docs.append({"id":"synthetic-document-"+str(i+1),"kind":kind,"subjectId":subject,"asOfDate":a["valuationDate"],"contextSha256":hashlib.sha256(json.dumps(value,sort_keys=True,separators=(",",":"),ensure_ascii=True).encode()).hexdigest(),"contentSha256":hashlib.sha256(body.encode()).hexdigest(),"content":body})
    c["evidence"]=docs
    return c


def reference_journal():
    f=json.loads(Path(__file__).with_name("merger-forecast-fixtures.json").read_text())["cases"][0]["input"]
    c={"stepup":deepcopy(f["stepup"]),"policy":{"id":"synthetic-consolidation-policy-1","basis":"100pct_book_equity_elimination_all_fees_expensed_supplied_deferred_tax","effectiveDate":"2026-01-01","financingFeesMinor":"5"},"evidence":[]}
    return bind_documents(c)


def reference_journal_cases():
    cases=[]
    def add(identity,c,expected):cases.append({"id":identity,"input":c,"expected":expected})
    def months(charges):return [{"incrementalChargeMinor":str(x),"residualMinor":"0"} for x in charges]
    add("balanced-purchase-fees-and-incremental-amortization",reference_journal(),{"computationStatus":"computed_provisional","openingAdjustmentJournal":{"debitTotalMinor":"180","creditTotalMinor":"180","residualMinor":"0"},"closingExpenseJournals":[{"debitTotalMinor":"5"},{"debitTotalMinor":"5"}],"incrementalAmortizationJournals":months((13,14,13))})
    c=reference_journal();c["stepup"]["bookAssets"][0]["bookValueMinor"]="120";c["stepup"]["bookEquityMinor"]="100";bind_documents(c)
    add("negative-fair-versus-book-adjustment",c,{"computationStatus":"computed_provisional","openingAdjustmentJournal":{"debitTotalMinor":"200","creditTotalMinor":"200"},"incrementalAmortizationJournals":months((-7,-6,-7))})
    c=reference_journal();c["stepup"]["allocation"]["transactionExpenseMinor"]="0";c["policy"]["financingFeesMinor"]="0";bind_documents(c)
    add("zero-expenses-stay-zero",c,{"computationStatus":"computed_provisional","closingExpenseJournals":[{"debitTotalMinor":"0","lines":[],"journalStatus":"no_adjustment_zero"},{"debitTotalMinor":"0","lines":[],"journalStatus":"no_adjustment_zero"}]})
    c=reference_journal();c["evidence"]=[x for x in c["evidence"] if x["kind"]!="useful_life"]
    add("missing-life-support",c,{"computationStatus":"blocked_missing_accounting_evidence","detail":["useful_life:technology"],"openingAdjustmentJournal":None})
    c=reference_journal();c["stepup"]["allocation"]["assets"][0]["fairValueMinor"]="101"
    add("stale-fair-value-context",c,{"computationStatus":"blocked_stale_evidence_context","detail":["fair_value:technology"],"openingAdjustmentJournal":None})
    c=reference_journal();c["policy"]=None
    add("missing-policy",c,{"computationStatus":"blocked_accounting_policy_required","openingAdjustmentJournal":None})
    c=reference_journal();c["stepup"]["allocation"]["assets"][0]["fairValueMinor"]="500"
    add("bargain-allocation-requires-review",c,{"computationStatus":"blocked_purchase_or_book_review","openingAdjustmentJournal":None,"incrementalAmortizationJournals":None})
    c=reference_journal();c["stepup"]["bookLiabilities"][0]["bookValueMinor"]="100";c["stepup"]["bookEquityMinor"]="-45";bind_documents(c)
    add("negative-target-book-equity",c,{"computationStatus":"computed_provisional","openingAdjustmentJournal":{"debitTotalMinor":"220","creditTotalMinor":"220","residualMinor":"0"}})
    return {"cases":cases}
