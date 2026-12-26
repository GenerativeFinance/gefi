"""Master Register import and historical identity crosswalk (GEFI-INT-04.03, #1622).

Input is the register's two tabs as rows of cells, header row first: the 'Resource Register' tab (22 columns) and the
'Evidence Log' tab (13 columns). Rows come from a CSV export or a read-only sheet export; this module never writes to
the register.

One call is one batch, and the batch is all-or-nothing:

* The header row must match the contract exactly, or nothing is imported (`header_mismatch`).
* The same input bytes imported again return the earlier batch (`already_imported`) and write nothing.
* A row that cannot be admitted is staged verbatim with a reason. It is never dropped and never half-written.
* A record's ID is built from the contract's `id_fields`, joined with ":" when there are several. In the live
  register an Entry ID is only unique within its agent and wave, so a record is Agent:Wave:Entry ID. Every source
  cell, the original Entry ID included, is kept as written in the record's fields.
* When the contract names a historical-ID column, each historical ID becomes an immutable crosswalk entry to the
  current record. When it names a reference, evidence must cite a resource (by current or historical ID) or is
  staged as orphan evidence. The live register has neither: its evidence is stored unlinked.
* After writing, and before commit, every admitted record, crosswalk entry and staged row is read back and compared.
  A mismatch rolls the whole batch back (`reconcile_mismatch`).

`register_contract.v2.json` holds the live sheet's exact headers (read-only audit, 22 Dec 2026). The identity rule
is inferred from the sheet's own canonical IDs, not declared by it.
"""
from __future__ import annotations

import csv
import dataclasses
import json
import re
from collections import Counter
from pathlib import Path
from typing import Any, Iterable, Sequence

from .metadata import ProjectStore, StoreError, Writer, canonical, sha256

CONTRACT_PATH = Path(__file__).with_name("register_contract.v2.json")
# Any other status means nobody has checked the headers against the sheet. Tests pass a synthetic contract explicitly.
IMPORTABLE_STATUSES = ("headers_confirmed", "synthetic_fixture")
TABS = ("resources", "evidence")
# A cell starting with one of these is executed as a formula when opened in a spreadsheet (CSV/formula injection).
FORMULA_LEADS = ("=", "+", "-", "@", "\t", "\r")
# Plain numbers and dash placeholders start with + or - but cannot be formulas, so they are admitted.
_INVISIBLE = re.compile(r"^[\s\ufeff\u200b-\u200f\u2060-\u2064]+")
MAX_CSV_CELL = 16 * 1024 * 1024
_HARMLESS = re.compile(r"[+-]?\d+(\.\d+)?([eE][+-]?\d+)?|-+")


def load_contract(path: Path = CONTRACT_PATH) -> dict[str, Any]:
    contract = json.loads(path.read_text(encoding="utf-8"))
    for tab in TABS:
        spec = contract["tabs"][tab]
        fields = [c["field"] for c in spec["columns"]]
        headers = [c["header"] for c in spec["columns"]]
        historical, reference = spec["historical_ids_field"], spec["reference"]
        problems = [
            len(set(fields)) != len(fields) or len(set(headers)) != len(headers),
            not spec["id_fields"] or not set(spec["id_fields"]) <= set(spec["required"]) <= set(fields),
            historical is not None and (historical not in fields or historical in spec["id_fields"]),
            reference is not None and (tab != "evidence" or reference.get("tab") != "resources"
                                       or reference.get("field") not in spec["required"]),
        ]
        if any(problems):
            raise StoreError("contract_invalid", tab)
    return contract


def read_csv(path: Path) -> list[list[str]]:
    """Every row as text. A cell over the contract's limit is still read, so the importer can stage it."""
    previous = csv.field_size_limit(MAX_CSV_CELL)
    try:
        with path.open(newline="", encoding="utf-8-sig") as handle:
            return [list(row) for row in csv.reader(handle)]
    except (csv.Error, UnicodeDecodeError) as error:
        raise StoreError("csv_invalid", type(error).__name__) from error
    finally:
        csv.field_size_limit(previous)


def formula_risk(cell: str) -> bool:
    if not cell or _HARMLESS.fullmatch(cell.strip()):
        return False
    # The importer stores the stripped cell, so a lead hidden behind a line break or another space is a lead too.
    return cell.startswith(FORMULA_LEADS) or _INVISIBLE.sub("", cell).startswith(FORMULA_LEADS)


