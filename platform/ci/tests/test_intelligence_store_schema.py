"""Fixtures for the intelligence metadata schema and migrations (GEFI-INT-04.01, #1620). Run from `platform/ci`:

    python3 -m unittest tests.test_intelligence_store_schema

SQLite stands in for the isolated `gefi-intel-metadata` D1 database. No Cloudflare resource is used.
Expected values are written out by hand below, not computed from the code under test.
"""
import shutil
import sqlite3
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from intelligence.store import metadata as md  # noqa: E402
from intelligence.store import migrate as mg  # noqa: E402

NOW = "2026-12-19T00:00:00Z"
D1 = "a" * 64
D2 = "b" * 64
EXPECTED_TABLES = {"projects", "batches", "artifacts", "claims", "evidence", "rights", "aliases", "receipts",
                   "intel_schema_migrations", "rights_history", "artifact_sources", "dedup_candidates",
                   "register_resources", "register_evidence", "register_versions", "register_crosswalk",
                   "register_staging", "register_merge_proposals"}


_OPEN = []


def tearDownModule():
    for conn in _OPEN:
        conn.close()


def fresh():
    conn = mg.connect()
    _OPEN.append(conn)
    mg.migrate(conn, now=NOW)
    return conn


def seeded(conn, project="alpha", batch="b1", digest="1" * 64):
    store = md.ProjectStore(conn, project)
    store.ensure_project(NOW)
    with store.batch(batch, source="test", source_revision="r1", input_sha256=digest, now=NOW) as w:
        w.artifact("art-1", D1, 10, "application/pdf")
        w.claim("claim-1", "Revenue grew.")
        w.evidence("ev-1", "claim-1", "art-1", "p.3", "supports")
    return store


class Migrations(unittest.TestCase):
    def test_fresh_database_gets_every_table_and_a_ledger_row(self):
        conn = mg.connect()
        self.addCleanup(conn.close)
        self.assertEqual(mg.migrate(conn, now=NOW), [1, 2, 3, 4, 5])
        tables = {r[0] for r in conn.execute("SELECT name FROM sqlite_master WHERE type = 'table'")}
        self.assertEqual(tables, EXPECTED_TABLES)
        self.assertEqual(conn.execute("SELECT version, name FROM intel_schema_migrations").fetchall(),
                         [(1, "intelligence_metadata"), (2, "rights_history_and_dedup"),
                          (3, "master_register"), (4, "register_evidence_unlinked"),
                          (5, "register_merge_proposals")])

    def test_replay_is_a_no_op_and_two_fresh_builds_have_the_same_schema(self):
        conn = fresh()
        before = mg.schema_digest(conn)
        self.assertEqual(mg.migrate(conn, now=NOW), [])
        self.assertEqual(mg.schema_digest(conn), before)
        self.assertEqual(mg.schema_digest(fresh()), before)

    def test_an_edited_applied_migration_is_refused_with_no_write(self):
        conn = fresh()
        edited = [mg.Migration(m.version, m.name, "0" * 64, m.sql) for m in mg.load()]
        with self.assertRaises(mg.MigrationError) as caught:
            mg.migrate(conn, edited, now=NOW)
        self.assertEqual(caught.exception.code, "migration_edited")

    def test_a_database_at_0001_upgrades_forward_to_the_same_schema_as_a_fresh_build(self):
        conn = mg.connect()
        self.addCleanup(conn.close)
        self.assertEqual(mg.migrate(conn, mg.load()[:1], now=NOW), [1])
        seeded(conn)
        self.assertEqual(mg.migrate(conn, now=NOW), [2, 3, 4, 5])
        self.assertEqual(mg.schema_digest(conn), mg.schema_digest(fresh()))
        self.assertEqual(md.ProjectStore(conn, "alpha").count("evidence"), 1)

    def test_a_database_newer_than_the_code_is_refused(self):
        conn = fresh()
        conn.execute("INSERT INTO intel_schema_migrations VALUES (99, 'future', ?, ?)", ("f" * 64, NOW))
        with self.assertRaises(mg.MigrationError) as caught:
            mg.migrate(conn, now=NOW)
        self.assertEqual(caught.exception.code, "migration_unknown")

    def test_a_gap_in_numbering_is_refused(self):
        folder = Path(tempfile.mkdtemp())
        self.addCleanup(shutil.rmtree, folder)
        shutil.copy(mg.MIGRATIONS / "0001_intelligence_metadata.sql", folder)
        (folder / "0003_skipped.sql").write_text("CREATE TABLE x (a INTEGER);\n")
        with self.assertRaises(mg.MigrationError) as caught:
            mg.load(folder)
        self.assertEqual(caught.exception.code, "migration_sequence_invalid")

    def test_a_migration_that_fails_part_way_leaves_nothing_behind(self):
        conn = fresh()
        broken = mg.load() + [mg.Migration(6, "broken", "c" * 64,
                                           "CREATE TABLE half_done (a INTEGER);\nINSERT INTO no_such_table VALUES (1);\n")]
        with self.assertRaises(sqlite3.OperationalError):
            mg.migrate(conn, broken, now=NOW)
        tables = {r[0] for r in conn.execute("SELECT name FROM sqlite_master WHERE type = 'table'")}
        self.assertNotIn("half_done", tables)
        self.assertEqual(conn.execute("SELECT max(version) FROM intel_schema_migrations").fetchone()[0], 5)

    def test_the_sql_file_has_no_transaction_statements_for_d1(self):
        for migration in mg.load():
            for statement in mg.statements(migration.sql):
                self.assertNotRegex(statement.split()[0].upper(), r"^(BEGIN|COMMIT|ROLLBACK|PRAGMA)$", statement[:40])

    def test_foreign_keys_are_enforced_on_the_connection(self):
        self.assertEqual(fresh().execute("PRAGMA foreign_keys").fetchone()[0], 1)


