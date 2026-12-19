"""Per-language symbol extraction with exact 1-based line ranges (#1630).

Python is parsed with `ast` (exact for files that parse). TypeScript, Rust and SQL are read by small lexical
scanners: comments and string contents are masked first, so braces, quotes and keywords inside them do not count,
then top-level declarations are matched and their extent found by bracket matching. The scanners are not compilers.
Their known limits are listed in `LIMITATIONS` and copied into every file record. A file that cannot be read
reports a status (`parse_error`, `not_utf8`); it is never shown as having no symbols.
"""
from __future__ import annotations

import ast
import bisect
import hashlib
import re

EXTRACTOR_VERSION = "repo-index-symbols/3"

LANGUAGES = {".ts": "typescript", ".tsx": "typescript", ".mts": "typescript", ".cts": "typescript",
             ".py": "python", ".rs": "rust", ".sql": "sql"}

LIMITATIONS = {
    "typescript": [
        "lexical scanner, not the TypeScript compiler: only top-level declarations are indexed (no class members)",
        "a '/' is read as a regular expression only after ( , = : [ ! & | ? { ; + - * % ~ ^ => or at file start",
        "TSX: an apostrophe or backtick in JSX text is read as a string opener; quotes stop at end of line",
        "a function whose return-type annotation is an object type literal may get an early end line",
        "statements ended by automatic semicolon insertion end before the next top-level declaration",
        "a declaration is found only where its keyword starts a line (after optional export/default/declare)",
    ],
    "python": ["ast parse of module-level and class-level definitions; a file that does not parse has no symbols"],
    "rust": [
        "lexical scanner, not rustc: items at file level and directly inside mod/impl/trait bodies only",
        "an item is found only where it starts a line; `mod a { fn b() {} }` on one line indexes `a` only",
        "macro-generated items and items behind cfg attributes are indexed as written, without expansion",
    ],
    "sql": [
        "statement scanner: CREATE TABLE/INDEX/VIEW/TYPE/FUNCTION/TRIGGER and ALTER TABLE ADD CONSTRAINT only",
        "SQLite trigger bodies (BEGIN ... END) are kept whole; other procedural blocks rely on $$ quoting",
        "unquoted identifiers are folded to lower case (PostgreSQL rule); quoted identifiers are kept as written",
    ],
}


class Lines:
    """Offset -> 1-based line number."""

    def __init__(self, text: str):
        self.starts = [0] + [m.end() for m in re.finditer(r"\n", text)]

    def line(self, offset: int) -> int:
        return bisect.bisect_right(self.starts, offset)


def span_digest(lines: list[str], start: int, end: int) -> str:
    return hashlib.sha256("\n".join(lines[start - 1:end]).encode()).hexdigest()


def _signature(lines: list[str], start: int) -> str:
    return lines[start - 1].strip()[:200]


# ---------------------------------------------------------------------------------------------------------------
# Masking for C-like languages. Comment characters and string contents become spaces; newlines and the quote
# characters themselves are kept, so offsets and line numbers are unchanged. String literals are returned with their
# offsets so import specifiers can be read from the original text.

