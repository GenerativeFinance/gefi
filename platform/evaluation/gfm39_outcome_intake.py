"""Point-in-time settlement intake for a frozen GF-M39 forecast."""

from __future__ import annotations

from collections import defaultdict
from dataclasses import asdict, dataclass
from datetime import date, datetime, time, timezone
from hashlib import sha256
import json
import re


VERSION = "gfm39-realized-outcomes-v1"
FORECAST_VERSION = "fund-cash-model-1.0.0"
FLOW_KINDS = {"capital_call", "distribution"}


@dataclass(frozen=True)
class ForecastOrigin:
    tenant_id: str
    project_id: str
    fund_id: str
    run_id: str
    attempt_id: str
    model_version_id: str
    model_version: str
    manifest_digest: str
    configuration_digest: str
    artifact_digest: str
    issued_at: str
    currency: str
    minor_digits: int


@dataclass(frozen=True)
class ForecastWindow:
    lp_id: str
    kind: str
    start: str
    end_exclusive: str
    posting_date: str
    forecast_minor: str


@dataclass(frozen=True)
class OutcomeAdmission:
    """Internal handoff from current project authority and its verified snapshot reader."""

    tenant_id: str
    project_id: str
    fund_id: str
    lp_ids: frozenset[str]
    provider_id: str
    dataset_id: str
    snapshot_id: str
    snapshot_digest: str
    schema_digest: str
    policy_digest: str
    records_digest: str
    as_of: str
    population: str
    status: str
    use: str
    output: str
    storage_boundary: str
    execution_boundary: str


@dataclass(frozen=True)
class _Revision:
    number: int
    available_at: datetime
    scope: tuple[str, str]
    scheduled: date | None
    settled: date | None
    amount: int | None


def _identifier(value: object) -> bool:
    return isinstance(value, str) and re.fullmatch(r"[A-Za-z0-9_-]{1,128}", value) is not None


def _timestamp(value: object) -> datetime:
    if not isinstance(value, str) or not re.fullmatch(
        r"[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}(\.[0-9]{1,6})?Z", value
    ):
        raise ValueError("invalid UTC timestamp")
    return datetime.fromisoformat(value[:-1] + "+00:00")


def _day(value: object) -> date:
    if not isinstance(value, str) or not re.fullmatch(r"[0-9]{4}-[0-9]{2}-[0-9]{2}", value):
        raise ValueError("invalid cash date")
    return date.fromisoformat(value)


def _midnight(day: date) -> datetime:
    return datetime.combine(day, time.min, tzinfo=timezone.utc)


def _minor(value: object) -> int:
    if not isinstance(value, str) or not re.fullmatch(r"0|[1-9][0-9]{0,18}", value):
        raise ValueError("cash magnitude must be a nonnegative minor-unit string")
    if int(value) >= 2**63:
        raise ValueError("cash magnitude outside signed 64-bit range")
    return int(value)


def _fields(value: object, names: str) -> dict:
    if not isinstance(value, dict) or set(value) != set(names.split()):
        raise ValueError("unexpected intake fields")
    return value


def _json_object(pairs: list[tuple]) -> dict:
    row = dict(pairs)
    if len(row) != len(pairs):
        raise ValueError("duplicate JSON fields")
    return row


