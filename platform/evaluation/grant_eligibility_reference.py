"""Synthetic, rule-by-rule grant matching over the offline notice projection."""

from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
from typing import Literal
import re

from grant_notice_reference import Catalog, Notice, application_source_state

Outcome = Literal["met", "unmet", "unknown"]


@dataclass(frozen=True)
class Profile:
    project_id: str
    revision: str
    geography: str | None
    applicant_type: str | None
    currency: str | None
    minor_digits: int | None
    budget_minor: str | None
    matching_minor: str | None


@dataclass(frozen=True)
class NoticeRef:
    source: str
    notice_id: str
    revision: str


@dataclass(frozen=True)
class Condition:
    notice_field: str
    profile_fields: tuple[str, ...]
    outcome: Outcome
    reason: str


@dataclass(frozen=True)
class Assessment:
    notice: NoticeRef
    project_id: str
    profile_revision: str
    source_state: str
    outcome: Outcome
    conditions: tuple[Condition, ...]


def _membership(values, fact, note, field):
    if not values or fact is None:
        return Condition(note, (field,), "unknown", "Required notice or profile fact is missing.")
    if fact in values:
        return Condition(note, (field,), "met", "The profile value is listed in the notice.")
    return Condition(note, (field,), "unmet", "The profile value is outside the listed scope.")


def _unsigned(value):
    if isinstance(value, str) and re.fullmatch(r"0|[1-9][0-9]{0,17}", value):
        return int(value)
    return None


def _currency(notice, profile):
    if (notice.award.currency is None or profile.currency is None or
            notice.award.minor_digits is None or profile.minor_digits is None):
        reason = "Currency or minor-unit scale is missing."
    elif (notice.award.currency, notice.award.minor_digits) != (profile.currency, profile.minor_digits):
        reason = "Currency or minor-unit scale differs and no reviewed conversion is supplied."
    else:
        return Condition("award.currency+minorDigits", ("currency", "minor_digits"), "met",
                         "Currency and minor-unit scale agree.")
    return Condition("award.currency+minorDigits", ("currency", "minor_digits"), "unknown", reason)


def _matching(notice, profile, currency):
    fields = ("budget_minor", "matching_minor", "currency", "minor_digits")
    minimum = notice.matching_bps
    if minimum is None:
        return Condition("matchingBps", fields, "unknown", "The notice does not give a matching requirement.")
    if minimum == 0:
        return Condition("matchingBps", fields, "met", "The notice explicitly requires zero matching funds.")
    budget, available = _unsigned(profile.budget_minor), _unsigned(profile.matching_minor)
    if currency.outcome != "met" or budget in (0, None) or available is None:
        return Condition("matchingBps", fields, "unknown", "A compatible positive budget and matching amount are required.")
    if available > budget:
        return Condition("matchingBps", fields, "unknown", "The stated matching amount exceeds the stated budget.")
    if available * 10_000 < budget * minimum:
        return Condition("matchingBps", fields, "unmet", "The stated matching amount is below the notice minimum.")
    return Condition("matchingBps", fields, "met", "The stated matching amount meets the notice minimum.")


def assess_eligibility(catalog: Catalog, ref: NoticeRef, profile: Profile, as_of: str,
                       *, maximum_age: timedelta) -> Assessment:
    """Assess only the listed conditions of the current notice and a pinned synthetic profile."""
    if any(not isinstance(key, str) or not key.strip() for key in (profile.project_id, profile.revision)):
        raise ValueError("profile_identity_required")
    revisions = catalog.history.get((ref.source, ref.notice_id), ())
    state = application_source_state(catalog, ref.source, ref.notice_id, as_of, maximum_age=maximum_age)
    if revisions and state != "refresh_after_cutoff" and revisions[-1].revision != ref.revision:
        state = "superseded_notice"
    if state != "current_open_notice":
        return Assessment(ref, profile.project_id, profile.revision, state, "unknown", ())

    notice = revisions[-1]
    currency = _currency(notice, profile)
    findings = (
        _membership(notice.geography, profile.geography, "geography", "geography"),
        _membership(notice.applicant_types, profile.applicant_type, "applicantTypes", "applicant_type"),
        currency,
        _matching(notice, profile, currency),
    )
    outcomes = {finding.outcome for finding in findings}
    outcome = "unmet" if "unmet" in outcomes else "unknown" if "unknown" in outcomes else "met"
    return Assessment(ref, profile.project_id, profile.revision, state, outcome, findings)


def discover_notices(catalog: Catalog, as_of: str, *, maximum_age: timedelta,
                     geography: str | None = None, instrument: str | None = None,
                     source: str | None = None) -> list[tuple[Notice, str]]:
    """Search public metadata only. Order by known deadline, issuer and original ID."""
    found = []
    for (provider, notice_id), history in catalog.history.items():
        if not history or (source is not None and provider != source):
            continue
        notice = history[-1]
        if (notice.opportunity != "call"
                or (geography is not None and geography not in (notice.geography or ()))
                or (instrument is not None and instrument != notice.instrument)):
            continue
        state = application_source_state(catalog, provider, notice_id, as_of, maximum_age=maximum_age)
        if state != "refresh_after_cutoff":
            found.append((notice, state))
    return sorted(found, key=lambda row: (
        row[0].closes.instant or datetime.max.replace(tzinfo=timezone.utc), row[0].source, row[0].notice_id,
    ))
