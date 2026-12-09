"""GF-M49 registration preflight for normalized source metadata. No forecasts are scored."""

from dataclasses import dataclass
from datetime import date, datetime

from gefi_quant.working_capital_overdue import SOURCE_KINDS


@dataclass(frozen=True)
class OpeningItem:
    """One open receivable or payable in the authorized origin snapshot."""

    entity_id: str
    stream: str
    item_id: str
    ledger_version: str
    as_of_date: date
    cutoff: datetime
    ledger_available_at: datetime
    currency: str
    open_minor: int


@dataclass(frozen=True)
class SettlementRevision:
    """An event from a complete source revision history, including withdrawals."""

    entity_id: str
    stream: str
    item_id: str
    ledger_version: str
    revision: str
    sequence: int
    source_kind: str
    state: str
    recorded_at: datetime
    available_at: datetime
    expected_date: date | None
    currency: str
    covered_minor: int


def _require_zoned(*timestamps: datetime) -> None:
    if any(stamp.utcoffset() is None for stamp in timestamps):
        raise ValueError("source clocks require explicit UTC offsets")


def select_known_estimate(
    item: OpeningItem, revisions: list[SettlementRevision],
) -> tuple[str, SettlementRevision | None]:
    """Prepare a candidate estimate from item history and an explicit opening cutoff.

    The history must use its source revision order. Do not fall back to an
    earlier promise when the latest known revision withdraws or changes it.
    """
    _require_zoned(item.cutoff, item.ledger_available_at)
    if item.ledger_available_at > item.cutoff:
        return "ledger_after_cutoff", None

    source_kind = SOURCE_KINDS[item.stream]
    known = []
    for revision in revisions:
        if (revision.entity_id, revision.stream, revision.item_id, revision.source_kind) != (
            item.entity_id, item.stream, item.item_id, source_kind,
        ):
            return "source_scope_mismatch", None
        _require_zoned(revision.recorded_at, revision.available_at)
        if revision.available_at <= item.cutoff:
            if revision.recorded_at > revision.available_at:
                return "invalid_source_clock", None
            known.append(revision)

    if not known:
        return "no_revision_at_cutoff", None
    if len({row.sequence for row in known}) != len(known) or len({row.revision for row in known}) != len(known):
        return "ambiguous_source_history", None
    latest = max(known, key=lambda row: row.sequence)
    eligible_state = "promised" if item.stream == "receivables" else "approved"
    if latest.state != eligible_state:
        return "latest_revision_ineligible", None
    if (latest.ledger_version, latest.currency, latest.covered_minor) != (
        item.ledger_version, item.currency, item.open_minor,
    ) or item.open_minor <= 0:
        return "opening_amount_or_version_mismatch", None
    if latest.expected_date is None or latest.expected_date < item.as_of_date:
        return "missing_or_elapsed_settlement_date", None
    return "origin_estimate_available", latest


def outcome_window_mature(
    *, end_exclusive: datetime, complete_through: datetime | None, frozen_at: datetime,
) -> bool:
    """Check an owner-supplied completeness watermark, including reporting lag.

    The watermark means records whose event times precede it are complete.
    No missing or unresolved settlement counts as a zero from this check.
    """
    _require_zoned(end_exclusive, frozen_at)
    if complete_through is None:
        return False
    _require_zoned(complete_through)
    return end_exclusive <= complete_through <= frozen_at
