import csv
import hashlib
import io
import json
from pathlib import Path
import threading
import unittest
from xml.sax.saxutils import escape
import zipfile

import upload_quarantine_reference as q

CASES = json.loads((Path(__file__).resolve().parents[1] / "fixtures/upload-quarantine/cases.v1.json").read_text())["cases"]
MAIN = 'xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"'


def workbook(rows, variant="", extra=None):
    letters, body = "ABCDEFGH", ""
    for r, row in enumerate(rows, 1):
        cells = "".join(f'<c r="{letters[c]}{r}" t="inlineStr"><is><t>{escape(v)}</t></is></c>' for c, v in enumerate(row) if v)
        if variant == "formula" and r == 2:
            cells += f'<c r="I{r}"><f>1+1</f><v>2</v></c>'
        hidden = ' hidden="1"' if variant == "hidden_row" and r == 3 else ""
        body += f'<row r="{r}"{hidden}>{cells}</row>'
    parts = {
        "[Content_Types].xml": "<Types/>",
        "xl/workbook.xml": f'<workbook {MAIN}><sheets><sheet name="Ledger" sheetId="1"/>' + ('<sheet name="Notes" sheetId="2" state="veryHidden"/>' if variant == "hidden_sheet" else "") + "</sheets></workbook>",
        "xl/worksheets/sheet1.xml": f"<worksheet {MAIN}><sheetData>{body}</sheetData></worksheet>",
    }
    if variant == "external_link":
        parts["xl/_rels/workbook.xml.rels"] = '<Relationships><Relationship Id="r1" Target="https://example.invalid/x" TargetMode="External"/></Relationships>'
    if variant == "macro":
        parts["xl/vbaProject.bin"] = "x"
    parts.update(extra or {})
    out = io.BytesIO()
    with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as archive:
        for name, data in parts.items():
            archive.writestr(name, data)
    return out.getvalue()


def case_file(case):
    table = [case["header"], *case["rows"]]
    p = case["profile"]
    # A repeated header cannot be declared as a mapping, so that case keeps the ordinary profile.
    header = case["header"] if len(set(case["header"])) == len(q.FIELDS) else CASES[0]["header"]
    profile = q.Profile(dict(zip(header, q.FIELDS)), p["decimal"], p["group"], p["date"], "America/Toronto", p["delimiter"])
    if case["format"] == "xlsx":
        return workbook(table, case.get("workbook", "")), "xlsx", profile
    out = io.StringIO()
    csv.writer(out, delimiter=p["delimiter"]).writerows(table)
    return out.getvalue().encode(), "csv", profile


BASE_RAW, _, BASE_PROFILE = case_file(CASES[0])
CONTROL = CASES[0]["control"]


def grant(store, name, raw=BASE_RAW, **change):
    store.grant(name, **{**dict(tenant="t1", project="p1", subject="analyst", purpose="cash-review", format="csv", size=len(raw), sha256=hashlib.sha256(raw).hexdigest(), expires_at=1000, now=0), **change})


class Cases(unittest.TestCase):
    def test_25_predeclared_outcomes(self):
        self.assertEqual(len(CASES), 25)
        for case in CASES:
            with self.subTest(case["name"]):
                raw, kind, profile = case_file(case)
                store = q.Quarantine()
                grant(store, "u", raw, format=kind)
                store.put("u", "t1", 1, raw, 1)
                store.complete("u", "t1", 2, permitted=True)
                self.assertEqual(store.parse("u", "t1", profile, case["control"]), case["expected"])

    def test_rows_keep_their_source(self):
        raw, _, profile = case_file(CASES[1])
        first = q.normalize(q.read_xlsx(raw), profile)[0]
        self.assertEqual(first["minor"], 125000)
        self.assertEqual(first["source"], {"sheet": "Ledger", "cell": "G2", "row": 2, "amount_text": "1,250.00", "date_text": "2027-01-05",
                                           "time_zone": "America/Toronto", "normalization": q.NORMALIZATION})


