"""Database migration and schema intelligence (#1632).

Works from the repository at one commit. It never connects to a database.

The module does three things:

1. Discovers migration sets:
   - Drizzle folders, which have `meta/_journal.json`;
   - D1 and other `migrations/` folders, which are applied in filename order.
2. Orders each set and checks the order:
   - for Drizzle it uses the rules of `platform/packages/db/src/migration-guard.ts` `journalIssues`, which is the
     repository's own guard; this module reports and does not replace it;
   - for filename order it checks numbering.
3. Replays the statements in order over an in-memory schema model. That gives the tables, columns and constraints at
   every step, and findings with a severity:
   - `error`: a statement acts on an object that does not exist at that point. Examples are an orphan or
     forward-referenced foreign key, ALTER/INDEX/TRIGGER on a missing table or column, and a duplicate CREATE without
     IF NOT EXISTS.
   - `breaking`: a change that can break existing readers or writers. Examples are DROP TABLE/COLUMN, RENAME, column
     type change, SET NOT NULL on an existing column, and a NOT NULL column added without a default.
   - `opaque`: a statement the model does not interpret, such as `DO $$ … $$` blocks, dynamic `EXECUTE` and data
     statements. It is listed with its lines and never counted as checked.
   - `info`: idx gaps and missing Drizzle snapshots.

Test links are lexical: a test file that mentions a table name as a whole word. They are labelled `lexical`. A table
with no mention is listed as such. That does not mean it is untested.
"""
from __future__ import annotations

import json
import posixpath
import re

from .index import DEFAULT_EXCLUDE, canonical_bytes, seal
from .source import GitTree
from . import symbols as S

MIGRATIONS_SCHEMA = "gefi.repo-migrations/v1"
IDENT = S.SQL_IDENT
QNAME = rf"{IDENT}(?:\s*\.\s*{IDENT})?"
TEST_PATH = re.compile(r"(^|/)(tests?|__tests__|e2e)/|\.(test|spec)\.[cm]?[jt]sx?$|(^|/)test_[^/]*\.py$")
TEST_TEXT_EXTENSIONS = (".ts", ".tsx", ".mts", ".js", ".mjs", ".py", ".sql")

LIMITATIONS = [
    "statements inside DO blocks, functions and dynamic EXECUTE are not interpreted (reported as opaque)",
    "column types are compared as written after case and whitespace folding; no type-compatibility rules",
    "expression indexes and partial-index predicates are not checked for column existence",
    "test links are whole-word text matches of table names in test files, not query analysis",
]


def split_top(text: str, sep: str = ",") -> list[str]:
    """Split on `sep` at parenthesis depth 0, outside quotes."""
    parts, depth, start, i, n = [], 0, 0, 0, len(text)
    while i < n:
        c = text[i]
        if c in "'\"":
            j = i + 1
            while j < n and not (text[j] == c and (j + 1 >= n or text[j + 1] != c)):
                j += 2 if text[j] == c else 1
            i = j + 1
            continue
        if c == "(":
            depth += 1
        elif c == ")":
            depth -= 1
        elif c == sep and depth == 0:
            parts.append(text[start:i]); start = i + 1
        i += 1
    parts.append(text[start:])
    return [p.strip() for p in parts if p.strip()]


def names_in(group: str) -> list[str]:
    return [S.sql_name(p) for p in split_top(group)]


def norm_type(text: str) -> str:
    return " ".join(text.lower().split())


# ---------------------------------------------------------------------------------------------------------------------

def discover(tree: GitTree) -> list[dict]:
    paths = set(tree.paths())
    sets = []
    for path in sorted(paths):
        if path.endswith("/meta/_journal.json"):
            folder = path[: -len("/meta/_journal.json")]
            sets.append({"dir": folder, "order": "drizzle-journal"})
    drizzle_dirs = {s["dir"] for s in sets}
    for folder in sorted({posixpath.dirname(p) for p in paths if p.endswith(".sql")}):
        if folder in drizzle_dirs or posixpath.basename(folder) != "migrations":
            continue
        sets.append({"dir": folder, "order": "filename"})
    for s in sets:
        s["dialect"] = dialect_of(tree, s, paths)
    return sets


