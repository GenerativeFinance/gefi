"""Idempotent ingestion queue with transactional checkpoints and a dead-letter table (#1619, parent #1595).

Contract: `gefi.ci-intel.ingest-queue.v1`.

The queue sits after authentication (#1618) and redaction (#1617). It turns verified, redacted payloads into logical
records, at least once per delivery and exactly once per logical record.

State lives in one SQLite database (the engine D1 uses; see the isolation spec proposed in #1667):
- `messages`: one row per idempotency key (`message_id`), with its payload digest, state (`pending`, `done`, `dead`),
  attempt count and next attempt time.
- `records`: the logical records, keyed by `(project, record_key)`. The key comes from the record's content (for
  example revision + artifact digest + test id), so two deliveries of the same evidence produce one record.
- `checkpoints`: one row per project: how many messages were committed and which was last.
- `dead_letters`: messages that exhausted their retries or are poison.
- `audit`: an append-only log of every transition. Triggers refuse `UPDATE` and `DELETE` on it.

Processing (`process_one`):
1. Read the oldest due `pending` message (no lock).
2. Run the handler on its payload **outside** any transaction. The handler must be a pure function of the payload:
   it returns records and has no side effects. It may raise `Retryable` or `Poison`.
3. In one `BEGIN IMMEDIATE` transaction: check the message is still `pending` with the same attempt count (another
   worker may have finished it), insert the records, advance the checkpoint, mark the message `done`, append to the
   audit log, then commit. A crash anywhere before the commit leaves no trace; the message is simply processed again.

Failure handling:
- `Retryable` (and any unexpected exception) schedules a retry after `backoff(attempt)`. When `max_attempts` is
  reached the message is dead-lettered with reason `retries_exhausted`.
- `Poison`, a handler result that is not a list of valid records, or a record that conflicts with an existing record
  of the same key but different content, dead-letters the message at once.
- `replay_dead_letter` lets a named operator return a dead message to `pending`, with a reason. The replay is written
  to the audit log in the same transaction.

Stdlib only. Python 3.11 or later.
"""
from __future__ import annotations

import dataclasses
import hashlib
import json
import re
import sqlite3
import threading
from typing import Callable, Iterable

from . import sqlite_store
from .redaction import Redactor

CONTRACT = "gefi.ci-intel.ingest-queue.v1"

REASONS = frozenset({
    "config_invalid", "message_id_invalid", "project_invalid", "payload_too_large", "payload_invalid",
    "idempotency_conflict", "not_dead", "actor_invalid", "reason_invalid", "store_unavailable",
})
DEAD_REASONS = frozenset({"retries_exhausted", "poison", "handler_output_invalid", "record_conflict", "worker_lost"})

MESSAGE_ID = re.compile(r"^[A-Za-z0-9._:-]{1,128}\Z")
PROJECT = re.compile(r"^[a-z0-9][a-z0-9.-]{0,62}\Z")
RECORD_KEY = re.compile(r"^[A-Za-z0-9._:/-]{1,256}\Z")
ACTOR = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._@-]{0,99}\Z")
ERROR_CODE = re.compile(r"^[a-z][a-z0-9_]{0,63}\Z")

SCHEMA = """
CREATE TABLE IF NOT EXISTS messages (
  message_id TEXT PRIMARY KEY, project TEXT NOT NULL, payload BLOB NOT NULL, payload_sha256 TEXT NOT NULL,
  state TEXT NOT NULL CHECK (state IN ('pending', 'done', 'dead')), attempts INTEGER NOT NULL DEFAULT 0,
  next_attempt_at INTEGER NOT NULL, last_error TEXT, enqueued_at INTEGER NOT NULL, updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS messages_due ON messages (state, next_attempt_at, enqueued_at);
CREATE TABLE IF NOT EXISTS records (
  project TEXT NOT NULL, record_key TEXT NOT NULL, body TEXT NOT NULL, body_sha256 TEXT NOT NULL,
  message_id TEXT NOT NULL, created_at INTEGER NOT NULL, PRIMARY KEY (project, record_key)
) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS checkpoints (
  project TEXT PRIMARY KEY, committed INTEGER NOT NULL, last_message_id TEXT NOT NULL, updated_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS dead_letters (
  message_id TEXT PRIMARY KEY, project TEXT NOT NULL, reason TEXT NOT NULL, attempts INTEGER NOT NULL,
  dead_at INTEGER NOT NULL, replays INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS handler_starts (
  start_id INTEGER PRIMARY KEY AUTOINCREMENT, message_id TEXT NOT NULL, started_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS handler_starts_by_message ON handler_starts (message_id, started_at);
CREATE TABLE IF NOT EXISTS audit (
  seq INTEGER PRIMARY KEY AUTOINCREMENT, at INTEGER NOT NULL, actor TEXT NOT NULL, action TEXT NOT NULL,
  message_id TEXT NOT NULL, detail TEXT NOT NULL
);
CREATE TRIGGER IF NOT EXISTS audit_no_update BEFORE UPDATE ON audit BEGIN SELECT RAISE(ABORT, 'audit is append-only'); END;
CREATE TRIGGER IF NOT EXISTS audit_no_delete BEFORE DELETE ON audit BEGIN SELECT RAISE(ABORT, 'audit is append-only'); END;
"""


