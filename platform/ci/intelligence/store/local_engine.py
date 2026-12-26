"""Run the metadata schema and the blob store on the local Workers runtime, next to SQLite and the mock (#1620, #1621).

SQLite stands in for D1, and `MemoryBucket` for R2, in the unit tests. This check runs the same work on the D1 and R2
code of `workerd`, which wrangler's own local mode uses:

- every migration, each as one D1 batch, then the same schema digest as SQLite;
- every statement in `fixtures/store/engine-probes.json`, whose expected result was written by hand, on both engines, then
  the same rows in every table;
- `BlobStore` itself over an R2 bucket: create-only writes, checksum refusal, deduplication and racing writers.

It uses no account, credential or network, and keeps nothing on disk. It is not evidence about a provisioned database or
bucket: access policy, size limits, replication and live concurrency are not covered.

    cd platform && python3 ci/intelligence/store/local_engine.py --out receipt.json      # needs `pnpm install`

Nothing here runs in CI. `test_intelligence_store_local_engine.py` runs the probes on SQLite there and refuses a retained
receipt that was made from other migrations, probes or code.
"""
import argparse
import base64
import hashlib
import itertools
import json
import os
from pathlib import Path
import subprocess
import sys

if __package__ in (None, ""):
    sys.path.insert(0, str(Path(__file__).resolve().parents[2]))
from intelligence import canonical  # noqa: E402
from intelligence.store import blobstore, metadata, migrate  # noqa: E402

SCHEMA = "gefi.intel-store-local-engine.v1"
HERE = Path(__file__).resolve().parent
PROBES = HERE.parent / "fixtures" / "store" / "engine-probes.json"
RECEIPT = HERE.parent / "fixtures" / "store" / "local-engine-receipt.json"
SOURCES = ("local_engine.mjs", "local_engine.py", "blobstore.py", "metadata.py", "migrate.py")
NOW = "2026-12-24T00:00:00Z"
_SCHEMA_ROWS = ("SELECT type, name, sql FROM sqlite_master WHERE sql IS NOT NULL AND name NOT LIKE 'sqlite_%' "
                "AND name NOT LIKE '_cf_%' ORDER BY type, name")


def inputs_sha256():
    """One digest over everything the receipt depends on, except the pinned runtime, which the receipt names."""
    files = [HERE / name for name in SOURCES] + [PROBES] + sorted((HERE / "migrations").glob("*.sql"))
    return hashlib.sha256(canonical.dumps([[path.name, hashlib.sha256(path.read_bytes()).hexdigest()] for path in files])).hexdigest()


class Engine:
    """The Node bridge. Requests carry an id, so several can be in flight at once."""

    def __init__(self):
        kept = {key: os.environ[key] for key in ("PATH", "HOME", "TMPDIR") if key in os.environ}
        self._process = subprocess.Popen(["node", str(HERE / "local_engine.mjs")], stdin=subprocess.PIPE, stdout=subprocess.PIPE,
                                         text=True, env={**kept, "CLOUDFLARE_CF_FETCH_ENABLED": "false", "WRANGLER_SEND_METRICS": "false"})
        self._ids = itertools.count(1)

    def many(self, requests):
        sent = [{"id": next(self._ids), **request} for request in requests]
        self._process.stdin.write("".join(json.dumps(request) + "\n" for request in sent))
        self._process.stdin.flush()
        replies = {}
        while len(replies) < len(sent):
            line = self._process.stdout.readline()
            if not line:
                raise RuntimeError("the local engine stopped")
            if line.startswith("{"):
                reply = json.loads(line)
                replies[reply["id"]] = reply
        return [replies[request["id"]] for request in sent]

    def one(self, op, **values):
        (reply,) = self.many([{"op": op, **values}])
        if "error" in reply:
            raise EngineError(reply["error"])
        return reply["value"]

    def close(self):
        self._process.stdin.close()
        self._process.wait(timeout=30)


class EngineError(Exception):
    pass


class LocalBucket:
    """`blobstore.Bucket` over the engine's R2."""

    def __init__(self, engine):
        self.engine = engine

    def put(self, key, data, *, only_if_absent, sha256):
        if not only_if_absent:
            raise ValueError("the store writes only new objects")
        try:
            return self.engine.one("put", key=key, data=base64.b64encode(data).decode(), sha256=sha256)
        except EngineError as error:
            raise blobstore.BlobError("checksum_rejected" if "checksum" in str(error) else "store_error", key) from error

    def get(self, key):
        found = self.engine.one("get", key=key)
        return None if found is None else base64.b64decode(found)

    def head(self, key):
        return self.engine.one("head", key=key)


def sqlite_run(conn, sql):
    """Run the statements as one transaction and return `ok` or the store's own error code."""
    conn.execute("BEGIN")
    try:
        for statement in sql:
            conn.execute(statement)
    except Exception as error:  # noqa: BLE001 - classified by the store's own rule
        conn.execute("ROLLBACK")
        return metadata._constraint(error).code
    conn.execute("COMMIT")
    return "ok"


def d1_run(engine, sql):
    try:
        engine.one("batch", statements=[[statement] for statement in sql])
    except EngineError as error:
        return metadata._constraint(error).code
    return "ok"