@dataclasses.dataclass
class Staged:
    tab: str
    row_number: int  # 1-based sheet row; the header is row 1
    reason: str
    detail: str
    raw: list[str]


@dataclasses.dataclass
class Record:
    tab: str
    row_number: int
    record_id: str
    fields: dict[str, str]
    historical: list[str]
    resource_id: str | None = None  # evidence only: the current resource after crosswalk resolution

    @property
    def digest(self) -> str:
        return sha256(canonical(self.fields))


@dataclasses.dataclass
class Report:
    batch_id: str
    status: str  # "committed" or "already_imported"
    input_sha256: str
    counts: dict[str, dict[str, int]]
    staged: dict[str, int]
    crosswalk_added: int
    resolved_by_historical_id: int
    contract_status: str

    def to_dict(self) -> dict[str, Any]:
        return dataclasses.asdict(self)


def _cells(row: Sequence[Any]) -> list[str]:
    cells = ["" if c is None else c if isinstance(c, str) else str(c) for c in row]
    try:
        "".join(cells).encode("utf-8")
    except UnicodeEncodeError:
        raise StoreError("cell_encoding_invalid", "a cell holds an unpaired surrogate") from None
    return cells


def _check_headers(contract: dict[str, Any], tabs: dict[str, list[list[str]]]) -> None:
    for tab in TABS:
        rows = tabs[tab]
        expected = [c["header"] for c in contract["tabs"][tab]["columns"]]
        if not rows:
            raise StoreError("header_mismatch", f"{tab}: no header row")
        got = list(rows[0])
        while got and got[-1] == "":
            got.pop()
        if got != expected:
            missing = [h for h in expected if h not in got]
            extra = [h for h in got if h not in expected]
            raise StoreError("header_mismatch", f"{tab}: missing={missing} unexpected={extra} order_differs="
                                                f"{not missing and not extra}")
        if len(rows) - 1 > contract["max_rows_per_tab"]:
            raise StoreError("row_limit_exceeded", tab)


def _split_historical(value: str, separators: Iterable[str]) -> list[str]:
    parts = [value]
    for sep in separators:
        parts = [p for part in parts for p in part.split(sep)]
    out: list[str] = []
    for p in (p.strip() for p in parts):
        if p and p not in out:
            out.append(p)
    return out


def _parse_tab(contract: dict[str, Any], tab: str, rows: list[list[str]], staged: list[Staged],
               stats: Counter) -> list[Record]:
    spec = contract["tabs"][tab]
    fields = [c["field"] for c in spec["columns"]]
    headers = [c["header"] for c in spec["columns"]]
    id_ok = re.compile(contract["id_pattern"])
    part_ok = re.compile(contract["id_component_pattern"])
    out: list[Record] = []
    for number, row in enumerate(rows[1:], start=2):
        raw = list(row)
        if all(c.strip() == "" for c in raw):
            stats[f"{tab}_blank_rows"] += 1
            continue
        if len(raw) < len(fields) or any(c.strip() for c in raw[len(fields):]):
            staged.append(Staged(tab, number, "column_count", f"{len(raw)} cells, expected {len(fields)}", raw))
            continue
        cells = raw[:len(fields)]
        too_long = [h for h, c in zip(headers, cells) if len(c) > contract["max_cell_chars"]]
        if too_long:
            staged.append(Staged(tab, number, "cell_too_long", ", ".join(too_long), raw))
            continue
        risky = [h for h, c in zip(headers, cells) if formula_risk(c)]
        if risky:
            staged.append(Staged(tab, number, "formula_injection", ", ".join(risky), raw))
            continue
        values = dict(zip(fields, (c.strip() for c in cells)))
        missing = [f for f in spec["required"] if not values[f]]
        if missing:
            staged.append(Staged(tab, number, "required_missing", ", ".join(missing), raw))
            continue
        parts = [values[f] for f in spec["id_fields"]]
        bad = [p for p in parts if not part_ok.fullmatch(p)] if len(parts) > 1 else []
        record_id = ":".join(parts)
        historical_field = spec["historical_ids_field"]
        historical = [h for h in _split_historical(values[historical_field], contract["historical_id_separators"])
                      if h != record_id] if historical_field else []
        bad += [i for i in [record_id, *historical] if not id_ok.fullmatch(i)]
        if spec["reference"] and not id_ok.fullmatch(values[spec["reference"]["field"]]):
            bad.append(values[spec["reference"]["field"]])
        if bad:
            staged.append(Staged(tab, number, "identifier_invalid", ", ".join(bad), raw))
            continue
        out.append(Record(tab, number, record_id, values, historical))
    return out


