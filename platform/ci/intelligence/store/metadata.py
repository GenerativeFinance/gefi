"""Project-scoped writes and reads over the intelligence metadata schema (GEFI-INT-04.01, #1620).

Every method is bound to one project, and every statement filters on project_id. Isolation therefore holds twice:
in this layer, and in the schema's composite foreign keys, which still hold if this layer is bypassed.

`batch()` is the only write path. It opens one transaction, and on success it marks the batch committed and appends
a receipt. On any exception it rolls back, so an interrupted import leaves no partial rows and no receipt.
"""
from __future__ import annotations

import contextlib
import hashlib
import json
import sqlite3
from typing import Any, Iterator

MAX_BATCH_ID = 118  # its receipt id is `<batch_id>/committed`, and identifiers hold at most 128 characters
RIGHTS = ("storage", "index", "rag", "commercial", "training", "redistribution")


def canonical(value: Any) -> bytes:
    return json.dumps(value, sort_keys=True, separators=(",", ":"), ensure_ascii=False).encode("utf-8")


def sha256(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


class StoreError(Exception):
    def __init__(self, code: str, detail: str = ""):
        super().__init__(f"{code}: {detail}" if detail else code)
        self.code = code


def _constraint(error: sqlite3.Error) -> StoreError:
    text = str(error)
    for code in ("alias_target_missing", "alias_immutable", "receipt_append_only", "artifact_identity_immutable",
                 "rights_history_preserved", "dedup_decision_final", "crosswalk_target_missing",
                 "crosswalk_immutable", "register_history_preserved", "merge_decision_final",
                 "source_history_preserved", "artifact_withdrawn_final", "project_immutable", "delivery_immutable",
                 "delivery_kept", "nonce_immutable", "nonce_in_use", "dead_letter_immutable", "dead_letter_kept"):
        if code in text:
            return StoreError(code, text)
    if "FOREIGN KEY" in text:
        return StoreError("reference_missing", text)
    if "UNIQUE" in text or "PRIMARY KEY" in text or "duplicate_key" in text:
        return StoreError("duplicate", text)
    if "CHECK" in text or "cannot store" in text:  # STRICT tables refuse a value of another type
        return StoreError("value_invalid", text)
    return StoreError("store_error", text)


class Writer:
    """Writes inside one open batch transaction. Obtain it from `ProjectStore.batch()`."""

    def __init__(self, conn: sqlite3.Connection, project_id: str, batch_id: str, now: str):
        self._conn, self.project_id, self.batch_id, self._now = conn, project_id, batch_id, now
        self.written: list[tuple[str, str]] = []
        self.contents: list[tuple[str, int]] = []  # digest of each statement's values, and the rows it changed

    def _insert(self, table: str, row: dict[str, Any]) -> None:
        row = {"project_id": self.project_id, **row}
        columns = ", ".join(row)
        marks = ", ".join("?" for _ in row)
        try:
            self._conn.execute(f"INSERT INTO {table} ({columns}) VALUES ({marks})", tuple(row.values()))
        except sqlite3.Error as error:
            raise _constraint(error) from error
        self.contents.append((sha256(canonical([table, row])), 1))

    def artifact(self, artifact_id: str, digest: str, size: int, media_type: str, state: str = "quarantine") -> None:
        self._insert("artifacts", {"artifact_id": artifact_id, "sha256": digest, "bytes": size, "media_type": media_type,
                                   "storage_state": state, "batch_id": self.batch_id})
        self.written.append(("artifact", artifact_id))

    def claim(self, claim_id: str, statement: str, status: str = "asserted") -> None:
        self._insert("claims", {"claim_id": claim_id, "statement": statement, "status": status, "batch_id": self.batch_id})
        self.written.append(("claim", claim_id))

    def evidence(self, evidence_id: str, claim_id: str, artifact_id: str, locator: str, stance: str) -> None:
        self._insert("evidence", {"evidence_id": evidence_id, "claim_id": claim_id, "artifact_id": artifact_id,
                                  "locator": locator, "stance": stance, "batch_id": self.batch_id})
        self.written.append(("evidence", evidence_id))

    def right(self, artifact_id: str, kind: str, decision: str, basis: str, decided_by: str) -> None:
        self._insert("rights", {"artifact_id": artifact_id, "right_kind": kind, "decision": decision, "basis": basis,
                                "decided_by": decided_by, "decided_at": self._now})
        self.written.append(("right", f"{artifact_id}/{kind}"))

    def execute(self, sql: str, params: tuple = ()) -> int:
        """Runs one statement inside this batch, with constraint errors mapped to `StoreError` codes. Used by the
        policy modules in this package (rights, dedup). Returns the number of rows changed."""
        try:
            changed = self._conn.execute(sql, params).rowcount
        except sqlite3.Error as error:
            raise _constraint(error) from error
        self.contents.append((sha256(canonical([sql, list(params)])), changed))
        return changed

    def storage_state(self, artifact_id: str, state: str) -> None:
        """Move an artifact to `approved` or `withdrawn`. A withdrawal is final."""
        if not self.execute("UPDATE artifacts SET storage_state = ? WHERE project_id = ? AND artifact_id = ?",
                            (state, self.project_id, artifact_id)):
            raise StoreError("reference_missing", artifact_id)
        self.written.append(("artifact_state", f"{artifact_id}/{state}"))

    def alias(self, namespace: str, alias: str, entity_kind: str, entity_id: str) -> None:
        self._insert("aliases", {"namespace": namespace, "alias": alias, "entity_kind": entity_kind,
                                 "entity_id": entity_id, "batch_id": self.batch_id})
        self.written.append(("alias", f"{namespace}:{alias}"))


class ProjectStore:
    def __init__(self, conn: sqlite3.Connection, project_id: str):
        self._conn, self.project_id = conn, project_id

    def ensure_project(self, now: str) -> None:
        # Not INSERT OR IGNORE: that would also ignore the CHECK on project_id and silently accept a bad identifier.
        if not self._conn.execute("SELECT 1 FROM projects WHERE project_id = ?", (self.project_id,)).fetchone():
            self._conn.execute("INSERT INTO projects (project_id, created_at) VALUES (?, ?)", (self.project_id, now))

    def batch_for_input(self, input_sha256: str) -> tuple[str, str] | None:
        row = self._conn.execute("SELECT batch_id, state FROM batches WHERE project_id = ? AND input_sha256 = ?",
                                 (self.project_id, input_sha256)).fetchone()
        return (row[0], row[1]) if row else None

    @contextlib.contextmanager
    def batch(self, batch_id: str, *, source: str, source_revision: str, input_sha256: str, now: str) -> Iterator[Writer]:
        """One all-or-nothing batch. Raises `batch_duplicate` if these input bytes were already committed."""
        conn = self._conn
        if not isinstance(batch_id, str) or not 1 <= len(batch_id) <= MAX_BATCH_ID:
            raise StoreError("value_invalid", f"batch_id needs 1 to {MAX_BATCH_ID} characters")
        conn.execute("BEGIN IMMEDIATE")
        try:
            existing = conn.execute("SELECT batch_id FROM batches WHERE project_id = ? AND input_sha256 = ?",
                                    (self.project_id, input_sha256)).fetchone()
            if existing:
                raise StoreError("batch_duplicate", f"input already imported as batch {existing[0]}")
            try:
                conn.execute("INSERT INTO batches (project_id, batch_id, source, source_revision, input_sha256, state, "
                             "created_at) VALUES (?, ?, ?, ?, ?, 'staged', ?)",
                             (self.project_id, batch_id, source, source_revision, input_sha256, now))
            except sqlite3.Error as error:
                raise _constraint(error) from error
            writer = Writer(conn, self.project_id, batch_id, now)
            yield writer
            conn.execute("UPDATE batches SET state = 'committed' WHERE project_id = ? AND batch_id = ?",
                         (self.project_id, batch_id))
            payload = sha256(canonical({"batch": batch_id, "input_sha256": input_sha256, "written": writer.written,
                                        "contents": writer.contents}))
            conn.execute("INSERT INTO receipts (project_id, receipt_id, batch_id, kind, subject_id, payload_sha256, "
                         "created_at) VALUES (?, ?, ?, 'batch_committed', ?, ?, ?)",
                         (self.project_id, f"{batch_id}/committed", batch_id, batch_id, payload, now))
            conn.execute("COMMIT")
        except BaseException:
            conn.execute("ROLLBACK")
            raise

    # Reads: always scoped to this project.
    def count(self, table: str) -> int:
        if table not in {"batches", "artifacts", "claims", "evidence", "rights", "aliases", "receipts",
                         "register_resources", "register_evidence", "register_versions", "register_crosswalk",
                         "register_staging", "register_merge_proposals"}:
            raise StoreError("table_unknown", table)
        return self._conn.execute(f"SELECT count(*) FROM {table} WHERE project_id = ?", (self.project_id,)).fetchone()[0]

    def select(self, sql: str, params: tuple = ()) -> list[tuple]:
        """Read-only query. `sql` must filter on `project_id = ?` as its first placeholder, and this project's id is
        passed as that parameter. This only checks that the filter is written. It does not parse the query, so the
        caller must also constrain every joined table."""
        if not sql.lstrip().upper().startswith("SELECT") or "project_id = ?" not in sql:
            raise StoreError("query_unscoped", sql[:60])
        return self._conn.execute(sql, (self.project_id, *params)).fetchall()

    def artifact(self, artifact_id: str) -> dict[str, Any] | None:
        row = self._conn.execute("SELECT artifact_id, sha256, bytes, media_type, storage_state FROM artifacts "
                                 "WHERE project_id = ? AND artifact_id = ?", (self.project_id, artifact_id)).fetchone()
        return dict(zip(("artifact_id", "sha256", "bytes", "media_type", "storage_state"), row)) if row else None

    def resolve_alias(self, namespace: str, alias: str) -> tuple[str, str] | None:
        row = self._conn.execute("SELECT entity_kind, entity_id FROM aliases WHERE project_id = ? AND namespace = ? "
                                 "AND alias = ?", (self.project_id, namespace, alias)).fetchone()
        return (row[0], row[1]) if row else None

    def rights(self, artifact_id: str) -> dict[str, str]:
        return dict(self._conn.execute("SELECT right_kind, decision FROM rights WHERE project_id = ? AND artifact_id = ?",
                                       (self.project_id, artifact_id)).fetchall())

    def receipts(self) -> list[tuple[str, str, str]]:
        return self._conn.execute("SELECT receipt_id, kind, payload_sha256 FROM receipts WHERE project_id = ? "
                                  "ORDER BY receipt_id", (self.project_id,)).fetchall()
