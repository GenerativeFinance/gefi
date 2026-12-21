"""GEFI-INT-04.03 (#1622): Master Register import, staging, reconciliation and historical identity crosswalk.

Fixtures are synthetic. The header texts follow register_contract.v1.json, which is unconfirmed against the live
register. Expected counts below are written by hand from the fixture rows, not computed by the importer.
"""
import copy
import json
import sqlite3
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from intelligence.store import metadata as md  # noqa: E402
from intelligence.store import migrate as mg  # noqa: E402
from intelligence.store import register as rg  # noqa: E402

NOW = "2026-12-19T00:00:00Z"
CONTRACT = rg.load_contract()
FIXTURE_CONTRACT = dict(CONTRACT, status="confirmed", status_note="Synthetic fixture headers only.")
R_FIELDS = [c["field"] for c in CONTRACT["tabs"]["resources"]["columns"]]
E_FIELDS = [c["field"] for c in CONTRACT["tabs"]["evidence"]["columns"]]
R_HEAD = [c["header"] for c in CONTRACT["tabs"]["resources"]["columns"]]
E_HEAD = [c["header"] for c in CONTRACT["tabs"]["evidence"]["columns"]]
_OPEN = []


def tearDownModule():
    for conn in _OPEN:
        conn.close()


def res(resource_id, title="A title", **values):
    row = {f: "" for f in R_FIELDS}
    row.update(resource_id=resource_id, title=title, **values)
    return [row[f] for f in R_FIELDS]


def ev(evidence_id, resource_id, **values):
    row = {f: "" for f in E_FIELDS}
    row.update(evidence_id=evidence_id, resource_id=resource_id, claim="Revenue grew.", **values)
    return [row[f] for f in E_FIELDS]


BASE_RESOURCES = [R_HEAD,
                  res("RES-0001", "Annual report 2025", historical_ids="R-17; OLD-0001", url="https://example.com/ar"),
                  res("RES-0002", "Market study", historical_ids="R-18", revision="-"),
                  res("RES-0003", "Interview notes", published_date="2025-03-01")]
BASE_EVIDENCE = [E_HEAD,
                 ev("EV-0001", "RES-0001", locator="p.3", stance="supports", historical_ids="E-9"),
                 ev("EV-0002", "R-18", locator="p.7", stance="contradicts"),  # cites a historical resource ID
                 ev("EV-0003", "RES-0003", locator="00:14:10", stance="context")]


def fresh(project="alpha"):
    conn = mg.connect()
    _OPEN.append(conn)
    mg.migrate(conn, now=NOW)
    return conn, md.ProjectStore(conn, project)


def run(store, resources=None, evidence=None, batch="b1", **kw):
    kw.setdefault("contract", FIXTURE_CONTRACT)
    return rg.import_register(store, resources=copy.deepcopy(resources or BASE_RESOURCES),
                              evidence=copy.deepcopy(evidence or BASE_EVIDENCE), batch_id=batch,
                              source_revision="sheet-rev-1", now=NOW, **kw)


def register_counts(store):
    return {t: store.count(t) for t in ("register_resources", "register_evidence", "register_versions",
                                         "register_crosswalk", "register_staging", "batches", "receipts")}