def _collapse_repeats(records: list[Record], staged: list[Staged], stats: Counter, tab: str,
                      raw_rows: list[list[str]]) -> list[Record]:
    """Identical repeats of a record in one batch collapse to one; conflicting repeats are all staged."""
    by_id: dict[str, list[Record]] = {}
    for r in records:
        by_id.setdefault(r.record_id, []).append(r)
    kept: list[Record] = []
    for record_id, group in by_id.items():
        if len({r.digest for r in group}) == 1:
            kept.append(group[0])
            stats[f"{tab}_identical_repeats"] += len(group) - 1
        else:
            for r in group:
                staged.append(Staged(tab, r.row_number, "duplicate_in_batch",
                                     f"{record_id} appears {len(group)} times with different content",
                                     raw_rows[r.row_number - 1]))
    return sorted(kept, key=lambda r: r.row_number)


def _historical_conflicts(store: ProjectStore, namespace: str, table: str, id_column: str, records: list[Record],
                          staged: list[Staged], raw_rows: list[list[str]]) -> list[Record]:
    """A historical ID may name exactly one record, forever. Rows that would break that are staged."""
    kind = "resource" if table == "register_resources" else "evidence"
    stored = {h: rid for h, rid in store.select(
        "SELECT historical_id, record_id FROM register_crosswalk WHERE project_id = ? AND namespace = ?", (namespace,))}
    current = {r[0] for r in store.select(f"SELECT {id_column} FROM {table} WHERE project_id = ?")}
    current |= {r.record_id for r in records}
    claims: dict[str, set[str]] = {}
    for r in records:
        for h in r.historical:
            claims.setdefault(h, set()).add(r.record_id)
    kept = []
    for r in records:
        reasons = []
        if r.record_id in stored and stored[r.record_id] != r.record_id:
            reasons.append(f"{r.record_id} is already a historical ID of {stored[r.record_id]}")
        for h in r.historical:
            if h in stored and stored[h] != r.record_id:
                reasons.append(f"{h} already maps to {stored[h]}")
            elif h in current:
                reasons.append(f"{h} is a current {kind} ID")
            elif len(claims[h]) > 1:
                reasons.append(f"{h} is claimed by {sorted(claims[h])}")
        if reasons:
            staged.append(Staged(r.tab, r.row_number, "historical_id_conflict", "; ".join(reasons),
                                 raw_rows[r.row_number - 1]))
        else:
            kept.append(r)
    return kept


def _resolve_references(store: ProjectStore, namespace: str, evidence: list[Record], resources: list[Record],
                        staged: list[Staged], stats: Counter, raw_rows: list[list[str]],
                        reference: dict[str, str] | None) -> list[Record]:
    """Link each evidence row to its resource. Without a reference column evidence stays unlinked (resource_id None)."""
    if reference is None:
        return evidence
    current = {r[0] for r in store.select("SELECT resource_id FROM register_resources WHERE project_id = ?")}
    current |= {r.record_id for r in resources}
    historical = {h: rid for h, rid in store.select(
        "SELECT historical_id, record_id FROM register_crosswalk WHERE project_id = ? AND namespace = ?", (namespace,))}
    historical.update({h: r.record_id for r in resources for h in r.historical})
    kept = []
    for e in evidence:
        cited = e.fields[reference["field"]]
        if cited in current:
            e.resource_id = cited
        elif cited in historical:
            e.resource_id = historical[cited]
            stats["resolved_by_historical_id"] += 1
        else:
            staged.append(Staged("evidence", e.row_number, "orphan_evidence", f"no resource {cited} in this project",
                                 raw_rows[e.row_number - 1]))
            continue
        kept.append(e)
    return kept


