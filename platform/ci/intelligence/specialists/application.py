"""Request a qualified, model-specific specialist from the GeFi application (#1602, #1651 to #1655).

A request names one exact model version, one specialist tool, the datasets it may use and the evidence the caller
needs. The answer repeats all four, so a stored answer says what it was based on.

    request (untrusted) + Entitlement + qualification records + revocations (trusted)  ->  answer

The request has no authority. The application builds the `Entitlement` from the signed-in user's project, and the
operator supplies the qualification records and the revocation list. A request can ask for more evidence than the
minimum, never for less. Nothing runs unless every check passes, and the answer then lists every failed check.

A qualification is for one model version, one tool, one tool table and one source commit. A change to any of them
needs a new record. The minimum always includes `independent_review`, by a person who did not write the work. No such
review is recorded today, so outside synthetic tests every request is refused.

This module cannot see where the numbers in `arguments` came from. The answer says so: `arguments_origin` is
`not_verified`. The caller that loads the data must bind it to the dataset digests.

The tools are the closed, deterministic functions of `dispatch.py`. No language model, network or credential is used.
`packages/schemas/src/domain/specialist-request.ts` is the same request contract for the application. Both sides are
tested against `fixtures/application-v1.json`.
"""
from collections.abc import Mapping
from dataclasses import dataclass
import re

from ..local_runtime.common import HEX64, IDENT, REVISION, Refusal, canonical, digest, require_str
from . import dispatch

REQUEST = "gefi.intel.application-request.v1"
ANSWER = "gefi.intel.application-answer.v1"
QUALIFICATION = "gefi.intel.specialist-qualification.v1"
USES = ("analysis", "backtest", "reporting")
EVIDENCE = ("fault_tests", "independent_reference", "independent_review", "registered_study")
MINIMUM_EVIDENCE = frozenset({"independent_reference", "independent_review"})
MAX_AGE_DAYS = 365
MAX_BYTES = 16_384
MAX_DEPTH = 32
_VERSION = re.compile(r"[a-z0-9][a-z0-9._+-]{0,127}")
_RECORD = frozenset({"schema", "model", "tool", "policy_digest", "source_revision", "evidence", "observed_day",
                    "qualification_digest"})
_FLOATING = frozenset({"latest", "main", "head"})


@dataclass(frozen=True)
class Dataset:
    revision: str
    sha256: str
    uses: frozenset[str]


@dataclass(frozen=True)
class Entitlement:
    """What this caller may ask for. Built by the application from its own session, never from the request."""

    project: str
    grant: dispatch.Grant
    datasets: Mapping[str, Dataset]
    required_evidence: frozenset[str] = MINIMUM_EVIDENCE
    max_age_days: int = 90


def _shape(value, name, *names):
    if not isinstance(value, dict) or set(value) != set(names):
        raise Refusal(f"{name}_fields_invalid")
    return value


def _portable(value, depth=0):
    """Only what both languages read the same way: exact integers, one depth limit, and no `__proto__` key."""
    if type(value) is int and abs(value) > 2**53 - 1 or depth > MAX_DEPTH and isinstance(value, (dict, list)):
        raise Refusal("arguments_invalid")
    if isinstance(value, dict) and "__proto__" in value:
        raise Refusal("arguments_invalid")
    for item in value.values() if isinstance(value, dict) else value if isinstance(value, list) else ():
        _portable(item, depth + 1)


def _choices(value, name, allowed, most):
    if (not isinstance(value, list) or len(value) > most or not all(isinstance(item, str) and item in allowed for item in value)
            or len(set(value)) != len(value)):
        raise Refusal(f"{name}_invalid")
    return frozenset(value)


def parse(raw):
    """Check the shape only. Raises `Refusal`; returns the request unchanged."""
    _shape(raw, "request", "schema", "request_id", "project", "model", "specialist", "datasets", "evidence", "arguments")
    if raw["schema"] != REQUEST:
        raise Refusal("request_schema_invalid")
    require_str(raw["request_id"], "request_id", IDENT)
    require_str(raw["project"], "project", IDENT)
    model = _shape(raw["model"], "model", "model_id", "version")
    require_str(model["model_id"], "model_id", IDENT)
    if require_str(model["version"], "model_version", _VERSION) in _FLOATING:
        raise Refusal("model_version_not_pinned")
    specialist = _shape(raw["specialist"], "specialist", "role", "subrole", "tool")
    require_str(specialist["role"], "role", IDENT)
    require_str(specialist["tool"], "tool", IDENT)
    if specialist["subrole"] is not None:
        require_str(specialist["subrole"], "subrole", IDENT)
    if not isinstance(raw["datasets"], list) or not 1 <= len(raw["datasets"]) <= 16:
        raise Refusal("datasets_invalid")
    for item in raw["datasets"]:
        _shape(item, "dataset", "dataset_id", "revision", "sha256", "use")
        require_str(item["dataset_id"], "dataset_id", IDENT)
        require_str(item["revision"], "dataset_revision", _VERSION)
        require_str(item["sha256"], "dataset_sha256", HEX64)
        if item["revision"] in _FLOATING:
            raise Refusal("dataset_revision_not_pinned")
        if not isinstance(item["use"], str) or item["use"] not in USES:
            raise Refusal("dataset_use_invalid")
    if len({item["dataset_id"] for item in raw["datasets"]}) != len(raw["datasets"]):
        raise Refusal("dataset_repeated")
    evidence = _shape(raw["evidence"], "evidence", "requires", "max_age_days")
    _choices(evidence["requires"], "evidence_requires", EVIDENCE, len(EVIDENCE))
    if type(evidence["max_age_days"]) is not int or not 1 <= evidence["max_age_days"] <= MAX_AGE_DAYS:
        raise Refusal("evidence_age_invalid")
    if not isinstance(raw["arguments"], dict):
        raise Refusal("arguments_invalid")
    try:
        _portable(raw["arguments"])
        size = len(canonical(raw))
    except (Refusal, UnicodeEncodeError):  # a detail could repeat request content
        raise Refusal("arguments_invalid") from None
    if size > MAX_BYTES:
        raise Refusal("request_too_large")
    return raw


