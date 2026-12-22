"""Offline reconciliation of fictional restricted grant awards and eligible spending."""

from collections import defaultdict
import hashlib
import json
import re

from .cash import NumericalError, amount, checked, day, integer

VERSION = "restricted-grant-reconciliation-reference-1.0.0"
LIMIT = 10_000


def _unique(rows, identifier, field):
    if not isinstance(rows, list) or len(rows) > LIMIT:
        raise NumericalError("RECORD_LIMIT", field)
    indexed = {}
    for row in rows:
        if not isinstance(row, dict):
            raise NumericalError("INVALID_RECORD", field)
        key = _identity(row.get(identifier), field)
        if key in indexed:
            raise NumericalError("DUPLICATE_IDENTITY", field)
        indexed[key] = row
    return indexed


def _identity(value, field):
    if not isinstance(value, str) or not re.fullmatch(r"[a-zA-Z0-9][a-zA-Z0-9._:-]{0,127}", value):
        raise NumericalError("INVALID_IDENTITY", field)
    return value


def _nonnegative(value, field):
    result = amount(value, field)
    if result < 0:
        raise NumericalError("NEGATIVE_AMOUNT", field)
    return result


def _posted(record, report_through):
    if day(record.get("date"), "date") > report_through:
        raise NumericalError("AFTER_REPORT_CUTOFF", "date")
    if record.get("evidenceState") != "permitted":
        raise NumericalError("EVIDENCE_UNAVAILABLE", "evidenceState")
    _identity(record.get("evidenceRef"), "evidenceRef")


def _award_record(row, awards):
    award = awards.get(_identity(row.get("awardId"), "awardId"))
    if not award or row.get("awardRevision") != award["revision"]:
        raise NumericalError("AWARD_REVISION_MISMATCH", "awardRevision")
    if (row.get("currency"), row.get("minorDigits")) != (award["currency"], award["minorDigits"]):
        raise NumericalError("CURRENCY_MISMATCH", "currency")
    return award