def _write_record(writer: Writer, store: ProjectStore, record: Record, counts: Counter) -> None:
    table, id_column = (("register_resources", "resource_id") if record.tab == "resources"
                        else ("register_evidence", "evidence_id"))
    kind = "resource" if record.tab == "resources" else "evidence"
    body = canonical(record.fields).decode("utf-8")
    existing = store.select(f"SELECT fields_sha256, {'resource_id' if kind == 'evidence' else 'NULL'} FROM {table} "
                            f"WHERE project_id = ? AND {id_column} = ?", (record.record_id,))
    if not existing:
        if kind == "resource":
            writer.execute("INSERT INTO register_resources (project_id, resource_id, fields_json, fields_sha256, "
                           "first_batch_id, last_batch_id) VALUES (?, ?, ?, ?, ?, ?)",
                           (writer.project_id, record.record_id, body, record.digest, writer.batch_id, writer.batch_id))
        else:
            writer.execute("INSERT INTO register_evidence (project_id, evidence_id, resource_id, fields_json, "
                           "fields_sha256, first_batch_id, last_batch_id) VALUES (?, ?, ?, ?, ?, ?, ?)",
                           (writer.project_id, record.record_id, record.resource_id, body, record.digest,
                            writer.batch_id, writer.batch_id))
        counts["inserted"] += 1
    elif existing[0][0] == record.digest and existing[0][1] == record.resource_id:
        counts["unchanged"] += 1
        return
    else:
        extra = ", resource_id = ?" if kind == "evidence" else ""
        writer.execute(f"UPDATE {table} SET fields_json = ?, fields_sha256 = ?, last_batch_id = ?{extra} "
                       f"WHERE project_id = ? AND {id_column} = ?",
                       (body, record.digest, writer.batch_id, *([record.resource_id] if extra else []),
                        writer.project_id, record.record_id))
        counts["updated"] += 1
    writer.execute("INSERT INTO register_versions (project_id, record_kind, record_id, fields_sha256, fields_json, "
                   "batch_id) SELECT ?, ?, ?, ?, ?, ? WHERE NOT EXISTS (SELECT 1 FROM register_versions WHERE "
                   "project_id = ? AND record_kind = ? AND record_id = ? AND fields_sha256 = ?)",
                   (writer.project_id, kind, record.record_id, record.digest, body, writer.batch_id,
                    writer.project_id, kind, record.record_id, record.digest))
    writer.written.append((f"register_{kind}", record.record_id))


def _write_crosswalk(writer: Writer, store: ProjectStore, namespace: str, record: Record) -> int:
    kind = "resource" if record.tab == "resources" else "evidence"
    added = 0
    for h in record.historical:
        if store.select("SELECT 1 FROM register_crosswalk WHERE project_id = ? AND namespace = ? AND historical_id = ?",
                        (namespace, h)):
            continue
        writer.execute("INSERT INTO register_crosswalk (project_id, namespace, historical_id, record_kind, record_id, "
                       "batch_id) VALUES (?, ?, ?, ?, ?, ?)",
                       (writer.project_id, namespace, h, kind, record.record_id, writer.batch_id))
        writer.written.append(("register_crosswalk", f"{namespace}:{h}"))
        added += 1
    return added


def _reconcile(store: ProjectStore, batch_id: str, namespaces: dict[str, str], admitted: list[Record],
               staged: list[Staged]) -> None:
    """Read every written fact back inside the open transaction; any difference aborts the batch."""
    problems = []
    for r in admitted:
        body = canonical(r.fields).decode("utf-8")
        if r.tab == "resources":
            kind = "resource"
            got = store.select("SELECT fields_json, fields_sha256, NULL FROM register_resources WHERE project_id = ? AND "
                               "resource_id = ?", (r.record_id,))
        else:
            kind = "evidence"
            got = store.select("SELECT fields_json, fields_sha256, resource_id FROM register_evidence WHERE project_id = ? AND "
                               "evidence_id = ?", (r.record_id,))
        if got != [(body, r.digest, r.resource_id)]:
            problems.append(f"{r.tab}:{r.record_id}")
        version = store.select("SELECT fields_json FROM register_versions WHERE project_id = ? AND record_kind = ? "
                               "AND record_id = ? AND fields_sha256 = ?", (kind, r.record_id, r.digest))
        if version != [(body,)]:
            problems.append(f"version:{r.record_id}")
        for h in r.historical:
            mapped = store.select("SELECT record_kind, record_id FROM register_crosswalk WHERE project_id = ? AND namespace = ? AND "
                                  "historical_id = ?", (namespaces[r.tab], h))
            if mapped != [(kind, r.record_id)]:
                problems.append(f"crosswalk:{h}")
    stored = store.select("SELECT tab, row_number, reason, detail, raw_json FROM register_staging WHERE project_id = ? "
                          "AND batch_id = ? ORDER BY tab, row_number", (batch_id,))
    expected = sorted((s.tab, s.row_number, s.reason, s.detail, json.dumps(s.raw, ensure_ascii=False)) for s in staged)
    if stored != expected:
        problems.append("staging")
    if problems:
        raise StoreError("reconcile_mismatch", ", ".join(problems[:10]))


