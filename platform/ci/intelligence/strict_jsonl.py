"""Strict JSONL reader for quarantined CI evidence (#1616, parent #1595).

Contract: `gefi.ci-intel.strict-jsonl.v1`.

`parse_jsonl(data, registry, limits)` turns bytes into a list of records, or raises `JsonlRefused` with one `reason`
from `REASONS` and the 1-based line number. The error never contains record content, because records may still hold
secrets until redaction (#1617) has run.

Rules:
- **Encoding:** strict UTF-8. A byte-order mark, invalid UTF-8, a carriage return or another control character outside
  JSON strings is refused.
- **Lines:** each record is one line ending in `\n`. The last line may omit the `\n`. Blank lines are refused. At most
  `max_lines` lines of at most `max_line_bytes` bytes each, and at most `max_total_bytes` in total.
- **JSON:** each line is one JSON object. Duplicate keys, `NaN`, `Infinity` and nesting deeper than `max_depth` are
  refused. Depth is measured on the raw text before decoding, so very deep input cannot exhaust the decoder.
- **Schema:** each record has a string `schema` field naming an entry of the caller's registry. That schema is
  closed: unknown fields, missing required fields and wrong types are refused. Booleans never count as numbers.

A registry maps a schema id to a field spec. A field spec maps each field name to a `Field`. A `Field` type is one of
`"string"`, `"integer"`, `"number"`, `"boolean"`, `"sha"` (40 lower-case hex), `"digest"` (`sha256:` and 64 hex),
`("array", <type>)` or `("object", <field spec>)`. Each schema must declare `schema` itself as a required string.

Stdlib only. Python 3.11 or later.
"""
from __future__ import annotations

import dataclasses
import hashlib
import json
import math
import os
import re
import stat
from contextlib import ExitStack
from typing import Any, Mapping

CONTRACT = "gefi.ci-intel.strict-jsonl.v1"

REASONS = frozenset({
    "limits_invalid", "registry_invalid", "input_too_large", "bom_refused", "too_many_lines", "line_too_long",
    "blank_line", "control_character", "utf8_invalid", "too_deep", "json_invalid", "duplicate_key",
    "non_finite_number", "record_not_object", "schema_missing", "schema_unknown", "field_unknown",
    "field_missing", "field_type",
})

SHA = re.compile(r"^[0-9a-f]{40}\Z")
DIGEST = re.compile(r"^sha256:[0-9a-f]{64}\Z")
SCALARS = frozenset({"string", "integer", "number", "boolean", "sha", "digest"})


class JsonlRefused(Exception):
    """`reason` is one of `REASONS`; `line` is 1-based or None; `field` is a dotted field path or None."""

    def __init__(self, reason: str, line: int | None = None, field: str | None = None):
        assert reason in REASONS, reason
        where = "" if line is None else f" at line {line}"
        if field:
            where += f" field {field}"
        super().__init__(reason + where)
        self.reason, self.line, self.field = reason, line, field


@dataclasses.dataclass(frozen=True)
class Field:
    type: Any
    required: bool = True


@dataclasses.dataclass(frozen=True)
class Limits:
    max_total_bytes: int = 64 * 1024 * 1024
    max_line_bytes: int = 1024 * 1024
    max_lines: int = 200_000
    max_depth: int = 16

    def __post_init__(self):
        values = (self.max_total_bytes, self.max_line_bytes, self.max_lines, self.max_depth)
        if any(not isinstance(v, int) or isinstance(v, bool) or v <= 0 for v in values):
            raise JsonlRefused("limits_invalid")


def _check_type_spec(spec: Any) -> None:
    if isinstance(spec, str):
        if spec not in SCALARS:
            raise JsonlRefused("registry_invalid")
    elif isinstance(spec, tuple) and len(spec) == 2 and spec[0] == "array":
        _check_type_spec(spec[1])
    elif isinstance(spec, tuple) and len(spec) == 2 and spec[0] == "object":
        _check_fields(spec[1])
    else:
        raise JsonlRefused("registry_invalid")


def _check_fields(fields: Any) -> None:
    if not isinstance(fields, Mapping) or not fields:
        raise JsonlRefused("registry_invalid")
    for name, field in fields.items():
        if not isinstance(name, str) or not isinstance(field, Field):
            raise JsonlRefused("registry_invalid")
        _check_type_spec(field.type)


def check_registry(registry: Mapping[str, Mapping[str, Field]]) -> None:
    """Refuse a registry that is empty, has a malformed spec, or a schema that does not declare its own id."""
    if not isinstance(registry, Mapping) or not registry:
        raise JsonlRefused("registry_invalid")
    for schema_id, fields in registry.items():
        if not isinstance(schema_id, str) or not schema_id:
            raise JsonlRefused("registry_invalid")
        _check_fields(fields)
        own = fields.get("schema")
        if own is None or own.type != "string" or not own.required:
            raise JsonlRefused("registry_invalid")


