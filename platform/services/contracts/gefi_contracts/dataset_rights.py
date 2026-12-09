"""Python-side checks for authorized dataset snapshots (#85).

The TypeScript domain (``packages/schemas/src/domain/datasets.ts``) owns
dataset registration, policy versions and snapshot admission. A Python
consumer that is handed a run's dataset binding must not trust it blindly.
This module re-derives the same identities and applies the same current-use
decision before any record is read:

* ``canonical`` / ``digest`` reproduce domain canonical JSON v1 and
  ``digest(domain, value)`` byte for byte.
* ``parse_data_policy``, ``parse_dataset`` and ``parse_snapshot_body`` apply
  the strict zod shapes and their refinements.
* ``evaluate_use`` is ``evaluateUse``.
* ``verify_binding`` recomputes a ``DatasetBinding`` from the dataset, the
  policy version the snapshot was admitted under, and the snapshot body.
* ``verify_correction`` checks one correction step of snapshot lineage.
* ``admit_snapshot_for_use`` is ``DatasetRepository.admitUse`` over metadata
  the caller already holds, plus the binding and scope checks a consumer needs.
* ``require_central_records_allowed`` refuses participant-local raw records
  in a central worker.

These are consistency checks over provider metadata. A matching digest does
not show that records are truthful or representative, or that a data right
exists in law. Committed vectors produced by the TypeScript implementation
keep the two sides equal (``tests/fixtures/dataset-rights-vectors.json``).
"""
import hashlib
import json
import math
from decimal import Decimal
import re

DOMAIN_VERSION = "gefi.domain.v1"
DATA_USES = ("training", "evaluation", "synthetic_release", "derived_artifact", "marketplace_redistribution")
DATA_OUTPUTS = ("commitment", "aggregate_metrics", "synthetic_records", "derived_artifact", "raw_records")
ARTIFACT_ACTIONS = ("quarantine", "delete", "require_review")
STORAGE_BOUNDARIES = ("participant_local", "tenant")
FIELD_TYPES = ("number", "string", "boolean", "timestamp")
STATUSES = ("not_run", "blocked", "failed", "passed", "inconclusive")
LIMITATION = "Provider metadata/quality declarations are not evidence of truthful records or lawful rights."

_ID = re.compile(r"[A-Za-z0-9_-]{1,128}")
_DIGEST = re.compile(r"[a-f0-9]{64}")
# zod 4 ``z.iso.datetime()``: calendar-valid date, seconds required, UTC "Z" only.
_DATE = (r"(?:(?:\d\d[2468][048]|\d\d[13579][26]|\d\d0[48]|[02468][048]00|[13579][26]00)-02-29|\d{4}-(?:(?:0[13578]|1[02])-"
         r"(?:0[1-9]|[12]\d|3[01])|(?:0[469]|11)-(?:0[1-9]|[12]\d|30)|(?:02)-(?:0[1-9]|1\d|2[0-8])))")
_TIMESTAMP = re.compile(_DATE + r"T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d+)?Z")
_MAX_SAFE = 2 ** 53 - 1


class DatasetRightsError(ValueError):
    """A dataset, policy, snapshot or binding failed a check. ``reason`` is stable."""

    def __init__(self, reason):
        super().__init__(reason)
        self.reason = reason


# --- domain canonical JSON v1 -------------------------------------------------

def _js_number(value):
    """ECMAScript Number::toString for a finite, nonzero-signed double."""
    if value == 0:
        return "0"
    if value < 0:
        return "-" + _js_number(-value)
    # repr gives the shortest round-tripping digits, as ECMAScript requires.
    _, digits, exponent = Decimal(repr(value)).as_tuple()
    n = len(digits) + exponent
    s = "".join(map(str, digits)).rstrip("0")
    k = len(s)
    if k <= n <= 21:
        return s + "0" * (n - k)
    if 0 < n <= 21:
        return s[:n] + "." + s[n:]
    if -6 < n <= 0:
        return "0." + "0" * (-n) + s
    e = n - 1
    return (s if k == 1 else s[0] + "." + s[1:]) + "e" + ("+" if e >= 0 else "-") + str(abs(e))


def _js_string(value):
    if any(0xD800 <= ord(c) <= 0xDFFF for c in value):
        raise DatasetRightsError("noncanonical_string")
    return json.dumps(value, ensure_ascii=False)