class Orphans(unittest.TestCase):
    def setUp(self):
        self.conn = fresh()
        self.store = seeded(self.conn)

    def write(self, fn, digest="9" * 64):
        with self.store.batch("b-x", source="test", source_revision="r1", input_sha256=digest, now=NOW) as w:
            fn(w)

    def test_evidence_for_a_missing_claim_or_artifact_is_rejected(self):
        for claim, artifact in (("claim-missing", "art-1"), ("claim-1", "art-missing")):
            with self.assertRaises(md.StoreError) as caught:
                self.write(lambda w: w.evidence("ev-orphan", claim, artifact, "p.1", "supports"))
            self.assertEqual(caught.exception.code, "reference_missing")
        self.assertEqual(self.store.count("evidence"), 1)

    def test_a_right_or_alias_without_its_target_is_rejected(self):
        with self.assertRaises(md.StoreError) as caught:
            self.write(lambda w: w.right("art-missing", "storage", "granted", "licence", "reviewer"))
        self.assertEqual(caught.exception.code, "reference_missing")
        with self.assertRaises(md.StoreError) as caught:
            self.write(lambda w: w.alias("register", "R-0001", "artifact", "art-missing"))
        self.assertEqual(caught.exception.code, "alias_target_missing")

    def test_a_row_naming_an_unknown_batch_is_rejected_even_bypassing_the_layer(self):
        with self.assertRaises(sqlite3.IntegrityError):
            self.conn.execute("INSERT INTO claims VALUES ('alpha', 'c-raw', 'x', 'asserted', 'no-such-batch')")

    def test_invalid_values_are_refused_by_checks(self):
        for fn in (lambda w: w.artifact("art-bad", "NOT-HEX" + "0" * 57, 1, "text/plain"),
                   lambda w: w.artifact("art-bad", D2, -1, "text/plain"),
                   lambda w: w.right("art-1", "resale", "granted", "x", "y"),
                   lambda w: w.evidence("ev-bad", "claim-1", "art-1", "p.1", "maybe")):
            with self.assertRaises(md.StoreError) as caught:
                self.write(fn)
            self.assertEqual(caught.exception.code, "value_invalid")


