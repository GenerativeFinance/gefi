"""Snapshots, integrity verification and isolated restore for the intelligence store (GEFI-INT-04.05, #1624).

A snapshot has two parts:

- `manifest`: plain JSON, safe to keep beside the archive. It holds the schema version and digest, each table's row
  count and SHA-256, each blob's digest and length, and the SHA-256 of the sealed payload. Its own SHA-256 is the
  snapshot identity. Record that identity somewhere the archive store cannot change, for example a receipt or the
  operator log.
- `sealed`: the table rows and blob bytes, sealed by a `Cipher`. The cipher must be authenticated encryption, so any
  altered byte fails to open.

`restore()` verifies the snapshot before writing, in this order: manifest identity, sealed-payload digest,
authenticated decryption, per-table digests and counts, and blob digests. It then writes into an empty target only.
Restore never overwrites a live store; the operator switches over after comparison. It re-derives the target
digests before committing the database transaction. A failed restore leaves the database empty. Objects
already written to the isolated target bucket can remain and require that target to be discarded.

Nothing here provisions storage or holds a key. The cipher key comes from the caller, which in deployment is a
secret bound by the INT-01 owner. It is never stored in source or in the manifest.
"""
from __future__ import annotations

import base64
import hashlib
import json
import sqlite3
import time
from dataclasses import dataclass
from typing import Protocol

from . import migrate as mg
from .blobstore import ZONES, Bucket, blob_key

FORMAT = "gefi.intel-store.snapshot.v1"
# Foreign-key order: a row is restored only after every row it references.
TABLES = ("projects", "batches", "artifacts", "claims", "evidence", "rights_history", "rights", "aliases",
          "receipts", "artifact_sources", "dedup_candidates", "register_resources", "register_evidence",
          "register_versions", "register_crosswalk", "register_staging", "register_merge_proposals",
          # The bytes of a delivery are backed up once it is recorded as an artifact, not while it waits in quarantine.
          "ingest_deliveries", "ingest_nonces", "ingest_dead_letters")

# Proposed operating targets. They are not approved: the owner sets them in #1608 (cost, retention, shutdown).
PROPOSED_POLICY = {"rpo_hours": 24, "rto_hours": 4, "retention": {"daily": 7, "weekly": 4, "monthly": 12},
                   "status": "proposed-unapproved"}


class BackupError(Exception):
    def __init__(self, code: str, detail: str = ""):
        super().__init__(f"{code}: {detail}" if detail else code)
        self.code = code


class Cipher(Protocol):
    """Authenticated encryption. `open` must raise on any altered byte."""
    name: str

    def seal(self, plaintext: bytes) -> bytes: ...
    def open(self, sealed: bytes) -> bytes: ...


class AesGcmCipher:
    """AES-256-GCM with a random 96-bit nonce prefixed to the ciphertext. Needs the `cryptography` package.

    The key is passed in by the caller and never written anywhere by this module.
    """
    name = "aes-256-gcm"

    def __init__(self, key: bytes):
        from cryptography.hazmat.primitives.ciphers.aead import AESGCM  # imported only when used
        if len(key) != 32:
            raise BackupError("key_invalid", "AES-256-GCM needs a 32-byte key")
        self._aead = AESGCM(key)

    def seal(self, plaintext: bytes) -> bytes:
        import os
        nonce = os.urandom(12)
        return nonce + self._aead.encrypt(nonce, plaintext, FORMAT.encode())

    def open(self, sealed: bytes) -> bytes:
        from cryptography.exceptions import InvalidTag
        try:
            return self._aead.decrypt(sealed[:12], sealed[12:], FORMAT.encode())
        except (InvalidTag, ValueError) as error:
            raise BackupError("payload_unauthenticated", "decryption failed") from error


def _canonical(value) -> bytes:
    return json.dumps(value, sort_keys=True, separators=(",", ":"), ensure_ascii=False).encode("utf-8")


