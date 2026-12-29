"""Bind each argument of a runway explanation to one field of an admitted GF-M38 run (#2261).

`application.py` says of its arguments `not_verified`: an equal number does not show which period, unit or source it came
from. Here the caller names a field and states what it believes the field holds. The value itself is read from the
admitted record, and any difference refuses:

    request text (untrusted) + Session + admitted records (trusted)  ->  mapping, or one stable reason

The request is a `gefi.intel.application-request.v1`. Its `arguments` hold a run identifier and the fields, never an
organization, an origin, a qualification or an evidence state: an extra key refuses. The organization, the project and
every limit come from the session. A run of another project gets the same answer as a run that does not exist.

`run` checks twice, when the fields are selected and again just before the tool, because access or evidence can end in
between. The tool is called only with a mapping that passed both times. No tool, route or language model is connected.

`packages/schemas/src/domain/specialist-field-mapping.ts` is a separate implementation for the application. Both are held
to `fixtures/field-mapping-v1.json`.
"""
from collections.abc import Callable, Mapping
from dataclasses import dataclass
from datetime import date
import json
import re

from ..local_runtime.common import Refusal, canonical, digest
from . import application

MAPPING = "gefi.intel.field-mapping.v1"
RECORD = "gefi.intel.admitted-run.v1"
DOMAIN = "gefi/domain/v1/"  # the prefix of `digest` in packages/schemas/src/domain/common.ts
MODEL = {"model_id": "model-startup-runway-tracker", "version": "runway-1.0.0"}
SPECIALIST = {"role": "corporate-finance", "subrole": None, "tool": "explain-runway"}
#: What a person or a machine has done with the run so far. The mapping repeats it; nothing here raises it.
STATES = ("unverified", "simulated", "human_reviewed")
STATED = ("value", "scale", "unit", "currency", "basis", "period")
_MONEY = re.compile(r"0|-?[1-9][0-9]{0,18}")
_COUNT = re.compile(r"0|[1-9][0-9]{0,18}")
_DATE = re.compile(r"[0-9]{4}-[0-9]{2}-[0-9]{2}")
_INTEGER = re.compile(r"0|-?[1-9][0-9]*")
_RECORD_FIELDS = frozenset({"schema", "organization", "project", "run", "model", "engine_sha256", "dataset", "purposes", "state",
                            "input", "output", "record_digest"})


@dataclass(frozen=True)
class Field:
    path: str
    unit: str       # minor, minor_per_month, months or date
    basis: str      # supplied: typed in or imported. calculated: from supplied values only. projected: a forecast.
    period: str     # start, first_month, horizon, or named: the request says which month
    required: bool = True


#: The only names an explanation may use, in the order in which a mapping lists them.
FIELDS = {
    "opening_cash": Field("input.cash.openingCashMinor", "minor", "supplied", "start"),
    # Growth changes the receipts from the second month on. The payments stay the same.
    "monthly_receipts": Field("input.cash.monthlyReceiptsMinor", "minor_per_month", "supplied", "first_month"),
    "monthly_payments": Field("input.cash.monthlyPaymentsMinor", "minor_per_month", "supplied", "horizon"),
    "net_burn": Field("output.projection.currentNetBurnMinor", "minor_per_month", "calculated", "first_month"),
    "static_runway": Field("output.projection.staticRunway", "months", "calculated", "start"),
    "closing_cash": Field("output.projection.periods.closingMinor", "minor", "projected", "named", False),
    "zero_cash_date": Field("output.projection.zeroCashCrossing.date", "date", "projected", "horizon", False),
}


@dataclass(frozen=True)
class Session:
    """What the signed-in person may use now. Built by the application, never from the request."""

    organization: str
    project: str
    models: frozenset[tuple[str, str]]
    states: frozenset[str]      # the evidence states this use accepts
    max_age_days: int
    revoked: frozenset[str] | None  # withdrawn record and dataset digests; None when the list could not be read
    today: str


def _digest(kind, value):
    return digest(DOMAIN + kind, value)


