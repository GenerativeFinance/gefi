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
                   "register_staging", "register_merge_proposals",
                   "ingest_deliveries", "ingest_nonces", "ingest_dead_letters"}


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
        self.assertEqual(mg.migrate(conn, now=NOW), [1, 2, 3, 4, 5, 6, 7])
        tables = {r[0] for r in conn.execute("SELECT name FROM sqlite_master WHERE type = 'table'")}
        self.assertEqual(tables, EXPECTED_TABLES)
        self.assertEqual(conn.execute("SELECT version, name FROM intel_schema_migrations").fetchall(),
                         [(1, "intelligence_metadata"), (2, "rights_history_and_dedup"),
                          (3, "master_register"), (4, "register_evidence_unlinked"),
                          (5, "register_merge_proposals"), (6, "history_cannot_be_replaced"),
                          (7, "ingest_deliveries")])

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
        self.assertEqual(mg.migrate(conn, now=NOW), [2, 3, 4, 5, 6, 7])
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
        broken = mg.load() + [mg.Migration(8, "broken", "c" * 64,
                                           "CREATE TABLE half_done (a INTEGER);\nINSERT INTO no_such_table VALUES (1);\n")]
        with self.assertRaises(sqlite3.OperationalError):
            mg.migrate(conn, broken, now=NOW)
        tables = {r[0] for r in conn.execute("SELECT name FROM sqlite_master WHERE type = 'table'")}
        self.assertNotIn("half_done", tables)
        self.assertEqual(conn.execute("SELECT max(version) FROM intel_schema_migrations").fetchone()[0], 7)

    def test_two_runners_on_one_file_apply_each_migration_once(self):
        with tempfile.TemporaryDirectory() as folder:
            path = str(Path(folder) / "store.sqlite")
            first, second = mg.connect(path), mg.connect(path)
            self.addCleanup(first.close)
            self.addCleanup(second.close)
            # The second runner reads an empty ledger, then the first applies everything before the second writes.
            real = mg._ledger

            def stale(conn):
                applied = real(conn)
                mg._ledger = real
                self.assertEqual(mg.migrate(first, now=NOW), [1, 2, 3, 4, 5, 6, 7])
                return applied

            mg._ledger = stale
            self.addCleanup(setattr, mg, "_ledger", real)
            self.assertEqual(mg.migrate(second, now=NOW), [])
            self.assertEqual(second.execute("SELECT count(*) FROM intel_schema_migrations").fetchone()[0], 7)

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
            ["artifact", "art-1"], ["claim", "claim-1"], ["evidence", "ev-1"]], "contents": [[md.sha256(md.canonical(row)), 1] for row in (
                ["artifacts", {"project_id": "alpha", "artifact_id": "art-1", "sha256": D1, "bytes": 10,
                               "media_type": "application/pdf", "storage_state": "quarantine", "batch_id": "b1"}],
                ["claims", {"project_id": "alpha", "claim_id": "claim-1", "statement": "Revenue grew.",
                            "status": "asserted", "batch_id": "b1"}],
                ["evidence", {"project_id": "alpha", "evidence_id": "ev-1", "claim_id": "claim-1", "artifact_id": "art-1",
                              "locator": "p.3", "stance": "supports", "batch_id": "b1"}])]}))
        self.assertEqual(store.receipts(), [("b1/committed", "batch_committed", expected)])

    def test_the_commit_receipt_changes_when_only_the_content_changes(self):
        digests = set()
        for statement in ("Revenue grew.", "Revenue fell."):
            store = md.ProjectStore(fresh(), "alpha")
            store.ensure_project(NOW)
            with store.batch("b1", source="test", source_revision="r1", input_sha256="1" * 64, now=NOW) as w:
                w.claim("claim-1", statement)
            digests.add(store.receipts()[0][2])
        self.assertEqual(len(digests), 2)

    def test_a_batch_id_too_long_for_its_receipt_is_refused_before_any_write(self):
        store = seeded(fresh())
        for batch_id in ("", "b" * 119, None):
            with self.subTest(batch_id=batch_id), self.assertRaises(md.StoreError) as caught:
                with store.batch(batch_id, source="test", source_revision="r1", input_sha256="2" * 64, now=NOW):
                    pass
            self.assertEqual(caught.exception.code, "value_invalid")
        with store.batch("b" * 118, source="test", source_revision="r1", input_sha256="2" * 64, now=NOW):
            pass
        self.assertEqual(store.count("receipts"), 2)


