"""Offline reconciliation reference for projected public grant notice fixtures."""

from dataclasses import dataclass, field
from datetime import date, datetime, timedelta, timezone
import re
from typing import Literal, Mapping
from urllib.parse import urlsplit
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

SOURCE_HOSTS = {
    "grants_gov": {"www.grants.gov", "grants.gov"},
    "eu_funding_tenders": {"ec.europa.eu", "funding-tenders.ec.europa.eu"},
}
MAX_REFRESH_ROWS = 5_000
MAX_REFRESH_PAGES = 100
UTC = timezone.utc


class NoticeError(ValueError):
    """A refusal code without provider content or applicant information."""


def _text(value, field_name, *, required=False, limit=240):
    if value is None and not required:
        return None
    if not isinstance(value, str) or not value.strip() or len(value) > limit:
        raise NoticeError(field_name)
    return value


def _choice(value, choices, reason):
    if not isinstance(value, str) or value not in choices:
        raise NoticeError(reason)
    return value


def _strings(values, reason):
    if values is None:
        return None
    if not isinstance(values, list) or len(values) > 100:
        raise NoticeError(reason)
    return tuple(sorted({_text(value, reason, required=True) for value in values}))


def _instant(value, reason):
    try:
        instant = datetime.fromisoformat(value)
        if instant.tzinfo is not None:
            return instant.astimezone(UTC)
    except (TypeError, ValueError, OverflowError):
        pass
    raise NoticeError(reason)


@dataclass(frozen=True)
class SourceDate:
    text: str | None
    zone: str | None
    instant: datetime | None
    uncertainty: str | None


def source_date(text, zone):
    """Preserve the issuer's text. A date-only value supplies no closing instant."""
    text = _text(text, "notice_date", limit=64)
    zone = _text(zone, "notice_timezone", limit=80)
    if text is None:
        return SourceDate(None, zone, None, "date_missing")
    try:
        if re.fullmatch(r"\d{4}-\d{2}-\d{2}", text):
            date.fromisoformat(text)
            return SourceDate(text, zone, None, "date_only")
        if "T" not in text:
            raise ValueError
        local = datetime.fromisoformat(text)
        if not zone:
            if local.utcoffset() is None:
                return SourceDate(text, None, None, "timezone_missing")
            return SourceDate(text, None, local.astimezone(UTC), None)
        source_zone = ZoneInfo(zone)
        if local.utcoffset() is not None:
            instant = local.astimezone(UTC)
            if instant.astimezone(source_zone).utcoffset() != local.utcoffset():
                return SourceDate(text, zone, None, "timezone_offset_conflict")
            return SourceDate(text, zone, instant, None)
        instants = set()
        for fold in (0, 1):
            candidate = local.replace(tzinfo=source_zone, fold=fold).astimezone(UTC)
            if candidate.astimezone(source_zone).replace(tzinfo=None) == local:
                instants.add(candidate)
        if len(instants) == 1:
            return SourceDate(text, zone, instants.pop(), None)
        return SourceDate(text, zone, None, "ambiguous_local_time" if instants else "nonexistent_local_time")
    except ZoneInfoNotFoundError:
        return SourceDate(text, zone, None, "timezone_unknown")
    except (ValueError, OverflowError):
        return SourceDate(text, zone, None, "date_invalid")


@dataclass(frozen=True)
class AwardRange:
    currency: str | None
    minor_digits: int | None
    minimum_minor: str | None
    maximum_minor: str | None


def _award(value):
    if value is None:
        return AwardRange(None, None, None, None)
    if not isinstance(value, dict):
        raise NoticeError("award")
    currency = value.get("currency")
    digits = value.get("minorDigits")
    lower, upper = value.get("minimumMinor"), value.get("maximumMinor")
    if currency is not None and (not isinstance(currency, str) or not re.fullmatch("[A-Z]{3}", currency)):
        raise NoticeError("award_currency")
    if digits is not None and (type(digits) is not int or not 0 <= digits <= 4):
        raise NoticeError("award_minor_digits")
    for amount in (lower, upper):
        if amount is not None and (not isinstance(amount, str) or not re.fullmatch(r"0|[1-9][0-9]{0,17}", amount)):
            raise NoticeError("award_amount")
    if lower is not None and upper is not None and int(lower) > int(upper):
        raise NoticeError("award_range")
    return AwardRange(currency, digits, lower, upper)


@dataclass(frozen=True)
class Notice:
    source: str
    notice_id: str
    revision: str
    revised_at: datetime
    canonical_url: str
    sponsor: str | None
    opportunity: Literal["call", "tender"]
    instrument: str | None
    status: Literal["forecast", "open", "closed", "withdrawn"]
    geography: tuple[str, ...] | None
    applicant_types: tuple[str, ...] | None
    matching_bps: int | None
    award: AwardRange
    opens: SourceDate
    closes: SourceDate