class Contract(unittest.TestCase):
    def test_contract_has_19_resource_and_10_evidence_columns_and_is_marked_unconfirmed(self):
        self.assertEqual((len(R_HEAD), len(E_HEAD)), (19, 10))
        self.assertEqual(CONTRACT["status"], "unconfirmed")

    def test_default_contract_cannot_import_even_matching_placeholders(self):
        conn, store = fresh()
        with self.assertRaises(md.StoreError) as caught:
            run(store, contract=None)
        self.assertEqual(caught.exception.code, "contract_unconfirmed")
        self.assertEqual(conn.execute("SELECT count(*) FROM projects").fetchone(), (0,))
        self.assertEqual(set(register_counts(store).values()), {0})

    def test_a_header_row_that_differs_imports_nothing(self):
        cases = {"renamed": [R_HEAD[:2] + ["Name"] + R_HEAD[3:]], "reordered": [[R_HEAD[1], R_HEAD[0]] + R_HEAD[2:]],
                 "different whitespace": [[R_HEAD[0] + " "] + R_HEAD[1:]],
                 "missing": [R_HEAD[:-1]], "extra": [R_HEAD + ["Score"]], "empty": []}
        for name, head in cases.items():
            with self.subTest(name):
                conn, store = fresh()
                with self.assertRaises(md.StoreError) as caught:
                    run(store, resources=head + BASE_RESOURCES[1:])
                self.assertEqual(caught.exception.code, "header_mismatch")
                self.assertEqual(conn.execute("SELECT count(*) FROM batches").fetchone()[0], 0)

    def test_trailing_empty_header_cells_from_an_export_are_accepted(self):
        _, store = fresh()
        report = run(store, resources=[R_HEAD + ["", ""]] + [r + ["", ""] for r in BASE_RESOURCES[1:]])
        self.assertEqual(report.counts["resources"]["admitted"], 3)


class CleanImport(unittest.TestCase):
    def test_counts_records_and_crosswalk(self):
        _, store = fresh()
        report = run(store)
        self.assertEqual(report.status, "committed")
        self.assertEqual(report.counts["resources"], {"admitted": 3, "inserted": 3, "updated": 0, "unchanged": 0,
                                                      "identical_repeats": 0, "blank_rows": 0})
        self.assertEqual(report.counts["evidence"]["inserted"], 3)
        self.assertEqual(report.staged, {})
        self.assertEqual(report.crosswalk_added, 4)  # R-17, OLD-0001, R-18, E-9
        self.assertEqual(report.resolved_by_historical_id, 1)
        self.assertEqual(report.contract_status, "confirmed")
        self.assertEqual(register_counts(store), {"register_resources": 3, "register_evidence": 3,
                                                  "register_versions": 6, "register_crosswalk": 4,
                                                  "register_staging": 0, "batches": 1, "receipts": 1})

    def test_historical_ids_resolve_to_current_records_and_are_kept_as_written(self):
        _, store = fresh()
        run(store)
        self.assertEqual(rg.resolve(store, "resources", "R-17"), "RES-0001")
        self.assertEqual(rg.resolve(store, "resources", "OLD-0001"), "RES-0001")
        self.assertEqual(rg.resolve(store, "resources", "RES-0002"), "RES-0002")
        self.assertEqual(rg.resolve(store, "evidence", "E-9"), "EV-0001")
        self.assertIsNone(rg.resolve(store, "resources", "r-17"))  # identifiers are not case-folded
        self.assertIsNone(rg.resolve(store, "evidence", "R-17"))  # namespaces are per tab
        self.assertEqual(store.select("SELECT resource_id FROM register_evidence WHERE project_id = ? AND "
                                      "evidence_id = 'EV-0002'"), [("RES-0002",)])
        fields = store.select("SELECT fields_json FROM register_evidence WHERE project_id = ? AND evidence_id = 'EV-0002'")
        self.assertIn('"resource_id":"R-18"', fields[0][0])  # the cited historical ID is preserved as evidence

    def test_numbers_and_dash_placeholders_are_not_treated_as_formulas(self):
        _, store = fresh()
        report = run(store, resources=[R_HEAD, res("RES-1", revision="-5", notes="+44"),
                                       res("RES-2", revision="-", summary="--"), res("RES-3", notes="1.5e3")],
                     evidence=[E_HEAD])
        self.assertEqual(report.staged, {})
        self.assertEqual(report.counts["resources"]["inserted"], 3)

    def test_csv_export_reads_back_to_the_same_import(self):
        folder = Path(tempfile.mkdtemp())
        self.addCleanup(lambda: [p.unlink() for p in folder.iterdir()] and folder.rmdir())
        import csv
        for name, rows in (("r.csv", BASE_RESOURCES), ("e.csv", BASE_EVIDENCE)):
            with (folder / name).open("w", newline="", encoding="utf-8") as h:
                csv.writer(h).writerows(rows)
        _, a = fresh()
        _, b = fresh()
        from_csv = rg.import_register(a, resources=rg.read_csv(folder / "r.csv"), evidence=rg.read_csv(folder / "e.csv"),
                                      batch_id="b1", source_revision="x", now=NOW, contract=FIXTURE_CONTRACT)
        self.assertEqual(from_csv.input_sha256, run(b).input_sha256)

    def test_historical_outcome_and_licence_are_preserved_without_a_rights_grant(self):
        _, store = fresh()
        first = res("RES-0001", "Synthetic wave study", historical_ids="WAVE-1:S-7", licence="Unverified",
                    rights_status="unknown", status="inconclusive", notes="Follow-up evidence missing.")
        second = res("RES-0001", "Synthetic wave study", licence="Unverified",
                     rights_status="unknown", status="not_run", notes="New evaluation is unmeasured.")
        linked = [E_HEAD, ev("EV-0001", "WAVE-1:S-7", locator="wave 1, row 7", stance="context")]
        run(store, resources=[R_HEAD, first], evidence=linked)
        run(store, resources=[R_HEAD, second], evidence=linked, batch="wave-2")
        versions = store.select("SELECT fields_json FROM register_versions WHERE project_id = ? "
                                "AND record_kind = 'resource' ORDER BY batch_id")
        fields = [json.loads(body) for (body,) in versions]
        self.assertEqual([(row["status"], row["licence"], row["rights_status"], row["notes"]) for row in fields],
                         [("inconclusive", "Unverified", "unknown", "Follow-up evidence missing."),
                          ("not_run", "Unverified", "unknown", "New evaluation is unmeasured.")])
        stored = store.select("SELECT resource_id, fields_json FROM register_evidence WHERE project_id = ?")
        self.assertEqual((stored[0][0], json.loads(stored[0][1])["resource_id"]), ("RES-0001", "WAVE-1:S-7"))
        self.assertEqual(rg.resolve(store, "resources", "WAVE-1:S-7"), "RES-0001")
        self.assertEqual((store.count("register_resources"), store.count("register_evidence"), store.count("rights")),
                         (1, 1, 0))