class HistoryCannotBeReplaced(unittest.TestCase):
    """`INSERT OR REPLACE` deletes the old row without firing a delete trigger, so each table needs its own guard."""

    def setUp(self):
        self.conn = fresh()
        self.store = seeded(self.conn)
        with self.store.batch("b2", source="test", source_revision="r1", input_sha256="2" * 64, now=NOW) as w:
            w.artifact("art-2", D2, 10, "application/pdf")
            w.right("art-1", "storage", "denied", "synthetic terms", "reviewer-a")
            w.alias("register", "R-1", "artifact", "art-1")
            w.alias("register", "C-1", "claim", "claim-1")
            w.execute("INSERT INTO artifact_sources VALUES ('alpha', 'art-1', 'https://example.com/r', 'v1')")
            w.execute("INSERT INTO dedup_candidates VALUES ('alpha', 'art-1', 'art-2', 'similar_content', 0.9, 'distinct', 'a', ?)", (NOW,))
            for record in ("RES-1", "RES-2"):
                w.execute("INSERT INTO register_resources VALUES ('alpha', ?, '{}', ?, 'b2', 'b2')", (record, D1))
            w.execute("INSERT INTO register_evidence VALUES ('alpha', 'EV-1', 'RES-1', '{}', ?, 'b2', 'b2')", (D1,))
            w.execute("INSERT INTO register_versions VALUES ('alpha', 'resource', 'RES-1', ?, '{}', 'b2')", (D1,))
            w.execute("INSERT INTO register_crosswalk VALUES ('alpha', 'n', 'OLD-1', 'resource', 'RES-1', 'b2')")
            w.execute("INSERT INTO register_staging VALUES ('alpha', 'b2', 'resources', 2, 'column_count', 'd', '[]')")
            w.execute("INSERT INTO register_merge_proposals VALUES ('alpha', 'RES-1', 'RES-2', 'review', 2, 'b2', 'distinct', 'a', ?)",
                      (NOW,))
            message = "intake:" + D1
            w.execute("INSERT INTO ingest_deliveries VALUES ('alpha', ?, 'a/b', ?, 7, ?, 9, 'k', unixepoch())", (message, "a" * 40, D1))
            w.execute("INSERT INTO ingest_nonces VALUES ('alpha', ?, ?, 'k', unixepoch())", ("n" * 22, message))
        self.conn.execute("INSERT INTO ingest_dead_letters VALUES ('m1', 'replay', 1, ?, unixepoch())", (D1,))

    def test_replacing_any_row_is_refused_and_leaves_every_row_as_it_was(self):
        tables = sorted(EXPECTED_TABLES - {"projects", "intel_schema_migrations"})
        for table in tables:
            before = self.conn.execute(f"SELECT * FROM {table} ORDER BY 1, 2, 3").fetchall()
            self.assertTrue(before, table)
            for clause in ("INSERT OR REPLACE", "INSERT OR IGNORE", "INSERT"):
                with self.subTest(table=table, clause=clause):
                    with self.assertRaisesRegex(sqlite3.IntegrityError, "duplicate_key"):
                        self.conn.execute(f"{clause} INTO {table} VALUES ({', '.join('?' for _ in before[0])})", before[0])
                    self.assertEqual(self.conn.execute(f"SELECT * FROM {table} ORDER BY 1, 2, 3").fetchall(), before)

    def test_identities_and_decisions_cannot_be_deleted_or_renamed(self):
        for sql in ("DELETE FROM dedup_candidates", "DELETE FROM artifact_sources", "UPDATE artifact_sources SET revision = 'v2'",
                    "DELETE FROM claims WHERE claim_id = 'claim-1'", "UPDATE claims SET claim_id = 'claim-9'",
                    "DELETE FROM artifacts WHERE artifact_id = 'art-1'",
                    "UPDATE register_resources SET resource_id = 'RES-9' WHERE resource_id = 'RES-2'",
                    "UPDATE register_evidence SET evidence_id = 'EV-9'",
                    "DELETE FROM ingest_deliveries", "UPDATE ingest_deliveries SET run_id = 8", "DELETE FROM ingest_nonces",
                    "UPDATE ingest_nonces SET nonce = 'x'", "DELETE FROM ingest_dead_letters", "UPDATE ingest_dead_letters SET reason = 'x'"):
            with self.subTest(sql), self.assertRaisesRegex(sqlite3.IntegrityError, "preserved|immutable|final|kept|in_use"):
                self.conn.execute(sql)

    def test_a_pending_candidate_accepts_a_decision_but_not_new_facts(self):
        with self.store.batch("b3", source="test", source_revision="r1", input_sha256="3" * 64, now=NOW) as w:
            w.artifact("art-3", "c" * 64, 10, "application/pdf")
            w.execute("INSERT INTO dedup_candidates VALUES ('alpha', 'art-1', 'art-3', 'similar_content', 0.9, 'pending', NULL, NULL)")
        with self.assertRaisesRegex(sqlite3.IntegrityError, "dedup_decision_final"):
            self.conn.execute("UPDATE dedup_candidates SET score = 0.1 WHERE right_id = 'art-3'")
        self.conn.execute("UPDATE dedup_candidates SET status = 'distinct', decided_by = 'a', decided_at = ? WHERE right_id = 'art-3'", (NOW,))

    def test_an_upgrade_from_0005_keeps_sources_and_candidates(self):
        conn = mg.connect()
        self.addCleanup(conn.close)
        mg.migrate(conn, mg.load()[:5], now=NOW)
        store = md.ProjectStore(conn, "alpha")
        store.ensure_project(NOW)
        with store.batch("b1", source="test", source_revision="r1", input_sha256="1" * 64, now=NOW) as w:
            w.artifact("art-1", D1, 10, "application/pdf")
            w.artifact("art-2", D2, 10, "application/pdf")
            w.execute("INSERT INTO artifact_sources VALUES ('alpha', 'art-1', 'https://example.com/r', 'v1')")
            w.execute("INSERT INTO dedup_candidates VALUES ('alpha', 'art-1', 'art-2', 'similar_content', 0.9, 'same_work', 'a', ?)", (NOW,))
        rows = [conn.execute(f"SELECT * FROM {table}").fetchall() for table in ("artifact_sources", "dedup_candidates")]
        self.assertEqual(mg.migrate(conn, now=NOW), [6, 7])
        self.assertEqual([conn.execute(f"SELECT * FROM {table}").fetchall() for table in ("artifact_sources", "dedup_candidates")], rows)
        self.assertEqual(mg.schema_digest(conn), mg.schema_digest(self.conn))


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