def dialect_of(tree: GitTree, migration_set: dict, paths: set) -> str:
    if migration_set["order"] == "drizzle-journal":
        try:
            return json.loads(tree.read(migration_set["dir"] + "/meta/_journal.json")).get("dialect") or "unknown"
        except (ValueError, AttributeError, RecursionError):
            return "unknown"
    folder = migration_set["dir"]
    while folder:
        for name in ("wrangler.toml", "wrangler.jsonc", "wrangler.json"):
            candidate = posixpath.join(folder, name)
            if candidate in paths and "d1_databases" in tree.read(candidate).decode("utf-8", "replace"):
                return "sqlite-d1"
        folder = posixpath.dirname(folder)
    return "unknown"


def order(tree: GitTree, migration_set: dict) -> tuple[list[dict], list[dict]]:
    folder = migration_set["dir"]
    sql = sorted(p for p in tree.paths() if posixpath.dirname(p) == folder and p.endswith(".sql"))
    findings: list[dict] = []

    def finding(kind, severity, file, detail, line=None):
        findings.append({"kind": kind, "severity": severity, "file": file, "line": line, "detail": detail})

    if migration_set["order"] == "drizzle-journal":
        journal_path = folder + "/meta/_journal.json"
        try:
            entries = json.loads(tree.read(journal_path))["entries"]
            if not isinstance(entries, list) or not all(
                    isinstance(e, dict) and isinstance(e.get("tag"), str) and type(e.get("idx")) is int
                    and type(e.get("when")) in (int, float) for e in entries):
                raise ValueError("every entry needs a text tag, an integer idx and a numeric when")
        except (ValueError, KeyError, TypeError, RecursionError) as error:
            finding("journal_unreadable", "error", journal_path, str(error)[:200])
            return [], findings
        tags = {e["tag"] for e in entries}
        for i, e in enumerate(entries):
            if not re.fullmatch(r"\d{4}_[a-z0-9_]+", e["tag"]) or int(e["tag"][:4]) != e["idx"]:
                finding("tag_idx_mismatch", "error", journal_path, f"{e['tag']}: tag does not start with its idx {e['idx']}")
            if i:
                prior = entries[i - 1]
                if e["idx"] <= prior["idx"]:
                    finding("idx_not_increasing", "error", journal_path, f"{e['tag']}: idx {e['idx']} is not after {prior['tag']}")
                elif e["idx"] != prior["idx"] + 1:
                    finding("idx_gap", "info", journal_path, f"idx {prior['idx'] + 1}..{e['idx'] - 1} absent before {e['tag']}")
                if e["when"] <= prior["when"]:
                    finding("when_not_increasing", "error", journal_path,
                            f"{e['tag']}: when {e['when']} is not after {prior['tag']} ({prior['when']}); a database at "
                            f"{prior['tag']} would skip it")
            if f"{folder}/{e['tag']}.sql" not in tree.entries:
                finding("journal_entry_without_file", "error", journal_path, f"{e['tag']}: journal entry has no SQL file")
            if f"{folder}/meta/{e['tag'][:4]}_snapshot.json" not in tree.entries:
                finding("snapshot_missing", "info", journal_path, f"{e['tag']}: no meta/{e['tag'][:4]}_snapshot.json")
        for path in sql:
            if posixpath.basename(path)[:-4] not in tags:
                finding("file_not_in_journal", "error", path, "SQL file is not in the journal and will not be applied")
        ordered = [{"file": f"{folder}/{e['tag']}.sql", "idx": e["idx"], "tag": e["tag"], "when": e["when"]}
                   for e in entries if f"{folder}/{e['tag']}.sql" in tree.entries]
    else:
        ordered, seen = [], {}
        for path in sql:
            base = posixpath.basename(path)
            m = re.match(r"(\d+)_", base)
            if not m:
                finding("unnumbered_file", "error", path, "file name has no numeric prefix; its order is lexical only")
            else:
                number = int(m.group(1))
                if number in seen:
                    finding("duplicate_number", "error", path, f"number {number} also used by {seen[number]}")
                seen[number] = path
            ordered.append({"file": path, "idx": int(m.group(1)) if m else None, "tag": base[:-4], "when": None})
        numbers = sorted(seen)
        for a, b in zip(numbers, numbers[1:]):
            if b > a + 1:
                finding("idx_gap", "info", folder, f"numbers {a + 1}..{b - 1} absent")
    for position, row in enumerate(ordered):
        row["position"] = position
        row["blob"] = tree.blob_at(row["file"])
    return ordered, findings