def qualification(*, model, tool, source_revision, evidence, observed_day, policy=dispatch.CURRENT_POLICY):
    """One qualification record. `evidence` maps each kind to the SHA-256 of its receipt; `observed_day` counts days."""
    body = {"schema": QUALIFICATION, "model": {"model_id": model[0], "version": model[1]}, "tool": tool,
            "policy_digest": policy.digest, "source_revision": source_revision, "evidence": dict(evidence),
            "observed_day": observed_day}
    return {**body, "qualification_digest": digest(QUALIFICATION, body)}


def _qualified(request, entitlement, records, revoked, today, policy):
    """`(record, reasons)`. Records for something else are skipped; a damaged or repeated one refuses."""
    if revoked is None:
        return None, ["revocation_state_unavailable"]
    revoked, matching = frozenset(revoked), []
    for record in records:
        if not isinstance(record, dict) or set(record) != _RECORD:
            return None, ["qualification_damaged"]
        body = {key: value for key, value in record.items() if key != "qualification_digest"}
        if (record["schema"] != QUALIFICATION or record["qualification_digest"] != digest(QUALIFICATION, body)
                or not isinstance(record["evidence"], dict) or type(record["observed_day"]) is not int
                or not all(kind in EVIDENCE and isinstance(value, str) and HEX64.fullmatch(value)
                           for kind, value in record["evidence"].items())):
            return None, ["qualification_damaged"]
        if (record["model"], record["tool"], record["policy_digest"], record["source_revision"]) == (
                request["model"], request["specialist"]["tool"], policy.digest, entitlement.grant.repository_revision):
            matching.append(record)
    if len(matching) != 1:
        return None, ["qualification_ambiguous" if matching else "qualification_missing"]
    record, reasons = matching[0], []
    needed = MINIMUM_EVIDENCE | entitlement.required_evidence | set(request["evidence"]["requires"])
    if revoked & {record["qualification_digest"], *record["evidence"].values()}:
        reasons.append("qualification_revoked")
    reasons += [f"evidence_missing:{kind}" for kind in sorted(needed - set(record["evidence"]))]
    if not 0 <= today - record["observed_day"] <= min(entitlement.max_age_days, request["evidence"]["max_age_days"]):
        reasons.append("qualification_out_of_date")
    return record, reasons


def _scope(request, entitlement):
    reasons = [] if request["project"] == entitlement.project else ["project_not_entitled"]
    if (request["model"]["model_id"], request["model"]["version"]) not in entitlement.grant.models:
        reasons.append("model_version_not_entitled")
    for item in request["datasets"]:
        held = entitlement.datasets.get(item["dataset_id"])
        if held is None:
            reasons.append(f"dataset_not_entitled:{item['dataset_id']}")
        elif (held.revision, held.sha256) != (item["revision"], item["sha256"]):
            reasons.append(f"dataset_changed:{item['dataset_id']}")
        elif item["use"] not in held.uses:
            reasons.append(f"dataset_use_not_entitled:{item['dataset_id']}")
    return reasons


def answer(raw, *, entitlement, qualifications, revoked, library, today, policy=dispatch.CURRENT_POLICY):
    """Answer one request. `status` is `answered` or `refused`; a refusal always has reasons and no result.

    `revoked` is the set of withdrawn digests, or None when the list could not be read, which refuses.
    """
    require_str(entitlement.grant.repository_revision, "source_revision", REVISION)
    body = {"schema": ANSWER, "status": "refused", "reasons": [], "request_id": None, "request_digest": None,
            "project": None, "model": None, "specialist": None, "datasets": None, "evidence": None,
            "source_revision": entitlement.grant.repository_revision, "arguments_origin": "not_verified",
            "authority": "synthetic_read_only", "receipt": None}
    try:
        request = parse(raw)
        body.update({name: request[name] for name in ("request_id", "project", "model", "specialist", "datasets")},
                    request_digest=digest(REQUEST, request))
        record, reasons = _qualified(request, entitlement, qualifications, revoked, today, policy)
        reasons = _scope(request, entitlement) + reasons
        if record is not None:
            body["evidence"] = {"qualification_digest": record["qualification_digest"], "held": record["evidence"],
                                "observed_day": record["observed_day"]}
        if reasons:
            body["reasons"] = reasons
        else:
            specialist = request["specialist"]
            receipt = dispatch.dispatch(
                {"schema": dispatch.REQUEST, **specialist, "model": request["model"], "knowledge_mode": "model",
                 "arguments": request["arguments"]}, grant=entitlement.grant, library=library, policy=policy)
            body["receipt"] = receipt
            if receipt["status"] == "completed":
                body["status"] = "answered"
            else:
                body["reasons"] = [f"specialist_{receipt['status']}:{receipt['reason']}"]
    except Refusal as refusal:
        body["reasons"] = [refusal.reason]
    return {**body, "answer_digest": digest(ANSWER, body)}