class QueueRefused(Exception):
    """`reason` is one of `REASONS`. Never carries payload content."""

    def __init__(self, reason: str, detail: str | None = None):
        assert reason in REASONS, reason
        super().__init__(reason if detail is None else f"{reason}: {detail}")
        self.reason, self.detail = reason, detail


class Retryable(Exception):
    """Raised by a handler for a transient failure. `code` is a short machine-readable reason, stored for operators."""

    def __init__(self, code: str = "transient"):
        super().__init__(code)
        self.code = code if ERROR_CODE.match(code) else "transient"


class Poison(Exception):
    """Raised by a handler for a payload that can never succeed. The message is dead-lettered at once."""

    def __init__(self, code: str = "poison"):
        super().__init__(code)
        self.code = code if ERROR_CODE.match(code) else "poison"


@dataclasses.dataclass(frozen=True)
class Record:
    key: str
    body: dict


Handler = Callable[[str, bytes], Iterable[Record]]
"""`handler(project, payload) -> records`. Pure: no I/O, no side effects."""


@dataclasses.dataclass(frozen=True)
class Config:
    max_attempts: int = 5
    backoff_base: int = 30
    backoff_cap: int = 3600
    max_payload_bytes: int = 4 * 1024 * 1024
    handler_lease: int = 900  # seconds after which a started handler with no outcome counts as a lost worker

    def __post_init__(self):
        values = (self.max_attempts, self.backoff_base, self.backoff_cap, self.max_payload_bytes,
                  self.handler_lease)
        if any(not isinstance(v, int) or isinstance(v, bool) or v <= 0 for v in values) \
                or self.backoff_cap < self.backoff_base:
            raise QueueRefused("config_invalid")

    def backoff(self, attempt: int) -> int:
        """Seconds to wait after failed attempt number `attempt` (1-based): base * 2^(attempt-1), capped."""
        return min(self.backoff_cap, self.backoff_base * 2 ** (attempt - 1))


def _canonical(body: dict) -> str:
    return json.dumps(body, sort_keys=True, separators=(",", ":"), ensure_ascii=False, allow_nan=False)