class Transactions(unittest.TestCase):
    def test_an_interrupted_batch_leaves_no_rows_no_batch_and_no_receipt(self):
        conn = fresh()
        store = md.ProjectStore(conn, "alpha")
        store.ensure_project(NOW)
        with self.assertRaises(RuntimeError):
            with store.batch("b1", source="test", source_revision="r1", input_sha256="1" * 64, now=NOW) as w:
                w.artifact("art-1", D1, 10, "application/pdf")
                w.claim("claim-1", "Revenue grew.")
                raise RuntimeError("connection lost")
        for table in ("batches", "artifacts", "claims", "receipts"):
            self.assertEqual(store.count(table), 0, table)
        # The same input can be retried after the failure, and it commits once.
        seeded(conn)
        self.assertEqual((store.count("batches"), store.count("artifacts"), store.count("receipts")), (1, 1, 1))

    def test_a_constraint_failure_mid_batch_rolls_back_earlier_rows(self):
        conn = fresh()
        store = md.ProjectStore(conn, "alpha")
        store.ensure_project(NOW)
        with self.assertRaises(md.StoreError):
            with store.batch("b1", source="test", source_revision="r1", input_sha256="1" * 64, now=NOW) as w:
                w.artifact("art-1", D1, 10, "application/pdf")
                w.evidence("ev-1", "claim-missing", "art-1", "p.1", "supports")
        self.assertEqual(store.count("artifacts"), 0)

    def test_the_same_input_bytes_cannot_be_committed_twice(self):
        conn = fresh()
        store = seeded(conn)
        with self.assertRaises(md.StoreError) as caught:
            with store.batch("b2", source="test", source_revision="r1", input_sha256="1" * 64, now=NOW):
                pass
        self.assertEqual(caught.exception.code, "batch_duplicate")
        self.assertEqual(store.count("batches"), 1)

    def test_receipts_and_aliases_cannot_be_changed_or_removed(self):
        conn = fresh()
        store = seeded(conn)
        with store.batch("b2", source="test", source_revision="r1", input_sha256="2" * 64, now=NOW) as w:
            w.alias("register", "R-0001", "artifact", "art-1")
        for sql, code in (("UPDATE receipts SET payload_sha256 = ?", "receipt_append_only"),
                          ("DELETE FROM receipts WHERE ? IS NOT NULL", "receipt_append_only"),
                          ("UPDATE aliases SET entity_id = ?", "alias_immutable"),
                          ("DELETE FROM aliases WHERE ? IS NOT NULL", "alias_immutable"),
                          ("UPDATE artifacts SET sha256 = ?", "artifact_identity_immutable")):
            with self.assertRaises(sqlite3.IntegrityError) as caught:
                conn.execute(sql, ("c" * 64,))
            self.assertIn(code, str(caught.exception))
        self.assertEqual(store.resolve_alias("register", "R-0001"), ("artifact", "art-1"))

    def test_the_commit_receipt_binds_the_written_rows(self):
        store = seeded(fresh())
        expected = md.sha256(md.canonical({"batch": "b1", "input_sha256": "1" * 64, "written": [
            ["artifact", "art-1"], ["claim", "claim-1"], ["evidence", "ev-1"]]}))
        self.assertEqual(store.receipts(), [("b1/committed", "batch_committed", expected)])


class ProjectIsolation(unittest.TestCase):
    def setUp(self):
        self.conn = fresh()
        self.alpha = seeded(self.conn, "alpha")
        self.beta = md.ProjectStore(self.conn, "beta")
        self.beta.ensure_project(NOW)

    def test_another_project_cannot_reference_alphas_rows(self):
        cases = (
            (lambda w: w.evidence("ev-x", "claim-1", "art-1", "p.1", "supports"), "reference_missing"),
            (lambda w: w.right("art-1", "storage", "granted", "x", "y"), "reference_missing"),
            (lambda w: w.alias("register", "R-0001", "artifact", "art-1"), "alias_target_missing"),
        )
        for i, (fn, code) in enumerate(cases):
            with self.assertRaises(md.StoreError) as caught:
                with self.beta.batch(f"b{i}", source="test", source_revision="r1", input_sha256=f"{i}" * 64, now=NOW) as w:
                    fn(w)
            self.assertEqual(caught.exception.code, code)

    def test_composite_keys_block_cross_project_references_even_with_raw_sql(self):
        self.conn.execute("INSERT INTO batches VALUES ('beta', 'raw', 's', 'r', ?, 'staged', ?)", ("e" * 64, NOW))
        self.conn.execute("INSERT INTO claims VALUES ('beta', 'claim-b', 'x', 'asserted', 'raw')")
        with self.assertRaises(sqlite3.IntegrityError):
            self.conn.execute("INSERT INTO evidence VALUES ('beta', 'ev-raw', 'claim-b', 'art-1', 'p', 'supports', 'raw')")

    def test_reads_and_counts_see_only_their_own_project(self):
        self.assertIsNotNone(self.alpha.artifact("art-1"))
        self.assertIsNone(self.beta.artifact("art-1"))
        self.assertEqual((self.alpha.count("evidence"), self.beta.count("evidence")), (1, 0))
        self.assertEqual(self.beta.receipts(), [])

    def test_the_same_identifiers_and_bytes_may_exist_independently_in_two_projects(self):
        seeded(self.conn, "beta")
        self.assertEqual(self.alpha.artifact("art-1")["sha256"], self.beta.artifact("art-1")["sha256"])
        self.assertEqual((self.alpha.count("artifacts"), self.beta.count("artifacts")), (1, 1))

    def test_project_ids_are_restricted(self):
        for bad in ("Alpha", "a/b", "", "x" * 65):
            with self.assertRaises(sqlite3.IntegrityError):
                md.ProjectStore(self.conn, bad).ensure_project(NOW)


if __name__ == "__main__":
    unittest.main()