def mask_typescript(text: str) -> tuple[str, list[tuple[int, int, str]]]:
    out = list(text)
    strings: list[tuple[int, int, str]] = []
    i, n = 0, len(text)
    prev = ""  # last significant (non-space) character outside comments/strings
    stack: list[str] = []  # "tpl" for a template literal body, "expr" for ${ } inside one

    def blank(a: int, b: int):
        for k in range(a, b):
            if out[k] != "\n":
                out[k] = " "

    def regex_allowed() -> bool:
        # Not after '<', '>' or '}': in TSX those precede `</tag>` and `{x} />`, which are not regular expressions.
        if prev == ">":  # only an arrow `=>` may precede a regular expression
            k = i - 1
            while k >= 0 and out[k].isspace():
                k -= 1
            return k > 0 and text[k] == ">" and text[k - 1] == "="
        return prev == "" or prev in "(,=:[!&|?{;+-*%~^"

    while i < n:
        c = text[i]
        if stack and stack[-1] == "tpl":
            if c == "\\":
                blank(i, min(i + 2, n)); i += 2; continue
            if c == "`":
                stack.pop(); prev = "`"; i += 1; continue
            if c == "$" and i + 1 < n and text[i + 1] == "{":
                stack.append("expr"); prev = "{"; i += 2; continue
            blank(i, i + 1); i += 1; continue
        if c == "/" and i + 1 < n and text[i + 1] == "/":
            j = text.find("\n", i)
            j = n if j < 0 else j
            blank(i, j); i = j; continue
        if c == "/" and i + 1 < n and text[i + 1] == "*":
            j = text.find("*/", i + 2)
            j = n if j < 0 else j + 2
            blank(i, j); i = j; continue
        if c in "'\"":
            j = i + 1
            while j < n and text[j] != c and text[j] != "\n":
                j += 2 if text[j] == "\\" else 1
            strings.append((i, min(j + 1, n), text[i + 1:j]))
            blank(i + 1, j); prev = c; i = j + 1; continue
        if c == "`":
            stack.append("tpl"); prev = "`"; i += 1; continue
        if c == "/" and regex_allowed():
            j, klass = i + 1, False
            while j < n and text[j] != "\n":
                if text[j] == "\\":
                    j += 2; continue
                if text[j] == "[":
                    klass = True
                elif text[j] == "]":
                    klass = False
                elif text[j] == "/" and not klass:
                    break
                j += 1
            if j < n and text[j] == "/":
                blank(i + 1, j); prev = "/"; i = j + 1; continue
        if c == "{" and stack and stack[-1] == "expr":
            stack.append("brace")
        elif c == "}" and stack and stack[-1] in ("expr", "brace"):
            stack.pop()
            if not stack or stack[-1] == "tpl":
                prev = "}"; i += 1; continue
        if not c.isspace():
            prev = c
        i += 1
    return "".join(out), strings


def mask_rust(text: str) -> tuple[str, list[tuple[int, int, str]]]:
    out = list(text)
    strings: list[tuple[int, int, str]] = []
    i, n = 0, len(text)

    def blank(a: int, b: int):
        for k in range(a, b):
            if out[k] != "\n":
                out[k] = " "

    while i < n:
        c = text[i]
        if text.startswith("//", i):
            j = text.find("\n", i)
            j = n if j < 0 else j
            blank(i, j); i = j; continue
        if text.startswith("/*", i):
            depth, j = 1, i + 2
            while j < n and depth:
                if text.startswith("/*", j):
                    depth += 1; j += 2
                elif text.startswith("*/", j):
                    depth -= 1; j += 2
                else:
                    j += 1
            blank(i, j); i = j; continue
        raw = re.match(r"b?r(#*)\"", text[i:i + 260]) if c in "br" and (i == 0 or not (text[i - 1].isalnum() or text[i - 1] == "_")) else None
        if raw:
            close = "\"" + raw.group(1)
            start = i + raw.end()
            j = text.find(close, start)
            j = n if j < 0 else j
            strings.append((i, j + len(close), text[start:j]))
            blank(start, j); i = j + len(close); continue
        if c == "\"" or (c == "b" and i + 1 < n and text[i + 1] == "\"" and (i == 0 or not text[i - 1].isalnum())):
            q = i if c == "\"" else i + 1
            j = q + 1
            while j < n and text[j] != "\"":
                j += 2 if text[j] == "\\" else 1
            strings.append((i, j + 1, text[q + 1:j]))
            blank(q + 1, j); i = j + 1; continue
        if c == "'":
            ch = re.match(r"'(?:\\(?:x[0-9a-fA-F]{2}|u\{[0-9a-fA-F]{1,6}\}|.)|[^\\'\n])'", text[i:i + 12])
            if ch:  # char literal; otherwise a lifetime such as 'a
                blank(i + 1, i + ch.end() - 1); i += ch.end(); continue
        i += 1
    return "".join(out), strings


