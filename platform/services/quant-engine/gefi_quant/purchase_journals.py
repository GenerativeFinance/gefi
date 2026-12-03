"""Proposed purchase-accounting journals with explicit policy/evidence bindings.

Reuses the accepted allocation and incremental amortization kernels. Digest
verification binds supplied documents to inputs; it does not certify a valuation,
tax opinion, accounting standard, reviewer identity or permission to post.
"""

import hashlib
import json
import re

from .cap_table import _id
from .cash import NumericalError, checked, day
from .debt import _fields, _nonnegative
from .purchase_allocation_stepup import purchase_allocation_stepup

BASIS = "100pct_book_equity_elimination_all_fees_expensed_supplied_deferred_tax"


def context_digest(value):
    return hashlib.sha256(json.dumps(value, sort_keys=True, separators=(",", ":"), ensure_ascii=True).encode()).hexdigest()


def evidence_contexts(stepup, policy):
    """Public input-binding helper; contains no calculated journal answers."""
    a = stepup["allocation"]
    contexts = {
        "carrying_values:transaction": {k: stepup[k] for k in ("bookAssets", "bookLiabilities", "bookDeferredTaxLiabilityMinor", "bookEquityMinor")},
        "accounting_policy:transaction": policy,
        "consideration:transaction": {k: a[k] for k in ("cashConsiderationMinor", "stockFairValueMinor", "contingentFairValueMinor", "transactionExpenseMinor")},
        "tax_policy:transaction": {"fairDeferredTaxLiabilityMinor": a["deferredTaxLiabilityMinor"], "bookDeferredTaxLiabilityMinor": stepup["bookDeferredTaxLiabilityMinor"], "taxBases": [{"id": x["id"], "taxBaseMinor": x["taxBaseMinor"]} for x in a["assets"]]},
    }
    for asset in a["assets"]:
        contexts["fair_value:" + asset["id"]] = asset
        if asset["amortizationPolicy"] == "straight_line_month_end":
            contexts["useful_life:" + asset["id"]] = {"amortizationPolicy": asset["amortizationPolicy"], "usefulLifeMonths": asset["usefulLifeMonths"]}
    for liability in a["liabilities"]:
        contexts["liability_value:" + liability["id"]] = liability
    return contexts


def _journal(identity, date, signed_debits):
    lines = []
    debit = credit = 0
    for account, value in signed_debits:
        checked(value)
        if value == 0:
            continue
        debit = checked(debit + max(0, value))
        credit = checked(credit + max(0, -value))
        lines.append({"account": account, "debitMinor": str(max(0, value)), "creditMinor": str(max(0, -value))})
    if debit != credit:
        raise NumericalError("PURCHASE_JOURNAL_RECONCILIATION", identity)
    return {"id": identity, "date": date, "lines": lines, "debitTotalMinor": str(debit), "creditTotalMinor": str(credit), "residualMinor": "0", "journalStatus": "proposed_requires_authorized_review" if lines else "no_adjustment_zero"}


