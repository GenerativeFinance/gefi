"""Forward-only migration runner for the intelligence metadata store (GEFI-INT-04.01, #1620).

It applies `migrations/NNNN_name.sql` in order to a SQLite connection. D1 runs the same dialect, so SQLite is the
local stand-in. Each migration is one transaction: a failure part way through leaves no table, row or ledger entry
behind. The ledger records each file's SHA-256. The runner refuses, with no write:
  - a migration file changed after it was applied (`migration_edited`);
  - a database that records a migration this code does not have (`migration_unknown`), i.e. a downgrade;
  - numbering with a gap or a duplicate (`migration_sequence_invalid`).
There is no down migration. Rollback means restoring a snapshot (#1624).
"""
from __future__ import annotations

import hashlib
import re
import sqlite3
from dataclasses import dataclass
from pathlib import Path

SCHEMA = "gefi.intel-store.v1"
MIGRATIONS = Path(__file__).resolve().parent / "migrations"
_NAME = re.compile(r"^(\d{4})_([a-z0-9_]+)\.sql$")
LEDGER = "intel_schema_migrations"


class MigrationError(Exception):
    def __init__(self, code: str, detail: str = ""):
        super().__init__(f"{code}: {detail}" if detail else code)
        self.code = code


@dataclass(frozen=True)
class Migration:
    version: int
    name: str
    sha256: str
    sql: str


def load(folder: Path = MIGRATIONS) -> list[Migration]:
    found = []
    for path in sorted(folder.iterdir()):
        if path.suffix != ".sql":
            continue
        match = _NAME.match(path.name)
        if not match:
            raise MigrationError("migration_sequence_invalid", f"bad file name {path.name}")
        data = path.read_bytes()
        found.append(Migration(int(match.group(1)), match.group(2), hashlib.sha256(data).hexdigest(), data.decode("utf-8")))
    versions = [m.version for m in found]
    if versions != list(range(1, len(found) + 1)):
        raise MigrationError("migration_sequence_invalid", f"versions {versions}")
    return found


def statements(sql: str) -> list[str]:
    """Splits a script into complete statements; trigger bodies with inner semicolons stay whole."""
    out, buffer = [], ""
    for line in sql.splitlines(keepends=True):
        if not buffer and (not line.strip() or line.lstrip().startswith("--")):
            continue
        buffer += line
        if sqlite3.complete_statement(buffer):
            out.append(buffer.strip())
            buffer = ""
    if buffer.strip():
        raise MigrationError("migration_incomplete_statement", buffer.strip()[:80])
    return out


def connect(path: str = ":memory:") -> sqlite3.Connection:
    """A connection with the D1 defaults this schema relies on: foreign keys enforced, explicit transactions."""
    conn = sqlite3.connect(path, isolation_level=None)
    conn.execute("PRAGMA foreign_keys = ON")
    return conn


def _ledger(conn: sqlite3.Connection) -> dict[int, tuple[str, str]]:
    conn.execute(f"CREATE TABLE IF NOT EXISTS {LEDGER} (version INTEGER PRIMARY KEY, name TEXT NOT NULL, "
                 "sha256 TEXT NOT NULL, applied_at TEXT NOT NULL) STRICT")
    return {v: (n, s) for v, n, s in conn.execute(f"SELECT version, name, sha256 FROM {LEDGER}")}


def migrate(conn: sqlite3.Connection, migrations: list[Migration] | None = None, *, now: str = "1970-01-01T00:00:00Z") -> list[int]:
    """Apply pending migrations, using savepoints when the caller has an open transaction."""
    migrations = load() if migrations is None else migrations
    known = {m.version: m for m in migrations}
    applied = _ledger(conn)
    for version, (name, digest) in applied.items():
        if version not in known:
            raise MigrationError("migration_unknown", f"database has {version:04d}_{name}")
        if known[version].sha256 != digest:
            raise MigrationError("migration_edited", f"{version:04d}_{name} changed after it was applied")
    done = []
    nested = conn.in_transaction
    for migration in migrations:
        if migration.version in applied:
            continue
        conn.execute("SAVEPOINT intel_migration" if nested else "BEGIN IMMEDIATE")
        try:
            # Another runner may have applied it while this one waited for the write lock.
            earlier = conn.execute(f"SELECT sha256 FROM {LEDGER} WHERE version = ?", (migration.version,)).fetchone()
            if earlier:
                if earlier[0] != migration.sha256:
                    raise MigrationError("migration_edited", f"{migration.version:04d}_{migration.name} differs from the applied file")
                conn.execute("RELEASE intel_migration" if nested else "COMMIT")
                continue
            for statement in statements(migration.sql):
                conn.execute(statement)
            conn.execute(f"INSERT INTO {LEDGER} (version, name, sha256, applied_at) VALUES (?, ?, ?, ?)",
                         (migration.version, migration.name, migration.sha256, now))
            conn.execute("RELEASE intel_migration" if nested else "COMMIT")
        except BaseException:
            if nested:
                conn.execute("ROLLBACK TO intel_migration")
                conn.execute("RELEASE intel_migration")
            else:
                conn.execute("ROLLBACK")
            raise
        done.append(migration.version)
    return done


def schema_digest(conn: sqlite3.Connection) -> str:
    """SHA-256 over the normalized schema (tables, indexes, triggers), for replay and restore comparison."""
    rows = conn.execute("SELECT type, name, sql FROM sqlite_master WHERE sql IS NOT NULL AND name NOT LIKE 'sqlite_%' "
                        "ORDER BY type, name").fetchall()
    text = "\n".join(f"{t}\t{n}\t{' '.join(s.split())}" for t, n, s in rows)
    return hashlib.sha256(text.encode("utf-8")).hexdigest()