def project_forecast_windows(origin: ForecastOrigin, artifact: bytes) -> list[ForecastWindow]:
    """Project the deterministic cash schedule from the authorized GF-M39 artifact."""
    if sha256(artifact).hexdigest() != origin.artifact_digest:
        raise ValueError("forecast bytes do not match the receipt digest")
    receipt = _fields(json.loads(artifact, object_pairs_hook=_json_object), "runId attemptId modelVersionId manifestId output")
    if (receipt["runId"], receipt["attemptId"], receipt["modelVersionId"], receipt["manifestId"]) != (
        origin.run_id, origin.attempt_id, origin.model_version_id, origin.manifest_digest,
    ):
        raise ValueError("forecast artifact identity mismatch")
    output = receipt["output"]
    if not isinstance(output, dict):
        raise ValueError("invalid forecast artifact output")
    observed_identity = (
        output.get("model"), output.get("modelVersion"), output.get("computationStatus"),
        output.get("configurationSha256"), output.get("currency"), output.get("minorDigits"),
    )
    expected_identity = ("GF-M39", FORECAST_VERSION, "computed", origin.configuration_digest,
                         origin.currency, origin.minor_digits)
    if observed_identity != expected_identity or origin.model_version != FORECAST_VERSION or type(output["minorDigits"]) is not int:
        raise ValueError("forecast producer, configuration or currency mismatch")

    periods = output.get("cashFlowTable")
    lp_plan = output.get("lpPlan")
    lp_periods = lp_plan.get("periods") if isinstance(lp_plan, dict) else None
    if not isinstance(periods, list) or not isinstance(lp_periods, list) or not periods or len(periods) != len(lp_periods):
        raise ValueError("forecast cash and LP periods do not align")
    windows = []
    for index, (period, allocation) in enumerate(zip(periods, lp_periods)):
        if not isinstance(period, dict) or not isinstance(allocation, dict):
            raise ValueError("invalid forecast cash or LP period")
        start, end = period.get("startDate"), period.get("endExclusive")
        lps = allocation.get("lps")
        if (
            type(period.get("periodIndex")) is not int or period["periodIndex"] != index
            or (start, end) != (allocation.get("startDate"), allocation.get("endExclusive"))
            or not isinstance(lps, list) or not lps
        ):
            raise ValueError("forecast cash and LP periods do not align")
        posting = period.get("postingDate")
        if not _day(start) <= _day(posting) < _day(end):
            raise ValueError("forecast posting date outside cash period")
        for lp in lps:
            if not isinstance(lp, dict) or not _identifier(lp.get("lpId")):
                raise ValueError("invalid forecast LP identity")
            for kind, field in (("capital_call", "actualContributionMinor"), ("distribution", "distributionMinor")):
                amount = lp.get(field)
                _minor(amount)
                windows.append(ForecastWindow(lp["lpId"], kind, start, end, posting, amount))
    return windows


def _check_admission(origin: ForecastOrigin, admission: OutcomeAdmission, records: bytes) -> None:
    if (
        (admission.status, admission.use, admission.output) != ("permitted", "evaluation", "aggregate_metrics")
        or admission.storage_boundary not in {"participant_local", "tenant"}
        or admission.execution_boundary != admission.storage_boundary
        or (origin.tenant_id, origin.project_id, origin.fund_id)
        != (admission.tenant_id, admission.project_id, admission.fund_id)
    ):
        raise ValueError("outcome intake not authorized for the forecast scope and execution boundary")
    if admission.population not in {"synthetic", "realized"}:
        raise ValueError("unknown outcome population")
    if not admission.lp_ids or not all(_identifier(value) for value in (
        origin.tenant_id, origin.project_id, origin.fund_id, origin.run_id, origin.attempt_id, origin.model_version_id,
        admission.provider_id, admission.dataset_id, admission.snapshot_id, *admission.lp_ids,
    )):
        raise ValueError("invalid intake identity")
    if not all(isinstance(value, str) and re.fullmatch(r"[0-9a-f]{64}", value) for value in (
        origin.manifest_digest, origin.configuration_digest, origin.artifact_digest,
        admission.snapshot_digest, admission.schema_digest, admission.policy_digest, admission.records_digest,
    )):
        raise ValueError("invalid provenance digest")
    if sha256(records).hexdigest() != admission.records_digest:
        raise ValueError("outcome record bytes do not match the admitted snapshot")


def _scope(row: dict, admission: OutcomeAdmission) -> tuple[str, str]:
    lp_id, kind = row["lpId"], row["kind"]
    if not _identifier(lp_id) or lp_id not in admission.lp_ids or not isinstance(kind, str) or kind not in FLOW_KINDS:
        raise ValueError("outcome row outside the admitted LP scope or flow kinds")
    return lp_id, kind


