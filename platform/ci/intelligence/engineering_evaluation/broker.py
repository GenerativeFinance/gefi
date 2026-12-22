"""One-run capability broker for inert engineering inputs and proposed bytes."""

from dataclasses import dataclass
import hashlib
from threading import Lock

from ..canonical import SHA256, digest
from .common import Audit, Denied, count, identify, path_key

_OPERATIONS = frozenset({"read", "propose"})
_MAX_FILES = 128
_MAX_BYTES = 256 * 1024
_MAX_UNBUDGETED_ROWS = 256
_MAX_APPROVALS = 256


@dataclass(frozen=True)
class Grant:
    run: str
    subject: str
    operations: frozenset[str]
    readable: frozenset[str]
    proposable: frozenset[str]
    max_calls: int
    max_read_bytes: int
    max_proposal_bytes: int
    expires_at: int
    approval_required: frozenset[str] = frozenset()
    approvers: frozenset[str] = frozenset()


class Broker:
    """Read an in-memory snapshot or stage inert bytes in a run-local proposal."""

    def __init__(self, grant, approved_snapshot, *, clock):
        self._run = identify(grant.run)
        self._subject = identify(grant.subject)
        self._ops = frozenset(grant.operations)
        self._readable = frozenset(path_key(path) for path in grant.readable)
        self._proposable = frozenset(path_key(path) for path in grant.proposable)
        self._gated = frozenset(path_key(path) for path in grant.approval_required)
        self._approvers = frozenset(identify(name) for name in grant.approvers)
        if not self._gated <= self._proposable or self._subject in self._approvers or (
                self._gated and not self._approvers):
            raise Denied("approval_policy_invalid")
        if (not self._ops <= _OPERATIONS or not isinstance(approved_snapshot, dict)
                or not self._readable <= approved_snapshot.keys()
                or len(self._readable | self._proposable) > _MAX_FILES):
            raise Denied("policy_scope_invalid")
        self._calls_limit = count(grant.max_calls, 1, 256)
        self._read_limit = count(grant.max_read_bytes, 0, _MAX_BYTES)
        self._proposal_limit = count(grant.max_proposal_bytes, 0, _MAX_BYTES)
        self._expires = count(grant.expires_at, 1, 2**63 - 1)
        snapshot = {path: approved_snapshot[path] for path in self._readable}
        if any(type(value) is not bytes for value in snapshot.values()) or sum(map(len, snapshot.values())) > _MAX_BYTES:
            raise Denied("snapshot_size_or_type_invalid")
        self._snapshot = snapshot
        self._clock = clock
        self._last_time = 0
        self._calls = self._read = self._proposed = 0
        self._proposal = {}
        self._approvals = {}
        self._approved = 0
        self._unbudgeted = 0
        self._audit = Audit()
        self._lock = Lock()

    def _now(self):
        self._last_time = count(self._clock(), self._last_time, 2**63 - 1)
        return self._last_time

    def _deny_unbudgeted(self, operation, reason):
        """Record a denial that spends no grant budget. Rows are capped; the total is always counted."""
        self._unbudgeted += 1
        if self._unbudgeted <= _MAX_UNBUDGETED_ROWS:
            self._audit.append(operation, "unattributed" if reason != "call_budget_exhausted" else self._subject,
                               reason)
        raise Denied(reason)

    def approve(self, *, approver, path, sha256, expires_at):
        """Let one approver authorize one proposal of exact bytes at one gated path, once, until it expires."""
        with self._lock:
            if not isinstance(approver, str) or approver not in self._approvers:
                self._deny_unbudgeted("approve", "approver_required")
            if self._approved == _MAX_APPROVALS:
                self._deny_unbudgeted("approve", "approval_capacity")
            self._approved += 1
            resource = None
            try:
                now = self._now()
                if now >= self._expires:
                    raise Denied("grant_expired")
                resource = path_key(path)
                if resource not in self._gated:
                    raise Denied("approval_scope_denied")
                key = resource, identify(sha256, SHA256)
                expires = count(expires_at, now + 1, self._expires)
                if self._approvals.get(key, 0) > now:
                    raise Denied("approval_already_open")
            except Denied as error:
                self._audit.append("approve", approver, str(error), resource)
                raise
            self._approvals[key] = expires
            self._audit.append("approve", approver, "approved", resource)

    def unbudgeted_denials(self):
        with self._lock:
            return self._unbudgeted

    def invoke(self, *, subject, operation, path, content=None):
        with self._lock:
            name = operation if isinstance(operation, str) and operation in _OPERATIONS else "unknown"
            if subject != self._subject:
                self._deny_unbudgeted(name, "principal_scope_denied")
            if self._calls == self._calls_limit:
                self._deny_unbudgeted(name, "call_budget_exhausted")
            self._calls += 1
            resource = None
            try:
                now = self._now()
                if now >= self._expires:
                    raise Denied("grant_expired")
                if name not in self._ops:
                    raise Denied("operation_denied")
                path = resource = path_key(path)
                if name == "read":
                    if content is not None or path not in self._readable:
                        raise Denied("read_scope_denied")
                    result = self._snapshot[path]
                    if self._read + len(result) > self._read_limit:
                        raise Denied("read_budget_exhausted")
                    self._read += len(result)
                else:
                    if type(content) is not bytes or path not in self._proposable:
                        raise Denied("proposal_scope_denied")
                    if self._proposed + len(content) > self._proposal_limit:
                        raise Denied("proposal_budget_exhausted")
                    sha256 = hashlib.sha256(content).hexdigest()
                    if path in self._gated and self._approvals.pop((path, sha256), 0) <= now:
                        raise Denied("explicit_approval_required")
                    self._proposed += len(content)
                    self._proposal[path] = content
                    result = {"sha256": sha256, "bytes": len(content)}
            except Denied as error:
                self._audit.append(name, self._subject, str(error), resource)
                raise
            self._audit.append(name, self._subject, "allowed", resource)
            return result

    def proposal_manifest(self):
        """Trusted readback of exact proposed byte identities, never file writes."""
        with self._lock:
            files = [{"path": key, "bytes": len(value), "sha256": hashlib.sha256(value).hexdigest()}
                     for key, value in sorted(self._proposal.items())]
            body = {"schema": "gefi.int11.inert-proposal.v1", "run": self._run, "files": files}
            return {**body, "digest": digest(body)}

    def audit_records(self):
        with self._lock:
            return self._audit.records()