def depths(masked: str, pairs: str = "(){}[]") -> list[int]:
    """Total bracket depth before each offset."""
    opens, closes = pairs[0::2], pairs[1::2]
    result, d = [0] * (len(masked) + 1), 0
    for k, c in enumerate(masked):
        result[k] = d
        if c in opens:
            d += 1
        elif c in closes:
            d = max(0, d - 1)
    result[len(masked)] = d
    return result


def block_end(masked: str, start: int) -> tuple[int, bool]:
    """From `start`, the offset where the declaration ends: the matching '}' of its first top-level '{' body, or the
    first ';' at depth 0 before any body. Returns (end offset, has_body)."""
    paren = 0
    i, n = start, len(masked)
    while i < n:
        c = masked[i]
        if c in "([<" and c != "<":
            paren += 1
        elif c in ")]":
            paren = max(0, paren - 1)
        elif c == ";" and paren == 0:
            return i, False
        elif c == "{" and paren == 0:
            depth = 0
            for j in range(i, n):
                if masked[j] == "{":
                    depth += 1
                elif masked[j] == "}":
                    depth -= 1
                    if depth == 0:
                        return j, True
            return n - 1, True
        i += 1
    return n - 1, False


def statement_end(masked: str, start: int, limit: int) -> int:
    """The first ';' at depth 0 from `start`, or the last non-blank character before `limit`."""
    d = 0
    for i in range(start, limit):
        c = masked[i]
        if c in "({[":
            d += 1
        elif c in ")}]":
            d = max(0, d - 1)
        elif c == ";" and d == 0:
            return i
    j = limit - 1
    while j > start and masked[j].isspace():
        j -= 1
    return j


def _finish(symbols: list[dict], lines: list[str]) -> list[dict]:
    seen: dict[str, int] = {}
    for s in sorted(symbols, key=lambda s: (s["startLine"], s["qualname"], s["kind"])):
        key = f"{s['qualname']}@{s['kind']}"
        seen[key] = seen.get(key, 0) + 1
        s["ordinal"] = seen[key]
        s["signature"] = _signature(lines, s["startLine"])
        s["digest"] = span_digest(lines, s["startLine"], s["endLine"])
    return sorted(symbols, key=lambda s: (s["startLine"], s["qualname"], s["kind"]))


# ---------------------------------------------------------------------------------------------------------------

TS_DECL = re.compile(
    r"(?m)^[ \t]*(?P<export>export[ \t]+)?(?P<default>default[ \t]+)?(?:declare[ \t]+)?(?:abstract[ \t]+)?"
    r"(?:async[ \t]+)?(?:const[ \t]+(?=enum\b))?"
    r"(?P<kind>function\*?|class|interface|type|enum|const|let|var|namespace)\b[ \t]*\*?[ \t]*(?P<name>[A-Za-z_$][\w$]*)?")
TS_BLOCK_KINDS = {"function", "class", "interface", "enum", "namespace"}


def typescript_symbols(text: str) -> list[dict]:
    masked, _ = mask_typescript(text)
    lines, at, depth = text.split("\n"), Lines(text), depths(masked)
    matches = [m for m in TS_DECL.finditer(masked) if depth[m.start("kind")] == 0]
    symbols = []
    for k, m in enumerate(matches):
        kind = m.group("kind").rstrip("*")
        name = m.group("name")
        if kind == "type" and not re.match(r"[ \t]*[A-Za-z_$][\w$]*\s*(<[^=]*>)?\s*=", masked[m.start("name") if name else m.end():]):
            continue  # `type` used as an identifier
        if name is None:
            if not m.group("default") or kind not in ("function", "class"):
                continue
            name = "default"
        limit = matches[k + 1].start() if k + 1 < len(matches) else len(masked)
        if kind in TS_BLOCK_KINDS:
            end, _ = block_end(masked, m.end())
        else:
            end = statement_end(masked, m.end(), limit)
        start_line = at.line(m.start("kind"))
        line_start = at.starts[start_line - 1]
        start_line = at.line(line_start + len(masked[line_start:]) - len(masked[line_start:].lstrip()))
        symbols.append({"name": name, "qualname": name, "kind": {"let": "variable", "var": "variable", "const": "constant"}.get(kind, kind),
                        "startLine": start_line, "endLine": max(start_line, at.line(end)),
                        "exported": bool(m.group("export")), "container": None})
    return _finish(symbols, lines)


