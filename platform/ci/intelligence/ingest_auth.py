"""Authenticated ingestion envelope with replay protection (#1618, parent #1595).

Contract: `gefi.ci-intel.ingest-envelope.v1`.

A producer (the trusted collector, #1614) sends a payload together with a small signed envelope. The envelope binds:
`key_id`, `issuer`, `audience`, `project`, `repository`, the exact `revision` (40-hex SHA), `run_id`, the
`payload_digest` (sha256 of the payload bytes), `issued_at`, `expires_at` and a single-use `nonce`.

`verify(...)` accepts the envelope only if all of the following hold, in this order, and raises `IngestRefused` with
one `reason` otherwise:
1. **Shape:** at most `MAX_ENVELOPE_BYTES`, strict UTF-8 JSON, no duplicate keys, exactly the declared fields, each in
   its exact format. Nothing here is coerced.
2. **Key:** `key_id` is in the keyring, not revoked, and inside its validity window.
3. **Scope:** the key's `issuer`, `project` and `repository` equal the envelope's. A key belongs to one project, so a
   key for project A can never authenticate a request for project B (`project_mismatch`). `audience` equals the
   verifier's own audience.
4. **Time:** `issued_at` is not more than `skew` seconds in the future, `expires_at` is after `now - skew`, and the
   lifetime `expires_at - issued_at` is positive and at most `max_lifetime`.
5. **Signature:** HMAC-SHA256 over the canonical bytes (`canonical_bytes`), compared in constant time.
6. **Payload:** enforce the byte limit before calculating the payload digest. A modified payload is refused
   even with a valid envelope.
7. **Revision:** if the caller expects a revision, it must be exactly the signed one.
8. **Nonce:** consumed atomically in a `NonceStore`. Only a request that passed every check above consumes a nonce,
   so forged requests cannot burn nonces. The same `(project, nonce)` a second time is a `replay`, including when
   both arrive at once.

Signing keys come from the caller's keyring (in deployment, from the secret store, never from source). This module
reads no environment variable or file for keys.

Stdlib only. Python 3.11 or later.
"""
from __future__ import annotations

import dataclasses
import hashlib
import hmac
import json
import re
import sqlite3
import threading
from typing import Mapping

from . import sqlite_store

CONTRACT = "gefi.ci-intel.ingest-envelope.v1"
MAX_ENVELOPE_BYTES = 4096
MAX_PAYLOAD_BYTES = 4 * 1024 * 1024
MIN_KEY_BYTES = 32

REASONS = frozenset({
    "keyring_invalid", "envelope_too_large", "envelope_invalid", "duplicate_key", "field_unknown", "field_missing",
    "field_format", "contract_unknown", "key_unknown", "key_revoked", "key_not_valid_now", "issuer_mismatch",
    "project_mismatch", "repository_mismatch", "audience_mismatch", "issued_in_future", "expired",
    "lifetime_invalid", "signature_invalid", "payload_modified", "payload_too_large", "revision_mismatch",
    "replay", "store_unavailable", "clock_invalid",
})

_NAME = re.compile(r"^[a-z0-9][a-z0-9.-]{0,62}\Z")
FIELDS = {
    "contract": re.compile(r"^gefi\.ci-intel\.ingest-envelope\.v[0-9]+\Z"),
    "key_id": re.compile(r"^[A-Za-z0-9][A-Za-z0-9._-]{0,63}\Z"),
    "issuer": _NAME,
    "audience": _NAME,
    "project": _NAME,
    "repository": re.compile(r"^[A-Za-z0-9_.-]{1,100}/[A-Za-z0-9_.-]{1,100}\Z"),
    "revision": re.compile(r"^[0-9a-f]{40}\Z"),
    "run_id": "int",
    "payload_digest": re.compile(r"^sha256:[0-9a-f]{64}\Z"),
    "issued_at": "int",
    "expires_at": "int",
    "nonce": re.compile(r"^[A-Za-z0-9_-]{22,64}\Z"),
    "signature": re.compile(r"^[0-9a-f]{64}\Z"),
}
# Every field except the signature is signed, in this order.
SIGNED = ("contract", "key_id", "issuer", "audience", "project", "repository", "revision", "run_id",
          "payload_digest", "issued_at", "expires_at", "nonce")


class IngestRefused(Exception):
    """`reason` is one of `REASONS`. `field` names a field when relevant. No secret or signature is included."""

    def __init__(self, reason: str, field: str | None = None):
        assert reason in REASONS, reason
        super().__init__(reason if field is None else f"{reason}: {field}")
        self.reason, self.field = reason, field