def _visible_revisions(rows: list, admission: OutcomeAdmission, cutoff: datetime, as_of: datetime):
    histories = defaultdict(list)
    for value in rows:
        row = _fields(value, "eventId revision lpId kind scheduledDate settledDate amountMinor availableAt")
        scope = _scope(row, admission)
        event_id, number = row["eventId"], row["revision"]
        if not _identifier(event_id) or type(number) is not int or number < 1:
            raise ValueError("invalid event revision")
        available = _timestamp(row["availableAt"])
        settled = _day(row["settledDate"]) if row["settledDate"] is not None else None
        amount = _minor(row["amountMinor"]) if settled else None
        scheduled = _day(row["scheduledDate"]) if row["scheduledDate"] is not None else None
        if (
            available > as_of
            or (settled is None and (row["amountMinor"] is not None or number == 1))
            or (settled is not None and (available < _midnight(settled) or amount == 0))
        ):
            raise ValueError("invalid settled or voided event")
        if available <= cutoff:
            histories[event_id].append(_Revision(number, available, scope, scheduled, settled, amount))

    for event_id, history in histories.items():
        history.sort(key=lambda item: item.number)
        previous = None
        for expected_number, revision in enumerate(history, start=1):
            if revision.number != expected_number or (
                previous and (revision.available_at <= previous.available_at or revision.scope != previous.scope)
            ):
                raise ValueError("invalid visible revision lineage")
            previous = revision
        yield event_id, history


def _visible_coverage(rows: list, admission: OutcomeAdmission, cutoff: datetime, as_of: datetime) -> dict:
    coverage = {}
    seen = set()
    for value in rows:
        row = _fields(value, "lpId kind start endExclusive availableAt status")
        key = (*_scope(row, admission), _day(row["start"]), _day(row["endExclusive"]))
        start, end = key[-2:]
        available, status = _timestamp(row["availableAt"]), row["status"]
        if start >= end or not _midnight(end) <= available <= as_of or status not in ("complete", "incomplete"):
            raise ValueError("invalid coverage declaration")
        if available <= cutoff:
            if (key, available) in seen:
                raise ValueError("duplicate coverage declaration")
            seen.add((key, available))
            if key not in coverage or coverage[key][0] < available:
                coverage[key] = (available, status)
    return coverage


def _forecast_windows(origin: ForecastOrigin, windows: list[ForecastWindow], admission: OutcomeAdmission) -> dict:
    issued = _timestamp(origin.issued_at)
    if (
        not isinstance(origin.model_version, str) or not origin.model_version
        or not isinstance(origin.currency, str) or not re.fullmatch(r"[A-Z]{3}", origin.currency)
        or type(origin.minor_digits) is not int or not 0 <= origin.minor_digits <= 6
        or not windows
    ):
        raise ValueError("invalid forecast identity, currency or horizon")
    grouped = defaultdict(list)
    for window in windows:
        scope = _scope({"lpId": window.lp_id, "kind": window.kind}, admission)
        start, end, posting = map(_day, (window.start, window.end_exclusive, window.posting_date))
        _minor(window.forecast_minor)
        if issued > _midnight(start) or not start <= posting < end:
            raise ValueError("forecast window is not forward from its origin")
        grouped[scope].append((start, end, window))
    for group in grouped.values():
        group.sort(key=lambda item: item[:2])
        if any(right[0] < left[1] for left, right in zip(group, group[1:])):
            raise ValueError("overlapping forecast windows")
    return grouped