def import_register(store: ProjectStore, *, resources: Sequence[Sequence[Any]], evidence: Sequence[Sequence[Any]],
                    batch_id: str, source_revision: str, now: str, contract: dict[str, Any] | None = None) -> Report:
    contract = load_contract() if contract is None else contract
    if contract.get("status") not in IMPORTABLE_STATUSES:
        raise StoreError("contract_unconfirmed", "verify the two sheet headers before importing")
    tabs = {"resources": [_cells(r) for r in resources], "evidence": [_cells(r) for r in evidence]}
    _check_headers(contract, tabs)
    contract_sha = sha256(canonical(contract))
    input_sha = sha256(canonical({"contract": contract_sha, **tabs}))
    namespaces = {tab: f"{contract['namespace']}:{tab}" for tab in TABS}

    store.ensure_project(now)
    previous = store.batch_for_input(input_sha)
    if previous:
        return Report(previous[0], "already_imported", input_sha, {}, {}, 0, 0, contract["status"])

    staged: list[Staged] = []
    stats: Counter = Counter()
    parsed = {}
    for tab in TABS:
        records = _parse_tab(contract, tab, tabs[tab], staged, stats)
        parsed[tab] = _collapse_repeats(records, staged, stats, tab, tabs[tab])
    counts = {tab: Counter() for tab in TABS}
    crosswalk_added = 0
    with store.batch(batch_id, source="master-register", source_revision=source_revision, input_sha256=input_sha,
                     now=now) as writer:
        resources_ok = _historical_conflicts(store, namespaces["resources"], "register_resources", "resource_id",
                                              parsed["resources"], staged, tabs["resources"])
        evidence_ok = _historical_conflicts(store, namespaces["evidence"], "register_evidence", "evidence_id",
                                             parsed["evidence"], staged, tabs["evidence"])
        evidence_ok = _resolve_references(store, namespaces["resources"], evidence_ok, resources_ok, staged, stats,
                                           tabs["evidence"], contract["tabs"]["evidence"]["reference"])
        staged.sort(key=lambda s: (TABS.index(s.tab), s.row_number))
        for s in staged:
            writer.execute("INSERT INTO register_staging (project_id, batch_id, tab, row_number, reason, detail, "
                           "raw_json) VALUES (?, ?, ?, ?, ?, ?, ?)",
                           (writer.project_id, batch_id, s.tab, s.row_number, s.reason, s.detail,
                            json.dumps(s.raw, ensure_ascii=False)))
        for record in [*resources_ok, *evidence_ok]:
            _write_record(writer, store, record, counts[record.tab])
            crosswalk_added += _write_crosswalk(writer, store, namespaces[record.tab], record)
        _reconcile(store, batch_id, namespaces, [*resources_ok, *evidence_ok], staged)
        writer.written.append(("register_staged", str(len(staged))))

    for tab in TABS:
        counts[tab]["blank_rows"] = stats[f"{tab}_blank_rows"]
        counts[tab]["identical_repeats"] = stats[f"{tab}_identical_repeats"]
        counts[tab]["admitted"] = counts[tab]["inserted"] + counts[tab]["updated"] + counts[tab]["unchanged"]
    return Report(batch_id, "committed", input_sha,
                  {tab: {k: counts[tab][k] for k in ("admitted", "inserted", "updated", "unchanged", "identical_repeats",
                                                     "blank_rows")} for tab in TABS},
                  dict(sorted(Counter(s.reason for s in staged).items())), crosswalk_added,
                  stats["resolved_by_historical_id"], contract["status"])