class Parsing(unittest.TestCase):
    def refused(self, code, call, *args):
        with self.assertRaises(q.Refusal) as caught:
            call(*args)
        self.assertEqual(caught.exception.code, code)

    def test_malformed_csv(self):
        self.refused("ENCODING_INVALID", q.read_csv, b"\xff\xfea")
        self.refused("CELL_INVALID", q.read_csv, b"a\0b")
        self.refused("CELL_INVALID", q.read_csv, b"a," + b"x" * 1001)
        self.refused("CSV_MALFORMED", q.read_csv, b'a,"b')
        self.refused("TOO_MANY_ROWS", q.read_csv, b"a\n" * (q.MAX_ROWS + 2))
        self.assertEqual(len(q.read_csv(b"a\n" * (q.MAX_ROWS + 1))), q.MAX_ROWS + 1)
        for cell in (b"@SUM(A1)", b"+A1", b"-A1", b"=1"):
            self.refused("FORMULA_REFUSED", q.read_csv, cell)

    def test_hostile_workbooks(self):
        rows = [CASES[0]["header"], *CASES[0]["rows"]]
        sheet = "xl/worksheets/sheet1.xml"
        doctype = '<!DOCTYPE x [<!ENTITY a "b">]><worksheet/>'
        self.refused("XML_DECLARATION_REFUSED", q.read_xlsx, workbook(rows, extra={sheet: doctype}))
        self.refused("XML_DECLARATION_REFUSED", q.read_xlsx, workbook(rows, extra={sheet: "<!DOCTYPE worksheet><worksheet/>"}))
        self.refused("XML_MALFORMED", q.read_xlsx, workbook(rows, extra={sheet: "<worksheet>"}))
        self.refused("ARCHIVE_REFUSED", q.read_xlsx, workbook(rows, extra={"xl/media/x": "0" * 3_000_000}))
        self.refused("ARCHIVE_REFUSED", q.read_xlsx, workbook(rows, extra={"../x": "a"}))
        self.refused("ARCHIVE_REFUSED", q.read_xlsx, workbook(rows, extra={f"m{i}": "a" for i in range(70)}))
        self.refused("ARCHIVE_REFUSED", q.read_xlsx, b"PK\x03\x04broken")
        self.refused("ONE_SHEET_REQUIRED", q.read_xlsx, workbook(rows, extra={"xl/worksheets/sheet2.xml": "<worksheet/>"}))
        self.refused("ROW_GAP", q.read_xlsx, workbook(rows, extra={sheet: '<worksheet><row r="1"><c r="A1"><v>1</v></c></row><row r="3"><c r="A3"><v>1</v></c></row></worksheet>'}))
        for cell in ('<c r="A1" t="e"><v>#REF!</v></c>', '<c r="A1" t="b"><v>1</v></c>', '<c r="A1" t="s"><v>9</v></c>', '<c r="A1"/><c r="A1"/>', '<c r="ZZZ1"/>'):
            self.refused("CELL_INVALID", q.read_xlsx, workbook(rows, extra={sheet: f'<worksheet><row r="1">{cell}</row></worksheet>'}))

    def test_empty_file_and_row_width(self):
        self.refused("FILE_EMPTY", q.normalize, [], BASE_PROFILE)
        self.refused("ROW_WIDTH", q.normalize, q.read_csv(BASE_RAW + b"E9,receipt\r\n"), BASE_PROFILE)
        self.refused("ENTRY_DUPLICATE", q.normalize, q.read_csv(BASE_RAW + BASE_RAW.splitlines(True)[1]), BASE_PROFILE)

    def test_an_entry_is_reversed_once(self):
        rows = q.normalize(q.read_csv(BASE_RAW), BASE_PROFILE)
        undo = {**rows[3], "type": "reversal", "reverses": "E4"}
        report = q.reconcile([*rows, {**undo, "entry_id": "E5"}, {**undo, "entry_id": "E6"}], {**CONTROL, "rows": 6})
        self.assertEqual(report["exceptions"], ["closing_cash_difference:USD:30010", "reversal_unmatched:E6"])

    def test_later_exports_neutralize_formulas(self):
        self.assertEqual([q.spreadsheet_safe(v) for v in ("=1", " @x", "-1", "\tx", "Acme")], ["'=1", "' @x", "'-1", "'\tx", "Acme"])