def seal(body):
    """The admitted record with its digest. For the store that admits a run, not for a caller."""
    return {**body, "record_digest": _digest(RECORD, body)}


def sealed(record):
    """Whether `record` is a whole admitted record that nobody has changed since it was sealed."""
    return (isinstance(record, dict) and set(record) == _RECORD_FIELDS and record["schema"] == RECORD and record["state"] in STATES
            and record["record_digest"] == _digest(RECORD, {key: value for key, value in record.items() if key != "record_digest"})
            and _shaped(record))


def _pairs(pairs):
    if len({key for key, _ in pairs}) != len(pairs):
        raise ValueError
    return dict(pairs)


def _integer(text):
    if not _INTEGER.fullmatch(text) or abs(int(text)) > 2**53 - 1:
        raise ValueError
    return int(text)


def _refuse_number(_):
    raise ValueError


def read(text):
    """The request in `text`. Repeated keys, fractions, exponents, `-0` and unsafe integers refuse before conversion."""
    try:
        if not isinstance(text, str) or len(text.encode()) > application.MAX_BYTES:
            raise ValueError
        value = json.loads(text, object_pairs_hook=_pairs, parse_int=_integer, parse_float=_refuse_number,
                           parse_constant=_refuse_number)
    except (ValueError, RecursionError):
        raise Refusal("json_not_exact") from None
    try:
        return application.parse(value)
    except Refusal:
        raise Refusal("request_invalid") from None


def _arguments(value):
    if set(value) != {"run", "fields"} or not isinstance(value["run"], str) or not isinstance(value["fields"], list):
        raise Refusal("arguments_invalid")
    stated = {}
    for item in value["fields"]:
        if not isinstance(item, dict) or set(item) != {"name", "path", *STATED} or type(item["scale"]) is not int or not all(
                isinstance(item[key], str) or key == "currency" and item[key] is None
                for key in item if key != "scale"):
            raise Refusal("arguments_invalid")
        if item["name"] not in FIELDS:
            raise Refusal("argument_unknown")
        if item["name"] in stated:
            raise Refusal(f"argument_repeated:{item['name']}")
        stated[item["name"]] = item
    return value["run"], stated


def _shaped(record):
    """Whether a sealed record has the parts that the checks read. The amounts are checked one by one later."""
    texts = lambda value, *names: isinstance(value, dict) and set(value) == set(names) and all(isinstance(v, str) for v in value.values())
    return (texts(record["model"], "model_id", "version") and texts(record["dataset"], "dataset_id", "revision", "sha256")
            and isinstance(record["purposes"], list) and isinstance(record["input"], dict) and isinstance(record["output"], dict))


def _admitted(request, run, session, records):
    if (request["model"]["model_id"], request["model"]["version"]) not in session.models:
        raise Refusal("model_version_not_entitled")
    if session.revoked is None:
        raise Refusal("revocation_state_unavailable")
    held = [record for record in records if request["project"] == session.project and
            (record["organization"], record["project"], record["run"]) == (session.organization, session.project, run)]
    if len(held) != 1:
        raise Refusal("record_ambiguous" if held else "record_not_available")
    record = held[0]
    if not sealed(record):
        raise Refusal("record_damaged")
    if record["model"] != request["model"]:
        raise Refusal("record_version_mismatch")
    if len(request["datasets"]) != 1 or any(request["datasets"][0][key] != record["dataset"][key]
                                            for key in ("dataset_id", "revision", "sha256")):
        raise Refusal("dataset_mismatch")
    if request["datasets"][0]["use"] not in record["purposes"]:
        raise Refusal("purpose_not_permitted")
    if session.revoked & {record["record_digest"], record["dataset"]["sha256"]}:
        raise Refusal("evidence_revoked")
    if record["state"] not in session.states:
        raise Refusal("evidence_state_not_accepted")
    observed, today = _at(record, "input.sourceObservedOn"), date.fromisoformat(session.today)
    try:
        age = (today - date.fromisoformat(observed)).days if _is(observed, _DATE) else -1
    except ValueError:  # not a day of the calendar
        age = -1
    if not 0 <= age <= session.max_age_days:
        raise Refusal("evidence_stale")
    return record