def _match_outcomes(
    origin: ForecastOrigin,
    windows: list[ForecastWindow],
    admission: OutcomeAdmission,
    records: bytes,
    observation_cutoff: str,
) -> dict:
    """Return internal, provenance-bound window matches for a private evaluator."""
    _check_admission(origin, admission, records)
    cutoff, as_of = _timestamp(observation_cutoff), _timestamp(admission.as_of)
    if not _timestamp(origin.issued_at) <= cutoff <= as_of:
        raise ValueError("observation cutoff outside forecast and snapshot bounds")
    payload = _fields(
        json.loads(records, object_pairs_hook=_json_object),
        "version providerId datasetId snapshotId fundId currency minorDigits settlements coverage",
    )
    if (
        (payload["version"], payload["providerId"], payload["datasetId"], payload["snapshotId"], payload["fundId"])
        != (VERSION, admission.provider_id, admission.dataset_id, admission.snapshot_id, admission.fund_id)
        or (payload["currency"], payload["minorDigits"]) != (origin.currency, origin.minor_digits)
        or type(payload["minorDigits"]) is not int
    ):
        raise ValueError("snapshot identity, contract or currency mismatch")
    if not isinstance(payload["settlements"], list) or not isinstance(payload["coverage"], list):
        raise ValueError("settlements and coverage must be arrays")
    grouped = _forecast_windows(origin, windows, admission)
    coverage = _visible_coverage(payload["coverage"], admission, cutoff, as_of)
    active = defaultdict(list)
    changed = defaultdict(list)
    for event_id, history in _visible_revisions(payload["settlements"], admission, cutoff, as_of):
        previous_day = None
        for revision in history:
            if previous_day is not None and previous_day != revision.settled:
                changed[revision.scope].append((previous_day, revision.available_at))
            if revision.settled is not None:
                changed[revision.scope].append((revision.settled, revision.available_at))
            previous_day = revision.settled
        latest = history[-1]
        if latest.settled is not None:
            active[latest.scope].append((latest.settled, event_id, latest))

    matches = []
    for scope, group in sorted(grouped.items()):
        for start, end, window in group:
            declaration = coverage.get((*scope, start, end))
            actual_minor, revisions = None, []
            if cutoff < _midnight(end):
                status = "window_open"
            elif not declaration or declaration[1] == "incomplete":
                status = "coverage_missing_or_incomplete"
            elif any(start <= day < end and available > declaration[0] for day, available in changed[scope]):
                status = "coverage_needs_refresh"
            else:
                status = "observed"
                selected = sorted(row for row in active[scope] if start <= row[0] < end)
                actual_minor = str(sum(revision.amount for _, _, revision in selected))
                _minor(actual_minor)
                revisions = [{
                    "eventId": event, "revision": revision.number, "settledDate": settled.isoformat(),
                    "scheduledDate": revision.scheduled.isoformat() if revision.scheduled else None,
                } for settled, event, revision in selected]
            matches.append({
                "lpId": window.lp_id, "kind": window.kind, "start": window.start, "endExclusive": window.end_exclusive,
                "forecastPostingDate": window.posting_date, "forecastMinor": window.forecast_minor,
                "status": status, "actualMinor": actual_minor, "settlementRevisions": revisions,
            })
    return {
        "version": VERSION,
        "forecastOrigin": asdict(origin),
        "observationCutoff": observation_cutoff,
        "snapshot": {
            "providerId": admission.provider_id, "datasetId": admission.dataset_id,
            "snapshotId": admission.snapshot_id, "snapshotDigest": admission.snapshot_digest,
            "schemaDigest": admission.schema_digest, "policyDigest": admission.policy_digest,
            "recordsDigest": admission.records_digest, "asOf": admission.as_of, "population": admission.population,
        },
        "matches": matches,
    }


def intake_outcomes(
    origin: ForecastOrigin,
    forecast_artifact: bytes,
    admission: OutcomeAdmission,
    records: bytes,
    observation_cutoff: str,
) -> dict:
    """Match the authorized forecast and outcome bytes inside the evaluation boundary."""
    windows = project_forecast_windows(origin, forecast_artifact)
    return _match_outcomes(origin, windows, admission, records, observation_cutoff)