@dataclasses.dataclass(frozen=True)
class Key:
    """One signing key. `secret` is held in memory only; `repr` never shows it."""
    key_id: str
    secret: bytes = dataclasses.field(repr=False)
    issuer: str
    project: str
    repository: str
    not_before: int = 0
    not_after: int | None = None
    revoked: bool = False

    def __post_init__(self):
        names = (self.key_id, self.issuer, self.project, self.repository)
        if (not all(isinstance(name, str) for name in names) or type(self.not_before) is not int
                or type(self.not_after) not in (int, type(None)) or type(self.revoked) is not bool):
            raise IngestRefused("keyring_invalid")  # NaN would compare false with every time, so the key never expired
        if (not FIELDS["key_id"].match(self.key_id) or not isinstance(self.secret, bytes)
                or len(self.secret) < MIN_KEY_BYTES or not _NAME.match(self.issuer) or not _NAME.match(self.project)
                or not FIELDS["repository"].match(self.repository)
                or (self.not_after is not None and self.not_after <= self.not_before)):
            raise IngestRefused("keyring_invalid")


def keyring(*keys: Key) -> dict[str, Key]:
    ring: dict[str, Key] = {}
    for key in keys:
        if not isinstance(key, Key) or key.key_id in ring:
            raise IngestRefused("keyring_invalid")
        ring[key.key_id] = key
    if not ring:
        raise IngestRefused("keyring_invalid")
    return ring


def canonical_bytes(envelope: Mapping) -> bytes:
    """`name=value` lines in `SIGNED` order. Values are format-checked first, so none can contain a newline."""
    return ("\n".join(f"{name}={envelope[name]}" for name in SIGNED) + "\n").encode("ascii")


def sign(fields: Mapping, key: Key) -> dict:
    """Producer side: return the envelope with its signature. Every field is format-checked first."""
    envelope = {name: fields[name] for name in SIGNED}
    _check_fields(envelope, signed_only=True)
    envelope["signature"] = hmac.new(key.secret, canonical_bytes(envelope), hashlib.sha256).hexdigest()
    return envelope


def payload_digest(payload: bytes) -> str:
    return "sha256:" + hashlib.sha256(payload).hexdigest()


def _no_duplicates(pairs):
    seen = {}
    for key, value in pairs:
        if key in seen:
            raise _Duplicate()
        seen[key] = value
    return seen


class _Duplicate(Exception):
    pass


def _check_fields(envelope: Mapping, signed_only: bool = False) -> None:
    expected = SIGNED if signed_only else tuple(FIELDS)
    for name in envelope:
        if name not in expected:
            raise IngestRefused("field_unknown")
    for name in expected:
        if name not in envelope:
            raise IngestRefused("field_missing", name)
        value, rule = envelope[name], FIELDS[name]
        if rule == "int":
            ok = isinstance(value, int) and not isinstance(value, bool) and 0 < value < 2 ** 53
        else:
            ok = isinstance(value, str) and bool(rule.match(value))
        if not ok:
            raise IngestRefused("field_format", name)
    if envelope["contract"] != CONTRACT:
        raise IngestRefused("contract_unknown")


def parse_envelope(raw: bytes) -> dict:
    if not isinstance(raw, (bytes, bytearray)):
        raise IngestRefused("envelope_invalid")
    if len(raw) > MAX_ENVELOPE_BYTES:
        raise IngestRefused("envelope_too_large")
    try:
        envelope = json.loads(bytes(raw).decode("utf-8", errors="strict"), object_pairs_hook=_no_duplicates)
    except _Duplicate:
        raise IngestRefused("duplicate_key")
    except (UnicodeDecodeError, ValueError, RecursionError):
        raise IngestRefused("envelope_invalid")
    if not isinstance(envelope, dict):
        raise IngestRefused("envelope_invalid")
    _check_fields(envelope)
    return envelope


def insert_nonce(db, project: str, nonce: str, key_id: str, expires_at: int) -> None:
    """Consume a nonce in the caller's open transaction. A used nonce raises `sqlite3.IntegrityError`."""
    db.execute("INSERT INTO ingest_nonces (project, nonce, key_id, expires_at) VALUES (?, ?, ?, ?)",
               (project, nonce, key_id, expires_at))