def _depth_and_controls(text: str, line: int | None, max_depth: int, allow_newlines: bool = False) -> None:
    """Measure bracket depth outside strings and refuse raw control characters, without decoding JSON."""
    depth, in_string, escaped = 0, False, False
    for char in text:
        code = ord(char)
        if in_string:
            if escaped:
                escaped = False
            elif char == "\\":
                escaped = True
            elif char == '"':
                in_string = False
            elif code < 0x20:
                raise JsonlRefused("control_character", line)
            continue
        if char == '"':
            in_string = True
        elif char in "[{":
            depth += 1
            if depth > max_depth:
                raise JsonlRefused("too_deep", line)
        elif char in "]}":
            depth -= 1
        elif code < 0x20 and char not in (" \t\n" if allow_newlines else " \t"):
            raise JsonlRefused("control_character", line)


def _no_duplicates(pairs: list[tuple[str, Any]]) -> dict:
    result: dict = {}
    for key, value in pairs:
        if key in result:
            raise _Duplicate()
        result[key] = value
    return result


class _Duplicate(Exception):
    pass


class _NonFinite(Exception):
    pass


def _refuse_constant(_name: str):
    raise _NonFinite()


def _parse_float(text: str) -> float:
    value = float(text)
    if not math.isfinite(value):
        raise _NonFinite()
    return value


def _check_value(value: Any, spec: Any, line: int, path: str) -> None:
    if spec == "string":
        ok = isinstance(value, str)
    elif spec == "integer":
        ok = isinstance(value, int) and not isinstance(value, bool)
    elif spec == "number":
        ok = isinstance(value, (int, float)) and not isinstance(value, bool)
    elif spec == "boolean":
        ok = isinstance(value, bool)
    elif spec == "sha":
        ok = isinstance(value, str) and bool(SHA.match(value))
    elif spec == "digest":
        ok = isinstance(value, str) and bool(DIGEST.match(value))
    elif spec[0] == "array":
        if not isinstance(value, list):
            raise JsonlRefused("field_type", line, path)
        for index, item in enumerate(value):
            _check_value(item, spec[1], line, f"{path}[{index}]")
        return
    else:
        if not isinstance(value, dict):
            raise JsonlRefused("field_type", line, path)
        _check_object(value, spec[1], line, path + ".")
        return
    if not ok:
        raise JsonlRefused("field_type", line, path)


def _safe_label(name: str) -> str:
    """A field name is echoed only if it looks like an identifier; anything else could be content."""
    return name if re.fullmatch(r"[A-Za-z_][A-Za-z0-9_]{0,63}", name) else "<non-identifier>"


def _check_object(record: dict, fields: Mapping[str, Field], line: int, prefix: str) -> None:
    for name in record:
        if name not in fields:
            raise JsonlRefused("field_unknown", line, prefix + _safe_label(name))
    for name, field in fields.items():
        path = prefix + name
        if name not in record:
            if field.required:
                raise JsonlRefused("field_missing", line, path)
            continue
        _check_value(record[name], field.type, line, path)
    # Nested objects use a dotted prefix for error paths.


def _check_record(record: Any, registry: Mapping[str, Mapping[str, Field]], line: int) -> str:
    if not isinstance(record, dict):
        raise JsonlRefused("record_not_object", line)
    schema_id = record.get("schema")
    if schema_id is None:
        raise JsonlRefused("schema_missing", line)
    if not isinstance(schema_id, str) or schema_id not in registry:
        raise JsonlRefused("schema_unknown", line)
    _check_object(record, registry[schema_id], line, "")
    return schema_id


def parse_line(raw: bytes, registry: Mapping[str, Mapping[str, Field]], limits: Limits, line: int) -> dict:
    """Parse and validate one line (without its trailing newline)."""
    if len(raw) > limits.max_line_bytes:
        raise JsonlRefused("line_too_long", line)
    if not raw.strip(b" \t"):
        raise JsonlRefused("blank_line", line)
    if b"\r" in raw:
        raise JsonlRefused("control_character", line)
    return _decode(raw, registry, limits, line, allow_newlines=False)


def _decode(raw: bytes, registry, limits: Limits, line: int | None, allow_newlines: bool) -> dict:
    try:
        text = raw.decode("utf-8", errors="strict")
    except UnicodeDecodeError:
        raise JsonlRefused("utf8_invalid", line)
    _depth_and_controls(text, line, limits.max_depth, allow_newlines)
    try:
        record = json.loads(text, object_pairs_hook=_no_duplicates, parse_constant=_refuse_constant,
                            parse_float=_parse_float)
    except _Duplicate:
        raise JsonlRefused("duplicate_key", line)
    except _NonFinite:
        raise JsonlRefused("non_finite_number", line)
    except (ValueError, RecursionError):
        raise JsonlRefused("json_invalid", line)
    _check_record(record, registry, line)
    return record