class Queue:
    def __init__(self, path: str, config: Config | None = None, crash_hook: Callable[[str], None] | None = None):
        """`crash_hook(point)` exists for crash-recovery tests only: it is called at named points inside the commit
        transaction (`after_records`, `after_checkpoint`) and the enqueue transaction (`after_enqueue`), and may
        kill the process."""
        self.path, self.config = path, config or Config()
        self._crash_hook = crash_hook or (lambda point: None)
        self._local = threading.local()
        try:
            self._db().executescript(SCHEMA)
        except sqlite3.Error:
            raise QueueRefused("store_unavailable") from None

    # --- connection -------------------------------------------------------------------------------------------------
    def _db(self) -> sqlite3.Connection:
        db = getattr(self._local, "db", None)
        if db is None:
            db = sqlite_store.connect(self.path)
            db.execute("PRAGMA foreign_keys=ON")
            self._local.db = db
        return db

    def close(self) -> None:
        db = getattr(self._local, "db", None)
        if db is not None:
            db.close()
            self._local.db = None

    def _transaction(self):
        return _Transaction(self._db())

    @staticmethod
    def _audit(db, now: int, actor: str, action: str, message_id: str, detail: str = "") -> None:
        db.execute("INSERT INTO audit (at, actor, action, message_id, detail) VALUES (?, ?, ?, ?, ?)",
                   (now, actor, action, message_id, detail))

    # --- producer side ----------------------------------------------------------------------------------------------
    def enqueue(self, message_id: str, project: str, payload: bytes, now: int,
                within: Callable[[sqlite3.Connection], None] | None = None) -> str:
        """Returns `enqueued` or `duplicate`. The same id with a different payload is refused, never overwritten.

        `within(db)` runs first in the same transaction. If it raises, nothing is written; if the message is refused,
        what `within` wrote is rolled back too."""
        if not isinstance(message_id, str) or not MESSAGE_ID.match(message_id):
            raise QueueRefused("message_id_invalid")
        if not isinstance(project, str) or not PROJECT.match(project):
            raise QueueRefused("project_invalid")
        if not isinstance(payload, (bytes, bytearray)):
            raise QueueRefused("payload_invalid")
        if len(payload) > self.config.max_payload_bytes:
            raise QueueRefused("payload_too_large")
        digest = hashlib.sha256(payload).hexdigest()
        with self._transaction() as db:
            if within is not None:
                within(db.db)
            row = db.execute("SELECT project, payload_sha256 FROM messages WHERE message_id = ?",
                             (message_id,)).fetchone()
            if row is not None:
                if row != (project, digest):
                    raise QueueRefused("idempotency_conflict", message_id)
                self._audit(db, now, "system", "duplicate_delivery", message_id)
                return "duplicate"
            db.execute("INSERT INTO messages (message_id, project, payload, payload_sha256, state, attempts,"
                       " next_attempt_at, enqueued_at, updated_at) VALUES (?, ?, ?, ?, 'pending', 0, ?, ?, ?)",
                       (message_id, project, bytes(payload), digest, now, now, now))
            self._crash_hook("after_enqueue")
            self._audit(db, now, "system", "enqueued", message_id, digest)
            return "enqueued"

    # --- consumer side ----------------------------------------------------------------------------------------------
    def process_one(self, handler: Handler, now: int) -> dict | None:
        """Process the oldest due message. Returns `{message_id, outcome}` or None if nothing is due.

        `outcome` is `done`, `retry_scheduled`, `dead` or `lost_race` (another worker committed it first).
        """
        claimed = self._claim(now)
        if claimed is None:
            return None
        message_id, project, payload, attempts, replays = claimed
        version = (attempts, replays)
        if attempts >= self.config.max_attempts:
            return self._dead(message_id, project, version, attempts, "worker_lost", now)
        attempt = attempts + 1
        try:
            produced = handler(project, bytes(payload))
        except Poison as poison:
            return self._dead(message_id, project, version, attempt, "poison", now, poison.code)
        except Retryable as retry:
            return self._retry(message_id, project, version, attempt, retry.code, now)
        except Exception as error:  # noqa: BLE001 - an unexpected handler error is transient until proven otherwise
            code = "handler_error_" + re.sub(r"[^a-z0-9_]", "", type(error).__name__.lower())[:40]
            return self._retry(message_id, project, version, attempt, code, now)
        bodies = _validated(produced)
        if bodies is None:
            return self._dead(message_id, project, version, attempt, "handler_output_invalid", now)
        return self._commit(message_id, project, version, bodies, now)

    def _claim(self, now: int) -> tuple | None:
        """Pick a due message and record that its handler is starting, before the handler can take the process down.

        A start with no outcome after `handler_lease` was a lost worker and uses up one attempt. At most `max_attempts`
        starts and attempts exist together, and a message with a start in progress comes after one without, so a message
        that kills every worker cannot be retried without bound or hold up the others.
        """
        with self._transaction() as db:
            row = db.execute(
                "SELECT m.message_id, m.project, m.payload, m.attempts, COALESCE(d.replays, 0),"
                " (SELECT COUNT(*) FROM handler_starts s WHERE s.message_id = m.message_id) AS started,"
                " (SELECT COUNT(*) FROM handler_starts s WHERE s.message_id = m.message_id AND s.started_at <= ?) AS lost"
                " FROM messages AS m LEFT JOIN dead_letters AS d ON m.message_id = d.message_id"
                " WHERE m.state = 'pending' AND m.next_attempt_at <= ? AND (m.attempts + started < ? OR lost > 0)"
                " ORDER BY started, m.next_attempt_at, m.enqueued_at, m.message_id LIMIT 1",
                (now - self.config.handler_lease, now, self.config.max_attempts)).fetchone()
            if row is None:
                return None
            message_id, project, payload, attempts, replays, started, lost = row
            if lost:
                attempts = min(attempts + lost, self.config.max_attempts)
                db.execute("DELETE FROM handler_starts WHERE message_id = ? AND started_at <= ?",
                           (message_id, now - self.config.handler_lease))
                db.execute("UPDATE messages SET attempts = ?, last_error = 'worker_lost', updated_at = ? WHERE message_id = ?",
                           (attempts, now, message_id))
                self._audit(db, now, "system", "worker_lost", message_id, f"starts={lost} attempts={attempts}")
            if attempts < self.config.max_attempts:
                db.execute("INSERT INTO handler_starts (message_id, started_at) VALUES (?, ?)", (message_id, now))
            return message_id, project, payload, attempts, replays

    @staticmethod
    def _finished(db, message_id: str) -> None:
        """An outcome was recorded. Any other worker still on this message has lost the race."""
        db.execute("DELETE FROM handler_starts WHERE message_id = ?", (message_id,))

    def _still_ours(self, db, message_id: str, version: tuple[int, int]) -> bool:
        current = db.execute(
            "SELECT m.state, m.attempts, COALESCE(d.replays, 0)"
            " FROM messages AS m LEFT JOIN dead_letters AS d ON m.message_id = d.message_id"
            " WHERE m.message_id = ?", (message_id,)).fetchone()
        return current == ("pending", *version)

    def _commit(self, message_id, project, version, bodies, now) -> dict:
        attempt = version[0] + 1
        with self._transaction() as db:
            if not self._still_ours(db, message_id, version):
                db.rollback_quietly()
                return {"message_id": message_id, "outcome": "lost_race"}
            for key, body in bodies:
                digest = hashlib.sha256(body.encode()).hexdigest()
                existing = db.execute("SELECT body_sha256 FROM records WHERE project = ? AND record_key = ?",
                                      (project, key)).fetchone()
                if existing is None:
                    db.execute("INSERT INTO records (project, record_key, body, body_sha256, message_id, created_at)"
                               " VALUES (?, ?, ?, ?, ?, ?)", (project, key, body, digest, message_id, now))
                elif existing[0] != digest:
                    db.rollback_quietly()
                    return self._dead(message_id, project, version, attempt, "record_conflict", now, key)
            self._crash_hook("after_records")
            db.execute("INSERT INTO checkpoints (project, committed, last_message_id, updated_at) VALUES (?, 1, ?, ?)"
                       " ON CONFLICT (project) DO UPDATE SET committed = committed + 1,"
                       " last_message_id = excluded.last_message_id, updated_at = excluded.updated_at",
                       (project, message_id, now))
            self._crash_hook("after_checkpoint")
            db.execute("UPDATE messages SET state = 'done', attempts = ?, last_error = NULL, updated_at = ?"
                       " WHERE message_id = ?", (attempt, now, message_id))
            self._finished(db, message_id)
            self._audit(db, now, "system", "processed", message_id, str(len(bodies)))
        return {"message_id": message_id, "outcome": "done", "records": len(bodies)}

    def _retry(self, message_id, project, version, attempt, code, now) -> dict:
        if attempt >= self.config.max_attempts:
            return self._dead(message_id, project, version, attempt, "retries_exhausted", now, code)
        with self._transaction() as db:
            if not self._still_ours(db, message_id, version):
                db.rollback_quietly()
                return {"message_id": message_id, "outcome": "lost_race"}
            due = now + self.config.backoff(attempt)
            db.execute("UPDATE messages SET attempts = ?, next_attempt_at = ?, last_error = ?, updated_at = ?"
                       " WHERE message_id = ?", (attempt, due, code, now, message_id))
            self._finished(db, message_id)
            self._audit(db, now, "system", "retry_scheduled", message_id, f"{code} attempt={attempt} due={due}")
        return {"message_id": message_id, "outcome": "retry_scheduled", "attempt": attempt, "next_attempt_at": due}

    def _dead(self, message_id, project, version, attempt, reason, now, code: str | None = None) -> dict:
        assert reason in DEAD_REASONS
        with self._transaction() as db:
            if not self._still_ours(db, message_id, version):
                db.rollback_quietly()
                return {"message_id": message_id, "outcome": "lost_race"}
            db.execute("UPDATE messages SET state = 'dead', attempts = ?, last_error = ?, updated_at = ?"
                       " WHERE message_id = ?", (attempt, reason, now, message_id))
            db.execute("INSERT INTO dead_letters (message_id, project, reason, attempts, dead_at) VALUES (?, ?, ?, ?, ?)"
                       " ON CONFLICT (message_id) DO UPDATE SET reason = excluded.reason,"
                       " attempts = excluded.attempts, dead_at = excluded.dead_at",
                       (message_id, project, reason, attempt, now))
            self._finished(db, message_id)
            detail = reason if code is None else f"{reason} {code}"
            self._audit(db, now, "system", "dead_lettered", message_id, detail)
        return {"message_id": message_id, "outcome": "dead", "reason": reason, "attempts": attempt}

    # --- operators --------------------------------------------------------------------------------------------------
    def dead_letters(self) -> list[dict]:
        rows = self._db().execute("SELECT message_id, project, reason, attempts, dead_at, replays FROM dead_letters"
                                  " WHERE message_id IN (SELECT message_id FROM messages WHERE state = 'dead')"
                                  " ORDER BY dead_at, message_id").fetchall()
        return [dict(zip(("message_id", "project", "reason", "attempts", "dead_at", "replays"), row)) for row in rows]

    def replay_dead_letter(self, message_id: str, actor: str, reason: str, now: int) -> dict:
        """Return a dead message to `pending` with a fresh attempt budget. Audited in the same transaction."""
        if not isinstance(actor, str) or not ACTOR.match(actor) or actor == "system":
            raise QueueRefused("actor_invalid")
        if not isinstance(reason, str) or not 8 <= len(reason.strip()) <= 500 or "\n" in reason:
            raise QueueRefused("reason_invalid")
        if Redactor().scan(reason) or Redactor().scan(actor):  # the audit log cannot be corrected afterwards
            raise QueueRefused("reason_invalid")
        with self._transaction() as db:
            state = db.execute("SELECT state FROM messages WHERE message_id = ?", (message_id,)).fetchone()
            if state != ("dead",):
                raise QueueRefused("not_dead", message_id if isinstance(message_id, str) else None)
            db.execute("UPDATE messages SET state = 'pending', attempts = 0, next_attempt_at = ?, last_error = NULL,"
                       " updated_at = ? WHERE message_id = ?", (now, now, message_id))
            db.execute("UPDATE dead_letters SET replays = replays + 1 WHERE message_id = ?", (message_id,))
            self._audit(db, now, actor, "replayed", message_id, reason.strip())
        return {"message_id": message_id, "outcome": "replayed"}

    # --- read side --------------------------------------------------------------------------------------------------
    def snapshot(self) -> dict:
        """Counts and checkpoints, for evidence and tests. No payload or record content."""
        db = self._db()
        states = dict(db.execute("SELECT state, COUNT(*) FROM messages GROUP BY state").fetchall())
        return {
            "contract": CONTRACT,
            "messages": {s: states.get(s, 0) for s in ("pending", "done", "dead")},
            "records": db.execute("SELECT COUNT(*) FROM records").fetchone()[0],
            "checkpoints": {p: {"committed": c, "last_message_id": m} for p, c, m in
                            db.execute("SELECT project, committed, last_message_id FROM checkpoints ORDER BY project")},
            "dead_letters": db.execute("SELECT COUNT(*) FROM dead_letters d JOIN messages m USING (message_id)"
                                       " WHERE m.state = 'dead'").fetchone()[0],
            "audit_entries": db.execute("SELECT COUNT(*) FROM audit").fetchone()[0],
        }

    def audit_log(self) -> list[tuple]:
        return self._db().execute("SELECT seq, at, actor, action, message_id, detail FROM audit ORDER BY seq").fetchall()