def project_notice(source, row):
    """Accept a bounded public projection. Only explicit fields reach the reference."""
    _choice(source, SOURCE_HOSTS, "source")
    if not isinstance(row, dict):
        raise NoticeError("notice_shape")
    url = _text(row.get("canonicalUrl"), "notice_url", required=True, limit=1500)
    try:
        parsed = urlsplit(url)
        if (parsed.scheme != "https" or parsed.hostname not in SOURCE_HOSTS[source]
                or parsed.netloc != parsed.hostname or not parsed.path
                or parsed.query or parsed.fragment or any(ord(char) <= 32 for char in url)):
            raise NoticeError("notice_url")
    except ValueError:
        raise NoticeError("notice_url") from None
    matching = row.get("matchingBps")
    if matching is not None and (type(matching) is not int or not 0 <= matching <= 10_000):
        raise NoticeError("matching_bps")
    return Notice(
        source, _text(row.get("id"), "notice_id", required=True, limit=128),
        _text(row.get("revision"), "notice_revision", required=True, limit=128),
        _instant(row.get("revisedAt"), "revision_time"), url,
        _text(row.get("sponsor"), "sponsor"),
        _choice(row.get("opportunity"), {"call", "tender"}, "opportunity"),
        _text(row.get("instrument"), "instrument"),
        _choice(row.get("status"), {"forecast", "open", "closed", "withdrawn"}, "notice_status"),
        _strings(row.get("geography"), "geography"),
        _strings(row.get("applicantTypes"), "applicant_types"), matching,
        _award(row.get("award")),
        source_date(row.get("opens"), row.get("sourceTimeZone")),
        source_date(row.get("closes"), row.get("sourceTimeZone")),
    )


@dataclass(frozen=True)
class Refresh:
    attempted_at: datetime
    last_success: datetime | None
    complete: bool


@dataclass(frozen=True)
class Catalog:
    history: Mapping[tuple[str, str], tuple[Notice, ...]] = field(default_factory=dict)
    checked: Mapping[tuple[str, str], datetime] = field(default_factory=dict)
    refreshes: Mapping[str, Refresh] = field(default_factory=dict)


def apply_refresh(catalog, source, attempted_at, pages, *, complete):
    """Return updated reference state atomically. Missing rows have no withdrawal meaning."""
    _choice(source, SOURCE_HOSTS, "source")
    instant = _instant(attempted_at, "refresh_time")
    previous = catalog.refreshes.get(source)
    if previous and instant < previous.attempted_at:
        raise NoticeError("refresh_out_of_order")
    if type(complete) is not bool:
        raise NoticeError("refresh_complete")

    received = {}
    count = 0
    for index, page in enumerate(pages):
        if index >= MAX_REFRESH_PAGES:
            raise NoticeError("refresh_limit")
        if not isinstance(page, list):
            raise NoticeError("page_shape")
        count += len(page)
        if count > MAX_REFRESH_ROWS:
            raise NoticeError("refresh_limit")
        for row in page:
            notice = project_notice(source, row)
            if notice.revised_at > instant:
                raise NoticeError("future_notice_revision")
            key = (source, notice.notice_id)
            revisions = received.setdefault(key, {})
            if notice.revision in revisions and revisions[notice.revision] != notice:
                raise NoticeError("conflicting_notice_revision")
            revisions[notice.revision] = notice

    history, checked = dict(catalog.history), dict(catalog.checked)
    # An exact retry is safe. A newly observed response at the same timestamp
    # must first be reconciled as a single refresh input.
    exact_time = previous is not None and instant == previous.attempted_at
    for key, received_revisions in received.items():
        revisions = {notice.revision: notice for notice in history.get(key, ())}
        for revision, notice in received_revisions.items():
            if revision in revisions and revisions[revision] != notice:
                raise NoticeError("conflicting_notice_revision")
            if exact_time and revision not in revisions:
                raise NoticeError("conflicting_refresh")
            revisions[revision] = notice
        ordered = tuple(sorted(revisions.values(), key=lambda notice: notice.revised_at))
        if len({notice.revised_at for notice in ordered}) != len(ordered):
            raise NoticeError("ambiguous_revision_order")
        history[key] = ordered
        if complete and ordered[-1].revision in received_revisions:
            if exact_time and checked.get(key) != instant:
                raise NoticeError("conflicting_refresh")
            checked[key] = instant
    if exact_time and (previous.complete != complete or
                       {key for key, value in checked.items() if key[0] == source and value == instant}
                       != {key for key in received if complete and history[key][-1].revision in received[key]}):
        raise NoticeError("conflicting_refresh")

    last_success = instant if complete else previous.last_success if previous else None
    return Catalog(history, checked, {**catalog.refreshes, source: Refresh(instant, last_success, complete)})


def application_source_state(catalog, source, notice_id, as_of, *, maximum_age):
    """Assess notice freshness only. This supplies no authorization to export or apply."""
    now = _instant(as_of, "assessment_time")
    if not isinstance(maximum_age, timedelta) or maximum_age <= timedelta(0):
        raise NoticeError("maximum_age")
    key = (source, notice_id)
    revisions = catalog.history.get(key, ())
    feed = catalog.refreshes.get(source)
    if not revisions or not feed:
        return "notice_missing"
    if feed.attempted_at > now:
        return "refresh_after_cutoff"
    notice = revisions[-1]
    if notice.opportunity != "call":
        return "wrong_instrument"
    if notice.status != "open":
        return notice.status
    if not feed.complete:
        return "refresh_incomplete"
    checked = catalog.checked.get(key)
    if checked is None or checked != feed.last_success or now - checked > maximum_age:
        return "notice_stale"
    if notice.opens.instant is None or notice.closes.instant is None:
        return "uncertain_application_window"
    if notice.opens.instant >= notice.closes.instant:
        return "invalid_application_window"
    if now < notice.opens.instant:
        return "before_open"
    if now >= notice.closes.instant:
        return "deadline_elapsed"
    return "current_open_notice"
