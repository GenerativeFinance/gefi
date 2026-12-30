"""Deny-by-default offline role, evidence and deterministic tool routing."""

from dataclasses import dataclass
import hashlib
import json
import re
from types import MappingProxyType
from typing import Callable

from ..local_runtime.common import HEX64, IDENT, REVISION, Refusal, canonical, digest, require_str
from ..specialist_methods import corporate, quant, reporting, risk
from . import tools

REQUEST = "gefi.intel.specialist-request.v1"
RECEIPT = "gefi.intel.specialist-receipt.v1"
_NO_EVIDENCE = "abstained"

CORPORATE = "corporate-finance"
QUANT = "quant-research"
RISK = "portfolio-risk"
DATA = "financial-data"
PLATFORM = "federation-platform"


@dataclass(frozen=True)
class Tool:
    role: str
    subrole: str | None
    scope: str
    escalation: str
    invoke: Callable[[dict, dict], dict]


@dataclass(frozen=True)
class Policy:
    """One closed tool table. A published version never changes: retained studies pin its digest."""

    schema: str
    tools: MappingProxyType

    @property
    def digest(self):
        return digest(self.schema, {
            name: {"role": tool.role, "subrole": tool.subrole, "scope": tool.scope, "escalation": tool.escalation}
            for name, tool in self.tools.items()
        })


POLICY_V1 = Policy("gefi.intel.specialist-policy.v1", MappingProxyType({
    "discount-cash-flows": Tool(CORPORATE, None, "domain", "corporate-model-owner", tools.dcf),
    "working-capital-bridge": Tool(CORPORATE, None, "model", "corporate-model-owner", tools.working_capital),
    "option-calibration-bounds": Tool(QUANT, None, "model", "quant-method-review", tools.calibration_bounds),
    "point-in-time-vintage": Tool(QUANT, None, "domain", "quant-method-review", tools.as_of_vintage),
    "allocation-feasibility": Tool(RISK, None, "model", "portfolio-risk-review", tools.allocation_feasibility),
    "loss-tail": Tool(RISK, None, "domain", "portfolio-risk-review", tools.loss_tail),
    "ledger-balance": Tool(DATA, None, "domain", "financial-controller", tools.ledger_balance),
    "report-lineage": Tool(DATA, None, "model", "report-evidence-owner", tools.report_lineage),
    "privacy-readback": Tool(PLATFORM, "privacy-audit", "domain", "privacy-owner", tools.read_privacy),
    "verification-readback": Tool(PLATFORM, "verification-readback", "domain", "verification-owner", tools.read_verification),
    "platform-config-review": Tool(PLATFORM, "platform-config", "domain", "platform-owner", tools.review_config),
    "secure-review-readback": Tool(PLATFORM, "secure-code-review", "domain", "security-owner", tools.read_secure_review),
}))


def _methods(role, module, scopes):
    """Register every method a module offers. One without a declared scope, or a scope without a method, fails import."""
    if set(scopes) != set(module.METHODS):
        raise RuntimeError("specialist_method_scope_undeclared")
    owner = module.ESCALATION
    return {name: Tool(role, None, scopes[name], owner if isinstance(owner, str) else owner[name], method)
            for name, method in module.METHODS.items()}


# Version 2 adds the #1651-#1654 methods. `model` scope needs an exact model reference, as in version 1.
POLICY_V2 = Policy("gefi.intel.specialist-policy.v2", MappingProxyType({
    **POLICY_V1.tools,
    **_methods(CORPORATE, corporate, {"capital-cost": "domain", "enterprise-value": "domain", "cash-conversion": "model"}),
    **_methods(QUANT, quant, {"option-price": "model", "calibrate-volatility": "model", "vintage-panel": "domain",
                              "split-leakage": "domain"}),
    **_methods(RISK, risk, {"minimum-variance": "model", "stress-loss": "model", "scenario-tail": "domain"}),
    **_methods(DATA, reporting, {"schema-check": "domain", "vintage-match": "domain", "journal-check": "domain",
                                 "report-provenance": "model"}),
}))
if len(POLICY_V2.tools) != len(POLICY_V1.tools) + 14:
    raise RuntimeError("specialist_tool_name_collision")
CURRENT_POLICY = POLICY_V2
TOOLS = CURRENT_POLICY.tools
POLICY_DIGEST = CURRENT_POLICY.digest
_MAX_REFERENCE_BYTES = 8192
# These tools read facts from their reference and check its shape themselves. For every other tool the reference
# only admits the method, so it must say exactly that and nothing else: a withdrawal or a different method refuses.
_READS_REFERENCE = frozenset({
    "report-lineage", "privacy-readback", "verification-readback", "platform-config-review", "secure-review-readback",
    "schema-check", "vintage-match", "journal-check", "report-provenance",
})
_MODEL_VERSION = re.compile(r"[a-z0-9][a-z0-9._+-]{0,127}")


@dataclass(frozen=True)
class Grant:
    """Trusted caller policy supplied by the local test/operator boundary."""

    repository_revision: str
    roles: frozenset[tuple[str, str | None]]
    models: frozenset[tuple[str, str]]


