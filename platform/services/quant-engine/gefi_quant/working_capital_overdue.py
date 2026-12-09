"""GF-M49 development candidate for dating explicitly evidenced overdue items."""

from __future__ import annotations

from datetime import date
import re

from .cash import NumericalError, amount, day
from .working_capital import schedule_collections


VERSION = "working-capital-overdue-0.1.0"
SOURCE_KINDS = {"receivables": "payment_promise", "payables": "approved_payment_run"}
ESTIMATE_FIELDS = {
    "sourceKind", "sourceRevision", "snapshotVersion", "availableDate",
    "expectedSettlementDate", "coveredMinor", "currency",
}


def _valid_reference(value: object) -> bool:
    return (
        isinstance(value, str)
        and re.fullmatch(r"[A-Za-z0-9_.:-]{1,128}", value) is not None
    )


def _qualify_estimate(
    estimate: object, row: dict, start: date, source_kind: str, snapshot_version: str, currency: str,
) -> tuple[str, date | None]:
    if estimate is None:
        return "missing_estimate", None
    if not isinstance(estimate, dict) or estimate.keys() - ESTIMATE_FIELDS:
        return "invalid_estimate", None
    if any(estimate.get(field) is None for field in ESTIMATE_FIELDS):
        return "incomplete_estimate", None
    try:
        available = day(estimate["availableDate"], "availableDate")
        settlement = day(estimate["expectedSettlementDate"], "expectedSettlementDate")
        amount(estimate["coveredMinor"], "coveredMinor")
    except NumericalError:
        return "invalid_estimate", None
    if available > start:
        return "estimate_after_cutoff", None
    if settlement < start:
        return "estimate_date_elapsed", None
    if (
        estimate["sourceKind"] != source_kind
        or estimate["snapshotVersion"] != snapshot_version
        or not _valid_reference(estimate["sourceRevision"])
        or estimate["currency"] != currency
        or estimate["coveredMinor"] != row["unpaidMinor"]
    ):
        return "estimate_binding_mismatch", None
    return "as_of_estimate", settlement


def schedule_overdue_items(
    config: dict, *, stream: str, snapshot_version: str, settlement_estimates: dict | None = None,
) -> dict:
    """Apply as-of date evidence only to items the existing schedule leaves overdue.

    The caller supplies a single point-in-time ledger for one stream and one
    currency. Estimate availability is the first forecast-origin date whose
    opening snapshot could contain the revision. Estimates are keyed by item ID.
    """
    if not isinstance(stream, str) or stream not in SOURCE_KINDS:
        raise NumericalError("INVALID_STREAM", "stream")
    if not _valid_reference(snapshot_version):
        raise NumericalError("INVALID_SNAPSHOT", "snapshotVersion")
    baseline = schedule_collections(config)
    start = day(config["asOfDate"], "asOfDate")
    end = day(config["endExclusive"], "endExclusive")
    if (end - start).days > 91:
        raise NumericalError("HORIZON_LIMIT", "endExclusive")
    estimates = {} if settlement_estimates is None else settlement_estimates
    known_ids = {row["id"] for row in baseline["rows"]}
    if (
        not isinstance(estimates, dict)
        or len(estimates) > len(known_ids)
        or not known_ids.issuperset(estimates)
    ):
        raise NumericalError("ESTIMATE_ITEMS", "settlementEstimates")

    totals = {status: 0 for status in baseline["amountByStatusMinor"]}
    for row in baseline["rows"]:
        row.update(
            baselineStatus=row["status"], timingBasis="existing_schedule", settlementEstimate=None,
        )
        if row["status"] == "overdue_unresolved":
            estimate = estimates.get(row["id"])
            reason, settlement = _qualify_estimate(
                estimate, row, start, SOURCE_KINDS[stream], snapshot_version, config["currency"],
            )
            row["timingBasis"] = reason
            if settlement is not None:
                row["status"] = "scheduled" if settlement < end else "deferred"
                row["collectionDate"] = settlement.isoformat() if settlement < end else None
                row["settlementEstimate"] = dict(estimate)
        # Nonnegative disjoint subsets of the already checked opening balance.
        totals[row["status"]] += int(row["unpaidMinor"])

    opening = int(baseline["openingReceivablesMinor"])
    return {
        "model": "GF-M49",
        "candidateVersion": VERSION,
        "baselineVersion": "working-capital-1.0.0",
        "method": "as_of_overdue_settlement_estimates",
        "experimentStatus": "not_run",
        "snapshotVersion": snapshot_version,
        "stream": stream,
        "currency": config["currency"],
        "minorDigits": config["minorDigits"],
        "asOfDate": config["asOfDate"],
        "endExclusive": config["endExclusive"],
        "openingOpenMinor": str(opening),
        "amountByStatusMinor": {status: str(value) for status, value in totals.items()},
        "ageingReconciliationResidualMinor": str(opening - sum(totals.values())),
        "rows": baseline["rows"],
    }