def canonical(value):
    """``canonical`` from ``packages/schemas/src/domain/common.ts``."""
    if value is None:
        return "null"
    if value is True or value is False:
        return "true" if value else "false"
    if isinstance(value, str):
        return _js_string(value)
    if isinstance(value, int):
        if abs(value) > _MAX_SAFE:
            raise DatasetRightsError("noncanonical_number")
        return str(value)
    if isinstance(value, float):
        if not math.isfinite(value) or (value == 0 and math.copysign(1, value) < 0) \
                or (value.is_integer() and abs(value) > _MAX_SAFE):
            raise DatasetRightsError("noncanonical_number")
        return _js_number(value)
    if isinstance(value, (list, tuple)):
        return "[" + ",".join(canonical(v) for v in value) + "]"
    if isinstance(value, dict):
        if not all(isinstance(k, str) for k in value):
            raise DatasetRightsError("noncanonical_property")
        # ECMAScript sorts property names by UTF-16 code units.
        keys = sorted(value, key=lambda k: k.encode("utf-16-be", "surrogatepass"))
        return "{" + ",".join(_js_string(k) + ":" + canonical(value[k]) for k in keys) + "}"
    raise DatasetRightsError("noncanonical_value")


def digest(domain, value):
    """``digest(domain, value)``: SHA-256 of ``gefi/domain/v1/<domain>\\0`` + canonical JSON."""
    return hashlib.sha256(("gefi/domain/v1/" + domain + "\0" + canonical(value)).encode("utf-8")).hexdigest()


# --- strict shapes --------------------------------------------------------------

def timestamp_ms(value):
    """``Date.parse`` of a domain timestamp, in milliseconds (fraction truncated)."""
    if not isinstance(value, str) or not _TIMESTAMP.fullmatch(value):
        raise DatasetRightsError("invalid_timestamp")
    y, mo, d = int(value[0:4]), int(value[5:7]), int(value[8:10])
    hh, mi, ss = int(value[11:13]), int(value[14:16]), int(value[17:19])
    fraction = value[20:-1] if value[19] == "." else ""
    # Days from civil (proleptic Gregorian), valid for year 0000 as Date.parse is.
    yy = y - (mo <= 2)
    era = yy // 400
    yoe = yy - era * 400
    doy = (153 * (mo + (-3 if mo > 2 else 9)) + 2) // 5 + d - 1
    days = era * 146097 + yoe * 365 + yoe // 4 - yoe // 100 + doy - 719468
    return ((days * 86400 + hh * 3600 + mi * 60 + ss) * 1000) + int((fraction + "000")[:3])


def _object(value, keys, where):
    if not isinstance(value, dict) or set(value) != set(keys):
        raise DatasetRightsError("invalid_" + where)
    return value


def _id(value, where):
    if not isinstance(value, str) or not _ID.fullmatch(value):
        raise DatasetRightsError("invalid_" + where)
    return value


def _digest_value(value, where):
    if not isinstance(value, str) or not _DIGEST.fullmatch(value):
        raise DatasetRightsError("invalid_" + where)
    return value


def _enum(value, allowed, where):
    if not isinstance(value, str) or value not in allowed:
        raise DatasetRightsError("invalid_" + where)
    return value


def _text(value, where):
    if not isinstance(value, str) or not value:
        raise DatasetRightsError("invalid_" + where)
    return value


def _scope(value):
    _object(value, ("tenantId", "projectId"), "scope")
    _id(value["tenantId"], "scope")
    _id(value["projectId"], "scope")
    return value


def _common(value, where):
    if value.get("schemaVersion") != DOMAIN_VERSION:
        raise DatasetRightsError("invalid_" + where)
    _id(value["id"], where)
    _scope(value["scope"])
    _id(value["providerId"], where)


def parse_data_policy(value):
    _object(value, ("schemaVersion", "id", "datasetId", "scope", "providerId", "version", "validFrom", "expiresAt", "revoked",
                    "permittedUses", "permittedOutputs", "existingArtifactAction", "retentionUntil"), "policy")
    _common(value, "policy")
    _id(value["datasetId"], "policy")
    if type(value["version"]) is not int or value["version"] < 1 or value["version"] > _MAX_SAFE:
        raise DatasetRightsError("invalid_policy")
    if type(value["revoked"]) is not bool:
        raise DatasetRightsError("invalid_policy")
    for key, allowed in (("permittedUses", DATA_USES), ("permittedOutputs", DATA_OUTPUTS)):
        if not isinstance(value[key], list):
            raise DatasetRightsError("invalid_policy")
        for item in value[key]:
            _enum(item, allowed, "policy")
    _enum(value["existingArtifactAction"], ARTIFACT_ACTIONS, "policy")
    valid_from, expires, retention = (timestamp_ms(value[k]) for k in ("validFrom", "expiresAt", "retentionUntil"))
    if valid_from >= expires or retention < valid_from:
        raise DatasetRightsError("invalid_policy_interval")
    if len(set(value["permittedUses"])) != len(value["permittedUses"]) \
            or len(set(value["permittedOutputs"])) != len(value["permittedOutputs"]):
        raise DatasetRightsError("duplicate_rights")
    return value