def _validated(produced) -> list[tuple[str, str]] | None:
    """`[(record_key, canonical body)]`, or None if the handler output is not a list of valid, distinct records."""
    if not isinstance(produced, (list, tuple)):
        return None
    bodies = []
    for record in produced:
        if not isinstance(record, Record) or not isinstance(record.key, str) or not RECORD_KEY.match(record.key) \
                or not isinstance(record.body, dict):
            return None
        try:
            body = _canonical(record.body)
            body.encode("utf-8")  # an unpaired surrogate has no UTF-8 form
            bodies.append((record.key, body))
        except (ValueError, TypeError, RecursionError):
            return None
    if len({key for key, _ in bodies}) != len(bodies):
        return None
    return bodies


class _Transaction:
    """`BEGIN IMMEDIATE` ... `COMMIT`, rolled back on any exception (including a simulated crash)."""

    def __init__(self, db: sqlite3.Connection):
        self.db, self.done = db, False

    def __enter__(self):
        try:
            self.db.execute("BEGIN IMMEDIATE")
        except sqlite3.Error:
            raise QueueRefused("store_unavailable")
        return self

    def execute(self, *args):
        return self.db.execute(*args)

    def rollback_quietly(self):
        if self.db.in_transaction:
            self.db.execute("ROLLBACK")
        self.done = True

    def __exit__(self, kind, error, traceback):
        if self.done:
            return False
        if kind is None:
            try:
                self.db.execute("COMMIT")
            except sqlite3.Error:
                self.rollback_quietly()
                raise QueueRefused("store_unavailable")
            return False
        if self.db.in_transaction:
            self.db.execute("ROLLBACK")
        if issubclass(kind, sqlite3.Error):
            raise QueueRefused("store_unavailable") from error
        return False