def resolve(store: ProjectStore, tab: str, identifier: str, contract: dict[str, Any] | None = None) -> str | None:
    """Current record ID for a current or historical identifier, or None. Scoped to the store's project."""
    contract = contract or load_contract()
    table, column = (("register_resources", "resource_id") if tab == "resources" else ("register_evidence", "evidence_id"))
    if store.select(f"SELECT 1 FROM {table} WHERE project_id = ? AND {column} = ?", (identifier,)):
        return identifier
    row = store.select("SELECT record_id FROM register_crosswalk WHERE project_id = ? AND namespace = ? AND "
                       "historical_id = ?", (f"{contract['namespace']}:{tab}", identifier))
    return row[0][0] if row else None


# --- Canonical Reconciliation: merge proposals ------------------------------------------------------------------------

MERGE_DECISIONS = ("same_work", "distinct")


@dataclasses.dataclass
class ReconciliationReport:
    batch_id: str
    status: str  # "committed" or "already_imported"
    input_sha256: str
    rows: int
    self_matches: int  # rows whose Canonical candidate is their own Agent:Wave:Original ID
    proposals_added: int
    proposals_existing: int  # already recorded by an earlier batch; their status and decision are left untouched
    blank_rows: int
    dispositions: dict[str, int]  # per disposition text, over every non-blank row
    # Recorded proposals whose disposition text now differs. The recorded text is kept; a person should look again.
    changed_dispositions: list[str] = dataclasses.field(default_factory=list)

    def to_dict(self) -> dict[str, Any]:
        return dataclasses.asdict(self)


def _reconciliation_spec(contract: dict[str, Any]) -> dict[str, Any]:
    spec = contract.get("reconciliation")
    if not spec:
        raise StoreError("contract_invalid", "the contract has no reconciliation tab")
    fields = [c["field"] for c in spec["columns"]]
    needed = {*spec["id_fields"], spec["candidate_field"], spec["disposition_field"]}
    if len(set(fields)) != len(fields) or not needed <= set(spec["required"]) <= set(fields):
        raise StoreError("contract_invalid", "reconciliation")
    return spec