def _at(value, path):
    for key in path.split("."):
        value = value.get(key) if isinstance(value, dict) else None
    return value


def _is(value, pattern):
    return isinstance(value, str) and pattern.fullmatch(value) is not None


def _value(record, name, field, stated_period):
    """`(value, period)` as the record holds them."""
    projection, months = _at(record, "output.projection") or {}, _at(record, "output.projection.periods")
    if not isinstance(months, list) or not months or not all(
            isinstance(month, dict) and _is(month.get("startDate"), _DATE) and _is(month.get("endExclusive"), _DATE) for month in months):
        raise Refusal("record_damaged")
    spans = [f"{month['startDate']}/{month['endExclusive']}" for month in months]
    period = {"start": projection.get("startDate"), "first_month": spans[0], "named": stated_period,
              "horizon": f"{projection.get('startDate')}/{projection.get('endExclusive')}"}[field.period]
    if field.period == "named":
        if spans.count(period) != 1:
            raise Refusal(f"period_not_available:{name}")
        value = months[spans.index(period)].get(field.path.rsplit(".", 1)[1])
    else:
        value = _at(record, field.path)
    if field.unit == "months":
        parts = [value.get("numerator"), value.get("denominator")] if isinstance(value, dict) and value.get("status") == "finite" else []
        value = "/".join(parts) if parts and all(_is(part, _COUNT) for part in parts) and parts[1] != "0" else None
    elif not _is(value, _DATE if field.unit == "date" else _MONEY):
        value = None
    if value is None:  # for example, no zero-cash date is reached, or the runway has no end
        raise Refusal(f"value_absent:{name}")
    return value, period


def _bind(record, stated):
    rows = []
    for name, field in FIELDS.items():
        if name not in stated:
            if field.required:
                raise Refusal(f"argument_missing:{name}")
            continue
        claim = stated[name]
        if claim["path"] != field.path:
            raise Refusal(f"argument_mismatch:{name}:path")
        value, period = _value(record, name, field, claim["period"])
        money = field.unit in ("minor", "minor_per_month")
        held = {"value": value, "scale": _at(record, "input.cash.minorDigits") if money else 0, "unit": field.unit,
                "currency": _at(record, "input.cash.currency") if money else None, "basis": field.basis, "period": period}
        for key in STATED:
            if claim[key] != held[key]:
                raise Refusal(f"argument_mismatch:{name}:{key}")
        rows.append({"name": name, "path": field.path, **held, "lineage": _digest(
            "gefi.intel.field-lineage.v1", {"record_digest": record["record_digest"], "path": field.path, "period": period})})
    return rows


def bind(text, session, records):
    """The mapping for one request, in the order of `FIELDS`. Raises `Refusal` with one stable reason."""
    request = read(text)
    if request["specialist"] != SPECIALIST:
        raise Refusal("operation_unsupported")
    if request["model"] != MODEL:
        raise Refusal("model_version_unsupported")
    run_id, stated = _arguments(request["arguments"])
    record = _admitted(request, run_id, session, records)
    body = {"schema": MAPPING, "request_id": request["request_id"], "organization": session.organization, "project": session.project,
            "run": run_id, "model": record["model"], "engine_sha256": record["engine_sha256"], "dataset": record["dataset"],
            "purpose": request["datasets"][0]["use"], "evidence_state": record["state"], "record_digest": record["record_digest"],
            "arguments": _bind(record, stated)}
    return {**body, "mapping_digest": _digest(MAPPING, body)}


def run(text, current: Callable[[], tuple[Session, list[Mapping]]], tool: Callable[[Mapping], object]):
    """Bind, check again with the access and the records of that moment, then call `tool` once."""
    try:
        first = bind(text, *current())
        mapping = bind(text, *current())
        if canonical(first) != canonical(mapping):
            raise Refusal("evidence_changed")
    except Refusal as refusal:
        return {"status": "refused", "reason": refusal.reason, "mapping": None, "result": None}
    return {"status": "completed", "reason": None, "mapping": mapping, "result": tool(mapping)}