# ---------------------------------------------------------------------------------------------------------------------

class Schema:
    def __init__(self):
        self.tables: dict[str, dict] = {}
        self.indexes: dict[str, dict] = {}
        self.triggers: dict[str, dict] = {}
        self.views: dict[str, dict] = {}
        self.functions: dict[str, dict] = {}
        self.foreign_keys: list[dict] = []


CREATE_TABLE = re.compile(rf"^\s*create\s+(?:(?:global|local)\s+)?(?:(?:temp|temporary|unlogged)\s+)?table\s+(?P<ine>if\s+not\s+exists\s+)?(?P<name>{QNAME})\s*\((?P<body>.*)\)\s*[^)]*;?\s*$", re.I | re.S)
ALTER_TABLE = re.compile(rf"^\s*alter\s+table\s+(?P<ie>if\s+exists\s+)?(?:only\s+)?(?P<name>{QNAME})\s+(?P<actions>.*?);?\s*$", re.I | re.S)
DROP_TABLE = re.compile(r"^\s*drop\s+table\s+(?P<ie>if\s+exists\s+)?(?P<names>.*?)(?:\s+(?:cascade|restrict))?\s*;?\s*$", re.I | re.S)
CREATE_INDEX = re.compile(rf"^\s*create\s+(?:unique\s+)?index\s+(?:concurrently\s+)?(?P<ine>if\s+not\s+exists\s+)?(?P<name>{IDENT})?\s*on\s+(?:only\s+)?(?P<table>{QNAME})\s*(?:using\s+\w+\s*)?\((?P<cols>.*?)\)", re.I | re.S)
DROP_INDEX = re.compile(rf"^\s*drop\s+index\s+(?:concurrently\s+)?(?P<ie>if\s+exists\s+)?(?P<name>{QNAME})", re.I)
CREATE_TRIGGER = re.compile(rf"^\s*create\s+(?:or\s+replace\s+)?(?:constraint\s+)?trigger\s+(?P<name>{IDENT}).*?\bon\s+(?P<table>{QNAME})", re.I | re.S)
CREATE_VIEW = re.compile(rf"^\s*create\s+(?:or\s+replace\s+)?(?:materialized\s+)?view\s+(?:if\s+not\s+exists\s+)?(?P<name>{QNAME})", re.I)
CREATE_FUNCTION = re.compile(rf"^\s*create\s+(?:or\s+replace\s+)?function\s+(?P<name>{QNAME})", re.I)
REFERENCES = re.compile(rf"\breferences\s+(?P<table>{QNAME})\s*(?:\((?P<cols>[^)]*)\))?", re.I)
OPAQUE = re.compile(r"^\s*(do\b|insert\b|update\b|delete\b|select\b|with\b|grant\b|revoke\b|comment\b|set\b|lock\b|"
                    r"create\s+(?:or\s+replace\s+)?(?:policy|extension|schema|role|sequence|type|domain|rule)\b|"
                    r"alter\s+(?:function|sequence|type|policy|schema|role|index|view)\b|drop\s+(?:function|trigger|view|policy|type)\b|"
                    r"pragma\b|begin\b|commit\b)", re.I)
