"""Admit a financial upload only after quarantine, passive parsing and an exact reconciliation (#1536).

Offline reference with synthetic files. It keeps everything in memory: no storage, route, worker or real upload uses it.
Formulas, macros, external links and hidden content are refused, never evaluated or dropped.
"""
from __future__ import annotations

import csv
from dataclasses import dataclass, field
from datetime import datetime
from decimal import Decimal
import hashlib
import io
import re
import threading
from xml.parsers import expat
import zipfile

MAX_BYTES, MAX_PART, MAX_ROWS, MAX_CELL = 2_000_000, 256_000, 5_000, 1_000
MAX_MEMBERS, MAX_EXPANDED, MAX_RATIO = 64, 8_000_000, 100
FIELDS = ("entry_id", "type", "date", "party", "invoice", "currency", "amount", "reverses")
MINOR_DIGITS = {"USD": 2, "CAD": 2, "EUR": 2, "JPY": 0}
TYPES = ("invoice", "receipt", "disbursement", "reversal")
NORMALIZATION = "ledger-normalization-v1"


class Refusal(ValueError):
    """The code is safe to show. `where` is a row or part name, never a cell value."""

    def __init__(self, code, where=""):
        self.code, self.where = code, where
        super().__init__(f"{code}: {where}" if where else code)


@dataclass(frozen=True)
class Cell:
    text: str
    sheet: str
    ref: str
    row: int


@dataclass(frozen=True)
class Profile:
    """How the file is declared to be written. Nothing is guessed from the values."""
    columns: dict
    decimal_mark: str
    group_mark: str
    date_format: str
    time_zone: str
    delimiter: str = ","

    def __post_init__(self):
        if self.decimal_mark not in {".", ","} or self.group_mark not in {".", ",", " ", "'", ""} or self.decimal_mark == self.group_mark:
            raise Refusal("PROFILE_INVALID", "number marks")
        if self.date_format not in {"YYYY-MM-DD", "DD/MM/YYYY", "MM/DD/YYYY"}:
            raise Refusal("PROFILE_INVALID", "date format")
        if self.delimiter not in {",", ";", "\t"}:
            raise Refusal("PROFILE_INVALID", "delimiter")
        if len(set(self.columns.values())) != len(self.columns) or set(self.columns.values()) != set(FIELDS):
            raise Refusal("MAPPING_AMBIGUOUS", "columns")


def spreadsheet_safe(value):
    """Text for a later CSV or workbook export. A leading formula character is neutralized."""
    return "'" + value if value.lstrip(" \t\r\n")[:1] in {"=", "+", "-", "@"} or value[:1] in {"\t", "\r"} else value


def _check_text(text, where):
    if len(text) > MAX_CELL or any(ord(c) < 32 or ord(c) == 127 for c in text):
        raise Refusal("CELL_INVALID", where)
    if text[:1] in {"=", "@"} or re.match(r"[+-](?![0-9])", text):
        raise Refusal("FORMULA_REFUSED", where)
    return text


def read_csv(raw, delimiter=","):
    try:
        text = raw.decode("utf-8-sig")
    except UnicodeDecodeError as error:
        raise Refusal("ENCODING_INVALID") from error
    if "\0" in text:
        raise Refusal("CELL_INVALID", "NUL")
    rows = []
    reader = csv.reader(io.StringIO(text, newline=""), delimiter=delimiter, strict=True)
    try:
        for values in reader:
            if len(rows) > MAX_ROWS:
                raise Refusal("TOO_MANY_ROWS")
            number = len(rows) + 1
            rows.append([Cell(_check_text(v, f"row {number}"), "csv", f"R{number}C{i + 1}", number) for i, v in enumerate(values)])
    except csv.Error as error:
        raise Refusal("CSV_MALFORMED", f"line {reader.line_num}") from error
    return rows


def _elements(data, name):
    """Start tags with attributes and text, by local name. A document type or entity declaration is refused."""
    events, stack = [], []
    parser = expat.ParserCreate(namespace_separator=" ")

    def refuse(*_):
        raise Refusal("XML_DECLARATION_REFUSED", name)

    def start(tag, attributes):
        node = [tag.rsplit(" ", 1)[-1], {k.rsplit(" ", 1)[-1]: v for k, v in attributes.items()}, "", tuple(n[0] for n in stack)]
        events.append(node)
        stack.append(node)

    def text(value):
        if stack:
            stack[-1][2] += value

    parser.StartDoctypeDeclHandler = parser.EntityDeclHandler = parser.ExternalEntityRefHandler = refuse
    parser.StartElementHandler, parser.CharacterDataHandler = start, text
    parser.EndElementHandler = lambda _: stack.pop()
    try:
        parser.Parse(data, True)
    except expat.ExpatError as error:
        raise Refusal("XML_MALFORMED", name) from error
    return events


