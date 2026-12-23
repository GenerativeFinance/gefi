"""Schema, vintage, accounting and provenance checks for the INT-10.04 specialist (#1654).

Every method takes `(arguments, evidence)`. Arguments are what is being checked. Evidence is the admitted record it
is checked against (the declared schema, the source vintages, the chart of accounts, the bound report inputs), so a
caller cannot bring its own standard. A failed check is a result that lists each finding. A request or a record that
cannot be checked at all raises `Refusal`. Nothing is corrected, plugged, converted or netted.
"""
from datetime import date
from fractions import Fraction
import re

from ..local_runtime.common import HEX64, Refusal, digest, require_str
from .inputs import CURRENCY, DECIMAL, currency, fields, instant, minor, name, ratio, rows

INPUT_DOMAIN = "gefi.intel.specialist-report-input.v1"
ACCOUNT_TYPES = ("asset", "liability", "equity", "income", "expense")
_DAY = re.compile(r"[0-9]{4}-[0-9]{2}-[0-9]{2}")


def _is_date(value):
    try:
        return bool(_DAY.fullmatch(value)) and bool(date.fromisoformat(value))
    except ValueError:
        return False


COLUMN_TYPES = {
    "text": bool,
    "decimal": lambda value: bool(DECIMAL.fullmatch(value)),
    "minor": lambda value: bool(DECIMAL.fullmatch(value)) and "." not in value,
    "date": _is_date,
    "currency": lambda value: bool(CURRENCY.fullmatch(value)),
}


def schema_check(args, evidence):
    """Compare rows with the declared schema version. A null, a missing cell and an unknown column are different."""
    schema_id, version, table = fields(args, "schema_id", "version", "rows")
    declared_id, declared_version, columns = fields(evidence, "schema_id", "version", "columns")
    if (name(schema_id, "schema_id"), name(version, "version")) != (declared_id, declared_version):
        raise Refusal("schema_version_mismatch")
    declared = {}
    for column in rows(columns, 64):
        label, kind, nullable = fields(column, "column", "type", "nullable")
        if name(label, "column") in declared or not isinstance(kind, str) or kind not in COLUMN_TYPES or type(nullable) is not bool:
            raise Refusal("declared_schema_invalid")
        declared[label] = (kind, nullable)
    findings = []
    for index, row in enumerate(rows(table, 256)):
        if not isinstance(row, dict):
            raise Refusal("table_row_invalid")
        findings += [(index, label, "column_missing") for label in declared if label not in row]
        for label, value in sorted(row.items()):
            if label not in declared:
                findings.append((index, label, "column_not_declared"))
            elif value is None:
                if not declared[label][1]:
                    findings.append((index, label, "null_not_allowed"))
            elif not isinstance(value, str) or not COLUMN_TYPES[declared[label][0]](value):
                findings.append((index, label, "type_mismatch"))
    return {"state": "violates_schema" if findings else "conforms", "rows": len(table),
            "findings": [dict(zip(("row", "column", "reason"), finding)) for finding in findings]}


def vintage_match(args, evidence):
    """Check each vintage a report cites against what its source had made available at the report's cutoff."""
    cutoff, cited = fields(args, "cutoff", "inputs")
    cutoff = instant(cutoff)
    (sources,) = fields(evidence, "sources")
    known, newest = {}, {}
    for source in rows(sources, 256):
        input_id, vintage, available, sha256 = fields(source, "input_id", "vintage", "available_at", "sha256")
        key, available = (name(input_id, "input_id"), name(vintage, "vintage")), instant(available)
        if key in known:
            raise Refusal("source_vintage_duplicate")
        known[key] = (available, require_str(sha256, "sha256", HEX64))
        if available <= cutoff:
            newest.setdefault(input_id, []).append((available, vintage))
    results, seen = [], set()
    for item in rows(cited, 64):
        input_id, vintage, sha256 = fields(item, "input_id", "vintage", "sha256")
        key = name(input_id, "input_id"), name(vintage, "vintage")
        require_str(sha256, "sha256", HEX64)
        if input_id in seen:
            raise Refusal("cited_input_duplicate")
        seen.add(input_id)
        if key not in known:
            state = "unknown_vintage"
        elif known[key][0] > cutoff:
            state = "look_ahead"
        elif known[key][1] != sha256:
            state = "digest_mismatch"
        else:
            latest = max(newest[input_id])[0]
            if sum(available == latest for available, _ in newest[input_id]) > 1:
                raise Refusal("source_vintage_ambiguous")
            state = "current" if known[key][0] == latest else "superseded"
        results.append({"input_id": input_id, "vintage": vintage, "state": state})
    return {"state": "matched" if all(row["state"] == "current" for row in results) else "mismatched", "inputs": results}


