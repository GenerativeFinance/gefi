"""API route and contract intelligence for Hono applications (#1631).

A route is recorded only when its receiver is shown to be a Hono application in the same file: a parameter or
variable annotated `: Hono` / `: Hono<...>`, or assigned `new Hono(...)`, in a file that imports `hono`. `map.get(x)`
and `headers.get("a")` are not routes.

The path is taken from the first argument:

* a string literal (`literal`);
* a template whose `${name}` parts are same-file `const name = "..."` strings (`template`);
* a same-file constant (`constant`).

Anything else is `unresolved` with the expression kept as written. Mounts (`app.route("/x", sub)`) are listed but not
composed across files.

Contract references are identifiers used inside the route call that the file imports from a configured contract
module. Each carries the import edge's resolution, so an unresolved schema import stays unresolved.
"""
from __future__ import annotations

import json
import re

from .graph import build_graph
from .index import DEFAULT_EXCLUDE, canonical_bytes, seal
from . import symbols as S

ROUTES_SCHEMA = "gefi.repo-routes/v1"
DEFAULT_CONTRACT_MODULES = ("@gefi/schemas",)
METHODS = ("get", "post", "put", "patch", "delete", "options", "head", "all")
HONO_RECEIVER = re.compile(r"(?<![\w$.])(?P<name>[A-Za-z_$][\w$]*)\s*(?:\??\s*:\s*Hono\b|=\s*new\s+Hono\b)")
ROUTE_CALL = re.compile(r"(?<![\w$.])(?P<recv>[A-Za-z_$][\w$]*)\s*\.\s*(?P<method>" + "|".join(METHODS) +
                        r"|route|on)\s*\(")
CONST_STRING = re.compile(r"(?<![\w$.])(?:const|let|var)\s+(?P<name>[A-Za-z_$][\w$]*)\s*(?::\s*string\s*)?=\s*(?P<q>['\"`])")

LIMITATIONS = [
    "Hono only; receivers must be annotated `Hono` or constructed with `new Hono` in the same file",
    "paths from constants are same-file only; a constant defined twice with different values is unresolved",
    "`app.on(method, path)` with a literal method is recorded; array methods are recorded as unresolved",
    "mounts are listed per file and not composed into full paths across files",
    "contract references are identifiers inside the route call only; handlers passed by name are not followed",
]


def _literal_at(text: str, offset: int) -> tuple[str | None, int]:
    """The string or template literal starting at `offset` in the original text: (value, end offset)."""
    quote = text[offset]
    j = offset + 1
    while j < len(text) and text[j] != quote:
        if quote != "`" and text[j] == "\n":
            return None, j
        j += 2 if text[j] == "\\" else 1
    return text[offset + 1:j], j + 1


def _constants(text: str, masked: str) -> dict[str, str | None]:
    values: dict[str, str | None] = {}
    for m in CONST_STRING.finditer(masked):
        value, end = _literal_at(text, m.start("q"))
        if value is None or (m.group("q") == "`" and "${" in value):
            continue
        rest = masked[end:end + 40].lstrip()
        if rest and rest[0] not in ";,\n)" and not rest.startswith(("export", "const", "let")):
            continue  # "a" + b
        name = m.group("name")
        values[name] = value if name not in values or values[name] == value else None
    return values


def _first_argument(text: str, masked: str, start: int) -> tuple[str, int]:
    depth, i = 0, start
    while i < len(masked):
        c = masked[i]
        if c in "([{":
            depth += 1
        elif c in ")]}":
            if depth == 0:
                break
            depth -= 1
        elif c == "," and depth == 0:
            break
        i += 1
    return text[start:i].strip(), i


def _evaluate(expression: str, constants: dict) -> tuple[str | None, str]:
    if not expression:
        return None, "unresolved"
    if expression[0] in "'\"" and expression[-1] == expression[0] and len(expression) >= 2:
        return expression[1:-1], "literal"
    if expression[0] == "`" and expression[-1] == "`":
        body = expression[1:-1]
        parts = re.split(r"\$\{\s*([A-Za-z_$][\w$]*)\s*\}", body)
        if "${" in "".join(parts[0::2]):
            return None, "unresolved"
        out = []
        for k, part in enumerate(parts):
            if k % 2:
                if constants.get(part) is None:
                    return None, "unresolved"
                out.append(constants[part])
            else:
                out.append(part)
        return "".join(out), "template"
    if re.fullmatch(r"[A-Za-z_$][\w$]*", expression) and constants.get(expression) is not None:
        return constants[expression], "constant"
    return None, "unresolved"


