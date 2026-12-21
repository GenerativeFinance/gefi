"""One-run capability broker for inert engineering inputs and proposed bytes."""

from dataclasses import dataclass
import hashlib
from threading import Lock

from ..canonical import digest
from .common import Audit, Denied, count, identify, path_key

_OPERATIONS = frozenset({"read", "propose"})
_MAX_FILES = 128
_MAX_BYTES = 256 * 1024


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


class Broker:
    """Read an in-memory snapshot or stage inert bytes in a run-local proposal."""

    def __init__(self, grant, approved_snapshot, *, clock):
        self._run = identify(grant.run)
        self._subject = identify(grant.subject)
        self._ops = frozenset(grant.operations)
        self._readable = frozenset(path_key(path) for path in grant.readable)
        self._proposable = frozenset(path_key(path) for path in grant.proposable)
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
        self._audit = Audit()
        self._lock = Lock()

    def invoke(self, *, subject, operation, path, content=None):
        with self._lock:
            if subject != self._subject:
                raise Denied("principal_scope_denied")
            if self._calls == self._calls_limit:
                raise Denied("call_budget_exhausted")
            self._calls += 1
            name = operation if isinstance(operation, str) and operation in _OPERATIONS else "unknown"
            try:
                now = count(self._clock(), self._last_time, 2**63 - 1)
                self._last_time = now
                if now >= self._expires:
                    raise Denied("grant_expired")
                if name not in self._ops:
                    raise Denied("operation_denied")
                path = path_key(path)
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
                    self._proposed += len(content)
                    self._proposal[path] = content
                    result = {"sha256": hashlib.sha256(content).hexdigest(), "bytes": len(content)}
            except Denied as error:
                self._audit.append(name, self._subject, str(error))
                raise
            self._audit.append(name, self._subject, "allowed")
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