class RepeatedImports(unittest.TestCase):
    def test_the_same_batch_imported_twice_writes_nothing_the_second_time(self):
        _, store = fresh()
        first = run(store)
        before = register_counts(store)
        second = run(store, batch="b2")
        self.assertEqual((second.status, second.batch_id), ("already_imported", "b1"))
        self.assertEqual(second.input_sha256, first.input_sha256)
        self.assertEqual(register_counts(store), before)

    def test_the_same_records_in_a_new_export_are_unchanged_and_aliases_and_counts_are_kept(self):
        _, store = fresh()
        run(store)
        before = register_counts(store)
        # Same content, rows reordered and one blank row: different bytes, so a new batch, but no new records.
        report = run(store, resources=[R_HEAD, BASE_RESOURCES[3], [""] * 19, BASE_RESOURCES[1], BASE_RESOURCES[2]],
                     batch="b2")
        self.assertEqual(report.status, "committed")
        self.assertEqual(report.counts["resources"], {"admitted": 3, "inserted": 0, "updated": 0, "unchanged": 3,
                                                      "identical_repeats": 0, "blank_rows": 1})
        self.assertEqual(report.counts["evidence"]["unchanged"], 3)
        self.assertEqual(report.crosswalk_added, 0)
        after = register_counts(store)
        self.assertEqual({k: v for k, v in after.items() if k not in ("batches", "receipts")},
                         {k: v for k, v in before.items() if k not in ("batches", "receipts")})
        self.assertEqual((after["batches"], after["receipts"]), (2, 2))
        self.assertEqual(rg.resolve(store, "resources", "OLD-0001"), "RES-0001")

    def test_changed_content_updates_the_record_and_keeps_every_version(self):
        _, store = fresh()
        run(store)
        changed = copy.deepcopy(BASE_RESOURCES)
        changed[1] = res("RES-0001", "Annual report 2025 (restated)", historical_ids="R-17; OLD-0001",
                         url="https://example.com/ar")
        report = run(store, resources=changed, batch="b2")
        self.assertEqual((report.counts["resources"]["updated"], report.counts["resources"]["unchanged"]), (1, 2))
        rows = store.select("SELECT first_batch_id, last_batch_id FROM register_resources WHERE project_id = ? AND "
                            "resource_id = 'RES-0001'")
        self.assertEqual(rows, [("b1", "b2")])
        self.assertEqual(store.select("SELECT count(*) FROM register_versions WHERE project_id = ? AND "
                                      "record_id = 'RES-0001'"), [(2,)])

    def test_a_later_batch_may_add_historical_ids_but_never_drops_earlier_ones(self):
        _, store = fresh()
        run(store)
        changed = copy.deepcopy(BASE_RESOURCES)
        changed[1] = res("RES-0001", "Annual report 2025", historical_ids="R-17-B", url="https://example.com/ar")
        run(store, resources=changed, batch="b2")
        for old in ("R-17", "OLD-0001", "R-17-B"):
            self.assertEqual(rg.resolve(store, "resources", old), "RES-0001", old)