def reconcile_grant_awards(config):
    """Compare reviewed terms, evidenced settled receipts, and allocated expenses.

    A charge is an allocation of one documented cost. The same cost may be
    split across awards, up to its total eligible value in the current revision.
    """
    through = day(config.get("through"), "through")
    project = _identity(config.get("projectId"), "projectId")
    entity = _identity(config.get("entityId"), "entityId")
    report_revision = _identity(config.get("reportRevision"), "reportRevision")
    awards = _unique(config.get("awards"), "id", "awards")
    receipts = _unique(config.get("receipts"), "id", "receipts")
    expenses = _unique(config.get("expenses"), "id", "expenses")
    charges = _unique(config.get("charges"), "id", "charges")
    if not awards:
        raise NumericalError("AWARDS_REQUIRED", "awards")
    for records in (awards, receipts, expenses, charges):
        for row in records.values():
            if (row.get("projectId"), row.get("entityId")) != (project, entity):
                raise NumericalError("REPORT_SCOPE_MISMATCH", "projectId")

    terms = {}
    scales = {}
    for award_id, award in awards.items():
        if award.get("restriction") != "restricted_grant":
            raise NumericalError("UNSUPPORTED_TERMS", "restriction")
        _identity(award.get("revision"), "award.revision")
        _identity(award.get("termsRef"), "termsRef")
        currency = award.get("currency")
        if not isinstance(currency, str) or not re.fullmatch("[A-Z]{3}", currency):
            raise NumericalError("INVALID_CURRENCY", "currency")
        digits = integer(award.get("minorDigits"), 0, 6, "minorDigits")
        if scales.setdefault(currency, digits) != digits:
            raise NumericalError("CURRENCY_MISMATCH", "minorDigits")
        start = day(award.get("eligibleFrom"), "eligibleFrom")
        end = day(award.get("eligibleUntilExclusive"), "eligibleUntilExclusive")
        if start >= end:
            raise NumericalError("INVALID_ELIGIBILITY_WINDOW", "eligibleFrom")
        categories = award.get("eligibleCategories")
        if not isinstance(categories, list) or not categories or len(categories) > 100:
            raise NumericalError("CATEGORIES_REQUIRED", "eligibleCategories")
        for category in categories:
            _identity(category, "eligibleCategories")
        terms[award_id] = (
            _nonnegative(award.get("approvedBudgetMinor"), "approvedBudgetMinor"),
            _nonnegative(award.get("documentedAwardMinor"), "documentedAwardMinor"),
            start, end, frozenset(categories),
        )

    received = defaultdict(int)
    funding_refs = set()
    for receipt in receipts.values():
        award = _award_record(receipt, awards)
        _posted(receipt, through)
        if receipt.get("state") != "settled":
            raise NumericalError("RECEIPT_NOT_SETTLED", "state")
        external = _identity(receipt.get("settlementRef"), "settlementRef")
        if external in funding_refs:
            raise NumericalError("DUPLICATE_SETTLEMENT", "settlementRef")
        funding_refs.add(external)
        received[award["id"]] = checked(
            received[award["id"]] + _nonnegative(receipt.get("amountMinor"), "receipt.amountMinor")
        )

    spent = defaultdict(int)
    allocated = defaultdict(int)
    expense_totals = {}
    for charge in charges.values():
        award = _award_record(charge, awards)
        expense = expenses.get(_identity(charge.get("expenseId"), "expenseId"))
        if not expense or expense.get("revision") != charge.get("expenseRevision"):
            raise NumericalError("EXPENSE_REVISION_MISMATCH", "expenseRevision")
        _posted(expense, through)
        _identity(expense.get("revision"), "expense.revision")
        if (expense.get("currency"), expense.get("minorDigits")) != (award["currency"], award["minorDigits"]):
            raise NumericalError("CURRENCY_MISMATCH", "expense.currency")
        _, _, start, end, categories = terms[award["id"]]
        expense_date = day(expense["date"], "expense.date")
        category = _identity(expense.get("category"), "expense.category")
        if not start <= expense_date < end or category not in categories:
            raise NumericalError("EXPENSE_INELIGIBLE", "expense")
        charge_minor = _nonnegative(charge.get("amountMinor"), "charge.amountMinor")
        expense_id = expense["id"]
        allocated[expense_id] = checked(allocated[expense_id] + charge_minor)
        expense_totals[expense_id] = _nonnegative(expense.get("eligibleMinor"), "expense.eligibleMinor")
        if allocated[expense_id] > expense_totals[expense_id]:
            raise NumericalError("EXPENSE_OVERALLOCATED", "expense")
        spent[award["id"]] = checked(spent[award["id"]] + charge_minor)

    rows = []
    for award_id, award in sorted(awards.items()):
        budget, commitment, start, end, categories = terms[award_id]
        paid, charged = received[award_id], spent[award_id]
        if paid > commitment:
            raise NumericalError("RECEIPTS_EXCEED_AWARD", "receipts")
        if charged > min(budget, commitment):
            raise NumericalError("CHARGES_EXCEED_TERMS", "charges")
        rows.append({
            "awardId": award_id, "awardRevision": award["revision"], "termsRef": award["termsRef"],
            "currency": award["currency"], "minorDigits": award["minorDigits"],
            "restriction": award["restriction"], "eligibleFrom": start.isoformat(),
            "eligibleUntilExclusive": end.isoformat(), "eligibleCategories": sorted(categories),
            "approvedBudgetMinor": str(budget), "documentedAwardMinor": str(commitment),
            "settledReceiptsMinor": str(paid), "eligibleSpendMinor": str(charged),
            "outstandingMinor": str(commitment - paid), "unspentReceiptsMinor": str(max(0, paid - charged)),
            "eligibleSpendAheadOfReceiptsMinor": str(max(0, charged - paid)),
            "availableForUnrelatedPayrollMinor": "0",
        })
    totals = defaultdict(lambda: defaultdict(int))
    amount_fields = (
        "approvedBudgetMinor", "documentedAwardMinor", "settledReceiptsMinor",
        "eligibleSpendMinor", "outstandingMinor", "unspentReceiptsMinor",
        "eligibleSpendAheadOfReceiptsMinor", "availableForUnrelatedPayrollMinor",
    )
    for row in rows:
        for name in amount_fields:
            totals[row["currency"]][name] = checked(totals[row["currency"]][name] + int(row[name]))
    result = {
        "version": VERSION, "projectId": project, "entityId": entity, "through": through.isoformat(),
        "reportRevision": report_revision, "reportState": "independent_review_required", "awards": rows,
        "currencyTotals": [
            {"currency": currency, "minorDigits": scales[currency],
             **{key: str(value) for key, value in amounts.items()}}
            for currency, amounts in sorted(totals.items())
        ],
        "charges": [
            {"chargeId": identifier, "awardId": charge["awardId"], "awardRevision": charge["awardRevision"],
             "expenseId": charge["expenseId"], "expenseRevision": charge["expenseRevision"],
             "amountMinor": charge["amountMinor"]}
            for identifier, charge in sorted(charges.items())
        ],
        "allocatedExpenses": [
            {"expenseId": identifier, "revision": expenses[identifier]["revision"],
             "evidenceRef": expenses[identifier]["evidenceRef"], "date": expenses[identifier]["date"],
             "category": expenses[identifier]["category"], "currency": expenses[identifier]["currency"],
             "minorDigits": expenses[identifier]["minorDigits"],
             "eligibleMinor": str(expense_totals[identifier]), "allocatedMinor": str(allocated[identifier]),
             "unallocatedEligibleMinor": str(expense_totals[identifier] - allocated[identifier])}
            for identifier in sorted(allocated)
        ],
        "settlements": [
            {"receiptId": identifier, "awardId": receipt["awardId"], "awardRevision": receipt["awardRevision"],
             "settlementRef": receipt["settlementRef"], "evidenceRef": receipt["evidenceRef"],
             "amountMinor": receipt["amountMinor"], "date": receipt["date"]}
            for identifier, receipt in sorted(receipts.items())
        ],
    }
    payload = json.dumps(result, sort_keys=True, separators=(",", ":")).encode()
    return {**result, "reconciliationSha256": hashlib.sha256(payload).hexdigest()}