def parse_json(data: bytes, registry: Mapping[str, Mapping[str, Field]], limits: Limits | None = None) -> dict:
    """Parse one `.json` document (one object, newlines allowed as whitespace) under the same rules."""
    limits = limits or Limits()
    check_registry(registry)
    if not isinstance(data, (bytes, bytearray)):
        raise JsonlRefused("utf8_invalid")
    if len(data) > min(limits.max_total_bytes, limits.max_line_bytes):
        raise JsonlRefused("input_too_large")
    data = bytes(data)
    if data.startswith(b"\xef\xbb\xbf"):
        raise JsonlRefused("bom_refused")
    if b"\r" in data:
        raise JsonlRefused("control_character")
    if not data.strip(b" \t\n"):
        raise JsonlRefused("blank_line")
    record = _decode(data, registry, limits, None, allow_newlines=True)
    return {"contract": CONTRACT, "sha256": hashlib.sha256(data).hexdigest(), "records": [record],
            "schemas": {record["schema"]: 1}}


def parse_jsonl(data: bytes, registry: Mapping[str, Mapping[str, Field]], limits: Limits | None = None) -> dict:
    """Parse a whole JSONL document. Returns `{contract, sha256, records, schemas}`; raises `JsonlRefused`."""
    limits = limits or Limits()
    check_registry(registry)
    if not isinstance(data, (bytes, bytearray)):
        raise JsonlRefused("utf8_invalid")
    if len(data) > limits.max_total_bytes:
        raise JsonlRefused("input_too_large")
    data = bytes(data)
    if data.startswith(b"\xef\xbb\xbf"):
        raise JsonlRefused("bom_refused", 1)
    if not data:
        raise JsonlRefused("blank_line", 1)
    line_count = data.count(b"\n") + (not data.endswith(b"\n"))
    if line_count > limits.max_lines:
        raise JsonlRefused("too_many_lines", limits.max_lines + 1)
    lines = data.split(b"\n")
    if not lines[-1]:
        lines.pop()
    records, schemas = [], {}
    for number, raw in enumerate(lines, start=1):
        record = parse_line(raw, registry, limits, number)
        records.append(record)
        schemas[record["schema"]] = schemas.get(record["schema"], 0) + 1
    return {"contract": CONTRACT, "sha256": hashlib.sha256(data).hexdigest(), "records": records,
            "schemas": dict(sorted(schemas.items()))}


def _read_member(root_fd: int, name: str, size: int, directory_flags: int) -> bytes:
    parts = name.split("/")
    if any(part in ("", ".", "..") or "\\" in part or "\0" in part for part in parts):
        raise ExtractionChanged(name)
    try:
        with ExitStack() as descriptors:
            parent_fd = root_fd
            for part in parts[:-1]:
                parent_fd = os.open(part, directory_flags, dir_fd=parent_fd)
                descriptors.callback(os.close, parent_fd)
            flags = os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK
            fd = os.open(parts[-1], flags, dir_fd=parent_fd)
            with os.fdopen(fd, "rb") as handle:
                info = os.fstat(handle.fileno())
                if not stat.S_ISREG(info.st_mode) or info.st_size != size:
                    raise ExtractionChanged(name)
                return handle.read(size + 1)
    except OSError:
        raise ExtractionChanged(name) from None


def read_extraction(report: Mapping, registry: Mapping[str, Mapping[str, Field]], limits: Limits | None = None) -> dict:
    """Parse every file of a `quarantine-extraction.v1` report (from `bounded_archive`).

    Each file is opened without following symlinks and must still have the size and sha256 the extraction recorded,
    so a file replaced or edited after extraction raises `ExtractionChanged`. A parse refusal carries the member name
    in `member`. Returns `{name: parse result}`.
    """
    limits = limits or Limits()
    if os.open not in os.supports_dir_fd or not all(
        hasattr(os, option) for option in ("O_DIRECTORY", "O_NOFOLLOW", "O_NONBLOCK")
    ):
        raise ExtractionChanged("")
    directory_flags = os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW
    try:
        root_fd = os.open(report["quarantine"], directory_flags)
    except OSError:
        raise ExtractionChanged("") from None
    results = {}
    try:
        for entry in report["files"]:
            name, size = entry["name"], entry["bytes"]
            if name in results or type(size) is not int or size < 0:
                raise ExtractionChanged(name)
            jsonl = name.endswith(".jsonl")
            member_limit = limits.max_total_bytes if jsonl else min(limits.max_total_bytes, limits.max_line_bytes)
            if size > member_limit:
                refusal = JsonlRefused("input_too_large")
                refusal.member = name
                raise refusal
            data = _read_member(root_fd, name, size, directory_flags)
            if len(data) != size or hashlib.sha256(data).hexdigest() != entry["sha256"]:
                raise ExtractionChanged(name)
            parse = parse_jsonl if jsonl else parse_json
            try:
                results[name] = parse(data, registry, limits)
            except JsonlRefused as refusal:
                refusal.member = name
                raise
    finally:
        os.close(root_fd)
    return results


class ExtractionChanged(Exception):
    """A quarantined file is missing, is a symlink, or no longer matches the size or digest recorded at extraction."""

    def __init__(self, name: str):
        super().__init__("extraction_changed")
        self.name = name