def import_reconciliation(store: ProjectStore, *, rows: Sequence[Sequence[Any]], batch_id: str, source_revision: str,
                          now: str, contract: dict[str, Any] | None = None) -> ReconciliationReport:
    """Record the tab's merge proposals as pending decisions. Fails closed: any unusable row stops the whole batch.

    The register's resources must be imported first: every proposal names two existing register resources, or the
    batch is refused with `reconciliation_unresolved`. Nothing is merged, aliased or moved.
    """
    contract = contract or load_contract()
    spec = _reconciliation_spec(contract)
    table = [_cells(r) for r in rows]
    fields = [c["field"] for c in spec["columns"]]
    headers = [c["header"] for c in spec["columns"]]
    if not table:
        raise StoreError("header_mismatch", "reconciliation: no header row")
    got = [c.strip() for c in table[0]]
    while got and got[-1] == "":
        got.pop()
    if got != headers:
        raise StoreError("header_mismatch", f"reconciliation: missing={[h for h in headers if h not in got]} "
                                            f"unexpected={[h for h in got if h not in headers]}")
    if len(table) - 1 > contract["max_rows_per_tab"]:
        raise StoreError("row_limit_exceeded", "reconciliation")

    input_sha = sha256(canonical({"contract": sha256(canonical(contract)), "reconciliation": table}))
    store.ensure_project(now)
    previous = store.batch_for_input(input_sha)
    if previous:
        return ReconciliationReport(previous[0], "already_imported", input_sha, 0, 0, 0, 0, 0, {})

    id_ok, part_ok = re.compile(contract["id_pattern"]), re.compile(contract["id_component_pattern"])
    problems: list[str] = []
    proposals: dict[tuple[str, str], tuple[str, int]] = {}
    dispositions: Counter = Counter()
    blank = self_matches = 0
    for number, raw in enumerate(table[1:], start=2):
        if all(c.strip() == "" for c in raw):
            blank += 1
            continue
        if len(raw) < len(fields) or any(c.strip() for c in raw[len(fields):]):
            problems.append(f"row {number}: column_count")
            continue
        cells = raw[:len(fields)]
        if any(len(c) > contract["max_cell_chars"] for c in cells):
            problems.append(f"row {number}: cell_too_long")
            continue
        if any(formula_risk(c) for c in cells):
            problems.append(f"row {number}: formula_injection")
            continue
        values = dict(zip(fields, (c.strip() for c in cells)))
        if any(not values[f] for f in spec["required"]):
            problems.append(f"row {number}: required_missing")
            continue
        parts = [values[f] for f in spec["id_fields"]]
        own, candidate = ":".join(parts), values[spec["candidate_field"]]
        if any(not part_ok.fullmatch(p) for p in parts) or not id_ok.fullmatch(own) or not id_ok.fullmatch(candidate):
            problems.append(f"row {number}: identifier_invalid")
            continue
        disposition = values[spec["disposition_field"]]
        dispositions[disposition] += 1
        if candidate == own:
            self_matches += 1
            continue
        if (candidate, own) in proposals:
            problems.append(f"row {number}: {own} -> {candidate} reverses row {proposals[candidate, own][1]}")
            continue
        earlier = proposals.get((own, candidate))
        if earlier and earlier[0] != disposition:
            problems.append(f"row {number}: {own} -> {candidate} also at row {earlier[1]} with another disposition")
            continue
        proposals.setdefault((own, candidate), (disposition, number))
    if problems:
        raise StoreError("reconciliation_row_invalid", "; ".join(problems[:20]))

    known = {r[0] for r in store.select("SELECT resource_id FROM register_resources WHERE project_id = ?")}
    missing = [f"row {n}: {a if a not in known else b}" for (a, b), (_, n) in proposals.items()
               if a not in known or b not in known]
    if missing:
        raise StoreError("reconciliation_unresolved", "; ".join(missing[:20]))

    recorded = {(a, b): text for a, b, text in store.select(
        "SELECT from_id, to_id, disposition FROM register_merge_proposals WHERE project_id = ?")}
    reversed_pairs = [f"row {n}: {a} -> {b}" for (a, b), (_, n) in proposals.items() if (b, a) in recorded]
    if reversed_pairs:
        raise StoreError("reconciliation_reversed", "; ".join(reversed_pairs[:20]))
    changed = sorted(f"{a} -> {b}" for (a, b), (text, _) in proposals.items() if recorded.get((a, b), text) != text)

    added = existing = 0
    with store.batch(batch_id, source="master-register:reconciliation", source_revision=source_revision,
                     input_sha256=input_sha, now=now) as writer:
        for (a, b), (disposition, number) in sorted(proposals.items(), key=lambda item: item[1][1]):
            if store.select("SELECT 1 FROM register_merge_proposals WHERE project_id = ? AND from_id = ? AND to_id = ?",
                            (a, b)):
                existing += 1
                continue
            writer.execute("INSERT INTO register_merge_proposals (project_id, from_id, to_id, disposition, source_row, "
                           "batch_id, status) VALUES (?, ?, ?, ?, ?, ?, 'pending')",
                           (writer.project_id, a, b, disposition, number, batch_id))
            writer.written.append(("register_merge_proposal", f"{a} -> {b}"))
            added += 1
        stored = {(a, b) for a, b in store.select("SELECT from_id, to_id FROM register_merge_proposals "
                                                  "WHERE project_id = ?")}
        if not set(proposals) <= stored:
            raise StoreError("reconcile_mismatch", "merge proposals")
    return ReconciliationReport(batch_id, "committed", input_sha, len(table) - 1 - blank, self_matches, added, existing,
                                blank, dict(sorted(dispositions.items())), changed)


def decide_merge(writer: Writer, from_id: str, to_id: str, decision: str, *, decided_by: str) -> None:
    """Record a person's final decision on one pending proposal. It changes no record, ID or crosswalk entry."""
    if decision not in MERGE_DECISIONS:
        raise StoreError("value_invalid", f"decision {decision}")
    if not decided_by.strip():
        raise StoreError("value_invalid", "a merge decision needs a person")
    changed = writer.execute("UPDATE register_merge_proposals SET status = ?, decided_by = ?, decided_at = ? "
                             "WHERE project_id = ? AND from_id = ? AND to_id = ?",
                             (decision, decided_by, writer._now, writer.project_id, from_id, to_id))
    if not changed:
        raise StoreError("proposal_missing", f"{from_id} -> {to_id}")
    writer.written.append(("register_merge_decision", f"{from_id} -> {to_id}: {decision}"))


def pending_merges(store: ProjectStore) -> list[tuple[str, str, str, int]]:
    """(from_id, to_id, disposition, source_row) for every proposal still waiting for a decision."""
    return store.select("SELECT from_id, to_id, disposition, source_row FROM register_merge_proposals "
                        "WHERE project_id = ? AND status = 'pending' ORDER BY source_row")
