"""Which dated rows an analyst could have known at a declared cutoff, and why every other row was left out (#1538).

packages/schemas/src/domain/dated-input-view.ts implements the same rule; both are held to
dated-input-view-vectors.v1.json. Pure selection over caller-supplied rows: it persists nothing, grants no source
rights and starts no run.
"""
from __future__ import annotations

from datetime import date, datetime, timedelta, timezone
import hashlib
import json
import re
from zoneinfo import ZoneInfo

VIEW = "dated-input-view-v1"
ID = re.compile(r"[A-Za-z0-9][A-Za-z0-9._:-]{0,127}")
DECIMAL = re.compile(r"-?(0|[1-9][0-9]{0,30})(\.[0-9]{1,18})?")
DAY = re.compile(r"[0-9]{4}-[0-9]{2}-[0-9]{2}")
INSTANT = re.compile(r"([0-9]{4}-[0-9]{2}-[0-9]{2})T([01][0-9]|2[0-3]):([0-5][0-9]):([0-5][0-9])(Z|[+-](0[0-9]|1[0-4]):[0-5][0-9])")
ZONE = re.compile(r"[A-Z][A-Za-z_]+(/[A-Z][A-Za-z_]+)+|UTC")
ROW_KEYS = {"correctionOf", "deliveryId", "entityId", "eventAt", "kind", "period", "publishedAt", "retrievedAt", "revisionId",
            "timeZone", "transformationVersion", "unit", "value"}
EPOCH = datetime(1970, 1, 1, tzinfo=timezone.utc)


class DatedInputError(ValueError):
    def __init__(self, code, field):
        self.code, self.field = code, field
        super().__init__(f"{code}: {field}")


def canonical(value):
    return json.dumps(value, sort_keys=True, separators=(",", ":"), ensure_ascii=False, allow_nan=False)


def _sha256(value):
    return hashlib.sha256(canonical(value).encode()).hexdigest()


def _keys(value, expected, field):
    if not isinstance(value, dict) or set(value) != set(expected):
        raise DatedInputError("INPUT_FIELDS", field)


def _id(value, field):
    if not isinstance(value, str) or not ID.fullmatch(value):
        raise DatedInputError("INVALID_IDENTITY", field)
    return value


def _day(value, field):
    if not isinstance(value, str) or not DAY.fullmatch(value):
        raise DatedInputError("INVALID_DATE", field)
    try:
        date.fromisoformat(value)
    except ValueError as error:
        raise DatedInputError("INVALID_DATE", field) from error
    return value


def _instant(value, field):
    """Seconds since the epoch. An explicit offset is required, so no reader has to guess a local time."""
    parts = INSTANT.fullmatch(value) if isinstance(value, str) else None
    if parts is None:
        raise DatedInputError("INVALID_INSTANT", field)
    _day(parts[1], field)
    return (datetime.fromisoformat(value.replace("Z", "+00:00")) - EPOCH) // timedelta(seconds=1)


def _zoned(value, zone, field):
    """The written offset must be the zone's own offset at that instant: this refuses a clock reading daylight saving skipped."""
    seconds = _instant(value, field)
    if not ZONE.fullmatch(zone):
        raise DatedInputError("INVALID_TIME_ZONE", field)
    try:
        actual = (EPOCH + timedelta(seconds=seconds)).astimezone(ZoneInfo(zone)).utcoffset()
    except (KeyError, ValueError, OSError) as error:
        raise DatedInputError("INVALID_TIME_ZONE", field) from error
    if not value.endswith("Z") and datetime.fromisoformat(value).utcoffset() != actual:
        raise DatedInputError("OFFSET_ZONE_MISMATCH", field)
    return seconds


def _parse_row(row):
    _keys(row, ROW_KEYS, "row")
    for field in ("deliveryId", "entityId", "revisionId", "unit", "transformationVersion"):
        _id(row[field], field)
    _day(row["period"], "period")
    if row["correctionOf"] is not None:
        _id(row["correctionOf"], "correctionOf")
    if not isinstance(row["timeZone"], str):
        raise DatedInputError("INVALID_TIME_ZONE", "timeZone")
    if row["kind"] == "value":
        if not isinstance(row["value"], str) or not DECIMAL.fullmatch(row["value"]):
            raise DatedInputError("INVALID_VALUE", "value")
        if row["correctionOf"] == row["revisionId"]:
            raise DatedInputError("CORRECTION_CYCLE", "correctionOf")
    elif row["kind"] == "retraction":
        if row["value"] is not None:
            raise DatedInputError("INVALID_VALUE", "value")
        if row["correctionOf"] is None:
            raise DatedInputError("RETRACTION_TARGET_REQUIRED", "correctionOf")
    else:
        raise DatedInputError("INVALID_KIND", "kind")
    _zoned(row["eventAt"], row["timeZone"], "eventAt")
    published, retrieved = _zoned(row["publishedAt"], row["timeZone"], "publishedAt"), _instant(row["retrievedAt"], "retrievedAt")
    if retrieved < published:
        raise DatedInputError("RETRIEVED_BEFORE_PUBLISHED", "retrievedAt")
    return {"row": row, "published": published, "retrieved": retrieved}


def _content(known):
    return canonical({**known["row"], "deliveryId": None, "retrievedAt": None})