def _sha(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def _rows(conn: sqlite3.Connection, table: str) -> tuple[list[str], list[list]]:
    columns = [row[1] for row in conn.execute(f"PRAGMA table_info({table})")]
    order = ", ".join(columns)
    return columns, [list(r) for r in conn.execute(f"SELECT {order} FROM {table} ORDER BY {order}")]


def _table_digest(columns: list[str], rows: list[list]) -> str:
    return _sha(_canonical({"columns": columns, "rows": rows}))


def _ledger(conn: sqlite3.Connection) -> list[list]:
    return [list(r) for r in conn.execute(f"SELECT version, name, sha256 FROM {mg.LEDGER} ORDER BY version")]


def _required_blob_keys(project_id: str, digest: str, state: str) -> tuple[str, ...]:
    # A withdrawn record retains any backed-up copy. An active record needs its exact zone.
    return tuple(blob_key(project_id, zone, digest) for zone in ((state,) if state in ZONES else ZONES))


@dataclass(frozen=True)
class Snapshot:
    manifest: dict
    manifest_sha256: str
    sealed: bytes


def snapshot(conn: sqlite3.Connection, bucket: Bucket, cipher: Cipher, *, created_at: str) -> Snapshot:
    """Reads the whole store in one read transaction, plus every artifact's blob in each zone where it exists."""
    conn.execute("BEGIN")
    try:
        tables, digests = {}, {}
        for table in TABLES:
            columns, rows = _rows(conn, table)
            tables[table] = {"columns": columns, "rows": rows}
            digests[table] = {"rows": len(rows), "sha256": _table_digest(columns, rows)}
        ledger = _ledger(conn)
        schema = mg.schema_digest(conn)
        artifacts = conn.execute("SELECT project_id, sha256, bytes, storage_state FROM artifacts "
                                 "ORDER BY project_id, sha256").fetchall()
    finally:
        conn.execute("COMMIT")
    blobs, blob_index = {}, []
    for project_id, digest, size, state in artifacts:
        for zone in ZONES:
            key = blob_key(project_id, zone, digest)
            data = bucket.get(key)
            if data is None:
                continue
            if len(data) != size or _sha(data) != digest:
                raise BackupError("source_blob_corrupt", key)
            blobs[key] = base64.b64encode(data).decode("ascii")
            blob_index.append({"key": key, "sha256": digest, "bytes": size})
        if not any(key in blobs for key in _required_blob_keys(project_id, digest, state)):
            raise BackupError("source_blob_missing", f"{project_id} {digest}")
    payload = _canonical({"format": FORMAT, "tables": tables, "blobs": blobs})
    sealed = cipher.seal(payload)
    manifest = {"format": FORMAT, "created_at": created_at, "cipher": cipher.name, "schema_sha256": schema,
                "migrations": ledger, "tables": digests, "blobs": blob_index, "payload_sha256": _sha(payload),
                "sealed_sha256": _sha(sealed), "sealed_bytes": len(sealed)}
    return Snapshot(manifest, _sha(_canonical(manifest)), sealed)


def verify(snap: Snapshot, cipher: Cipher, *, expected_manifest_sha256: str) -> dict:
    """Checks the snapshot without writing anywhere. Returns the decoded payload."""
    m = snap.manifest
    if _sha(_canonical(m)) != expected_manifest_sha256:
        raise BackupError("manifest_mismatch", "manifest differs from the recorded identity")
    if m.get("format") != FORMAT:
        raise BackupError("format_unsupported", str(m.get("format")))
    if len(snap.sealed) != m["sealed_bytes"] or _sha(snap.sealed) != m["sealed_sha256"]:
        raise BackupError("sealed_digest_mismatch", "archive bytes changed or truncated")
    payload = cipher.open(snap.sealed)
    if _sha(payload) != m["payload_sha256"]:
        raise BackupError("payload_digest_mismatch")
    try:
        data = json.loads(payload)
    except ValueError as error:
        raise BackupError("payload_invalid") from error
    if set(data.get("tables", {})) != set(TABLES) or set(m["tables"]) != set(TABLES):
        raise BackupError("table_set_mismatch")
    for table in TABLES:
        body = data["tables"][table]
        expected = m["tables"][table]
        if len(body["rows"]) != expected["rows"] or _table_digest(body["columns"], body["rows"]) != expected["sha256"]:
            raise BackupError("table_digest_mismatch", table)
    if sorted(data["blobs"]) != sorted(b["key"] for b in m["blobs"]):
        raise BackupError("blob_set_mismatch")
    for entry in m["blobs"]:
        raw = base64.b64decode(data["blobs"][entry["key"]], validate=True)
        if len(raw) != entry["bytes"] or _sha(raw) != entry["sha256"]:
            raise BackupError("blob_digest_mismatch", entry["key"])
    artifacts = data["tables"]["artifacts"]
    blob_entries = {entry["key"]: (entry["sha256"], entry["bytes"]) for entry in m["blobs"]}
    columns = artifacts["columns"]
    permitted = {}
    try:
        indices = [columns.index(name) for name in ("project_id", "sha256", "bytes", "storage_state")]
        for row in artifacts["rows"]:
            project, digest, size, state = (row[index] for index in indices)
            if not any(blob_entries.get(key) == (digest, size) for key in _required_blob_keys(project, digest, state)):
                raise BackupError("blob_reference_mismatch")
            permitted.update((blob_key(project, zone, digest), (digest, size)) for zone in ZONES)
    except (ValueError, IndexError, TypeError):
        raise BackupError("blob_reference_mismatch") from None
    if any(permitted.get(key) != identity for key, identity in blob_entries.items()):
        raise BackupError("blob_reference_mismatch")
    return data


def restore(snap: Snapshot, cipher: Cipher, target: sqlite3.Connection, bucket: Bucket, *,
            expected_manifest_sha256: str) -> dict:
    """Restores into an empty database and bucket, then re-derives every digest. Returns a drill record."""
    started = time.perf_counter()
    data = verify(snap, cipher, expected_manifest_sha256=expected_manifest_sha256)
    m = snap.manifest
    code = [[x.version, x.name, x.sha256] for x in mg.load()]
    if m["migrations"] != code:
        raise BackupError("schema_version_mismatch", "restore with the code revision whose migrations match the manifest")
    target.execute("BEGIN IMMEDIATE")
    try:
        if target.execute("SELECT count(*) FROM sqlite_master WHERE name NOT LIKE 'sqlite_%'").fetchone()[0]:
            raise BackupError("target_not_empty", "restore writes only into an empty database")
        for entry in m["blobs"]:
            if bucket.head(entry["key"]) is not None:
                raise BackupError("target_not_empty", f"bucket already holds {entry['key']}")
        mg.migrate(target, now=m["created_at"])
        triggers = target.execute("SELECT name, sql FROM sqlite_master WHERE type = 'trigger' ORDER BY name").fetchall()
        # History and append-only triggers would refire on insert; they are dropped and re-created in the same
        # transaction, so the store is never visible without them.
        for name, _ in triggers:
            target.execute(f"DROP TRIGGER {name}")
        for table in TABLES:
            body = data["tables"][table]
            columns = [row[1] for row in target.execute(f"PRAGMA table_info({table})")]
            if body["columns"] != columns:
                raise BackupError("restore_schema_mismatch", table)
            sql = f"INSERT INTO {table} ({', '.join(columns)}) VALUES ({', '.join('?' for _ in columns)})"
            target.executemany(sql, [tuple(r) for r in body["rows"]])
        for _, sql in triggers:
            target.execute(sql)
        if target.execute("PRAGMA foreign_key_check").fetchall():
            raise BackupError("restore_reference_broken")
        for table in TABLES:
            columns, rows = _rows(target, table)
            if {"rows": len(rows), "sha256": _table_digest(columns, rows)} != m["tables"][table]:
                raise BackupError("restore_readback_mismatch", table)
        if mg.schema_digest(target) != m["schema_sha256"]:
            raise BackupError("restore_schema_mismatch")
        for entry in m["blobs"]:
            raw = base64.b64decode(data["blobs"][entry["key"]])
            if not bucket.put(entry["key"], raw, only_if_absent=True, sha256=entry["sha256"]):
                raise BackupError("target_not_empty", f"bucket already holds {entry['key']}")
            readback = bucket.get(entry["key"])
            if readback is None or len(readback) != entry["bytes"] or _sha(readback) != entry["sha256"]:
                raise BackupError("restore_blob_readback_mismatch", entry["key"])
        target.execute("COMMIT")
    except BaseException:
        target.execute("ROLLBACK")
        raise
    return {"format": FORMAT, "manifest_sha256": expected_manifest_sha256, "schema_sha256": m["schema_sha256"],
            # Nothing decided after this moment is in the target. A right denied since then reads as granted again.
            "snapshot_created_at": m["created_at"],
            "tables": {t: m["tables"][t]["rows"] for t in TABLES}, "blobs": len(m["blobs"]),
            "recovery_seconds": round(time.perf_counter() - started, 6)}