class Upload(unittest.TestCase):
    refused = Parsing.refused

    def admitted(self, store, name="u", raw=BASE_RAW, **change):
        grant(store, name, raw, **change)
        store.put(name, "t1", 1, raw, 1)
        store.complete(name, "t1", 2, permitted=True)
        store.parse(name, "t1", BASE_PROFILE, CONTROL)

    def test_only_a_reviewed_snapshot_is_selectable(self):
        store = q.Quarantine()
        self.admitted(store)
        digest = hashlib.sha256(BASE_RAW).hexdigest()
        self.assertEqual(store.selectable("t1", "p1"), [])
        self.refused("SELF_REVIEW", store.review, "u", "t1", "analyst", digest)
        self.refused("CONTENT_MISMATCH", store.review, "u", "t1", "controller", "0" * 64)
        self.refused("NOT_FOUND", store.review, "u", "t2", "controller", digest)
        store.review("u", "t1", "controller", digest)
        self.assertEqual(store.selectable("t1", "p1"), [("u", digest)])
        self.assertEqual(store.selectable("t2", "p1"), [])

    def test_interrupted_upload_resumes_once(self):
        store = q.Quarantine()
        grant(store, "u")
        store.put("u", "t1", 2, BASE_RAW[100:], 1)
        self.refused("UPLOAD_INCOMPLETE", lambda: store.complete("u", "t1", 2, permitted=True))
        store.put("u", "t1", 1, BASE_RAW[:100], 3)
        store.put("u", "t1", 1, BASE_RAW[:100], 4)
        self.refused("PART_CONFLICT", store.put, "u", "t1", 1, b"other", 4)
        self.assertEqual([store.complete("u", "t1", 5, permitted=True) for _ in range(2)], ["queued", "already_complete"])

    def test_completion_checks(self):
        store = q.Quarantine()
        grant(store, "size", size=10)
        self.refused("SIZE_EXCEEDED", store.put, "size", "t1", 1, BASE_RAW, 1)
        grant(store, "digest", sha256="0" * 64)
        store.put("digest", "t1", 1, BASE_RAW, 1)
        self.refused("CONTENT_MISMATCH", lambda: store.complete("digest", "t1", 2, permitted=True))
        grant(store, "format", format="xlsx")
        store.put("format", "t1", 1, BASE_RAW, 1)
        self.refused("FORMAT_MISMATCH", lambda: store.complete("format", "t1", 2, permitted=True))
        grant(store, "right")
        store.put("right", "t1", 1, BASE_RAW, 1)
        self.refused("PERMISSION_WITHDRAWN", lambda: store.complete("right", "t1", 2, permitted=False))
        self.refused("GRANT_EXPIRED", lambda: store.complete("right", "t1", 1000, permitted=True))
        self.refused("GRANT_INVALID", lambda: grant(store, "long", expires_at=3601))

    def test_abandoned_parts_expire(self):
        store = q.Quarantine()
        grant(store, "u")
        store.put("u", "t1", 1, BASE_RAW[:50], 1)
        self.assertEqual((store.expire(999), store.expire(1000), store.expire(1001)), ([], ["u"], []))
        self.refused("STATE_REFUSED", store.put, "u", "t1", 2, BASE_RAW[50:], 1001)

    def test_two_simultaneous_imports_admit_one(self):
        store, results, gate = q.Quarantine(), [], threading.Barrier(2)
        for name in ("a", "b"):
            grant(store, name)
            store.put(name, "t1", 1, BASE_RAW, 1)

        def finish(name):
            gate.wait()
            try:
                results.append(store.complete(name, "t1", 2, permitted=True))
            except q.Refusal as refusal:
                results.append(refusal.code)

        threads = [threading.Thread(target=finish, args=(name,)) for name in ("a", "b")]
        [t.start() for t in threads]
        [t.join() for t in threads]
        self.assertEqual(sorted(results), ["DUPLICATE_CONTENT", "queued"])

    def test_deletion_while_queued_or_running_wins(self):
        store = q.Quarantine()
        grant(store, "u")
        store.put("u", "t1", 1, BASE_RAW, 1)
        store.complete("u", "t1", 2, permitted=True)
        original = q.reconcile
        try:
            q.reconcile = lambda *a: (store.delete("u", "t1"), original(*a))[1]
            self.refused("STATE_REFUSED", store.parse, "u", "t1", BASE_PROFILE, CONTROL)
        finally:
            q.reconcile = original
        self.refused("STATE_REFUSED", store.parse, "u", "t1", BASE_PROFILE, CONTROL)
        self.assertEqual(store.selectable("t1", "p1"), [])

    def test_exception_needs_an_owner_and_a_corrected_file(self):
        store = q.Quarantine()
        short = b"".join(BASE_RAW.splitlines(True)[:-1])
        self.admitted(store, "first", short)
        self.refused("STATE_REFUSED", store.review, "first", "t1", "controller", hashlib.sha256(short).hexdigest())
        self.refused("DISPOSITION_REQUIRED", lambda: grant(store, "second", corrects="first"))
        owner = {"owner": "controller", "reason": "Rent row was missing"}
        self.refused("CORRECTION_INVALID", lambda: grant(store, "same", short, corrects="first", disposition=owner))
        self.refused("CORRECTION_INVALID", lambda: grant(store, "elsewhere", tenant="t2", corrects="first", disposition=owner))
        self.admitted(store, "second", corrects="first", disposition=owner)
        store.review("second", "t1", "controller", hashlib.sha256(BASE_RAW).hexdigest())
        self.assertEqual([name for name, _ in store.selectable("t1", "p1")], ["second"])


if __name__ == "__main__":
    unittest.main()