def parse_dataset(value):
    _object(value, ("schemaVersion", "id", "scope", "providerId", "name", "storageBoundary", "fields"), "dataset")
    _common(value, "dataset")
    _text(value["name"], "dataset")
    _enum(value["storageBoundary"], STORAGE_BOUNDARIES, "dataset")
    if not isinstance(value["fields"], list) or not value["fields"]:
        raise DatasetRightsError("invalid_dataset")
    for field in value["fields"]:
        _object(field, ("name", "type", "unit"), "dataset_field")
        _id(field["name"], "dataset_field")
        _enum(field["type"], FIELD_TYPES, "dataset_field")
        _text(field["unit"], "dataset_field")
    if len({f["name"] for f in value["fields"]}) != len(value["fields"]):
        raise DatasetRightsError("duplicate_field")
    return value


def parse_snapshot_body(value):
    _object(value, ("schemaVersion", "id", "datasetId", "scope", "providerId", "contentDigest", "schemaDigest", "policyDigest",
                    "asOf", "interval", "records", "quality", "parentSnapshotId", "correctionReason"), "snapshot")
    _common(value, "snapshot")
    _id(value["datasetId"], "snapshot")
    for key in ("contentDigest", "schemaDigest", "policyDigest"):
        _digest_value(value[key], "snapshot")
    as_of = timestamp_ms(value["asOf"])
    _object(value["interval"], ("start", "end"), "snapshot_interval")
    start, end = timestamp_ms(value["interval"]["start"]), timestamp_ms(value["interval"]["end"])
    for key, check in (("records", ("id", "eventTime", "availableAt", "vintageId")), ("quality", ("checkId", "status", "limitation"))):
        if not isinstance(value[key], list) or not value[key]:
            raise DatasetRightsError("invalid_snapshot")
        for row in value[key]:
            _object(row, check, "snapshot_" + key)
    for row in value["quality"]:
        _id(row["checkId"], "snapshot_quality")
        _enum(row["status"], STATUSES, "snapshot_quality")
        _text(row["limitation"], "snapshot_quality")
    for row in value["records"]:
        _id(row["id"], "snapshot_records")
        _id(row["vintageId"], "snapshot_records")
    parent, reason = value["parentSnapshotId"], value["correctionReason"]
    if parent is not None:
        _id(parent, "snapshot")
    if reason is not None:
        _text(reason, "snapshot")
    # Refinements, in the zod order.
    if bool(parent) != bool(reason):
        raise DatasetRightsError("correction_requires_parent_and_reason")
    if start >= end:
        raise DatasetRightsError("invalid_stream_interval")
    if len({r["id"] for r in value["records"]}) != len(value["records"]):
        raise DatasetRightsError("duplicate_snapshot_record")
    for row in value["records"]:
        event, available = timestamp_ms(row["eventTime"]), timestamp_ms(row["availableAt"])
        if event < start or event >= end or available > as_of or event > available:
            raise DatasetRightsError("invalid_event_availability_boundary")
    return value


def parse_binding(value):
    _object(value, ("datasetId", "snapshotId", "snapshotDigest", "schemaDigest", "policyDigest"), "binding")
    _id(value["datasetId"], "binding")
    _id(value["snapshotId"], "binding")
    for key in ("snapshotDigest", "schemaDigest", "policyDigest"):
        _digest_value(value[key], "binding")
    return value


# --- decisions ------------------------------------------------------------------

def evaluate_use(policy, use, output, now):
    """``evaluateUse``: current use decision for one policy version."""
    parse_data_policy(policy)
    _enum(use, DATA_USES, "use")
    at = timestamp_ms(now)
    active = (not policy["revoked"] and timestamp_ms(policy["validFrom"]) <= at < timestamp_ms(policy["expiresAt"])
              and at < timestamp_ms(policy["retentionUntil"]))
    permitted = active and use in policy["permittedUses"] and output in policy["permittedOutputs"]
    return {"status": "permitted" if permitted else "blocked",
            "existingArtifactAction": None if active else policy["existingArtifactAction"]}