def _members(raw):
    try:
        archive = zipfile.ZipFile(io.BytesIO(raw))
        infos = archive.infolist()
        names = [i.filename for i in infos]
        if len(infos) > MAX_MEMBERS or len({n.lower() for n in names}) != len(names):
            raise Refusal("ARCHIVE_REFUSED", "members")
        if sum(i.file_size for i in infos) > MAX_EXPANDED or any(i.file_size > MAX_RATIO * max(i.compress_size, 1) for i in infos):
            raise Refusal("ARCHIVE_REFUSED", "expansion")
        if any(i.flag_bits & 1 or n.startswith("/") or "\\" in n or ".." in n.split("/") for i, n in zip(infos, names)):
            raise Refusal("ARCHIVE_REFUSED", "member")
        result, total = {}, 0
        for info in infos:
            with archive.open(info) as stream:  # the header may lie, so the read itself is bounded
                data = stream.read(MAX_EXPANDED - total + 1)
            total += len(data)
            if total > MAX_EXPANDED:
                raise Refusal("ARCHIVE_REFUSED", "expansion")
            result[info.filename] = data
        return result
    except (zipfile.BadZipFile, NotImplementedError, EOFError, RuntimeError, OSError) as error:
        raise Refusal("ARCHIVE_REFUSED", "unreadable") from error


def _column(reference):
    number = 0
    for letter in reference:
        number = number * 26 + ord(letter) - 64
    return number


def read_xlsx(raw):
    members = _members(raw)
    active = re.compile(r"vbaproject|macrosheets|externallinks|embeddings|activex|ctrlprops|connections\.xml|querytables|customxml", re.I)
    if any(active.search(name) or name.lower().endswith(".bin") for name in members):
        raise Refusal("ACTIVE_CONTENT_REFUSED")
    for name in members:
        if name.endswith(".rels") and any(a.get("TargetMode", "").lower() == "external" for _, a, _, _ in _elements(members[name], name)):
            raise Refusal("EXTERNAL_LINK_REFUSED", name)
    if "xl/workbook.xml" not in members or "[Content_Types].xml" not in members:
        raise Refusal("WORKBOOK_INVALID")
    workbook = _elements(members["xl/workbook.xml"], "workbook")
    sheets = [a for tag, a, _, _ in workbook if tag == "sheet"]
    if any(s.get("state", "visible") != "visible" for s in sheets):
        raise Refusal("HIDDEN_CONTENT_REFUSED", "sheet")
    if any(tag == "definedName" for tag, *_ in workbook):
        raise Refusal("FORMULA_REFUSED", "defined name")
    parts = [n for n in members if n.startswith("xl/worksheets/") and n.endswith(".xml")]
    if len(sheets) != 1 or len(parts) != 1:
        raise Refusal("ONE_SHEET_REQUIRED")
    shared = []
    for tag, _, text, parents in _elements(members["xl/sharedStrings.xml"], "strings") if "xl/sharedStrings.xml" in members else []:
        if tag == "si":
            shared.append("")
        elif tag == "t" and "rPh" not in parents:
            shared[-1] += text
    sheet, rows, cell, kind = sheets[0].get("name", ""), {}, None, None
    for tag, attributes, text, parents in _elements(members[parts[0]], "sheet"):
        if tag in {"row", "col"} and attributes.get("hidden", "0") not in {"0", "false"}:
            raise Refusal("HIDDEN_CONTENT_REFUSED", tag)
        if tag == "f":
            raise Refusal("FORMULA_REFUSED", cell or "")
        if tag == "mergeCell":
            raise Refusal("MERGED_CELL_REFUSED")
        if tag == "c":
            cell, kind = attributes.get("r", ""), attributes.get("t", "n")
            match = re.fullmatch(r"([A-Z]{1,3})([1-9][0-9]{0,6})", cell)
            if not match or kind not in {"n", "s", "inlineStr"} or int(match[2]) > MAX_ROWS + 1 or _column(match[1]) > 64:
                raise Refusal("CELL_INVALID", cell)
            row, column = int(match[2]), _column(match[1])
            if column in rows.setdefault(row, {}):
                raise Refusal("CELL_INVALID", cell)
            rows[row][column] = Cell("", sheet, cell, row)
        elif tag == "v" or (tag == "t" and "is" in parents):
            if kind == "s":
                if not text.isdecimal() or int(text) >= len(shared):
                    raise Refusal("CELL_INVALID", cell)
                text = shared[int(text)]
            old = rows[row][column]
            rows[row][column] = Cell(_check_text(old.text + text, cell), sheet, cell, row)
    if not rows:
        return []
    width = max(max(r, default=0) for r in rows.values())
    if sorted(rows) != list(range(1, len(rows) + 1)):
        raise Refusal("ROW_GAP")
    return [[rows[r].get(c, Cell("", sheet, "", r)) for c in range(1, width + 1)] for r in sorted(rows)]