def rows_digest(tables, read):
    return hashlib.sha256(canonical.dumps([[table, sorted((json.dumps(row) for row in read(table)))] for table in tables])).hexdigest()


def compare_databases(engine, probes):
    conn = migrate.connect()
    migrate.migrate(conn, now=NOW)
    engine.one("batch", statements=[[f"CREATE TABLE {migrate.LEDGER} (version INTEGER PRIMARY KEY, name TEXT NOT NULL, sha256 TEXT NOT NULL, "
                                     "applied_at TEXT NOT NULL) STRICT"]])
    for item in migrate.load():
        engine.one("batch", statements=[*([statement] for statement in migrate.statements(item.sql)),
                                        [f"INSERT INTO {migrate.LEDGER} VALUES (?, ?, ?, ?)", item.version, item.name, item.sha256, NOW]])

    def names(rows):
        return [[kind, name, " ".join(sql.replace(" IF NOT EXISTS", "").split())] for kind, name, sql in rows]
    local = names(conn.execute(_SCHEMA_ROWS).fetchall())
    remote = names((row["type"], row["name"], row["sql"]) for row in engine.one("batch", statements=[[_SCHEMA_ROWS]])[0])
    results = [["seed", "ok", sqlite_run(conn, probes["seed"]), d1_run(engine, probes["seed"])]]
    results += [[probe["name"], probe["expect"], sqlite_run(conn, probe["sql"]), d1_run(engine, probe["sql"])] for probe in probes["probes"]]
    tables = [name for kind, name, _ in local if kind == "table"]
    columns = {table: [row[1] for row in conn.execute(f"PRAGMA table_info({table})")] for table in tables}
    sqlite_rows = rows_digest(tables, lambda table: [list(row) for row in conn.execute(f"SELECT * FROM {table}")])
    d1_rows = rows_digest(tables, lambda table: [[row[column] for column in columns[table]]
                                                 for row in engine.one("batch", statements=[[f"SELECT * FROM {table}"]])[0]])
    broken = engine.one("batch", statements=[["PRAGMA foreign_key_check"]])[0]
    return {"migrations": len(migrate.load()), "schema_objects": len(local), "schema_equal": local == remote,
            "statements": len(results), "as_expected_on_both": sum(expected == a == b for _, expected, a, b in results),
            "differences": [row for row in results if not row[1] == row[2] == row[3]],
            "rows_equal": sqlite_rows == d1_rows, "rows_sha256": d1_rows, "foreign_key_violations": len(broken)}


def check_blobs(engine):
    bucket = LocalBucket(engine)
    store, other = blobstore.BlobStore(bucket, "p1"), blobstore.BlobStore(bucket, "p2")

    def refused(action):
        try:
            action()
        except blobstore.BlobError as error:
            return error.code
        return None
    data = b'{"evidence": 1}'
    first, second = store.receive(data), store.receive(data)
    entry = first.entry
    approved = store.approve(entry, decision_receipt="receipt-1").entry
    raced = hashlib.sha256(b"raced").hexdigest()
    key = blobstore.blob_key("p1", "quarantine", raced)
    race = engine.many([{"op": "put", "key": key, "data": base64.b64encode(b"raced").decode(), "sha256": raced}] * 16)
    damaged = hashlib.sha256(b"intended").hexdigest()
    engine.one("put", key=blobstore.blob_key("p1", "quarantine", damaged), data=base64.b64encode(b"other").decode(),
               sha256=hashlib.sha256(b"other").hexdigest())
    absent = blobstore.ManifestEntry("p1", "approved", "0" * 64, 1)
    return {
        "first write creates": first.created, "same bytes again do not": second.created is False,
        "approved bytes read back": store.read(approved) == data,
        "quarantined bytes are withheld": refused(lambda: store.read(entry)) == "quarantined",
        "wrong checksum is refused by the engine": refused(lambda: bucket.put("k", b"x", only_if_absent=True, sha256="0" * 64)) == "checksum_rejected",
        "nothing is stored after that refusal": bucket.head("k") is None,
        "another project cannot read it": refused(lambda: other.read(approved)) == "cross_project_read",
        "a missing object is an error": refused(lambda: store.read(absent)) == "object_missing",
        "other bytes under a digest are refused": refused(lambda: store.receive(b"intended")) == "existing_object_mismatch",
        "one of 16 racing writers creates": sorted(reply.get("value", "error") for reply in race) == [False] * 15 + [True],
    }


def run():
    probes = json.loads(PROBES.read_text())
    engine = Engine()
    try:
        versions = engine.one("versions")
        database = compare_databases(engine, probes)
        blobs = check_blobs(engine)
    finally:
        engine.close()
    passed = database["schema_equal"] and database["rows_equal"] and not database["differences"] and \
        not database["foreign_key_violations"] and all(blobs.values())
    return {"schema": SCHEMA, "inputs_sha256": inputs_sha256(), "runtime": versions, "database": database, "blobs": blobs, "passed": passed,
            "scope": "local Workers runtime in memory; not a provisioned D1 database or R2 bucket"}


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--out", type=Path)
    args = parser.parse_args()
    receipt = run()
    text = json.dumps(receipt, indent=1, sort_keys=True) + "\n"
    if args.out:
        args.out.write_text(text)
    print(text, end="")
    return 0 if receipt["passed"] else 1


if __name__ == "__main__":
    raise SystemExit(main())