def snapshot_digest(body):
    return digest("dataset-snapshot", parse_snapshot_body(body))


def verify_binding(binding, dataset, admitted_policy, body):
    """Recompute a run's ``DatasetBinding`` from the metadata it names.

    ``admitted_policy`` is the policy version the snapshot was admitted under
    (its digest is in the body), not necessarily the current one.
    """
    parse_binding(binding)
    parse_dataset(dataset)
    parse_data_policy(admitted_policy)
    parse_snapshot_body(body)
    same_owner = lambda a, b: a["scope"] == b["scope"] and a["providerId"] == b["providerId"]
    if body["datasetId"] != dataset["id"] or admitted_policy["datasetId"] != dataset["id"] \
            or not same_owner(body, dataset) or not same_owner(admitted_policy, dataset):
        raise DatasetRightsError("snapshot_binding_mismatch")
    schema = digest("data-schema", dataset["fields"])
    policy = digest("data-policy", admitted_policy)
    if body["schemaDigest"] != schema or body["policyDigest"] != policy:
        raise DatasetRightsError("snapshot_binding_mismatch")
    expected = {"datasetId": dataset["id"], "snapshotId": body["id"], "snapshotDigest": snapshot_digest(body),
                "schemaDigest": schema, "policyDigest": policy}
    for key, value in expected.items():
        if binding[key] != value:
            raise DatasetRightsError("binding_" + re.sub(r"(?<!^)(?=[A-Z])", "_", key).lower() + "_mismatch")
    return expected


def verify_correction(parent, child):
    """One correction step: same dataset, scope and provider; parent named; strictly later as-of."""
    parse_snapshot_body(parent)
    parse_snapshot_body(child)
    if child["parentSnapshotId"] != parent["id"] or child["datasetId"] != parent["datasetId"] \
            or child["scope"] != parent["scope"] or child["providerId"] != parent["providerId"] \
            or timestamp_ms(parent["asOf"]) >= timestamp_ms(child["asOf"]) or child["id"] == parent["id"]:
        raise DatasetRightsError("invalid_correction_lineage")
    return {"parentSnapshotDigest": snapshot_digest(parent), "snapshotDigest": snapshot_digest(child),
            "correctionReason": child["correctionReason"]}


def admit_snapshot_for_use(scope, binding, dataset, admitted_policy, current_policy, body, use, output, now):
    """Python counterpart of ``admitUse`` for a consumer that holds the metadata.

    Raises ``DatasetRightsError`` when the binding does not match the metadata
    (``not_found`` for another scope). Otherwise returns the same decision shape
    as TypeScript: blocked with a reason, or permitted with the snapshot
    digest, current policy digest, boundary and output.
    """
    _scope(scope)
    parse_dataset(dataset)
    if dataset["scope"] != scope:
        raise DatasetRightsError("not_found")
    verify_binding(binding, dataset, admitted_policy, body)
    if current_policy is None:
        return {"status": "blocked", "reason": "policy_missing"}
    parse_data_policy(current_policy)
    if current_policy["datasetId"] != dataset["id"] or current_policy["scope"] != scope \
            or current_policy["providerId"] != dataset["providerId"] or current_policy["version"] < admitted_policy["version"]:
        raise DatasetRightsError("snapshot_binding_mismatch")
    _enum(output, DATA_OUTPUTS, "output")
    decision = evaluate_use(current_policy, use, output, now)
    if decision["status"] == "blocked":
        return {**decision, "reason": "rights_expired_revoked_or_incompatible"}
    if any(q["status"] != "passed" for q in body["quality"]):
        return {"status": "blocked", "reason": "quality_not_accepted"}
    if dataset["storageBoundary"] == "participant_local" and output == "raw_records":
        return {"status": "blocked", "reason": "raw_data_stays_local"}
    return {"status": "permitted", "snapshotDigest": snapshot_digest(body), "currentPolicyDigest": digest("data-policy", current_policy),
            "boundary": dataset["storageBoundary"], "permittedOutput": output, "limitation": LIMITATION}


def require_central_records_allowed(dataset, decision):
    """Refuse to load records centrally unless admitted and tenant-held.

    Participant-local raw records stay with the participant: a central Python
    worker may consume their commitments or aggregate outputs only.
    """
    parse_dataset(dataset)
    if not isinstance(decision, dict) or decision.get("status") != "permitted":
        raise DatasetRightsError("snapshot_not_admitted")
    if dataset["storageBoundary"] != "tenant":
        raise DatasetRightsError("raw_data_stays_local")
    return True