class Staging(unittest.TestCase):
    def staged(self, store):
        return store.select("SELECT tab, row_number, reason FROM register_staging WHERE project_id = ? "
                            "ORDER BY tab DESC, row_number")

    def test_formula_injection_is_rejected_in_any_column_and_kept_verbatim(self):
        _, store = fresh()
        payloads = ["=HYPERLINK(\"http://x\",\"y\")", "+SUM(A1)", "-2+3+cmd|' /C calc'!A0", "@SUM(1)", "\t=1",
                    "\r=1", "  =1"]
        rows = [R_HEAD] + [res(f"RES-{i}", notes=p) for i, p in enumerate(payloads)]
        rows.append(res("RES-T", title="=IMPORTXML(\"http://x\")"))
        report = run(store, resources=rows, evidence=[E_HEAD])
        self.assertEqual(report.staged, {"formula_injection": 8})
        self.assertEqual(report.counts["resources"]["admitted"], 0)
        raw = store.select("SELECT raw_json FROM register_staging WHERE project_id = ? AND row_number = 2")[0][0]
        self.assertIn("HYPERLINK", raw)
        self.assertEqual(store.count("register_resources"), 0)

    def test_malformed_rows_are_staged_with_reasons_and_good_rows_still_import(self):
        _, store = fresh()
        contract = copy.deepcopy(FIXTURE_CONTRACT)
        contract["max_cell_chars"] = 40
        rows = [R_HEAD,
                res("RES-OK"),
                res("RES-SHORT")[:18],                     # row 3: one cell missing
                res("RES-LONG") + ["stray"],               # row 4: a value beyond the last column
                res("RES-NOTITLE", title=""),              # row 5
                res("bad id"),                             # row 6
                res("RES-BIGNOTE", notes="x" * 41),        # row 7
                res("RES-BADHIST", historical_ids="ok-1; no spaces allowed"),  # row 8
                [""] * 19]                                 # row 9: blank, skipped
        report = run(store, resources=rows, evidence=[E_HEAD], contract=contract)
        self.assertEqual(report.counts["resources"]["admitted"], 1)
        self.assertEqual(report.counts["resources"]["blank_rows"], 1)
        self.assertEqual(self.staged(store), [("resources", 3, "column_count"), ("resources", 4, "column_count"),
                                              ("resources", 5, "required_missing"),
                                              ("resources", 6, "identifier_invalid"),
                                              ("resources", 7, "cell_too_long"),
                                              ("resources", 8, "identifier_invalid")])

    def test_conflicting_duplicates_in_one_batch_are_all_staged_and_identical_ones_collapse(self):
        _, store = fresh()
        rows = [R_HEAD, res("RES-A"), res("RES-A"), res("RES-B", "One"), res("RES-B", "Two")]
        report = run(store, resources=rows, evidence=[E_HEAD])
        self.assertEqual(report.counts["resources"]["inserted"], 1)
        self.assertEqual(report.counts["resources"]["identical_repeats"], 1)
        self.assertEqual(self.staged(store), [("resources", 4, "duplicate_in_batch"),
                                              ("resources", 5, "duplicate_in_batch")])

    def test_orphan_evidence_is_staged_and_never_stored(self):
        _, store = fresh()
        evidence = [E_HEAD, ev("EV-1", "RES-0001"), ev("EV-2", "RES-9999"), ev("EV-3", "R-404")]
        report = run(store, evidence=evidence)
        self.assertEqual(report.staged, {"orphan_evidence": 2})
        self.assertEqual(store.count("register_evidence"), 1)

    def test_evidence_citing_a_resource_that_was_staged_is_itself_staged(self):
        _, store = fresh()
        report = run(store, resources=[R_HEAD, res("RES-X", notes="=1")], evidence=[E_HEAD, ev("EV-1", "RES-X")])
        self.assertEqual(report.staged, {"formula_injection": 1, "orphan_evidence": 1})

    def test_evidence_may_cite_a_resource_from_an_earlier_batch(self):
        _, store = fresh()
        run(store)
        report = run(store, resources=[R_HEAD], evidence=[E_HEAD, ev("EV-9", "OLD-0001")], batch="b2")
        self.assertEqual((report.counts["evidence"]["inserted"], report.resolved_by_historical_id), (1, 1))

    def test_a_historical_id_can_never_move_to_another_record(self):
        _, store = fresh()
        run(store)
        rows = [R_HEAD,
                res("RES-0009", historical_ids="R-17"),       # row 2: R-17 already maps to RES-0001
                res("RES-0010", historical_ids="RES-0002"),   # row 3: a current resource ID
                res("R-18"),                                  # row 4: its own ID is RES-0002's historical ID
                res("RES-0011", historical_ids="R-50"),       # rows 5-6: two records claim R-50
                res("RES-0012", historical_ids="R-50")]
        report = run(store, resources=rows, evidence=[E_HEAD], batch="b2")
        self.assertEqual(report.staged, {"historical_id_conflict": 5})
        self.assertEqual(rg.resolve(store, "resources", "R-17"), "RES-0001")
        self.assertIsNone(rg.resolve(store, "resources", "R-50"))