COLUMN_CONSTRAINT_WORDS = {"constraint", "primary", "foreign", "unique", "check", "exclude"}


class Replay:
    def __init__(self, set_dir: str):
        self.schema = Schema()
        self.findings: list[dict] = []
        self.set_dir = set_dir
        self.file = ""
        self.line = 0
        self.position = 0

    def find(self, kind, severity, obj, detail):
        self.findings.append({"kind": kind, "severity": severity, "file": self.file, "line": self.line,
                              "position": self.position, "object": obj, "detail": detail})

    def statement(self, stmt: str, later_tables: set[str]):
        self.later_tables = later_tables
        body = stmt.strip().rstrip(";").strip()
        if not body:
            return
        m = CREATE_TABLE.match(body + ";")
        if m:
            return self.create_table(S.sql_name(m.group("name")), m.group("body"), bool(m.group("ine")))
        m = ALTER_TABLE.match(body)
        if m:
            return self.alter_table(S.sql_name(m.group("name")), m.group("actions"), bool(m.group("ie")))
        m = DROP_TABLE.match(body)
        if m:
            for name in names_in(m.group("names")):
                if name in self.schema.tables:
                    referenced = [fk for fk in self.schema.foreign_keys if fk["toTable"] == name and fk["fromTable"] != name
                                  and fk["fromTable"] in self.schema.tables]
                    self.find("drop_table", "breaking", name, "table dropped" +
                              (f"; still referenced by {sorted({fk['fromTable'] for fk in referenced})}" if referenced else ""))
                    self.forget_table(name)
                elif not m.group("ie"):
                    self.find("drop_missing_table", "error", name, "DROP TABLE of a table that does not exist here")
            return
        m = CREATE_INDEX.match(body)
        if m:
            table = S.sql_name(m.group("table"))
            name = S.sql_name(m.group("name")) if m.group("name") else f"{table}:unnamed@{self.file}:{self.line}"
            if name in self.schema.indexes and not m.group("ine"):
                self.find("duplicate_index", "error", name, "index created twice without IF NOT EXISTS")
            if table not in self.schema.tables:
                self.find("index_on_missing_table", "error", name, f"table {table} does not exist here")
            else:
                for col in split_top(m.group("cols")):
                    ident = re.match(rf"^({IDENT})(\s+(asc|desc|nulls\s+\w+|\w+_ops))*$", col, re.I)
                    if ident and S.sql_name(ident.group(1)) not in self.schema.tables[table]["columns"]:
                        self.find("index_on_missing_column", "error", name, f"{table}.{S.sql_name(ident.group(1))} does not exist here")
            self.schema.indexes[name] = {"table": table, "file": self.file, "line": self.line}
            return
        m = DROP_INDEX.match(body)
        if m:
            name = S.sql_name(m.group("name"))
            if name not in self.schema.indexes and not m.group("ie"):
                self.find("drop_missing_index", "error", name, "DROP INDEX of an index that does not exist here")
            self.schema.indexes.pop(name, None)
            return
        m = CREATE_TRIGGER.match(body)
        if m:
            table = S.sql_name(m.group("table"))
            if table not in self.schema.tables:
                self.find("trigger_on_missing_table", "error", S.sql_name(m.group("name")), f"table {table} does not exist here")
            self.schema.triggers[f"{table}.{S.sql_name(m.group('name'))}"] = {"file": self.file, "line": self.line}
            return
        m = CREATE_VIEW.match(body)
        if m:
            self.schema.views[S.sql_name(m.group("name"))] = {"file": self.file, "line": self.line}
            self.find("view_body_not_checked", "opaque", S.sql_name(m.group("name")), "view query not interpreted")
            return
        m = CREATE_FUNCTION.match(body)
        if m:
            self.schema.functions[S.sql_name(m.group("name"))] = {"file": self.file, "line": self.line}
            return
        word = " ".join(body.split()[:3])[:60]
        self.find("statement_not_interpreted", "opaque", None, word)

    def forget_table(self, name: str):
        """A dropped table takes its indexes, triggers and resolved foreign keys with it."""
        schema = self.schema
        del schema.tables[name]
        schema.indexes = {key: value for key, value in schema.indexes.items() if value["table"] != name}
        schema.triggers = {key: value for key, value in schema.triggers.items() if not key.startswith(name + ".")}
        # An orphan or forward reference stays listed as evidence of the finding.
        schema.foreign_keys = [fk for fk in schema.foreign_keys if fk["fromTable"] != name or fk["status"] != "resolved"]

    # -- tables ---------------------------------------------------------------------------------------------------
    def create_table(self, name: str, body: str, if_not_exists: bool):
        if name in self.schema.tables:
            if not if_not_exists:
                self.find("duplicate_table", "error", name, "CREATE TABLE of a table that already exists here")
            return
        table = {"columns": {}, "constraints": {}, "file": self.file, "line": self.line}
        self.schema.tables[name] = table
        for item in split_top(body):
            first = item.split(None, 1)[0].lower().strip('"') if not item.startswith('"') else None
            if first in COLUMN_CONSTRAINT_WORDS or (first == "like"):
                self.table_constraint(name, item)
            else:
                self.add_column(name, item, creating=True)

    def add_column(self, table: str, item: str, creating=False, if_not_exists=False):
        m = re.match(rf"^(?P<name>{IDENT})\s+(?P<rest>.*)$", item, re.S)
        if not m:
            self.find("column_not_understood", "opaque", table, item[:80])
            return
        col = S.sql_name(m.group("name"))
        rest = m.group("rest")
        type_text = re.split(r"\b(?:not\s+null|null|default|primary|references|unique|check|constraint|generated|collate)\b",
                             rest, maxsplit=1, flags=re.I)[0]
        not_null = bool(re.search(r"\bnot\s+null\b|\bprimary\s+key\b", rest, re.I))
        has_default = bool(re.search(r"\bdefault\b|\bgenerated\b|\bserial\b|\bbigserial\b", rest, re.I))
        columns = self.schema.tables[table]["columns"]
        if col in columns:
            if not if_not_exists:
                self.find("duplicate_column", "error", f"{table}.{col}", "column added twice")
            return
        if not creating and not_null and not has_default:
            self.find("add_not_null_without_default", "breaking", f"{table}.{col}",
                      "NOT NULL column added without a default; fails on a table with rows")
        columns[col] = {"type": norm_type(type_text), "notNull": not_null, "default": has_default,
                        "file": self.file, "line": self.line}
        for ref in REFERENCES.finditer(rest):
            self.foreign_key(table, [col], ref, None)

    def table_constraint(self, table: str, item: str, name: str | None = None):
        m = re.match(rf"^\s*constraint\s+(?P<name>{IDENT})\s+(?P<rest>.*)$", item, re.I | re.S)
        if m:
            name, item = S.sql_name(m.group("name")), m.group("rest")
        constraints = self.schema.tables[table]["constraints"]
        if name and name in constraints:
            self.find("duplicate_constraint", "error", f"{table}.{name}", "constraint added twice")
        kind = item.split(None, 1)[0].lower()
        cols = re.match(r"^\s*(?:primary\s+key|unique(?:\s+nulls\s+(?:not\s+)?distinct)?|foreign\s+key)\s*\((?P<cols>[^)]*)\)", item, re.I)
        if cols:
            for col in names_in(cols.group("cols")):
                if col not in self.schema.tables[table]["columns"]:
                    self.find("constraint_on_missing_column", "error", f"{table}.{name or kind}", f"{table}.{col} does not exist here")
        if kind == "foreign":
            ref = REFERENCES.search(item)
            if ref and cols:
                self.foreign_key(table, names_in(cols.group("cols")), ref, name)
        constraints[name or f"{kind}@{self.file}:{self.line}"] = {"kind": kind, "file": self.file, "line": self.line}

    def foreign_key(self, table: str, cols: list[str], ref: re.Match, name: str | None):
        target = S.sql_name(ref.group("table"))
        target_cols = names_in(ref.group("cols")) if ref.group("cols") else None
        fk = {"fromTable": table, "fromColumns": cols, "toTable": target, "toColumns": target_cols, "name": name,
              "file": self.file, "line": self.line, "position": self.position}
        if target not in self.schema.tables:
            if target in self.later_tables:
                fk["status"] = "forward_reference"
                self.find("forward_reference_foreign_key", "error", f"{table}->{target}",
                          f"{target} is created by a later migration; this one fails when applied in order")
            else:
                fk["status"] = "orphan"
                self.find("orphan_foreign_key", "error", f"{table}->{target}", f"{target} is never created in this set")
        else:
            missing = [c for c in (target_cols or []) if c not in self.schema.tables[target]["columns"]]
            if missing:
                fk["status"] = "orphan"
                self.find("orphan_foreign_key", "error", f"{table}->{target}", f"{target} has no column(s) {missing} here")
            else:
                fk["status"] = "resolved"
        self.schema.foreign_keys.append(fk)

    def alter_table(self, name: str, actions: str, if_exists: bool):
        rename = re.match(rf"^rename\s+to\s+(?P<new>{IDENT})$", actions.strip(), re.I)
        if name not in self.schema.tables:
            if not if_exists:
                self.find("alter_missing_table", "error", name, "ALTER TABLE of a table that does not exist here")
            return
        if rename:
            new = S.sql_name(rename.group("new"))
            self.find("rename_table", "breaking", name, f"renamed to {new}")
            self.schema.tables[new] = self.schema.tables.pop(name)
            for index in self.schema.indexes.values():
                index["table"] = new if index["table"] == name else index["table"]
            self.schema.triggers = {new + key[len(name):] if key.startswith(name + ".") else key: value
                                    for key, value in self.schema.triggers.items()}
            for fk in self.schema.foreign_keys:
                fk["fromTable"] = new if fk["fromTable"] == name else fk["fromTable"]
                fk["toTable"] = new if fk["toTable"] == name else fk["toTable"]
            return
        columns = self.schema.tables[name]["columns"]
        for action in split_top(actions):
            a = action.strip()
            low = a.lower()
            m = re.match(rf"^add\s+(?:column\s+)?(?P<ine>if\s+not\s+exists\s+)?(?P<def>(?!constraint\b|primary\b|unique\b|foreign\b|check\b).*)$", a, re.I | re.S)
            if low.startswith("add constraint") or re.match(r"^add\s+(primary|unique|foreign|check)\b", low):
                self.table_constraint(name, a[3:].strip())
            elif m:
                self.add_column(name, m.group("def"), if_not_exists=bool(m.group("ine")))
            elif (d := re.match(rf"^drop\s+(?:column\s+)?(?P<ie>if\s+exists\s+)?(?P<col>{IDENT})", a, re.I)) and not low.startswith("drop constraint"):
                col = S.sql_name(d.group("col"))
                if col not in columns:
                    if not d.group("ie"):
                        self.find("drop_missing_column", "error", f"{name}.{col}", "column does not exist here")
                    continue
                users = [fk for fk in self.schema.foreign_keys if fk["toTable"] == name and col in (fk["toColumns"] or [])]
                self.find("drop_column", "breaking", f"{name}.{col}", "column dropped" +
                          (f"; referenced by foreign keys from {sorted({fk['fromTable'] for fk in users})}" if users else ""))
                del columns[col]
            elif (d := re.match(rf"^drop\s+constraint\s+(?P<ie>if\s+exists\s+)?(?P<n>{IDENT})", a, re.I)):
                cname = S.sql_name(d.group("n"))
                if cname not in self.schema.tables[name]["constraints"] and not d.group("ie"):
                    self.find("drop_missing_constraint", "error", f"{name}.{cname}", "constraint does not exist here")
                self.schema.tables[name]["constraints"].pop(cname, None)
                self.schema.foreign_keys = [fk for fk in self.schema.foreign_keys if not (fk["fromTable"] == name and fk["name"] == cname)]
            elif (r := re.match(rf"^rename\s+(?:column\s+)?(?P<old>{IDENT})\s+to\s+(?P<new>{IDENT})$", a, re.I)):
                old, new = S.sql_name(r.group("old")), S.sql_name(r.group("new"))
                if old not in columns:
                    self.find("rename_missing_column", "error", f"{name}.{old}", "column does not exist here")
                    continue
                self.find("rename_column", "breaking", f"{name}.{old}", f"renamed to {new}")
                columns[new] = columns.pop(old)
            elif (c := re.match(rf"^alter\s+(?:column\s+)?(?P<col>{IDENT})\s+(?P<what>.*)$", a, re.I | re.S)):
                col = S.sql_name(c.group("col"))
                what = c.group("what")
                if col not in columns:
                    self.find("alter_missing_column", "error", f"{name}.{col}", "column does not exist here")
                    continue
                t = re.match(r"^(?:set\s+data\s+)?type\s+(?P<type>.*?)(?:\s+using\s+.*)?$", what, re.I | re.S)
                if t:
                    new_type = norm_type(t.group("type"))
                    if new_type != columns[col]["type"]:
                        self.find("alter_column_type", "breaking", f"{name}.{col}", f"type {columns[col]['type']} -> {new_type}")
                        columns[col]["type"] = new_type
                elif re.match(r"^set\s+not\s+null", what, re.I):
                    if not columns[col]["notNull"]:
                        self.find("set_not_null", "breaking", f"{name}.{col}", "existing rows with NULL make this fail")
                    columns[col]["notNull"] = True
                elif re.match(r"^drop\s+not\s+null", what, re.I):
                    columns[col]["notNull"] = False
                elif re.match(r"^set\s+default", what, re.I):
                    columns[col]["default"] = True
                elif re.match(r"^drop\s+default", what, re.I):
                    columns[col]["default"] = False
                else:
                    self.find("alter_column_not_interpreted", "opaque", f"{name}.{col}", what[:60])
            elif re.match(r"^(enable|disable|force|no\s+force)\s+", low) or low.startswith(("owner to", "set ", "reset ", "validate constraint")):
                continue  # row-level security, ownership, storage options: no column or table shape change
            else:
                self.find("alter_action_not_interpreted", "opaque", name, a[:60])