def dated_input_view(request):
    """Select one revision per entity and period, using only what was published and held here by the cutoff."""
    _keys(request, ("purpose", "cutoff", "maxAgeDays", "calendar", "universe", "periods", "rows"), "request")
    if request["purpose"] not in ("input", "target"):
        raise DatedInputError("INVALID_PURPOSE", "purpose")
    cutoff = _instant(request["cutoff"], "cutoff")
    if type(request["maxAgeDays"]) is not int or not 0 <= request["maxAgeDays"] <= 3660:
        raise DatedInputError("INVALID_INTEGER", "maxAgeDays")
    _keys(request["calendar"], ("id", "closed"), "calendar")
    _id(request["calendar"]["id"], "calendar.id")
    for field, values in (("calendar.closed", request["calendar"]["closed"]), ("periods", request["periods"]),
                          ("universe", request["universe"]), ("rows", request["rows"])):
        if not isinstance(values, list):
            raise DatedInputError("INVALID_ARRAY", field)
    closed = {_day(d, "calendar.closed") for d in request["calendar"]["closed"]}
    periods = sorted({_day(d, "periods") for d in request["periods"]})
    if len(periods) != len(request["periods"]) or not periods:
        raise DatedInputError("DUPLICATE_OR_EMPTY", "periods")
    universe = {}
    for m in request["universe"]:
        _keys(m, ("entityId", "from", "to", "toKnownAt"), "universe")
        if _id(m["entityId"], "universe.entityId") in universe:
            raise DatedInputError("DUPLICATE_OR_EMPTY", "universe")
        _day(m["from"], "universe.from")
        if (m["to"] is None) != (m["toKnownAt"] is None):
            raise DatedInputError("INPUT_FIELDS", "universe.toKnownAt")
        if m["to"] is not None and _day(m["to"], "universe.to") <= m["from"]:
            raise DatedInputError("DATE_RANGE", "universe.to")
        # An exit announced after the cutoff was not known, so the entity is still a member in this view.
        known_exit = m["to"] is not None and _instant(m["toKnownAt"], "universe.toKnownAt") <= cutoff
        universe[m["entityId"]] = (m["from"], m["to"] if known_exit else None)

    def member(entity, period):
        start, end = universe.get(entity, (None, None))
        return start is not None and start <= period and (end is None or period < end)

    parsed = [_parse_row(row) for row in request["rows"]]
    if len({k["row"]["deliveryId"] for k in parsed}) != len(parsed):
        raise DatedInputError("DUPLICATE_OR_EMPTY", "deliveryId")
    parsed.sort(key=lambda k: (k["retrieved"], k["row"]["deliveryId"]))
    excluded, first = [], {}

    def exclude(known, reason):
        excluded.append({"deliveryId": known["row"]["deliveryId"], "reason": reason})

    for k in parsed:
        earlier = first.setdefault(k["row"]["revisionId"], k)
        if earlier is k:
            continue
        if _content(earlier) != _content(k):
            raise DatedInputError("REVISION_CONFLICT", "revisionId")
        exclude(k, "duplicate_delivery")
    for k in first.values():
        target = first.get(k["row"]["correctionOf"])
        if target is None:
            continue
        if any(target["row"][f] != k["row"][f] for f in ("entityId", "period")):
            raise DatedInputError("CORRECTION_KEY_MISMATCH", "correctionOf")
        if target["row"]["kind"] == "retraction":
            raise DatedInputError("CORRECTION_OF_RETRACTION", "correctionOf")
        if k["published"] <= target["published"]:
            raise DatedInputError("CORRECTION_NOT_LATER", "publishedAt")

    def available(k):
        return k["published"] <= cutoff and k["retrieved"] <= cutoff

    retracted = {k["row"]["correctionOf"] for k in first.values() if k["row"]["kind"] == "retraction" and available(k)}
    groups = {}
    for k in first.values():
        row = k["row"]
        if row["period"] not in periods:
            exclude(k, "period_not_requested")
            continue
        if not member(row["entityId"], row["period"]):
            exclude(k, "outside_universe")
            continue
        group = groups.setdefault((row["entityId"], row["period"]), {"live": [], "late": False, "retracted": False})
        if not available(k):
            exclude(k, "published_after_cutoff" if k["published"] > cutoff else "retrieved_after_cutoff")
            group["late"] |= row["kind"] == "value"
        elif row["kind"] == "retraction":
            exclude(k, "retraction_notice")
        elif row["revisionId"] in retracted:
            exclude(k, "retracted")
            group["retracted"] = True
        else:
            group["live"].append(k)

    selected, missing, stale = [], [], []
    oldest = ((EPOCH + timedelta(seconds=cutoff)).date() - timedelta(days=request["maxAgeDays"])).isoformat()
    for entity in sorted(universe):
        latest = None
        for period in periods:
            if not member(entity, period):
                continue
            group = groups.get((entity, period), {"live": [], "late": False, "retracted": False})
            live = sorted(group["live"], key=lambda k: -k["published"])
            if len(live) > 1 and live[0]["published"] == live[1]["published"]:
                raise DatedInputError("AMBIGUOUS_REVISION_ORDER", "publishedAt")
            for k in live[1:]:
                exclude(k, "superseded")
            if live:
                row, latest = live[0]["row"], period
                selected.append({"entityId": entity, "period": period, "revisionId": row["revisionId"], "value": row["value"],
                                 "unit": row["unit"], "rowSha256": _sha256(row)})
            else:
                missing.append({"entityId": entity, "period": period, "reason": "market_closed" if period in closed
                                else "retracted" if group["retracted"] else "available_after_cutoff" if group["late"] else "not_delivered"})
        if latest is None or latest < oldest:
            stale.append({"entityId": entity, "latestPeriod": latest})
    view = {"view": VIEW, "purpose": request["purpose"],
            "cutoff": (EPOCH + timedelta(seconds=cutoff)).isoformat().replace("+00:00", "Z"), "calendarId": request["calendar"]["id"],
            "selected": selected, "excluded": sorted(excluded, key=lambda e: e["deliveryId"]), "missing": missing, "stale": stale}
    return {**view, "viewSha256": _sha256(view)}