def journal_check(args, evidence):
    """Balance every entry in every currency. Entries that only offset each other, or balance only after FX, fail."""
    (entries,) = fields(args, "entries")
    (chart,) = fields(evidence, "chart")
    if not isinstance(chart, dict) or not chart or any(kind not in ACCOUNT_TYPES for kind in chart.values()):
        raise Refusal("chart_of_accounts_invalid")
    findings, totals, seen = [], {}, set()
    for entry in rows(entries, 256):
        entry_id, lines = fields(entry, "entry_id", "lines")
        if name(entry_id, "entry_id") in seen:
            raise Refusal("entry_duplicate")
        seen.add(entry_id)
        net = {}
        for line in rows(lines, 64):
            account, unit, side, amount = fields(line, "account", "currency", "side", "minor")
            if not isinstance(account, str) or account not in chart:
                raise Refusal("account_not_in_chart")
            unit, amount = currency(unit), minor(amount)
            if side not in ("debit", "credit") or amount <= 0:
                raise Refusal("journal_line_invalid")
            signed = amount if side == "debit" else -amount
            net[unit] = net.get(unit, Fraction()) + signed
            by_type = totals.setdefault(unit, dict.fromkeys(ACCOUNT_TYPES, Fraction()))
            by_type[chart[account]] += signed if chart[account] in ("asset", "expense") else -signed
        findings += [{"entry_id": entry_id, "currency": unit, "net_debit": ratio(value)} for unit, value in sorted(net.items()) if value]
    currencies = []
    for unit, by_type in sorted(totals.items()):
        gap = by_type["asset"] - by_type["liability"] - by_type["equity"] - by_type["income"] + by_type["expense"]
        currencies.append({"currency": unit, **{kind: ratio(value) for kind, value in by_type.items()}, "equation_gap": ratio(gap)})
    return {"state": "imbalanced" if findings else "balanced", "entries": len(entries), "findings": findings, "currencies": currencies}


def input_digest(input_id, vintage, unit, amount):
    return digest(INPUT_DOMAIN, {"input_id": input_id, "vintage": vintage, "currency": unit, "value_minor": amount})


def report_provenance(args, evidence):
    """Recompute every report line from its bound inputs. A line with no source, or a different value, is a finding."""
    report_id, lines = fields(args, "report_id", "lines")
    bound_id, inputs = fields(evidence, "report_id", "inputs")
    if name(report_id, "report_id") != bound_id:
        raise Refusal("report_identity_mismatch")
    bound = {}
    for item in rows(inputs, 256):
        input_id, vintage, unit, amount, sha256 = fields(item, "input_id", "vintage", "currency", "value_minor", "sha256")
        if name(input_id, "input_id") in bound:
            raise Refusal("report_input_duplicate")
        name(vintage, "vintage")
        bound[input_id] = (currency(unit), minor(amount), vintage)
        if input_digest(input_id, vintage, unit, amount) != sha256:
            raise Refusal("report_input_digest_mismatch")
    results, seen = [], set()
    for line in rows(lines, 128):
        label, unit, stated, terms = fields(line, "line", "currency", "value_minor", "terms")
        if name(label, "line") in seen:
            raise Refusal("report_line_duplicate")
        seen.add(label)
        unit, stated = currency(unit), minor(stated)
        if not isinstance(terms, list) or len(terms) > 64:
            raise Refusal("report_terms_invalid")
        total, used, reason = Fraction(), {}, None if terms else "line_without_source"
        for term in terms:
            input_id, sign = fields(term, "input_id", "sign")
            if name(input_id, "input_id") in used:
                raise Refusal("report_term_counted_twice")
            if sign not in ("plus", "minus"):
                raise Refusal("report_terms_invalid")
            source_unit, amount, vintage = bound.get(input_id, (None, None, None))
            used[input_id] = vintage
            if amount is None:
                reason = reason or "input_not_bound"
            elif source_unit != unit:
                reason = reason or "currency_mismatch"
            else:
                total += amount if sign == "plus" else -amount
        if reason is None and total != stated:
            reason = "value_mismatch"
        results.append({"line": label, "state": "not_reproduced" if reason else "reproduced", "reason": reason,
                        "recomputed": ratio(total) if reason in (None, "value_mismatch") else None,
                        "sources": [{"input_id": key, "vintage": vintage} for key, vintage in used.items()]})
    return {"state": "reproduced" if all(row["reason"] is None for row in results) else "not_reproduced",
            "lines": results, "publication": "not_authorized"}


METHODS = {"schema-check": schema_check, "vintage-match": vintage_match, "journal-check": journal_check,
           "report-provenance": report_provenance}
ESCALATION = {"schema-check": "financial-controller", "vintage-match": "report-evidence-owner",
              "journal-check": "financial-controller", "report-provenance": "report-evidence-owner"}