def _amount(text, currency, profile, where):
    group, mark = re.escape(profile.group_mark), re.escape(profile.decimal_mark)
    grouped = rf"[0-9]{{1,3}}(?:{group}[0-9]{{3}})+" if profile.group_mark else r"(?!)"
    match = re.fullmatch(rf"(?P<whole>[0-9]{{1,15}}|{grouped})(?:{mark}(?P<part>[0-9]+))?", text)
    if not match:
        raise Refusal("AMOUNT_INVALID", where)
    part = match["part"] or ""
    digits = MINOR_DIGITS[currency]
    # 1.250 in a two-decimal currency may mean 1.25 or 1250, so extra digits are refused even when they are zeros.
    if len(part) > digits:
        raise Refusal("AMOUNT_PRECISION", where)
    whole = match["whole"].replace(profile.group_mark, "") if profile.group_mark else match["whole"]
    return int((Decimal(f"{whole}.{part or 0}") * 10 ** digits).to_integral_exact())


def _date(text, profile, where):
    pattern = {"YYYY-MM-DD": "%Y-%m-%d", "DD/MM/YYYY": "%d/%m/%Y", "MM/DD/YYYY": "%m/%d/%Y"}[profile.date_format]
    if not re.fullmatch(r"[0-9]{4}-[0-9]{2}-[0-9]{2}|[0-9]{2}/[0-9]{2}/[0-9]{4}", text):
        raise Refusal("DATE_INVALID", where)
    try:
        return datetime.strptime(text, pattern).date().isoformat()
    except ValueError as error:
        raise Refusal("DATE_INVALID", where) from error


def normalize(rows, profile):
    """Typed ledger rows. Each keeps the sheet, cell, row and original text of its amount and date."""
    if not rows:
        raise Refusal("FILE_EMPTY")
    header = [c.text for c in rows[0]]
    if len(set(header)) != len(header) or set(header) != set(profile.columns):
        raise Refusal("MAPPING_AMBIGUOUS", "header")
    names = [profile.columns[h] for h in header]
    result = []
    for cells in rows[1:]:
        where = f"row {cells[0].row}" if cells else f"row {len(result) + 2}"
        if len(cells) != len(names):
            raise Refusal("ROW_WIDTH", where)
        row = dict(zip(names, cells))
        currency, kind = row["currency"].text, row["type"].text
        if currency not in MINOR_DIGITS:
            raise Refusal("CURRENCY_UNKNOWN", where)
        if kind not in TYPES or not row["entry_id"].text or not row["party"].text:
            raise Refusal("FIELD_INVALID", where)
        if (kind in {"invoice", "receipt"}) != bool(row["invoice"].text) or (kind == "reversal") != bool(row["reverses"].text):
            raise Refusal("FIELD_INVALID", where)
        result.append({"entry_id": row["entry_id"].text, "type": kind, "date": _date(row["date"].text, profile, where), "party": row["party"].text,
                       "invoice": row["invoice"].text, "currency": currency, "minor": _amount(row["amount"].text, currency, profile, where),
                       "reverses": row["reverses"].text,
                       "source": {"sheet": row["amount"].sheet, "cell": row["amount"].ref, "row": row["amount"].row, "amount_text": row["amount"].text,
                                  "date_text": row["date"].text, "time_zone": profile.time_zone, "normalization": NORMALIZATION}})
    if len({r["entry_id"] for r in result}) != len(result):
        raise Refusal("ENTRY_DUPLICATE")
    return result