@dataclass(frozen=True)
class Reference:
    reference_id: str
    source_revision: str
    role: str
    subrole: str | None
    tool: str
    scope: str
    model: tuple[str, str] | None
    admitted: bool
    synthetic: bool
    sha256: str
    content: bytes


class Library:
    """Read a single exact admitted record from an operator-supplied snapshot."""

    def __init__(self, records):
        # A duplicate stays ambiguous, even if a third record arrives. The index
        # belongs to this snapshot only. Never cache decoded content or grants.
        index = {}
        for row in records:
            if row.admitted is not True or row.synthetic is not True:
                continue
            key = (row.role, row.subrole, row.tool, row.scope, row.model, row.source_revision)
            index[key] = None if key in index else row
        self._index = MappingProxyType(index)

    def resolve(self, tool_name, definition, model, mode, revision):
        if mode == "none" or (mode == "domain" and definition.scope == "model"):
            raise Refusal("required_knowledge_unavailable")
        target = model if definition.scope == "model" else None
        key = (definition.role, definition.subrole, tool_name, definition.scope, target, revision)
        if key not in self._index:
            raise Refusal("admitted_reference_missing")
        row = self._index[key]
        if row is None:
            raise Refusal("admitted_reference_ambiguous")
        require_str(row.reference_id, "reference_id", IDENT)
        require_str(row.sha256, "reference_digest", HEX64)
        if len(row.content) > _MAX_REFERENCE_BYTES or hashlib.sha256(row.content).hexdigest() != row.sha256:
            raise Refusal("reference_integrity_failed")
        try:
            value = json.loads(row.content)
            if not isinstance(value, dict) or canonical(value) != row.content:
                raise Refusal("reference_payload_invalid")
        except (ValueError, UnicodeDecodeError, RecursionError):
            raise Refusal("reference_payload_invalid") from None
        return value, {"reference_id": row.reference_id, "source_revision": row.source_revision,
                       "sha256": row.sha256, "scope": row.scope, "data_class": "synthetic"}


def _model(raw):
    if raw is None:
        return None
    tools.fields(raw, "model_id", "version")
    model_id = require_str(raw["model_id"], "model_id", IDENT)
    version = require_str(raw["version"], "model_version", _MODEL_VERSION)
    if version in {"latest", "main", "head"}:
        raise Refusal("model_version_not_pinned")
    return model_id, version


def dispatch(request, *, grant, library, policy=CURRENT_POLICY):
    """Route one typed request. Grant, Library and Policy are supplied outside request data."""
    require_str(grant.repository_revision, "source_revision", REVISION)
    body = {"schema": RECEIPT, "source_revision": grant.repository_revision,
            "policy_digest": policy.digest, "request_digest": None,
            "authority": "synthetic_read_only", "status": "refused", "reason": None,
            "tool": None, "escalation": "specialist-supervisor", "reference": None, "result": None}
    try:
        tools.fields(request, "schema", "role", "subrole", "tool", "model", "knowledge_mode", "arguments")
        if request["schema"] != REQUEST:
            raise Refusal("request_schema_invalid")
        try:
            encoded = canonical(request)
        except Refusal as exc:  # the detail repeats request content, which a receipt never does
            raise Refusal(exc.reason.split(":", 1)[0]) from None
        if len(encoded) > 16_384:
            raise Refusal("request_size_invalid")
        body["request_digest"] = digest(REQUEST, request)
        name = require_str(request["tool"], "request_tool", IDENT)
        role = require_str(request["role"], "request_role", IDENT)
        subrole = request["subrole"]
        if subrole is not None:
            require_str(subrole, "request_subrole", IDENT)
        if (role, subrole) not in grant.roles:
            raise Refusal("role_or_subrole_not_granted")
        definition = policy.tools.get(name)
        if definition is None or (definition.role, definition.subrole) != (role, subrole):
            raise Refusal("tool_outside_role")
        body.update(tool=name, escalation=definition.escalation)
        model = _model(request["model"])
        if model is not None and model not in grant.models:
            raise Refusal("exact_model_not_granted")
        if definition.scope == "model" and model is None:
            raise Refusal("exact_model_required")
        mode = request["knowledge_mode"]
        if mode not in ("none", "domain", "model"):
            raise Refusal("knowledge_mode_invalid")
        try:
            data, binding = library.resolve(name, definition, model, mode, grant.repository_revision)
        except Refusal:
            body["status"] = _NO_EVIDENCE
            raise
        body["reference"] = binding
        if name not in _READS_REFERENCE and data != {"synthetic_method": name}:
            raise Refusal("reference_method_mismatch")
        body["result"] = definition.invoke(request["arguments"], data)
        body.update(status="completed", escalation=None)
    except Refusal as exc:
        body["reason"] = exc.reason
    except (RecursionError, TypeError, ValueError, ArithmeticError):
        body["reason"] = "malformed_request_or_reference"
    return {**body, "receipt_digest": digest(RECEIPT, body)}
