"""GEFI-INT-04.03 (#1622): Master Register import, staging, reconciliation and historical identity crosswalk.

Most tests run against fixtures/intelligence_register_synthetic_contract.json, a synthetic contract that keeps a
single-column ID, a historical-ID column and an evidence-to-resource reference, so the crosswalk and orphan paths stay
covered. LiveContract runs against register_contract.v2.json, the live sheet's audited headers. Rows are synthetic and
expected counts are written by hand from them, not computed by the importer.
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
FIXTURE = Path(__file__).resolve().parent / "fixtures" / "intelligence_register_synthetic_contract.json"
CONTRACT = rg.load_contract(FIXTURE)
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
    kw.setdefault("contract", CONTRACT)
    return rg.import_register(store, resources=copy.deepcopy(resources or BASE_RESOURCES),
                              evidence=copy.deepcopy(evidence or BASE_EVIDENCE), batch_id=batch,
                              source_revision="sheet-rev-1", now=NOW, **kw)


def register_counts(store):
    return {t: store.count(t) for t in ("register_resources", "register_evidence", "register_versions",
                                         "register_crosswalk", "register_staging", "batches", "receipts")}


class Contract(unittest.TestCase):
    def test_the_fixture_contract_is_marked_synthetic(self):
        self.assertEqual((len(R_HEAD), len(E_HEAD)), (19, 10))
        self.assertEqual(CONTRACT["status"], "synthetic_fixture")

    def test_an_inconsistent_contract_is_refused(self):
        def broken(change):
            contract = copy.deepcopy(CONTRACT)
            change(contract)
            path = Path(tempfile.mkdtemp()) / "c.json"
            self.addCleanup(lambda: path.unlink() or path.parent.rmdir())
            path.write_text(json.dumps(contract))
            return path
        cases = {
            "id field not required": lambda c: c["tabs"]["resources"].update(id_fields=["resource_id", "publisher"]),
            "no id field": lambda c: c["tabs"]["resources"].update(id_fields=[]),
            "unknown historical column": lambda c: c["tabs"]["evidence"].update(historical_ids_field="aliases"),
            "historical column is the id": lambda c: c["tabs"]["resources"].update(historical_ids_field="resource_id"),
            "reference on resources": lambda c: c["tabs"]["resources"].update(reference={"field": "title",
                                                                                          "tab": "resources"}),
            "optional reference": lambda c: c["tabs"]["evidence"].update(required=["evidence_id"]),
            "repeated header": lambda c: c["tabs"]["evidence"]["columns"][3].update(header="Locator"),
        }
        for name, change in cases.items():
            with self.subTest(name), self.assertRaises(md.StoreError) as caught:
                rg.load_contract(broken(change))
            self.assertEqual(caught.exception.code, "contract_invalid")

    def test_an_unconfirmed_contract_cannot_import_even_matching_headers(self):
        for status in ("unconfirmed", "confirmed ", "", None):
            with self.subTest(status=status):
                conn, store = fresh()
                with self.assertRaises(md.StoreError) as caught:
                    run(store, contract=dict(CONTRACT, status=status))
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
        self.assertEqual(report.contract_status, "synthetic_fixture")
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

    def test_a_formula_hidden_behind_invisible_characters_is_still_a_formula(self):
        for lead in ("\n", "\r\n", "\u00a0", "\x0b", "\x0c", "\u2028", "\u3000", "\ufeff", "\u200b", " \n\u00a0", "\t"):
            for sign in "=+-@":
                with self.subTest(lead=lead, sign=sign):
                    self.assertTrue(rg.formula_risk(f"{lead}{sign}HYPERLINK(1)"))
        for cell in ("\nplain text", "\u00a0" + "12.5", " -3 ", "a=b", "\ufeffTitle"):
            self.assertFalse(rg.formula_risk(cell), repr(cell))

    def test_unreadable_input_has_a_stable_refusal(self):
        with self.assertRaises(md.StoreError) as caught:
            run(fresh()[1], resources=[R_HEAD, res("RES-0001", "lone \ud800 surrogate")])
        self.assertEqual(caught.exception.code, "cell_encoding_invalid")
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder) / "tab.csv"
            path.write_bytes(b"a,b\n\xff\xfe,1\n")
            with self.assertRaises(md.StoreError) as caught:
                rg.read_csv(path)
            self.assertEqual(caught.exception.code, "csv_invalid")
            path.write_text("a,b\n" + "x" * 200_000 + ",1\n", encoding="utf-8")
            self.assertEqual(len(rg.read_csv(path)[1][0]), 200_000)  # read, so the importer can stage it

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
                                      batch_id="b1", source_revision="x", now=NOW, contract=CONTRACT)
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
        contract = copy.deepcopy(CONTRACT)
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


# Copied by hand from the read-only audit of the live sheet (22 Dec 2026), not generated from the contract file.
AUDIT_RESOURCE_HEADERS = ("Agent | Wave | Source file | Entry ID | Resource | Category | Engineering purpose | "
                          "Official URL | Version / revision | License | Storage / indexing rights | RAG rights | "
                          "Commercial reuse rights | Training rights | Redistribution rights | Requirements / size | "
                          "Priority | Verification | Acquisition | Agent ID | Review date | Next action").split(" | ")
AUDIT_EVIDENCE_HEADERS = ("Agent | Wave | Source file | Entry ID | Agent ID | UTC date | Claim / field | Official URL | "
                          "Quote / locator | Revision | Result | Rights / restrictions | Next action").split(" | ")
LIVE = rg.load_contract()


def live_row(tab, **values):
    return [values.get(c["field"], "") for c in LIVE["tabs"][tab]["columns"]]


def live_run(store, resources, evidence, batch="L1"):
    return rg.import_register(store, resources=[AUDIT_RESOURCE_HEADERS, *resources],
                              evidence=[AUDIT_EVIDENCE_HEADERS, *evidence], batch_id=batch,
                              source_revision="sheet-rev-live", now=NOW)


class LiveContract(unittest.TestCase):
    def test_the_contract_matches_the_audited_live_headers(self):
        self.assertEqual(LIVE["status"], "headers_confirmed")
        self.assertEqual([c["header"] for c in LIVE["tabs"]["resources"]["columns"]], AUDIT_RESOURCE_HEADERS)
        self.assertEqual([c["header"] for c in LIVE["tabs"]["evidence"]["columns"]], AUDIT_EVIDENCE_HEADERS)
        self.assertEqual((LIVE["tabs"]["resources"]["sheet_tab"], LIVE["tabs"]["evidence"]["sheet_tab"]),
                         ("Resource Register", "Evidence Log"))
        for tab in rg.TABS:
            self.assertIsNone(LIVE["tabs"][tab]["historical_ids_field"])
            self.assertIsNone(LIVE["tabs"][tab]["reference"])

    def test_entry_ids_are_scoped_to_agent_and_wave_and_kept_as_written(self):
        _, store = fresh()
        report = live_run(store, resources=[
            live_row("resources", agent="C02", wave="1", source_file="c02_w1.csv", entry_id="R001", resource="PyTorch"),
            live_row("resources", agent="PPLX", wave="2", source_file="pplx_w2.csv", entry_id="R001", resource="JAX"),
            live_row("resources", agent="C02", wave="2", source_file="c02_w2.csv", entry_id="R001", resource="ONNX"),
        ], evidence=[
            live_row("evidence", agent="C02", wave="1", entry_id="E001", claim_field="License",
                     official_url="https://example.com/licence", quote_locator="section 2"),
        ])
        self.assertEqual(report.counts["resources"]["inserted"], 3)
        self.assertEqual(report.counts["evidence"]["inserted"], 1)
        self.assertEqual(report.staged, {})
        self.assertEqual(sorted(r[0] for r in store.select("SELECT resource_id FROM register_resources "
                                                           "WHERE project_id = ?")),
                         ["C02:1:R001", "C02:2:R001", "PPLX:2:R001"])
        (fields,) = store.select("SELECT fields_json FROM register_resources WHERE project_id = ? AND resource_id = ?",
                                 ("PPLX:2:R001",))[0]
        self.assertEqual(json.loads(fields)["entry_id"], "R001")
        self.assertEqual(json.loads(fields)["source_file"], "pplx_w2.csv")
        self.assertEqual(rg.resolve(store, "resources", "C02:1:R001"), "C02:1:R001")
        self.assertIsNone(rg.resolve(store, "resources", "R001"))  # a bare Entry ID is ambiguous, so never resolved

    def test_evidence_is_stored_unlinked_because_the_evidence_log_has_no_resource_column(self):
        _, store = fresh()
        live_run(store, resources=[live_row("resources", agent="C02", wave="1", entry_id="R001",
                                            official_url="https://example.com/a")],
                 evidence=[live_row("evidence", agent="C02", wave="1", entry_id="E001",
                                    official_url="https://example.com/a")])
        # A matching URL is not a link: the audit says URL alone is not a reliable join.
        self.assertEqual(store.select("SELECT evidence_id, resource_id FROM register_evidence WHERE project_id = ?"),
                         [("C02:1:E001", None)])
        self.assertEqual(store.count("register_crosswalk"), 0)

    def test_the_same_agent_wave_and_entry_id_with_different_content_is_staged_not_merged(self):
        _, store = fresh()
        report = live_run(store, resources=[
            live_row("resources", agent="C02", wave="1", source_file="a.csv", entry_id="R001", resource="PyTorch"),
            live_row("resources", agent="C02", wave="1", source_file="b.csv", entry_id="R001", resource="PyTorch"),
            live_row("resources", agent="C02", wave="1", source_file="a.csv", entry_id="R002", resource="JAX"),
            live_row("resources", agent="C02", wave="1", source_file="a.csv", entry_id="R002", resource="JAX"),
        ], evidence=[])
        self.assertEqual(report.staged, {"duplicate_in_batch": 2})
        self.assertEqual(report.counts["resources"]["identical_repeats"], 1)
        self.assertEqual([r[0] for r in store.select("SELECT resource_id FROM register_resources WHERE project_id = ?")],
                         ["C02:1:R002"])

    def test_identity_parts_that_are_missing_or_ambiguous_are_staged(self):
        _, store = fresh()
        report = live_run(store, resources=[
            live_row("resources", agent="Gemini 2", wave="2", entry_id="W02-07"),   # row 2: a space is allowed
            live_row("resources", agent="C02", wave="", entry_id="R003"),           # row 3: no wave
            live_row("resources", agent="C02:1", wave="1", entry_id="R004"),        # row 4: ":" would be ambiguous
            live_row("resources", agent="C02", wave="1", entry_id=" R005"),          # row 5: outer space is trimmed
        ], evidence=[])
        self.assertEqual(report.counts["resources"]["admitted"], 2)
        self.assertEqual(store.select("SELECT tab, row_number, reason FROM register_staging WHERE project_id = ? "
                                      "ORDER BY row_number"),
                         [("resources", 3, "required_missing"), ("resources", 4, "identifier_invalid")])
        self.assertEqual(rg.resolve(store, "resources", "Gemini 2:2:W02-07"), "Gemini 2:2:W02-07")
        self.assertEqual(rg.resolve(store, "resources", "C02:1:R005"), "C02:1:R005")


    def test_entry_ids_in_the_shapes_the_live_register_uses_are_admitted_as_written(self):
        # Shapes copied from the 'Canonical Reconciliation' audit (23 Dec 2026): bracketed notes, long namespaced IDs,
        # bare numbers. Each must survive exactly, so the Canonical candidate column can be matched later.
        written = ["RES-071 [PENDING_REGISTER_LOOKUP]", "GEFI-PPLX-LOCAL-INTEL-R052", "001",
                   "GEFI-GEMINI01-LOCAL-INTEL-20261218-A01-RES-001 [PENDING_REGISTER_LOOKUP]"]
        _, store = fresh()
        report = live_run(store, resources=[live_row("resources", agent="Gemini", wave="3", entry_id=entry)
                                            for entry in written], evidence=[])
        self.assertEqual(report.staged, {})
        self.assertEqual(sorted(r[0] for r in store.select("SELECT resource_id FROM register_resources "
                                                           "WHERE project_id = ?")),
                         sorted(f"Gemini:3:{entry}" for entry in written))
        self.assertEqual(rg.resolve(store, "resources", "Gemini:3:RES-071 [PENDING_REGISTER_LOOKUP]"),
                         "Gemini:3:RES-071 [PENDING_REGISTER_LOOKUP]")
        self.assertIsNone(rg.resolve(store, "resources", "Gemini:3:RES-071"))  # the note is part of the ID as written

class EvidenceLinkMigration(unittest.TestCase):
    def test_a_database_at_0003_with_linked_evidence_upgrades_and_keeps_every_row(self):
        conn = mg.connect()
        _OPEN.append(conn)
        self.assertEqual(mg.migrate(conn, mg.load()[:3], now=NOW), [1, 2, 3])
        store = md.ProjectStore(conn, "alpha")
        run(store)
        before = {t: conn.execute(f"SELECT * FROM {t} ORDER BY 1, 2").fetchall()
                  for t in ("register_resources", "register_evidence", "register_crosswalk", "register_versions")}
        self.assertEqual(mg.migrate(conn, now=NOW), [4, 5, 6, 7])
        for table, rows in before.items():
            self.assertEqual(conn.execute(f"SELECT * FROM {table} ORDER BY 1, 2").fetchall(), rows, table)
        self.assertEqual(mg.schema_digest(conn), mg.schema_digest(fresh()[0]))
        # The rebuilt table keeps its guards: no delete, a present link must exist, crosswalk targets must exist.
        with self.assertRaisesRegex(sqlite3.IntegrityError, "register_history_preserved"):
            conn.execute("DELETE FROM register_evidence")
        with self.assertRaisesRegex(sqlite3.IntegrityError, "FOREIGN KEY"):
            conn.execute("INSERT INTO register_evidence VALUES ('alpha', 'EV-X', 'RES-NONE', '{}', ?, 'b1', 'b1')",
                         ("0" * 64,))
        with self.assertRaisesRegex(sqlite3.IntegrityError, "crosswalk_target_missing"):
            conn.execute("INSERT INTO register_crosswalk VALUES ('alpha', 'master-register:evidence', 'H-1', "
                         "'evidence', 'EV-NONE', 'b1')")
        conn.execute("INSERT INTO register_evidence VALUES ('alpha', 'EV-U', NULL, '{}', ?, 'b1', 'b1')", ("0" * 64,))


# Copied by hand from the reconciliation audit (23 Dec 2026). The pairs are two of the six real "review before merge"
# rows; the bracketed notes are part of the IDs as written.
AUDIT_RECONCILIATION_HEADERS = ("Agent | Wave | Original ID | Resource | URL | Revision | Canonical candidate | "
                                "Disposition").split(" | ")
DISTINCT = "Distinct metadata — semantic review pending"
EXACT = "Exact metadata match — review before merge"
P = " [PENDING_REGISTER_LOOKUP]"


def rec(agent, wave, original, candidate, disposition):
    return [agent, wave, original, "A resource", "https://example.com/r", "", candidate, disposition]


RECONCILIATION = [AUDIT_RECONCILIATION_HEADERS,
                  rec("C02", "1", "R001", "C02:1:R001", DISTINCT),                              # row 2: itself
                  rec("Gemini", "3", "RES-071" + P, "Gemini:3:RES-071" + P, EXACT),             # row 3: itself
                  rec("Gemini", "4", "RES-150" + P, "Gemini:3:RES-071" + P, EXACT),             # row 4: proposal
                  rec("Gemini", "3", "RES-090" + P, "Gemini:3:RES-090" + P, EXACT),             # row 5: itself
                  rec("Gemini", "4", "RES-148" + P, "Gemini:3:RES-090" + P, EXACT)]             # row 6: proposal
PAIRS = [("Gemini:4:RES-150" + P, "Gemini:3:RES-071" + P, EXACT, 4),
         ("Gemini:4:RES-148" + P, "Gemini:3:RES-090" + P, EXACT, 6)]


def with_live_resources(project="alpha"):
    conn, store = fresh(project)
    live_run(store, resources=[live_row("resources", agent=a, wave=w, entry_id=e) for a, w, e in (
        ("C02", "1", "R001"), ("Gemini", "3", "RES-071" + P), ("Gemini", "4", "RES-150" + P),
        ("Gemini", "3", "RES-090" + P), ("Gemini", "4", "RES-148" + P))], evidence=[])
    return conn, store


def reconcile(store, rows=None, batch="R1"):
    return rg.import_reconciliation(store, rows=copy.deepcopy(rows or RECONCILIATION), batch_id=batch,
                                    source_revision="sheet-rev-rec", now=NOW)


def decide(store, batch, *decisions):
    with store.batch(batch, source="review", source_revision="-", input_sha256=md.sha256(batch.encode()),
                     now=NOW) as w:
        for from_id, to_id, decision, person in decisions:
            rg.decide_merge(w, from_id, to_id, decision, decided_by=person)


class MergeProposals(unittest.TestCase):
    def test_only_rows_pointing_at_another_record_become_pending_proposals_and_nothing_is_merged(self):
        _, store = with_live_resources()
        before = store.select("SELECT resource_id, fields_sha256 FROM register_resources WHERE project_id = ? "
                              "ORDER BY resource_id")
        report = reconcile(store)
        self.assertEqual((report.status, report.rows, report.self_matches, report.proposals_added), ("committed", 5, 3, 2))
        self.assertEqual(report.dispositions, {DISTINCT: 1, EXACT: 4})
        self.assertEqual(rg.pending_merges(store), PAIRS)
        self.assertEqual(store.select("SELECT resource_id, fields_sha256 FROM register_resources WHERE project_id = ? "
                                      "ORDER BY resource_id"), before)
        self.assertEqual(store.count("register_crosswalk"), 0)
        self.assertEqual(rg.resolve(store, "resources", PAIRS[0][0]), PAIRS[0][0])  # still its own record

    def test_reimports_never_duplicate_or_reopen_a_proposal(self):
        _, store = with_live_resources()
        reconcile(store)
        self.assertEqual(reconcile(store, batch="R2").status, "already_imported")
        decide(store, "D1", (*PAIRS[0][:2], "distinct", "Reviewer A"))
        reordered = [RECONCILIATION[0], *reversed(RECONCILIATION[1:]), [""] * 8]
        report = reconcile(store, reordered, batch="R3")
        self.assertEqual((report.proposals_added, report.proposals_existing, report.blank_rows), (0, 2, 1))
        self.assertEqual(store.select("SELECT from_id, status, decided_by FROM register_merge_proposals "
                                      "WHERE project_id = ? ORDER BY source_row"),
                         [(PAIRS[0][0], "distinct", "Reviewer A"), (PAIRS[1][0], "pending", None)])

    def test_a_decision_needs_a_person_is_final_and_changes_no_identifier(self):
        _, store = with_live_resources()
        reconcile(store)
        for args, code in (((*PAIRS[0][:2], "merged", "Reviewer A"), "value_invalid"),
                           ((*PAIRS[0][:2], "same_work", "  "), "value_invalid"),
                           (("C02:1:R001", PAIRS[0][1], "same_work", "Reviewer A"), "proposal_missing")):
            with self.subTest(code), self.assertRaises(md.StoreError) as caught:
                decide(store, f"D-{code}-{args[2]}", args)
            self.assertEqual(caught.exception.code, code)
        decide(store, "D1", (*PAIRS[0][:2], "same_work", "Reviewer A"))
        with self.assertRaises(md.StoreError) as caught:
            decide(store, "D2", (*PAIRS[0][:2], "distinct", "Reviewer B"))
        self.assertEqual(caught.exception.code, "merge_decision_final")
        self.assertEqual(rg.pending_merges(store), PAIRS[1:])
        self.assertEqual(store.count("register_crosswalk"), 0)
        self.assertEqual(rg.resolve(store, "resources", PAIRS[0][0]), PAIRS[0][0])

    def test_a_proposal_naming_a_record_that_was_never_imported_stops_the_batch(self):
        conn, store = fresh()
        live_run(store, resources=[live_row("resources", agent="Gemini", wave="4", entry_id="RES-150" + P)],
                 evidence=[])
        batches = store.count("batches")
        with self.assertRaises(md.StoreError) as caught:
            reconcile(store)
        self.assertEqual(caught.exception.code, "reconciliation_unresolved")
        self.assertIn("Gemini:3:RES-071" + P, str(caught.exception))
        self.assertEqual((store.count("batches"), store.count("register_merge_proposals")), (batches, 0))

    def test_unusable_rows_and_headers_stop_the_batch_and_write_nothing(self):
        cases = {
            "formula": [RECONCILIATION[0], rec("Gemini", "4", "RES-150" + P, "=HYPERLINK(1)", EXACT)],
            "no candidate": [RECONCILIATION[0], rec("Gemini", "4", "RES-150" + P, "", EXACT)],
            "no disposition": [RECONCILIATION[0], rec("Gemini", "4", "RES-150" + P, "Gemini:3:RES-071" + P, "")],
            "ambiguous part": [RECONCILIATION[0], rec("Gemini:4", "4", "RES-150", "Gemini:3:RES-071" + P, EXACT)],
            "same pair, two dispositions": [RECONCILIATION[0], RECONCILIATION[3],
                                            rec("Gemini", "4", "RES-150" + P, "Gemini:3:RES-071" + P, DISTINCT)],
            "short row": [RECONCILIATION[0], RECONCILIATION[3][:7]],
        }
        for name, rows in cases.items():
            with self.subTest(name):
                _, store = with_live_resources()
                batches = store.count("batches")
                with self.assertRaises(md.StoreError) as caught:
                    reconcile(store, rows)
                self.assertEqual(caught.exception.code, "reconciliation_row_invalid")
                self.assertEqual((store.count("batches"), store.count("register_merge_proposals")), (batches, 0))
        _, store = with_live_resources()
        with self.assertRaises(md.StoreError) as caught:
            reconcile(store, [AUDIT_RECONCILIATION_HEADERS[:-1]] + [r[:-1] for r in RECONCILIATION[1:]])
        self.assertEqual(caught.exception.code, "header_mismatch")

    def test_a_proposal_and_its_reverse_never_both_wait_for_a_decision(self):
        forward, backward = RECONCILIATION[3], rec("Gemini", "3", "RES-071" + P, "Gemini:4:RES-150" + P, EXACT)
        _, store = with_live_resources()
        with self.assertRaises(md.StoreError) as caught:
            reconcile(store, [RECONCILIATION[0], forward, backward])
        self.assertEqual(caught.exception.code, "reconciliation_row_invalid")
        self.assertIn("reverses row 2", str(caught.exception))
        reconcile(store, [RECONCILIATION[0], forward])
        with self.assertRaises(md.StoreError) as caught:
            reconcile(store, [RECONCILIATION[0], backward], batch="R2")
        self.assertEqual(caught.exception.code, "reconciliation_reversed")
        self.assertEqual(store.count("register_merge_proposals"), 1)

    def test_a_changed_disposition_is_reported_and_the_recorded_text_is_kept(self):
        _, store = with_live_resources()
        self.assertEqual(reconcile(store).changed_dispositions, [])
        changed = [list(row) for row in RECONCILIATION]
        changed[3] = rec("Gemini", "4", "RES-150" + P, "Gemini:3:RES-071" + P, DISTINCT)
        report = reconcile(store, changed, batch="R2")
        self.assertEqual(report.changed_dispositions, [f"Gemini:4:RES-150{P} -> Gemini:3:RES-071{P}"])
        self.assertEqual(rg.pending_merges(store), PAIRS)

    def test_a_contract_without_a_reconciliation_tab_is_refused(self):
        _, store = fresh()
        with self.assertRaises(md.StoreError) as caught:
            rg.import_reconciliation(store, rows=RECONCILIATION, batch_id="R1", source_revision="x", now=NOW,
                                     contract=CONTRACT)
        self.assertEqual(caught.exception.code, "contract_invalid")

    def test_proposals_are_scoped_to_one_project(self):
        conn, alpha = with_live_resources("alpha")
        reconcile(alpha)
        beta = md.ProjectStore(conn, "beta")
        with self.assertRaises(md.StoreError) as caught:
            reconcile(beta)  # beta has no register resources of its own
        self.assertEqual(caught.exception.code, "reconciliation_unresolved")
        self.assertEqual(rg.pending_merges(beta), [])
        with self.assertRaises(md.StoreError) as caught:
            decide(beta, "D1", (*PAIRS[0][:2], "same_work", "Reviewer A"))
        self.assertEqual(caught.exception.code, "proposal_missing")
        self.assertEqual(rg.pending_merges(alpha), PAIRS)

    def test_the_schema_keeps_proposals_and_decisions_as_written(self):
        conn, store = with_live_resources()
        reconcile(store)
        decide(store, "D1", (*PAIRS[0][:2], "same_work", "Reviewer A"))
        statements = {
            "delete": "DELETE FROM register_merge_proposals",
            "change a decision": "UPDATE register_merge_proposals SET status = 'distinct' WHERE status = 'same_work'",
            "rewrite a pending disposition": "UPDATE register_merge_proposals SET disposition = 'merged' "
                                             "WHERE status = 'pending'",
            "retarget a pending proposal": "UPDATE register_merge_proposals SET to_id = 'C02:1:R001' "
                                           "WHERE status = 'pending'",
        }
        for name, sql in statements.items():
            with self.subTest(name), self.assertRaises(sqlite3.IntegrityError):
                conn.execute(sql)
        with self.assertRaisesRegex(sqlite3.IntegrityError, "FOREIGN KEY"):
            conn.execute("INSERT INTO register_merge_proposals (project_id, from_id, to_id, disposition, source_row, "
                         "batch_id, status) VALUES ('alpha', 'C02:1:R001', 'C02:9:NONE', ?, 2, 'R1', 'pending')",
                         (EXACT,))