# ---------------------------------------------------------------------------------------------------------------------

def statement_line(text: str, start: int, stmt: str) -> int:
    lead = len(stmt) - len(stmt.lstrip())
    return S.Lines(text).line(start + lead)


def build_migrations(repo: str, commit: str, include=("",), exclude=DEFAULT_EXCLUDE, sets: list[dict] | None = None) -> dict:
    tree = GitTree(repo, commit, tuple(include), tuple(exclude))
    whole = GitTree(repo, commit, ("",), tuple(exclude))
    sets = sets if sets is not None else discover(tree)
    out_sets = []
    tests = [p for p in whole.paths() if TEST_PATH.search(p) and p.endswith(TEST_TEXT_EXTENSIONS)]
    words: dict[str, dict[str, list[int]]] = {}  # identifier -> test path -> line numbers
    for path, data in whole.read_many(tests).items() if tests else []:
        for number, line in enumerate(data.decode("utf-8", "replace").split("\n"), 1):
            for word in set(re.findall(r"[A-Za-z_][\w$]*", line)):
                lines = words.setdefault(word, {}).setdefault(path, [])
                if len(lines) < 5:
                    lines.append(number)
    for migration_set in sets:
        if "dialect" not in migration_set:
            migration_set = {**migration_set, "dialect": dialect_of(whole, migration_set, set(whole.paths()))}
        ordered, findings = order(whole, migration_set)
        replay = Replay(migration_set["dir"])
        parsed = []
        for row in ordered:
            text = whole.read(row["file"]).decode("utf-8").lstrip("\ufeff").replace("\r\n", "\n")
            parsed.append((row, text, S.sql_statements(text)))
        created_by_position: list[set] = []
        for _, text, statements in parsed:
            names = set()
            for _, _, stmt in statements:
                m = CREATE_TABLE.match(stmt.strip().rstrip(";") + ";")
                if m:
                    names.add(S.sql_name(m.group("name")))
            created_by_position.append(names)
        for k, (row, text, statements) in enumerate(parsed):
            later = set().union(*created_by_position[k + 1:]) if k + 1 < len(parsed) else set()
            replay.file, replay.position = row["file"], row["position"]
            for start, _, stmt in statements:
                replay.line = statement_line(text, start, stmt)
                replay.statement(stmt, later)
        schema = replay.schema
        tables = {}
        for name in sorted(schema.tables):
            mentions = [{"path": path, "blob": whole.blob_at(path), "lines": lines, "match": "lexical"}
                        for path, lines in sorted(words.get(name, {}).items())]
            t = schema.tables[name]
            tables[name] = {"definedAt": {"file": t["file"], "line": t["line"]},
                            "columns": {c: {k: v for k, v in col.items() if k in ("type", "notNull", "default")}
                                        for c, col in sorted(t["columns"].items())},
                            "constraints": sorted(t["constraints"]), "testMentions": mentions}
        all_findings = findings + replay.findings
        counts: dict[str, int] = {}
        for f in all_findings:
            counts[f["severity"]] = counts.get(f["severity"], 0) + 1
        out_sets.append({
            "dir": migration_set["dir"], "order": migration_set["order"], "dialect": migration_set["dialect"],
            "migrations": ordered,
            "summary": {"migrations": len(ordered), "tables": len(tables), "foreignKeys": len(schema.foreign_keys),
                        "findings": dict(sorted(counts.items())),
                        "tablesWithoutTestMention": sorted(n for n, t in tables.items() if not t["testMentions"])},
            "findings": all_findings,
            "tables": tables,
            "foreignKeys": schema.foreign_keys,
            "indexes": {k: v for k, v in sorted(schema.indexes.items())},
            "triggers": sorted(schema.triggers),
            "functions": sorted(schema.functions),
        })
    return seal({"schema": MIGRATIONS_SCHEMA, "commit": commit, "tree": whole.tree, "limitations": LIMITATIONS,
                 "sets": out_sets})


def main(argv=None) -> int:
    import argparse
    import os
    import sys
    from .source import SourceError
    parser = argparse.ArgumentParser(prog="repo-migrations")
    parser.add_argument("--repo", default=".")
    parser.add_argument("--commit", required=True)
    parser.add_argument("--include", action="append")
    parser.add_argument("--out", required=True)
    args = parser.parse_args(argv)
    try:
        result = build_migrations(args.repo, args.commit, tuple(args.include or ("",)))
    except SourceError as error:
        print(json.dumps({"status": "refused", "code": error.code, "detail": error.detail}), file=sys.stderr)
        return 2
    tmp = f"{args.out}.tmp-{os.getpid()}"
    with open(tmp, "wb") as handle:
        handle.write(canonical_bytes(result))
    os.replace(tmp, args.out)
    print(json.dumps({"digest": result["digest"], "sets": [{"dir": s["dir"], **{k: v for k, v in s["summary"].items()
                                                                              if k != "tablesWithoutTestMention"}}
                                                             for s in result["sets"]]}, sort_keys=True))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