# ---------------------------------------------------------------------------------------------------------------

def python_symbols(text: str) -> list[dict]:
    tree = ast.parse(text)  # SyntaxError is reported by the caller as parse_error
    lines = text.split("\n")
    exported_names = None
    for node in tree.body:
        if isinstance(node, ast.Assign) and any(isinstance(t, ast.Name) and t.id == "__all__" for t in node.targets):
            if isinstance(node.value, (ast.List, ast.Tuple)) and all(isinstance(e, ast.Constant) and isinstance(e.value, str) for e in node.value.elts):
                exported_names = {e.value for e in node.value.elts}
    symbols = []

    def public(name: str) -> bool:
        return name in exported_names if exported_names is not None else not name.startswith("_")

    def start_of(node) -> int:
        return min([node.lineno] + [d.lineno for d in getattr(node, "decorator_list", [])])

    def visit(body, container: str | None, container_public: bool):
        for node in body:
            if isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef, ast.ClassDef)):
                kind = "class" if isinstance(node, ast.ClassDef) else ("method" if container else "function")
                qual = f"{container}.{node.name}" if container else node.name
                exported = public(node.name) if container is None else container_public and not node.name.startswith("_")
                symbols.append({"name": node.name, "qualname": qual, "kind": kind, "startLine": start_of(node),
                                "endLine": node.end_lineno, "exported": exported, "container": container})
                if isinstance(node, ast.ClassDef):
                    visit(node.body, qual, exported)
            elif container is None and isinstance(node, (ast.Assign, ast.AnnAssign)):
                targets = node.targets if isinstance(node, ast.Assign) else [node.target]
                for t in targets:
                    if isinstance(t, ast.Name) and t.id != "__all__":
                        symbols.append({"name": t.id, "qualname": t.id, "kind": "variable", "startLine": node.lineno,
                                        "endLine": node.end_lineno, "exported": public(t.id), "container": None})

    visit(tree.body, None, True)
    return _finish(symbols, lines)


# ---------------------------------------------------------------------------------------------------------------

RS_ITEM = re.compile(
    r"(?m)^[ \t]*(?P<vis>pub(?:\([^)\n]*\))?[ \t]+)?(?:default[ \t]+)?(?:(?:const|async|unsafe)[ \t]+|extern[ \t]+\"[^\"\n]*\"[ \t]+)*"
    r"(?P<kind>fn|struct|enum|trait|mod|const|static|type|union)[ \t]+(?P<name>[A-Za-z_]\w*)"
    r"|^[ \t]*macro_rules![ \t]*(?P<macro>[A-Za-z_]\w*)")
RS_IMPL = re.compile(r"(?m)^[ \t]*(?:unsafe[ \t]+)?impl\b")


def _impl_name(masked: str, start: int) -> tuple[str, str | None, int]:
    """`impl<T> Trait for Type<T> where ... {` -> ("Type", "Trait", offset of '{' or ';')."""
    i, angle = start, 0
    head_end, _ = block_end(masked, start)
    brace = masked.find("{", start, head_end + 1)
    stop = brace if brace >= 0 else head_end
    head = masked[start:stop]
    head = re.sub(r"\bwhere\b.*", "", head, flags=re.S)
    flat, depth = [], 0
    for ch in head:  # drop generic arguments
        if ch == "<":
            depth += 1
        elif ch == ">":
            depth = max(0, depth - 1)
        elif depth == 0:
            flat.append(ch)
    words = " ".join("".join(flat).split()).replace("impl", "", 1).strip()
    trait, _, target = words.partition(" for ") if " for " in f" {words} " else ("", "", words)
    name = target.strip().split("::")[-1].lstrip("&").replace("mut ", "").strip() or "?"
    del i, angle
    return name, (trait.strip().split("::")[-1] or None), stop