class NonceStore:
    """Single-use nonces in SQLite (the same engine as the D1 database named in the isolation spec, #1667).

    `consume` inserts `(project, nonce)` inside an immediate transaction. The primary key makes a second insert fail,
    so of any number of concurrent requests with the same nonce, exactly one succeeds. Rows are kept until their
    envelope has expired (plus the skew), after which the envelope itself would be refused, so pruning cannot reopen
    a replay window.
    """

    SCHEMA = ("CREATE TABLE IF NOT EXISTS ingest_nonces ("
              " project TEXT NOT NULL, nonce TEXT NOT NULL, key_id TEXT NOT NULL, expires_at INTEGER NOT NULL,"
              " PRIMARY KEY (project, nonce)) WITHOUT ROWID")

    def __init__(self, path: str):
        self.path = path
        self._local = threading.local()
        try:
            with self._connect() as db:
                db.execute(self.SCHEMA)
        except sqlite3.Error:
            raise IngestRefused("store_unavailable") from None

    def _connect(self) -> sqlite3.Connection:
        db = getattr(self._local, "db", None)
        if db is None:
            db = self._local.db = sqlite_store.connect(self.path)
        return db

    def consume(self, project: str, nonce: str, key_id: str, expires_at: int) -> bool:
        """True if this call consumed the nonce; False if it was already consumed."""
        db = None
        try:
            db = self._connect()
            db.execute("BEGIN IMMEDIATE")
            try:
                insert_nonce(db, project, nonce, key_id, expires_at)
            except sqlite3.IntegrityError:
                db.execute("ROLLBACK")
                return False
            db.execute("COMMIT")
            return True
        except sqlite3.Error:
            if db is not None and db.in_transaction:
                db.execute("ROLLBACK")
            raise IngestRefused("store_unavailable")

    def prune(self, now: int, skew: int) -> int:
        try:
            return self._connect().execute("DELETE FROM ingest_nonces WHERE expires_at < ?", (now - skew,)).rowcount
        except sqlite3.Error:
            raise IngestRefused("store_unavailable") from None

    def close(self) -> None:
        db = getattr(self._local, "db", None)
        if db is not None:
            db.close()
            self._local.db = None


@dataclasses.dataclass(frozen=True)
class Verifier:
    audience: str
    keys: Mapping[str, Key]
    store: NonceStore
    skew: int = 60
    max_lifetime: int = 300
    max_payload_bytes: int = MAX_PAYLOAD_BYTES

    def __post_init__(self):
        if (not isinstance(self.audience, str) or not _NAME.match(self.audience)
                or not isinstance(self.keys, Mapping) or not self.keys):
            raise IngestRefused("keyring_invalid")
        bounds = ((self.skew, 0, 300), (self.max_lifetime, 1, 3600), (self.max_payload_bytes, 1, MAX_PAYLOAD_BYTES))
        if any(type(value) is not int or not minimum <= value <= maximum for value, minimum, maximum in bounds):
            raise IngestRefused("keyring_invalid")

    def verify(self, raw_envelope: bytes, payload: bytes, now: int, expected_revision: str | None = None) -> dict:
        """Return the verified attribution (`project`, `repository`, `revision`, `run_id`, `payload_digest`,
        `key_id`, `nonce`); raise `IngestRefused` otherwise. See the module docstring for the order of checks."""
        verified, expires = self.authenticate(raw_envelope, payload, now, expected_revision)
        if not self.store.consume(verified["project"], verified["nonce"], verified["key_id"], expires):
            raise IngestRefused("replay")
        return verified

    def authenticate(self, raw_envelope: bytes, payload: bytes, now: int,
                     expected_revision: str | None = None) -> tuple[dict, int]:
        """Checks 1 to 7 only: `(attribution, expires_at)`. The nonce is NOT consumed, so this alone does not stop a
        replay. `intake.Intake` consumes it in the transaction that queues the payload."""
        envelope = parse_envelope(raw_envelope)
        if type(now) is not int or not 0 < now < 2**53:
            raise IngestRefused("clock_invalid")
        key = self.keys.get(envelope["key_id"])
        if key is None:
            raise IngestRefused("key_unknown")
        if key.revoked:
            raise IngestRefused("key_revoked")
        if now < key.not_before or (key.not_after is not None and now >= key.not_after):
            raise IngestRefused("key_not_valid_now")
        if envelope["issuer"] != key.issuer:
            raise IngestRefused("issuer_mismatch")
        if envelope["project"] != key.project:
            raise IngestRefused("project_mismatch")
        if envelope["repository"] != key.repository:
            raise IngestRefused("repository_mismatch")
        if envelope["audience"] != self.audience:
            raise IngestRefused("audience_mismatch")
        issued, expires = envelope["issued_at"], envelope["expires_at"]
        if expires <= issued or expires - issued > self.max_lifetime:
            raise IngestRefused("lifetime_invalid")
        if issued > now + self.skew:
            raise IngestRefused("issued_in_future")
        if expires <= now - self.skew:
            raise IngestRefused("expired")
        expected = hmac.new(key.secret, canonical_bytes(envelope), hashlib.sha256).hexdigest()
        if not hmac.compare_digest(expected, envelope["signature"]):
            raise IngestRefused("signature_invalid")
        if not isinstance(payload, (bytes, bytearray)):
            raise IngestRefused("payload_modified")
        if len(payload) > self.max_payload_bytes:
            raise IngestRefused("payload_too_large")
        if not hmac.compare_digest(payload_digest(bytes(payload)), envelope["payload_digest"]):
            raise IngestRefused("payload_modified")
        if expected_revision is not None and expected_revision != envelope["revision"]:
            raise IngestRefused("revision_mismatch")
        return ({name: envelope[name] for name in
                 ("project", "repository", "revision", "run_id", "payload_digest", "key_id", "nonce")}, expires)