def reconcile(rows, control):
    """Exact totals by currency, and every exception. `control` comes from the institution, not from the file."""
    exceptions, entries = [], {r["entry_id"]: r for r in rows}
    if len(rows) != control["rows"]:
        exceptions.append(f"row_count:{len(rows)}:{control['rows']}")
    cash, receivable, invoices, paid, reversed_ids = {}, {}, {}, {}, set()

    def post(row, sign):
        c, amount = row["currency"], sign * row["minor"]
        if row["type"] == "invoice":
            receivable[c] = receivable.get(c, 0) + amount
        elif row["type"] == "receipt":
            cash[c], receivable[c] = cash.get(c, 0) + amount, receivable.get(c, 0) - amount
            key = (row["party"], row["invoice"], c)
            paid[key] = paid.get(key, 0) + amount
        else:
            cash[c] = cash.get(c, 0) - amount

    for row in rows:
        if row["type"] == "reversal":
            original = entries.get(row["reverses"])
            if not original or original["type"] == "reversal" or original["entry_id"] in reversed_ids or \
                    (original["currency"], original["minor"], original["party"]) != (row["currency"], row["minor"], row["party"]) or row["date"] < original["date"]:
                exceptions.append(f"reversal_unmatched:{row['entry_id']}")
                continue
            reversed_ids.add(original["entry_id"])
            post(original, -1)
        else:
            post(row, 1)
    live = [r for r in rows if r["type"] != "reversal" and r["entry_id"] not in reversed_ids]
    for row in (r for r in live if r["type"] == "invoice"):
        key = (row["party"], row["invoice"])
        if key in invoices:
            exceptions.append(f"invoice_duplicate:{row['entry_id']}")
        invoices.setdefault(key, row)
    for row in (r for r in live if r["type"] == "receipt"):
        invoice = invoices.get((row["party"], row["invoice"]))
        if not invoice:
            exceptions.append(f"receipt_unmatched:{row['entry_id']}")
        elif invoice["currency"] != row["currency"]:
            exceptions.append(f"receipt_currency:{row['entry_id']}")
    for (party, number, currency), amount in paid.items():
        invoice = invoices.get((party, number))
        if invoice and invoice["currency"] == currency and amount > invoice["minor"]:
            exceptions.append(f"invoice_overpaid:{invoice['entry_id']}")
    totals = {}
    for currency in sorted(set(control["currencies"]) | set(cash) | set(receivable)):
        c = control["currencies"].get(currency)
        if c is None:
            exceptions.append(f"currency_without_control:{currency}")
            continue
        totals[currency] = {"closing_cash": c["opening_cash"] + cash.get(currency, 0), "closing_receivable": c["opening_receivable"] + receivable.get(currency, 0)}
        for name, value in totals[currency].items():
            if value != c[name]:
                exceptions.append(f"{name}_difference:{currency}:{value - c[name]}")
    return {"totals": totals, "exceptions": sorted(exceptions)}


@dataclass
class _Upload:
    grant: dict
    parts: dict = field(default_factory=dict)
    state: str = "receiving"
    raw: bytes = b""
    sha256: str = ""
    rows: list = field(default_factory=list)
    report: dict = field(default_factory=dict)
    reviewer: str = ""