def file_routes(path: str, text: str, import_edges: list[dict], contract_modules) -> tuple[list, list]:
    masked, _ = S.mask_typescript(text)
    if not any(e["specifier"] in ("hono",) or (e["specifier"] or "").startswith("hono/") for e in import_edges):
        return [], []
    receivers = {m.group("name") for m in HONO_RECEIVER.finditer(masked)}
    if not receivers:
        return [], []
    constants = _constants(text, masked)
    at = S.Lines(text)
    bindings = {}
    for e in import_edges:
        if e["kind"] == "import" and any(e["specifier"] == m or e["specifier"].startswith(m + "/") for m in contract_modules):
            for n in e["names"]:
                bindings[n["local"]] = (e, n)
    routes, mounts = [], []
    for m in ROUTE_CALL.finditer(masked):
        if m.group("recv") not in receivers:
            continue
        open_paren = m.end() - 1
        close = _matching_paren(masked, open_paren)
        method = m.group("method")
        args_start = open_paren + 1
        first, after = _first_argument(text, masked, args_start)
        if method == "on":
            verb, verb_kind = _evaluate(first, constants)
            if verb_kind == "unresolved":
                verb = None
            first, after = _first_argument(text, masked, after + 1)
            method = verb.lower() if verb else None
        value, kind = _evaluate(first, constants)
        line, end_line = at.line(m.start()), at.line(close)
        if m.group("method") == "route":
            second, _ = _first_argument(text, masked, after + 1)
            mounts.append({"file": path, "line": line, "receiver": m.group("recv"), "prefix": value,
                           "prefixStatus": kind, "prefixExpression": first, "target": second})
            continue
        span = masked[args_start:close]
        used = sorted(set(re.findall(r"(?<![\w$.])([A-Za-z_$][\w$]*)", span)) & set(bindings))
        contracts = []
        for name in used:
            e, n = bindings[name]
            contracts.append({"local": name, "imported": n["imported"], "specifier": e["specifier"],
                              "status": e["status"], "to": e.get("to"), "reason": e.get("reason")})
        routes.append({"file": path, "line": line, "endLine": end_line, "receiver": m.group("recv"),
                       "method": method.upper() if method else None, "methodStatus": "ok" if method else "unresolved",
                       "path": value, "pathStatus": kind, "pathExpression": first, "contracts": contracts})
    return routes, mounts


def _matching_paren(masked: str, open_paren: int) -> int:
    depth = 0
    for i in range(open_paren, len(masked)):
        if masked[i] == "(":
            depth += 1
        elif masked[i] == ")":
            depth -= 1
            if depth == 0:
                return i
    return len(masked) - 1


def build_routes(repo: str, commit: str, include=("",), exclude=DEFAULT_EXCLUDE,
                 contract_modules=DEFAULT_CONTRACT_MODULES, graph: dict | None = None) -> dict:
    from .source import GitTree
    from .graph import verify_graph_identity
    graph = build_graph(repo, commit, include, exclude) if graph is None else graph
    tree = GitTree(repo, commit, tuple(include), tuple(exclude))
    verify_graph_identity(graph, commit, tree.tree)
    by_file: dict[str, list[dict]] = {}
    for e in graph["edges"]:
        if e["kind"] == "import":
            by_file.setdefault(e["from"], []).append(e)
    routes, mounts = [], []
    for path in sorted(by_file):
        if not path.endswith((".ts", ".tsx", ".mts", ".cts")) or path not in tree.entries:
            continue
        text = tree.read(path).decode("utf-8").lstrip("\ufeff").replace("\r\n", "\n")
        found, mounted = file_routes(path, text, by_file[path], contract_modules)
        routes += found
        mounts += mounted
    routes.sort(key=lambda r: (r["file"], r["line"], r["method"] or "", r["path"] or ""))
    duplicates: dict[tuple, list] = {}
    for r in routes:
        if r["path"] is not None and r["method"]:
            duplicates.setdefault((r["method"], r["path"]), []).append(f"{r['file']}:{r['line']}")
    return seal({"schema": ROUTES_SCHEMA, "commit": commit, "graph": graph["digest"],
                 "contractModules": list(contract_modules), "limitations": LIMITATIONS,
                 "summary": {"routes": len(routes), "unresolvedPaths": sum(r["pathStatus"] == "unresolved" for r in routes),
                             "mounts": len(mounts)},
                 "duplicates": [{"method": k[0], "path": k[1], "at": v} for k, v in sorted(duplicates.items()) if len(v) > 1],
                 "routes": routes, "mounts": mounts})


def main(argv=None) -> int:
    import argparse
    import os
    parser = argparse.ArgumentParser(prog="repo-routes")
    parser.add_argument("--repo", default=".")
    parser.add_argument("--commit", required=True)
    parser.add_argument("--include", action="append")
    parser.add_argument("--out", required=True)
    args = parser.parse_args(argv)
    result = build_routes(args.repo, args.commit, tuple(args.include or ("",)))
    tmp = f"{args.out}.tmp-{os.getpid()}"
    with open(tmp, "wb") as handle:
        handle.write(canonical_bytes(result))
    os.replace(tmp, args.out)
    print(json.dumps({"digest": result["digest"], **result["summary"]}, sort_keys=True))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