class Immutability(unittest.TestCase):
    def test_crosswalk_versions_records_and_staging_cannot_be_rewritten_or_deleted(self):
        conn, store = fresh()
        run(store, resources=BASE_RESOURCES + [res("RES-Z", notes="=1")])
        for sql, code in (("UPDATE register_crosswalk SET record_id = 'RES-0002'", "crosswalk_immutable"),
                          ("DELETE FROM register_crosswalk", "crosswalk_immutable"),
                          ("UPDATE register_versions SET batch_id = 'b1'", "register_history_preserved"),
                          ("DELETE FROM register_versions", "register_history_preserved"),
                          ("DELETE FROM register_resources", "register_history_preserved"),
                          ("DELETE FROM register_evidence", "register_history_preserved"),
                          ("DELETE FROM register_staging", "register_history_preserved"),
                          ("UPDATE register_staging SET reason = 'column_count'", "register_history_preserved")):
            with self.subTest(sql), self.assertRaisesRegex(sqlite3.DatabaseError, code):
                conn.execute(sql)

    def test_the_schema_refuses_orphan_evidence_and_dangling_crosswalk_entries_directly(self):
        conn, store = fresh()
        run(store)
        with self.assertRaisesRegex(sqlite3.IntegrityError, "FOREIGN KEY"):
            conn.execute("INSERT INTO register_evidence VALUES ('alpha', 'EV-X', 'RES-NONE', '{}', ?, 'b1', 'b1')",
                         ("0" * 64,))
        with self.assertRaisesRegex(sqlite3.IntegrityError, "crosswalk_target_missing"):
            conn.execute("INSERT INTO register_crosswalk VALUES ('alpha', 'master-register:resources', 'H-1', "
                         "'resource', 'RES-NONE', 'b1')")