class Quarantine:
    """The states an upload passes through. One lock stands in for the database constraints a service would need."""

    def __init__(self):
        self._uploads, self._lock = {}, threading.Lock()

    def grant(self, upload_id, *, tenant, project, subject, purpose, format, size, sha256, expires_at, now, corrects=None, disposition=None):
        with self._lock:
            if upload_id in self._uploads:
                raise Refusal("UPLOAD_EXISTS")
            if format not in {"csv", "xlsx"} or not 0 < size <= MAX_BYTES or not re.fullmatch(r"[0-9a-f]{64}", sha256) or not 0 < expires_at - now <= 3600:
                raise Refusal("GRANT_INVALID")
            if corrects is not None:
                earlier = self._uploads.get(corrects)
                if not earlier or earlier.grant["tenant"] != tenant or earlier.state != "exceptions" or earlier.sha256 == sha256:
                    raise Refusal("CORRECTION_INVALID")
                if not disposition or not disposition.get("owner") or not disposition.get("reason"):
                    raise Refusal("DISPOSITION_REQUIRED")
            self._uploads[upload_id] = _Upload(dict(tenant=tenant, project=project, subject=subject, purpose=purpose, format=format, size=size,
                                                    sha256=sha256, expires_at=expires_at, corrects=corrects, disposition=disposition))

    def _open(self, upload_id, tenant, *states):
        upload = self._uploads.get(upload_id)
        if not upload or upload.grant["tenant"] != tenant:
            raise Refusal("NOT_FOUND")
        if states and upload.state not in states:
            raise Refusal("STATE_REFUSED", upload.state)
        return upload

    def put(self, upload_id, tenant, number, data, now):
        with self._lock:
            upload = self._open(upload_id, tenant, "receiving")
            if now >= upload.grant["expires_at"]:
                raise Refusal("GRANT_EXPIRED")
            if not 0 < len(data) <= MAX_PART or not 1 <= number <= 64:
                raise Refusal("PART_INVALID")
            if upload.parts.get(number, data) != data:
                raise Refusal("PART_CONFLICT")
            if sum(map(len, upload.parts.values())) + (0 if number in upload.parts else len(data)) > upload.grant["size"]:
                raise Refusal("SIZE_EXCEEDED")
            upload.parts[number] = data

    def complete(self, upload_id, tenant, now, *, permitted):
        """`permitted` is the current source decision (#1537). Asking again after success changes nothing."""
        with self._lock:
            upload = self._open(upload_id, tenant, "receiving", "queued")
            if upload.state == "queued":
                return "already_complete"
            if now >= upload.grant["expires_at"]:
                raise Refusal("GRANT_EXPIRED")
            if not permitted:
                raise Refusal("PERMISSION_WITHDRAWN")
            raw = b"".join(upload.parts[n] for n in sorted(upload.parts))
            if sorted(upload.parts) != list(range(1, len(upload.parts) + 1)) or len(raw) != upload.grant["size"]:
                raise Refusal("UPLOAD_INCOMPLETE")
            if hashlib.sha256(raw).hexdigest() != upload.grant["sha256"]:
                raise Refusal("CONTENT_MISMATCH")
            if raw.startswith(b"PK\x03\x04") != (upload.grant["format"] == "xlsx"):
                raise Refusal("FORMAT_MISMATCH")
            if any(u is not upload and u.grant["tenant"] == tenant and u.grant["project"] == upload.grant["project"] and u.sha256 == upload.grant["sha256"]
                   and u.state in {"queued", "exceptions", "reconciled", "admitted"} for u in self._uploads.values()):
                raise Refusal("DUPLICATE_CONTENT")
            upload.raw, upload.sha256, upload.parts, upload.state = raw, upload.grant["sha256"], {}, "queued"
            return "queued"

    def parse(self, upload_id, tenant, profile, control):
        with self._lock:
            upload = self._open(upload_id, tenant, "queued")
            raw, kind = upload.raw, upload.grant["format"]
        try:
            rows = normalize(read_csv(raw, profile.delimiter) if kind == "csv" else read_xlsx(raw), profile)
            report = reconcile(rows, control)
            state = "exceptions" if report["exceptions"] else "reconciled"
        except Refusal as refusal:
            rows, report, state = [], {"refused": refusal.code}, "refused"
        with self._lock:
            # A deletion while the job was running wins. Its result is dropped.
            if upload.state != "queued":
                raise Refusal("STATE_REFUSED", upload.state)
            upload.rows, upload.report, upload.state = rows, report, state
        return report

    def review(self, upload_id, tenant, reviewer, sha256):
        with self._lock:
            upload = self._open(upload_id, tenant, "reconciled")
            if reviewer == upload.grant["subject"]:
                raise Refusal("SELF_REVIEW")
            if sha256 != upload.sha256:
                raise Refusal("CONTENT_MISMATCH")
            upload.reviewer, upload.state = reviewer, "admitted"

    def delete(self, upload_id, tenant):
        with self._lock:
            upload = self._open(upload_id, tenant)
            upload.raw, upload.rows, upload.parts, upload.state = b"", [], {}, "deleted"

    def expire(self, now):
        """Drop the parts of every unfinished upload whose grant has ended."""
        with self._lock:
            expired = [k for k, u in self._uploads.items() if u.state == "receiving" and now >= u.grant["expires_at"]]
            for key in expired:
                self._uploads[key].parts, self._uploads[key].state = {}, "expired"
            return sorted(expired)

    def selectable(self, tenant, project):
        with self._lock:
            return sorted((k, u.sha256) for k, u in self._uploads.items() if u.state == "admitted" and (u.grant["tenant"], u.grant["project"]) == (tenant, project))