def rust_symbols(text: str) -> list[dict]:
    masked, _ = mask_rust(text)
    lines, at, depth = text.split("\n"), Lines(text), depths(masked, "{}")
    containers = [(0, len(masked), 0, None, "file")]  # (body start, body end, inner depth, qualname prefix, kind)
    found = []
    for m in RS_IMPL.finditer(masked):
        name, trait, stop = _impl_name(masked, m.end())
        found.append((m.start(), "impl", name, trait, None))
    for m in RS_ITEM.finditer(masked):
        if m.group("macro"):
            found.append((m.start(), "macro", m.group("macro"), None, False))
        else:
            found.append((m.start(), m.group("kind"), m.group("name"), None, bool(m.group("vis"))))
    found.sort()
    symbols = []
    for offset, kind, name, trait, public in found:
        inside = [c for c in containers if c[0] <= offset < c[1]]
        parent = max(inside, key=lambda c: c[0])
        if depth[offset] != parent[2]:
            continue  # inside a function body or an expression
        end, has_body = block_end(masked, offset)
        prefix = parent[3]
        if kind == "impl":
            qual = f"impl {trait} for {name}" if trait else f"impl {name}"
            if has_body:
                brace = masked.find("{", offset, end + 1)
                containers.append((brace + 1, end, parent[2] + 1, name, "impl"))
            symbol_kind, exported = "impl", None
        else:
            qual = f"{prefix}::{name}" if prefix else name
            symbol_kind = "method" if kind == "fn" and parent[4] in ("impl", "trait") else {"fn": "function"}.get(kind, kind)
            exported = public if parent[4] != "trait" else True
            if kind in ("mod", "trait") and has_body:
                brace = masked.find("{", offset, end + 1)
                containers.append((brace + 1, end, parent[2] + 1, qual, kind))
        if kind == "macro":
            end, _ = block_end(masked, offset)
            symbol_kind, exported = "macro", False
        start_line = at.line(offset + len(masked[offset:]) - len(masked[offset:].lstrip()))
        symbols.append({"name": name, "qualname": qual, "kind": symbol_kind, "startLine": start_line,
                        "endLine": max(start_line, at.line(end)), "exported": exported,
                        "container": prefix if kind != "impl" else None, **({"trait": trait} if kind == "impl" else {})})
    return _finish(symbols, lines)


# ---------------------------------------------------------------------------------------------------------------

SQL_IDENT = r"(?:\"(?:[^\"]|\"\")+\"|[A-Za-z_][\w$]*)"
SQL_QNAME = rf"(?P<{{g}}>{SQL_IDENT}(?:\s*\.\s*{SQL_IDENT})?)"
SQL_PATTERNS = [
    ("table", re.compile(r"^\s*create\s+(?:or\s+replace\s+)?(?:(?:global|local)\s+)?(?:(?:temp|temporary|unlogged)\s+)?table\s+(?:if\s+not\s+exists\s+)?" + SQL_QNAME.format(g="name"), re.I)),
    ("index", re.compile(r"^\s*create\s+(?:unique\s+)?index\s+(?:concurrently\s+)?(?:if\s+not\s+exists\s+)?(?P<name>" + SQL_IDENT + r")?\s*on\s+(?:only\s+)?" + SQL_QNAME.format(g="target"), re.I)),
    ("view", re.compile(r"^\s*create\s+(?:or\s+replace\s+)?(?:materialized\s+)?view\s+(?:if\s+not\s+exists\s+)?" + SQL_QNAME.format(g="name"), re.I)),
    ("type", re.compile(r"^\s*create\s+type\s+" + SQL_QNAME.format(g="name"), re.I)),
    ("function", re.compile(r"^\s*create\s+(?:or\s+replace\s+)?function\s+" + SQL_QNAME.format(g="name"), re.I)),
    ("trigger", re.compile(r"^\s*create\s+(?:or\s+replace\s+)?(?:constraint\s+)?trigger\s+(?P<name>" + SQL_IDENT + r").*?\bon\s+" + SQL_QNAME.format(g="target"), re.I | re.S)),
    ("constraint", re.compile(r"^\s*alter\s+table\s+(?:if\s+exists\s+)?(?:only\s+)?" + SQL_QNAME.format(g="target") + r"\s+add\s+constraint\s+(?P<name>" + SQL_IDENT + r")", re.I)),
]