class Transactions(unittest.TestCase):
    def test_an_interrupted_import_leaves_nothing_and_a_rerun_completes(self):
        _, store = fresh()
        real = md.Writer.execute
        calls = {"n": 0}

        def failing(self, sql, params=()):
            calls["n"] += 1
            if calls["n"] == 7:
                raise ConnectionError("worker lost mid-batch")
            return real(self, sql, params)

        with mock.patch.object(md.Writer, "execute", failing), self.assertRaises(ConnectionError):
            run(store)
        self.assertEqual(set(register_counts(store).values()), {0})
        report = run(store)
        self.assertEqual((report.status, report.counts["resources"]["inserted"], report.counts["evidence"]["inserted"]),
                         ("committed", 3, 3))

    def test_a_readback_difference_rolls_the_batch_back(self):
        conn, store = fresh()
        # Simulates storage that silently alters a row after write: reconciliation must catch it.
        conn.execute("CREATE TRIGGER tamper AFTER INSERT ON register_resources WHEN NEW.resource_id = 'RES-0002' "
                     "BEGIN UPDATE register_resources SET fields_sha256 = '" + "0" * 64 + "' "
                     "WHERE project_id = NEW.project_id AND resource_id = NEW.resource_id; END")
        with self.assertRaises(md.StoreError) as caught:
            run(store)
        self.assertEqual(caught.exception.code, "reconcile_mismatch")
        self.assertIn("resources:RES-0002", str(caught.exception))
        self.assertEqual(set(register_counts(store).values()), {0})

    def test_altered_fields_with_unchanged_stored_digest_roll_back(self):
        conn, store = fresh()
        conn.execute("CREATE TRIGGER alter_payload AFTER INSERT ON register_resources "
                     "BEGIN UPDATE register_resources SET fields_json = '{}' "
                     "WHERE project_id = NEW.project_id AND resource_id = NEW.resource_id; END")
        with self.assertRaises(md.StoreError) as caught:
            run(store)
        self.assertEqual(caught.exception.code, "reconcile_mismatch")
        self.assertEqual(set(register_counts(store).values()), {0})

    def test_altered_staging_payload_with_unchanged_counts_rolls_back(self):
        _, store = fresh()
        select = store.select

        def changed_staging(sql, params=()):
            rows = select(sql, params)
            if "SELECT tab, row_number, reason, detail, raw_json" in sql:
                return [(*row[:-1], "[]") for row in rows]
            return rows

        with mock.patch.object(store, "select", side_effect=changed_staging), self.assertRaises(md.StoreError) as caught:
            run(store, resources=[R_HEAD, res("BAD", title="")], evidence=[E_HEAD])
        self.assertEqual(caught.exception.code, "reconcile_mismatch")
        self.assertEqual(set(register_counts(store).values()), {0})


class ProjectIsolation(unittest.TestCase):
    def test_the_same_export_into_two_projects_is_two_independent_imports(self):
        conn, alpha = fresh("alpha")
        beta = md.ProjectStore(conn, "beta")
        a, b = run(alpha), run(beta)
        self.assertEqual((a.status, b.status), ("committed", "committed"))
        self.assertEqual(register_counts(alpha), register_counts(beta))

    def test_one_project_cannot_cite_or_resolve_another_projects_records(self):
        conn, alpha = fresh("alpha")
        beta = md.ProjectStore(conn, "beta")
        run(alpha)
        report = run(beta, resources=[R_HEAD], evidence=[E_HEAD, ev("EV-1", "RES-0001"), ev("EV-2", "R-17")])
        self.assertEqual(report.staged, {"orphan_evidence": 2})
        self.assertIsNone(rg.resolve(beta, "resources", "R-17"))
        self.assertIsNone(rg.resolve(beta, "resources", "RES-0001"))
        # A historical ID used in alpha is free to mean something else in beta.
        run(beta, resources=[R_HEAD, res("RES-B1", historical_ids="R-17")], evidence=[E_HEAD], batch="b2")
        self.assertEqual(rg.resolve(beta, "resources", "R-17"), "RES-B1")
        self.assertEqual(rg.resolve(alpha, "resources", "R-17"), "RES-0001")

    def test_unscoped_reads_are_refused(self):
        _, store = fresh()
        for sql in ("SELECT * FROM register_resources", "DELETE FROM register_resources WHERE project_id = ?"):
            with self.subTest(sql), self.assertRaises(md.StoreError) as caught:
                store.select(sql)
            self.assertEqual(caught.exception.code, "query_unscoped")


if __name__ == "__main__":
    unittest.main()