def purchase_accounting_journals(c):
    _fields(c, {"stepup", "policy", "evidence"}, "purchaseJournals")
    stepup = purchase_allocation_stepup(c["stepup"])
    a = c["stepup"]["allocation"]
    meta = {
        "model": "GF-M28", "modelVersion": "purchase-policy-journals-1.0.0",
        "experimentStatus": "not_run", "assurance": "unsupported_complete_workload",
        "currency": a["currency"], "minorDigits": a["minorDigits"],
        "purchaseAccountingStepup": stepup,
        "reviewStatus": "requires_authorized_accounting_review",
        "taxJournalPolicy": "supplied_opening_deferred_tax_only_no_tax_rate_or_reversal_inferred",
    }

    def blocked(reason, detail):
        return {**meta, "computationStatus": reason, "detail": detail, "openingAdjustmentJournal": None, "closingExpenseJournals": None, "incrementalAmortizationJournals": None}

    if stepup["computationStatus"] != "computed_provisional":
        return blocked("blocked_purchase_or_book_review", stepup["computationStatus"])
    if a["noncontrollingFairValueMinor"] != "0" or a["previousInterestFairValueMinor"] != "0":
        return blocked("blocked_extended_ownership_policy_required", "noncontrolling/previousInterest")
    policy = c["policy"]
    if policy is None:
        return blocked("blocked_accounting_policy_required", "policy")
    _fields(policy, {"id", "basis", "effectiveDate", "financingFeesMinor"}, "journalPolicy")
    _id(policy["id"])
    if policy["basis"] != BASIS:
        raise NumericalError("PURCHASE_JOURNAL_POLICY", "basis")
    valuation_date = day(a["valuationDate"], "valuationDate")
    if day(policy["effectiveDate"], "effectiveDate") > valuation_date:
        return blocked("blocked_policy_date_context", policy["effectiveDate"])
    if policy["financingFeesMinor"] is None:
        return blocked("blocked_financing_fee_input_required", "financingFeesMinor")
    fees = _nonnegative(policy["financingFeesMinor"], "financingFeesMinor")
    contexts = evidence_contexts(c["stepup"], policy)
    evidence = c["evidence"]
    if evidence is None:
        return blocked("blocked_missing_accounting_evidence", sorted(contexts))
    if not isinstance(evidence, list) or len(evidence) > 304:
        raise NumericalError("PURCHASE_EVIDENCE_LIMIT", "evidence")
    seen, identities, bindings = set(), set(), []
    total_bytes = 0
    stale, future = [], []
    for item in evidence:
        _fields(item, {"id", "kind", "subjectId", "asOfDate", "contextSha256", "contentSha256", "content"}, "journalEvidence")
        identity = _id(item["id"])
        key = str(item["kind"]) + ":" + _id(item["subjectId"])
        if identity in identities or key in seen or key not in contexts:
            raise NumericalError("PURCHASE_EVIDENCE_ID_OR_SUBJECT", identity)
        identities.add(identity)
        seen.add(key)
        for digest in (item["contentSha256"], item["contextSha256"]):
            if not isinstance(digest, str) or not re.fullmatch(r"[a-f0-9]{64}", digest):
                raise NumericalError("EVIDENCE_DIGEST_FORMAT", identity)
        content = item["content"]
        if not isinstance(content, str) or not content or len(content.encode()) > 65536:
            raise NumericalError("PURCHASE_EVIDENCE_CONTENT", identity)
        total_bytes += len(content.encode())
        if total_bytes > 1048576:
            raise NumericalError("PURCHASE_EVIDENCE_BYTE_LIMIT", "evidence")
        if hashlib.sha256(content.encode()).hexdigest() != item["contentSha256"]:
            raise NumericalError("EVIDENCE_CONTENT_DIGEST_MISMATCH", identity)
        if context_digest(contexts[key]) != item["contextSha256"]:
            stale.append(key)
        asof = day(item["asOfDate"], "asOfDate")
        if asof > valuation_date or (item["kind"] in ("fair_value", "liability_value", "carrying_values") and asof != valuation_date):
            future.append(key)
        bindings.append({k: v for k, v in item.items() if k != "content"})
    missing = sorted(set(contexts) - seen)
    if missing:
        return blocked("blocked_missing_accounting_evidence", missing)
    if stale:
        return blocked("blocked_stale_evidence_context", sorted(stale))
    if future:
        return blocked("blocked_evidence_valuation_date_context", sorted(future))

    book_assets = {x["id"]: int(x["bookValueMinor"]) for x in c["stepup"]["bookAssets"]}
    book_liabilities = {x["id"]: int(x["bookValueMinor"]) for x in c["stepup"]["bookLiabilities"]}
    lines = [("asset:" + x["id"], checked(int(x["fairValueMinor"]) - book_assets[x["id"]])) for x in a["assets"]]
    lines += [("goodwill", int(stepup["purchaseAllocation"]["goodwillMinor"])), ("eliminate_target_book_equity", int(c["stepup"]["bookEquityMinor"]))]
    lines += [("liability:" + x["id"], checked(book_liabilities[x["id"]] - int(x["fairValueMinor"]))) for x in a["liabilities"]]
    lines += [
        ("deferred_tax_liability", checked(int(c["stepup"]["bookDeferredTaxLiabilityMinor"]) - int(a["deferredTaxLiabilityMinor"]))),
        ("cash_consideration", -int(a["cashConsiderationMinor"])),
        ("issued_equity", -int(a["stockFairValueMinor"])),
        ("contingent_consideration", -int(a["contingentFairValueMinor"])),
    ]
    opening = _journal("opening_purchase_adjustment", a["valuationDate"], lines)
    expenses = []
    for identity, expense in [("transaction_expense", int(a["transactionExpenseMinor"])), ("financing_expense", fees)]:
        expenses.append(_journal(identity, a["valuationDate"], [(identity, expense), ("cash_fees", -expense)]))
    book_schedules = {x["id"]: x["schedule"] for x in stepup["assetBookSchedules"]}
    fair_schedules = {x["id"]: x["schedule"] for x in stepup["purchaseAllocation"]["assets"]}
    months = []
    for i, month in enumerate(stepup["months"]):
        lines = []
        total = 0
        for identity in sorted(fair_schedules):
            incremental = checked(int(fair_schedules[identity][i]["chargeMinor"]) - int(book_schedules[identity][i]["chargeMinor"]))
            total = checked(total + incremental)
            lines += [("incremental_amortization_expense:" + identity, incremental), ("asset_fair_value_adjustment:" + identity, -incremental)]
        if total != int(month["incrementalChargeMinor"]):
            raise NumericalError("JOURNAL_STEPUP_CHARGE_CONTEXT", month["date"])
        journal = _journal("incremental_amortization_" + str(i+1), month["date"], lines)
        months.append({**journal, "incrementalChargeMinor": str(total)})
    return {**meta, "computationStatus": "computed_provisional", "policy": policy, "evidenceBindings": sorted(bindings, key=lambda x: (x["kind"], x["subjectId"])), "evidenceStatus": "supplied_content_and_input_context_digests_verified_not_professional_approval", "openingAdjustmentJournal": opening, "closingExpenseJournals": expenses, "incrementalAmortizationJournals": months, "journalBasis": "adjustments_to_supplied_target_books_not_a_second_full_amortization_charge"}