def sql_name(raw: str | None) -> str | None:
    """PostgreSQL identifier rule; `public.` is dropped so `public.x` and `x` name one object."""
    if raw is None:
        return None
    parts = [p.strip() for p in re.findall(SQL_IDENT, raw)]
    parts = [p[1:-1].replace('""', '"') if p.startswith('"') else p.lower() for p in parts]
    if len(parts) == 2 and parts[0] == "public":
        parts = parts[1:]
    return ".".join(parts)


def sql_statements(text: str) -> list[tuple[int, int, str]]:
    """(start offset, end offset, statement text with comments masked) for each ';'-terminated statement.
    Strings, quoted identifiers and $tag$ bodies are kept intact but do not end a statement. Inside a
    `CREATE TRIGGER ... BEGIN ... END` body (SQLite), ';' ends a statement only after the matching END."""
    out = list(text)
    i, n = 0, len(text)
    bounds, start = [], 0
    block = 0  # BEGIN/CASE nesting inside a trigger body
    while i < n:
        c = text[i]
        if (c.isalpha() or c == "_") and (i == 0 or not (text[i - 1].isalnum() or text[i - 1] in "_$")):
            word = re.match(r"\w+", text[i:i + 64]).group(0)
            lowered = word.lower()
            if lowered in ("begin", "case", "end"):
                head = "".join(out[start:i])
                if re.match(r"\s*create\s+(?:temp\w*\s+)?trigger\b", head, re.I):
                    if lowered == "begin" or (lowered == "case" and block):
                        block += 1
                    elif lowered == "end" and block:
                        block -= 1
            i += len(word)
            continue
        if text.startswith("--", i):
            j = text.find("\n", i)
            j = n if j < 0 else j
            for k in range(i, j):
                out[k] = " "
            i = j; continue
        if text.startswith("/*", i):
            j = text.find("*/", i + 2)
            j = n if j < 0 else j + 2
            for k in range(i, j):
                if out[k] != "\n":
                    out[k] = " "
            i = j; continue
        if c in "'\"":
            j = i + 1
            while j < n:
                if text[j] == c:
                    if j + 1 < n and text[j + 1] == c:
                        j += 2; continue
                    break
                j += 1
            i = j + 1; continue
        dollar = re.match(r"\$([A-Za-z_]\w*)?\$", text[i:i + 66]) if c == "$" else None
        if dollar:
            tag = dollar.group(0)
            j = text.find(tag, i + len(tag))
            i = n if j < 0 else j + len(tag); continue
        if c == ";" and not block:
            bounds.append((start, i + 1)); start = i + 1
        i += 1
    if "".join(out[start:]).strip():
        bounds.append((start, n))
    masked = "".join(out)
    return [(a, b, masked[a:b]) for a, b in bounds if masked[a:b].strip(" \n\t;")]


def sql_symbols(text: str) -> list[dict]:
    lines, at = text.split("\n"), Lines(text)
    symbols = []
    for a, b, stmt in sql_statements(text):
        lead = len(stmt) - len(stmt.lstrip())
        for kind, pattern in SQL_PATTERNS:
            m = pattern.match(stmt)
            if not m:
                continue
            name = sql_name(m.groupdict().get("name"))
            target = sql_name(m.groupdict().get("target"))
            if name is None:
                name = f"{target}:unnamed-index@{at.line(a + lead)}"
            qual = f"{target}.{name}" if kind in ("constraint", "trigger") else name
            end_off = b - 1
            while end_off > a and text[end_off - 1].isspace():
                end_off -= 1
            symbols.append({"name": name, "qualname": qual, "kind": kind, "startLine": at.line(a + lead),
                            "endLine": at.line(max(a + lead, end_off - 1)), "exported": True, "container": target})
            break
    return _finish(symbols, lines)


EXTRACTORS = {"typescript": typescript_symbols, "python": python_symbols, "rust": rust_symbols, "sql": sql_symbols}
