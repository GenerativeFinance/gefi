"""Dependency graph with evidence: imports, re-exports, calls, Rust modules, SQL foreign keys, ownership (#1631).

Every edge names the file and line that states it and the specifier as written. Each edge has exactly one status:

* `resolved`: the target file exists in the same commit, found by a documented rule (`via`);
* `external`: outside the repository and declared as such (Node built-in, Python stdlib, Rust std, or a dependency
  declared in the nearest package.json / Cargo.toml);
* `unresolved`: anything else, with a `reason`. An unresolved edge is never given a target.

A call edge exists only for a name the caller imports and that the target file is shown to define or re-export.
Nothing is inferred from names alone: two files that both mention `post` are not linked.
"""
from __future__ import annotations

import ast
import hashlib
import json
import posixpath
import re
import sys

from .index import DEFAULT_EXCLUDE, build_index, canonical_bytes, seal
from .source import GitTree, SourceError
from . import symbols as S

GRAPH_SCHEMA = "gefi.repo-graph/v1"
RESOLVER_VERSION = "repo-graph-resolver/2"
TS_EXTENSIONS = (".ts", ".tsx", ".mts", ".cts", ".d.ts", ".js", ".mjs", ".cjs", ".jsx", ".json")
JS_TO_TS = {".js": (".ts", ".tsx"), ".mjs": (".mts",), ".cjs": (".cts",), ".jsx": (".tsx",)}
NODE_BUILTINS = frozenset("""assert async_hooks buffer child_process cluster console constants crypto dgram diagnostics_channel
dns domain events fs http http2 https inspector module net os path perf_hooks process punycode querystring readline repl
stream string_decoder sys timers tls trace_events tty url util v8 vm wasi worker_threads zlib test""".split())
RUST_STD = frozenset({"std", "core", "alloc", "proc_macro", "test"})
CONDITION_ORDER = ("types", "import", "default", "module", "require", "node")

LIMITATIONS = [
    "TypeScript: tsconfig `paths` are read from the nearest tsconfig.json only; `extends` chains are not followed",
    "TypeScript: package `exports` conditions are tried in the order types, import, default, module, require, node",
    "Python: absolute imports are tried against configured roots, then the importing file's ancestor directories, "
    "nearest first (`via` names the root); third-party packages are unresolved, not assumed external",
    "Rust: `mod` and `use` at file level only; `#[path]` attributes and macro-generated modules are unresolved",
    "calls: TypeScript and Python only, and only for imported names; method calls on values are not followed",
    "CODEOWNERS: gitignore-style patterns without negation; last matching rule wins",
]


def _strip_jsonc(text: str) -> str:
    """tsconfig allows comments and trailing commas."""
    result, i, n, in_string = [], 0, len(text), False
    while i < n:
        c = text[i]
        if in_string:
            result.append(c)
            if c == "\\" and i + 1 < n:
                result.append(text[i + 1]); i += 2; continue
            if c == '"':
                in_string = False
            i += 1; continue
        if c == '"':
            in_string = True; result.append(c); i += 1; continue
        if text.startswith("//", i):
            j = text.find("\n", i); i = n if j < 0 else j; continue
        if text.startswith("/*", i):
            j = text.find("*/", i + 2); i = n if j < 0 else j + 2; continue
        result.append(c); i += 1
    return re.sub(r",(\s*[}\]])", r"\1", "".join(result))


def _memo(memo: dict | None, kind: str, text: str, compute):
    """Parse products are pure functions of the text, so they can be shared between generations by content."""
    if memo is None:
        return compute(text)
    key = (kind, hashlib.sha256(text.encode()).hexdigest())
    if key not in memo:
        memo[key] = compute(text)
    return memo[key]


class Workspace:
    """Facts from the whole tree at the commit (minus exclusions) that resolution may use."""

    def __init__(self, repo: str, commit: str, exclude=DEFAULT_EXCLUDE, python_roots=()):
        self.tree = GitTree(repo, commit, ("",), tuple(exclude))
        self.paths = set(self.tree.paths())
        # Paths that exist at the commit but are excluded by configuration: a target found only here is reported
        # as excluded, not as missing.
        self.excluded = set(GitTree(repo, commit, ("",), ()).paths()) - self.paths
        self.problems: list[dict] = []
        self.python_roots = tuple(r.rstrip("/") for r in python_roots)
        self.packages: dict[str, dict] = {}
        self.tsconfigs: dict[str, dict] = {}
        self.crates: dict[str, dict] = {}
        manifests = [p for p in self.paths if posixpath.basename(p) in ("package.json", "tsconfig.json", "Cargo.toml")]
        data = self.tree.read_many(sorted(manifests))
        for path in sorted(manifests):
            folder, base = posixpath.split(path)
            try:
                text = data[path].decode("utf-8")
                if base == "package.json":
                    value = json.loads(text)
                    deps = set()
                    for key in ("dependencies", "devDependencies", "peerDependencies", "optionalDependencies"):
                        deps |= set((value.get(key) or {}).keys())
                    self.packages[folder] = {"name": value.get("name"), "exports": value.get("exports"),
                                             "main": value.get("main"), "types": value.get("types") or value.get("typings"),
                                             "deps": deps}
                elif base == "tsconfig.json":
                    options = json.loads(_strip_jsonc(text)).get("compilerOptions") or {}
                    self.tsconfigs[folder] = {"paths": options.get("paths") or {}, "baseUrl": options.get("baseUrl")}
                else:
                    self.crates[folder] = self._cargo(folder, text)
            except (UnicodeDecodeError, ValueError, AttributeError, TypeError, RecursionError) as error:
                self.problems.append({"path": path, "status": "manifest_unreadable", "detail": str(error)[:200]})
        self.by_name: dict[str, list[str]] = {}
        for folder, package in self.packages.items():
            if package["name"]:
                self.by_name.setdefault(package["name"], []).append(folder)

    @staticmethod
    def _cargo(folder: str, text: str) -> dict:
        import tomllib
        value = tomllib.loads(text)
        deps = {}
        for key in ("dependencies", "dev-dependencies", "build-dependencies"):
            for name, spec in (value.get(key) or {}).items():
                path = spec.get("path") if isinstance(spec, dict) else None
                rename = spec.get("package") if isinstance(spec, dict) else None
                deps[name.replace("-", "_")] = {"path": posixpath.normpath(posixpath.join(folder, path)) if path else None,
                                                "package": rename}
        package = value.get("package") or {}
        return {"name": (package.get("name") or "").replace("-", "_") or None, "deps": deps,
                "workspace": "workspace" in value}

    # ---- TypeScript ------------------------------------------------------------------------------------------------
    def ts_file(self, base: str, universe: set | None = None) -> str | None:
        universe = self.paths if universe is None else universe
        base = posixpath.normpath(base)
        stem, ext = posixpath.splitext(base)
        candidates = []
        if ext in JS_TO_TS:
            candidates += [stem + e for e in JS_TO_TS[ext]]
        candidates.append(base)
        candidates += [base + e for e in TS_EXTENSIONS]
        candidates += [posixpath.join(base, "index" + e) for e in TS_EXTENSIONS]
        return next((c for c in candidates if c in universe and not c.endswith("/")), None)

    def nearest(self, table: dict, path: str) -> str | None:
        folder = posixpath.dirname(path)
        while True:
            if folder in table:
                return folder
            if not folder:
                return None
            folder = posixpath.dirname(folder)

    def resolve_ts(self, importer: str, spec: str) -> dict:
        if spec.startswith("node:") or spec.split("/")[0] in NODE_BUILTINS:
            return {"status": "external", "via": "node-builtin"}
        if spec.startswith("."):
            base = posixpath.join(posixpath.dirname(importer), spec)
            target = self.ts_file(base)
            if target:
                return {"status": "resolved", "to": target, "via": "relative"}
            if self.ts_file(base, self.excluded):
                return {"status": "unresolved", "reason": "target_excluded_by_config"}
            return {"status": "unresolved", "reason": "relative_target_missing"}
        config_dir = self.nearest(self.tsconfigs, importer)
        if config_dir is not None:
            config = self.tsconfigs[config_dir]
            base = posixpath.join(config_dir, config["baseUrl"] or ".")
            for pattern, targets in sorted(config["paths"].items(), key=lambda kv: -len(kv[0])):
                prefix, star, suffix = pattern.partition("*")
                if (spec == pattern) if not star else (spec.startswith(prefix) and spec.endswith(suffix)):
                    middle = spec[len(prefix):len(spec) - len(suffix)] if star else ""
                    for target in targets:
                        found = self.ts_file(posixpath.join(base, target.replace("*", middle)))
                        if found:
                            return {"status": "resolved", "to": found, "via": f"tsconfig-paths:{config_dir}/tsconfig.json"}
                    return {"status": "unresolved", "reason": "alias_target_missing"}
        parts = spec.split("/")
        name = "/".join(parts[:2]) if spec.startswith("@") else parts[0]
        subpath = "." + spec[len(name):]
        owners = self.by_name.get(name, [])
        package_dir = self.nearest(self.packages, importer)
        declared = package_dir is not None and name in self.packages[package_dir]["deps"]
        if len(owners) > 1:
            return {"status": "unresolved", "reason": "ambiguous_workspace_package", "candidates": sorted(owners)}
        if owners:
            result = self._package_entry(owners[0], subpath)
            result["declared"] = declared
            return result
        root_declared = any(name in p["deps"] for d, p in self.packages.items()
                            if package_dir is not None and (package_dir == d or package_dir.startswith(d + "/") or d == ""))
        if declared or root_declared:
            return {"status": "external", "via": "declared-dependency", "package": name}
        return {"status": "unresolved", "reason": "undeclared_package", "package": name}

    def _package_entry(self, folder: str, subpath: str) -> dict:
        package = self.packages[folder]
        exports = package["exports"]
        via = f"workspace-package:{folder}/package.json"

        def pick(value):
            if isinstance(value, str):
                return value
            if isinstance(value, list):
                return next((v for v in map(pick, value) if v), None)
            if isinstance(value, dict):
                for key in CONDITION_ORDER:
                    if key in value and pick(value[key]):
                        return pick(value[key])
            return None

        if exports is not None:
            table = exports if isinstance(exports, dict) and all(k.startswith(".") for k in exports) else {".": exports}
            target = None
            if subpath in table:
                target = pick(table[subpath])
            else:
                patterns = sorted((k for k in table if "*" in k), key=lambda k: -len(k.split("*")[0]))
                for key in patterns:
                    prefix, _, suffix = key.partition("*")
                    if subpath.startswith(prefix) and subpath.endswith(suffix) and len(subpath) >= len(prefix) + len(suffix):
                        value = pick(table[key])
                        if value:
                            target = value.replace("*", subpath[len(prefix):len(subpath) - len(suffix)])
                        break
            if target is None:
                return {"status": "unresolved", "reason": "not_exported_by_package", "package": package["name"]}
            path = posixpath.normpath(posixpath.join(folder, target))
            return {"status": "resolved", "to": path, "via": via} if path in self.paths else \
                {"status": "unresolved", "reason": "export_target_missing", "package": package["name"]}
        if subpath == ".":
            for field in ("types", "main"):
                if package[field]:
                    path = self.ts_file(posixpath.join(folder, package[field]))
                    if path:
                        return {"status": "resolved", "to": path, "via": via + f"#{field}"}
            return {"status": "unresolved", "reason": "no_package_entry", "package": package["name"]}
        path = self.ts_file(posixpath.join(folder, subpath))
        return {"status": "resolved", "to": path, "via": via + "#subpath"} if path else \
            {"status": "unresolved", "reason": "package_subpath_missing", "package": package["name"]}

    # ---- Python ----------------------------------------------------------------------------------------------------
    def py_module(self, root: str, dotted: str) -> str | None:
        base = posixpath.join(root, *dotted.split(".")) if dotted else root
        for candidate in (base + ".py", posixpath.join(base, "__init__.py")):
            candidate = posixpath.normpath(candidate)
            if candidate in self.paths:
                return candidate
        return None

    def py_roots(self, importer: str) -> list[tuple[str, str]]:
        roots = [(r, f"python-root:{r or '.'}") for r in self.python_roots]
        folder = posixpath.dirname(importer)
        while True:
            roots.append((folder, f"ancestor-root:{folder or '.'}"))
            if not folder:
                break
            folder = posixpath.dirname(folder)
        return roots

    def resolve_py(self, importer: str, module: str, level: int) -> dict:
        if level:
            folder = posixpath.dirname(importer)
            for _ in range(level - 1):
                if not folder:  # above the repository root
                    return {"status": "unresolved", "reason": "relative_import_beyond_root"}
                folder = posixpath.dirname(folder)
            target = self.py_module(folder, module) if module else self.py_module(folder, "")
            return {"status": "resolved", "to": target, "via": "relative"} if target else \
                {"status": "unresolved", "reason": "relative_target_missing"}
        top = module.split(".")[0]
        if top in sys.stdlib_module_names:
            return {"status": "external", "via": "python-stdlib"}
        for root, via in self.py_roots(importer):
            target = self.py_module(root, module)
            if target:
                return {"status": "resolved", "to": target, "via": via}
        return {"status": "unresolved", "reason": "module_not_found_in_repo"}

    # ---- Rust ------------------------------------------------------------------------------------------------------
    def crate_of(self, path: str) -> tuple[str, str] | None:
        """(crate folder, crate root file) for a file under <crate>/src, or a target file in tests/examples/benches."""
        folder = self.nearest(self.crates, path)
        if folder is None or not self.crates[folder]["name"]:
            return None
        rel = path[len(folder) + 1:] if folder else path
        if rel.split("/")[0] in ("tests", "examples", "benches") and rel.count("/") == 1:
            return folder, path
        if rel.startswith("src/bin/") and rel.count("/") == 2:
            return folder, path
        for root in ("src/lib.rs", "src/main.rs"):
            full = posixpath.join(folder, root)
            if full in self.paths and rel.startswith("src/"):
                return folder, full
        return None

    def rust_module_dir(self, path: str) -> str:
        """Directory holding a module file's child modules."""
        folder, base = posixpath.split(path)
        crate = self.crate_of(path)
        if base in ("mod.rs",) or (crate and crate[1] == path):
            return folder
        return posixpath.join(folder, base[:-3])

    def rust_parent_module(self, path: str) -> str | None:
        crate = self.crate_of(path)
        if crate is None or crate[1] == path:
            return None
        sits_in = posixpath.dirname(self.rust_module_dir(path))
        if posixpath.dirname(crate[1]) == sits_in:
            return crate[1]
        for candidate in (sits_in + ".rs", posixpath.join(sits_in, "mod.rs")):
            if candidate in self.paths:
                return candidate
        return None

    def rust_mod_file(self, module_dir: str, name: str) -> str | None:
        for candidate in (posixpath.join(module_dir, name + ".rs"), posixpath.join(module_dir, name, "mod.rs")):
            if candidate in self.paths:
                return candidate
        return None

    def rust_path(self, start_dir: str, segments: list[str]) -> tuple[str | None, list[str]]:
        """Follow module segments from a module directory; returns (deepest module file, remaining segments)."""
        current, rest = None, list(segments)
        directory = start_dir
        while rest:
            found = self.rust_mod_file(directory, rest[0])
            if not found:
                break
            current = found
            directory = self.rust_module_dir(found)
            rest.pop(0)
        return current, rest

    def resolve_rust_use(self, importer: str, path: list[str], local_mods: set[str]) -> dict:
        crate = self.crate_of(importer)
        first = path[0]
        if first in RUST_STD:
            return {"status": "external", "via": "rust-std"}
        if crate is None:
            return {"status": "unresolved", "reason": "file_not_in_a_crate"}
        crate_dir, crate_root = crate
        if first == "crate":
            found, _ = self.rust_path(posixpath.dirname(crate_root), path[1:])
            return {"status": "resolved", "to": found or crate_root, "via": "crate-path"}
        if first in ("self", "super") or first in local_mods:
            module = importer
            segments = path[1:] if first == "self" else list(path)
            while segments and segments[0] == "super":
                module = self.rust_parent_module(module)
                if module is None:
                    return {"status": "unresolved", "reason": "super_beyond_crate_root"}
                segments = segments[1:]
            found, rest = self.rust_path(self.rust_module_dir(module), segments)
            if found is None and segments and segments[0] in local_mods and module == importer:
                return {"status": "unresolved", "reason": "module_file_missing"}
            # Remaining segments name items in the deepest module file found.
            return {"status": "resolved", "to": found or module, "via": "module-path"}
        manifest = self.crates[crate_dir]
        if first == manifest["name"]:
            lib = posixpath.join(crate_dir, "src/lib.rs")
            if lib in self.paths:
                found, _ = self.rust_path(posixpath.dirname(lib), path[1:])
                return {"status": "resolved", "to": found or lib, "via": "own-crate"}
        dep = manifest["deps"].get(first)
        if dep is None:
            for name, d in manifest["deps"].items():
                if d["package"] and d["package"].replace("-", "_") == first:
                    dep = d
        if dep is not None:
            if dep["path"]:
                lib = posixpath.join(dep["path"], "src/lib.rs")
                if lib in self.paths:
                    found, _ = self.rust_path(posixpath.dirname(lib), path[1:])
                    return {"status": "resolved", "to": found or lib, "via": f"path-dependency:{dep['path']}/Cargo.toml"}
                excluded = lib in self.excluded
                return {"status": "unresolved",
                        "reason": "path_dependency_excluded_by_config" if excluded else "path_dependency_missing"}
            return {"status": "external", "via": "declared-dependency", "package": first}
        return {"status": "unresolved", "reason": "unknown_crate_or_module"}


# ---------------------------------------------------------------------------------------------------------------------

TS_IMPORT = re.compile(r"(?<![\w$.])import\s+(?P<type>type\s+)?(?P<clause>[\w$\s{},*]*?)\s*from\s*(?P<q>['\"])")
TS_SIDE_EFFECT = re.compile(r"(?<![\w$.])import\s*(?P<q>['\"])")
TS_REEXPORT = re.compile(r"(?<![\w$.])export\s+(?P<type>type\s+)?(?P<clause>\*(?:\s+as\s+[\w$]+)?|\{[^}]*\})\s*from\s*(?P<q>['\"])")
TS_EXPORT_LIST = re.compile(r"(?<![\w$.])export\s+(?:type\s+)?\{(?P<names>[^}]*)\}(?!\s*from\b)")
TS_EXPORT_DEFAULT_NAME = re.compile(r"(?<![\w$.])export\s+default\s+(?P<name>[A-Za-z_$][\w$]*)\s*;")
TS_DYNAMIC = re.compile(r"(?<![\w$.])(?P<kind>import|require)\s*\(\s*(?P<q>['\"`]?)")


def ts_bindings(clause: str) -> list[tuple[str, str, bool]]:
    """`a, { b as c, type d }` -> [(imported, local, type_only)]."""
    out = []
    clause = clause.strip()
    brace = re.search(r"\{([^}]*)\}", clause)
    head = clause[:brace.start()] if brace else clause
    for part in [p.strip() for p in head.split(",") if p.strip()]:
        star = re.fullmatch(r"\*\s+as\s+([\w$]+)", part)
        if star:
            out.append(("*", star.group(1), False))
        elif re.fullmatch(r"[\w$]+", part):
            out.append(("default", part, False))
    if brace:
        for part in [p.strip() for p in brace.group(1).split(",") if p.strip()]:
            type_only = part.startswith("type ")
            part = part[5:].strip() if type_only else part
            m = re.fullmatch(r"([\w$]+)(?:\s+as\s+([\w$]+))?", part)
            if m:
                out.append((m.group(1), m.group(2) or m.group(1), type_only))
    return out


def ts_export_aliases(masked: str) -> dict[str, str]:
    """`export { a as b }` and `export default a;` -> {exported name: local name}."""
    aliases = {}
    for m in TS_EXPORT_LIST.finditer(masked):
        for imported, local, _ in ts_bindings("{" + m.group("names") + "}"):
            aliases[local] = imported
    for m in TS_EXPORT_DEFAULT_NAME.finditer(masked):
        if m.group("name") not in ("function", "class", "async", "abstract"):
            aliases["default"] = m.group("name")
    return aliases


def ts_edges(path: str, text: str, ws: Workspace, memo: dict | None = None) -> tuple[list[dict], str]:
    masked, strings = _memo(memo, "mask-ts", text, S.mask_typescript)
    literal = {start: value for start, _, value in strings}
    at = S.Lines(text)
    edges, seen = [], set()

    def add(kind, m, spec, names, type_only=False):
        key = (kind, m.start())
        if key in seen:
            return
        seen.add(key)
        edge = {"kind": kind, "from": path, "line": at.line(m.start()), "specifier": spec,
                "names": [{"imported": i, "local": l, "typeOnly": t or type_only} for i, l, t in names]}
        edge.update(ws.resolve_ts(path, spec) if spec is not None else
                    {"status": "unresolved", "reason": "non_literal_specifier"})
        edges.append(edge)

    for m in TS_IMPORT.finditer(masked):
        add("import", m, literal.get(m.start("q")), ts_bindings(m.group("clause")), bool(m.group("type")))
    for m in TS_SIDE_EFFECT.finditer(masked):
        add("import", m, literal.get(m.start("q")), [])
    for m in TS_REEXPORT.finditer(masked):
        clause = m.group("clause")
        names = [("*", "*", False)] if clause.startswith("*") and " as " not in clause else \
            [("*", clause.split(" as ")[1].strip(), False)] if clause.startswith("*") else ts_bindings(clause)
        add("reexport", m, literal.get(m.start("q")), names, bool(m.group("type")))
    for m in TS_DYNAMIC.finditer(masked):
        if m.group("kind") == "require" and m.start() > 0 and masked[m.start() - 1] == ".":
            continue
        spec = literal.get(m.start("q")) if m.group("q") in ("'", '"') else None
        if spec is not None:
            rest = masked[m.end("q") + len(spec) + 1:].lstrip()
            if not rest.startswith(")"):
                spec = None  # "a" + b
        add("dynamic-import" if m.group("kind") == "import" else "require", m, spec, [])
    return edges, masked


def py_edges(path: str, text: str, ws: Workspace, memo: dict | None = None) -> tuple[list[dict], ast.AST]:
    tree = _memo(memo, "ast", text, ast.parse)  # read-only use: the tree is never modified
    edges = []
    for node in ast.walk(tree):
        if isinstance(node, ast.Import):
            for alias in node.names:
                edge = {"kind": "import", "from": path, "line": node.lineno, "specifier": alias.name,
                        "names": [{"imported": "*module*", "local": alias.asname or alias.name.split(".")[0], "typeOnly": False}]}
                edge.update(ws.resolve_py(path, alias.name, 0))
                edges.append(edge)
        elif isinstance(node, ast.ImportFrom):
            spec = "." * node.level + (node.module or "")
            base = ws.resolve_py(path, node.module or "", node.level)
            module_names, plain = [], []
            for alias in node.names:
                if base["status"] == "resolved" and base["to"].endswith("__init__.py"):
                    sub = ws.py_module(posixpath.dirname(base["to"]), alias.name)
                    if sub:
                        module_names.append((alias, sub))
                        continue
                plain.append(alias)
            if plain or not module_names:
                edge = {"kind": "import", "from": path, "line": node.lineno, "specifier": spec,
                        "names": [{"imported": a.name, "local": a.asname or a.name, "typeOnly": False} for a in plain]}
                edge.update(base)
                edges.append(edge)
            for alias, sub in module_names:
                edges.append({"kind": "import", "from": path, "line": node.lineno, "specifier": f"{spec}.{alias.name}".replace("..", ".") if node.module else spec + alias.name,
                              "names": [{"imported": "*module*", "local": alias.asname or alias.name, "typeOnly": False}],
                              "status": "resolved", "to": sub, "via": base["via"] + "+submodule"})
    return edges, tree


RS_MOD_DECL = re.compile(r"(?m)^[ \t]*(?:pub(?:\([^)\n]*\))?[ \t]+)?mod[ \t]+(?P<name>[A-Za-z_]\w*)[ \t]*;")
RS_USE = re.compile(r"(?m)^[ \t]*(?:pub(?:\([^)\n]*\))?[ \t]+)?use[ \t]+(?P<path>[^;]+);")
RS_PATH_ATTR = re.compile(r"#\[path\s*=")


def rust_edges(path: str, text: str, ws: Workspace, memo: dict | None = None) -> list[dict]:
    masked, _ = _memo(memo, "mask-rs", text, S.mask_rust)
    depth = S.depths(masked, "{}")
    at = S.Lines(text)
    edges, local_mods = [], set()
    for m in RS_MOD_DECL.finditer(masked):
        if depth[m.start()] != 0:
            continue
        name = m.group("name")
        local_mods.add(name)
        edge = {"kind": "mod", "from": path, "line": at.line(m.start("name")), "specifier": name, "names": []}
        line_start = text.rfind("\n", 0, m.start("name")) + 1
        attributes = []
        for previous in reversed(text[:line_start].split("\n")[:-1]):
            if not previous.strip().startswith("#["):
                break  # only the attribute lines directly above this item apply to it
            attributes.append(previous.strip())
        if any(RS_PATH_ATTR.match(a) for a in attributes) or RS_PATH_ATTR.search(text[line_start:m.start()]):
            edge.update({"status": "unresolved", "reason": "path_attribute"})
        else:
            target = ws.rust_mod_file(ws.rust_module_dir(path), name)
            edge.update({"status": "resolved", "to": target, "via": "module-file"} if target else
                        {"status": "unresolved", "reason": "module_file_missing"})
        edges.append(edge)
    for m in RS_USE.finditer(masked):
        if depth[m.start()] != 0:
            continue
        raw = " ".join(m.group("path").split())
        prefix = raw.split("{")[0].rstrip(":").strip()
        segments = [s.strip() for s in prefix.split("::") if s.strip()]
        segments = [s.split(" as ")[0].strip() for s in segments]
        names = []
        if "{" in raw:
            inner = raw[raw.index("{") + 1:raw.rindex("}")] if "}" in raw else ""
            names = [n.strip().split(" as ")[0].split("::")[0] for n in inner.split(",") if n.strip()]
        elif len(segments) > 1:
            names = [segments[-1]]
            segments = segments[:-1]
        if not segments:
            continue
        if segments[0].startswith("::"):
            segments[0] = segments[0][2:]
        edge = {"kind": "use", "from": path, "line": at.line(m.start("path")), "specifier": raw,
                "names": [{"imported": n, "local": n, "typeOnly": False} for n in names if n not in ("self", "*")]}
        edge.update(ws.resolve_rust_use(path, segments, local_mods))
        edges.append(edge)
    return edges


SQL_REFERENCES = re.compile(r"\breferences\s+(?P<target>" + S.SQL_IDENT + r"(?:\s*\.\s*" + S.SQL_IDENT + r")?)", re.I)
SQL_OWNER = re.compile(r"^\s*(?:create\s+(?:(?:global|local)\s+)?(?:(?:temp|temporary|unlogged)\s+)?table\s+(?:if\s+not\s+exists\s+)?|"
                       r"alter\s+table\s+(?:if\s+exists\s+)?(?:only\s+)?)(?P<name>" + S.SQL_IDENT + r"(?:\s*\.\s*" + S.SQL_IDENT + r")?)", re.I)


def sql_edges(path: str, text: str, tables_by_dir: dict[str, dict[str, tuple[str, int]]]) -> list[dict]:
    at = S.Lines(text)
    edges = []
    folder = posixpath.dirname(path)
    for a, _, stmt in S.sql_statements(text):
        owner = SQL_OWNER.match(stmt)
        if not owner:
            continue
        source = S.sql_name(owner.group("name"))
        for m in SQL_REFERENCES.finditer(stmt):
            target = S.sql_name(m.group("target"))
            edge = {"kind": "foreign-key", "from": path, "line": at.line(a + m.start()), "specifier": target,
                    "names": [{"imported": target, "local": source, "typeOnly": False}]}
            hit = tables_by_dir.get(folder, {}).get(target)
            edge.update({"status": "resolved", "to": hit[0], "via": "same-directory-table", "toLine": hit[1]} if hit else
                        {"status": "unresolved", "reason": "table_not_defined_in_directory"})
            edges.append(edge)
    return edges


# ---------------------------------------------------------------------------------------------------------------------

def codeowners(ws: Workspace) -> tuple[str | None, list[tuple[str, list[str], int]]]:
    for candidate in (".github/CODEOWNERS", "CODEOWNERS", "docs/CODEOWNERS"):
        if candidate in ws.paths:
            rules = []
            for number, line in enumerate(ws.tree.read(candidate).decode("utf-8", "replace").split("\n"), 1):
                line = line.split("#", 1)[0].strip()
                if line:
                    pattern, *owners = line.split()
                    rules.append((pattern, owners, number))
            return candidate, rules
    return None, []


def owner_match(pattern: str, path: str) -> bool:
    anchored = pattern.startswith("/") or "/" in pattern.rstrip("/")
    pattern = pattern.lstrip("/")
    if pattern.endswith("/"):
        pattern += "**"
    regex = re.escape(pattern).replace(r"\*\*", "\0").replace(r"\*", "[^/]*").replace(r"\?", "[^/]").replace("\0", ".*")
    regex = ("^" if anchored else "(^|.*/)") + regex + "(/.*)?$"
    return re.match(regex, path) is not None


def enclosing(symbols: list[dict], line: int) -> str | None:
    best = None
    for s in symbols:
        if s["startLine"] <= line <= s["endLine"] and (best is None or s["endLine"] - s["startLine"] <= best["endLine"] - best["startLine"]):
            best = s
    return best["id"] if best else None


def build_graph(repo: str, commit: str, include=("",), exclude=DEFAULT_EXCLUDE, python_roots=(),
                index: dict | None = None, memo: dict | None = None) -> dict:
    """`index`, if given, must be the index of the same commit and selection; `memo` shares parse products
    between builds by text digest (#1634). Neither changes the result."""
    if index is None:
        index = build_index(repo, commit, include, exclude)
    elif (index["commit"] != commit or index["config"]["include"] != sorted(include)
          or index["config"]["exclude"] != sorted(exclude) or seal(index)["digest"] != index.get("digest")):
        raise ValueError("index is for a different commit or selection, or its digest differs")
    ws = Workspace(repo, commit, exclude, python_roots)
    records = {r["path"]: r for r in index["files"]}
    readable = [p for p, r in records.items() if r["status"] == "ok"]
    if index["tree"] != ws.tree.tree or any(ws.tree.blob_at(p) != records[p]["blob"] for p in readable):
        raise ValueError("index is not bound to the selected Git tree")
    texts = {p: ws.tree.read(p).decode("utf-8").lstrip("\ufeff").replace("\r\n", "\n") for p in readable} \
        if readable else {}
    tables_by_dir: dict[str, dict[str, tuple[str, int]]] = {}
    for path, record in sorted(records.items()):
        if record["language"] == "sql" and record["status"] == "ok":
            for s in record["symbols"]:
                if s["kind"] == "table":
                    tables_by_dir.setdefault(posixpath.dirname(path), {}).setdefault(s["name"], (path, s["startLine"]))
    edges, masked_ts, py_trees = [], {}, {}
    for path in sorted(texts):
        language = records[path]["language"]
        if language == "typescript":
            found, masked_ts[path] = ts_edges(path, texts[path], ws, memo)
        elif language == "python":
            found, py_trees[path] = py_edges(path, texts[path], ws, memo)
        elif language == "rust":
            found = rust_edges(path, texts[path], ws, memo)
        else:
            found = sql_edges(path, texts[path], tables_by_dir)
        edges += found
    edges += call_edges(edges, records, texts, masked_ts, py_trees, ws)
    owners_file, rules = codeowners(ws)
    ownership = {"status": "no_codeowners_file", "file": None, "edges": []}
    if owners_file:
        owned = []
        for path in sorted(records):
            match = None
            for pattern, owner_list, number in rules:
                if owner_match(pattern, path):
                    match = (pattern, owner_list, number)
            if match:
                owned.append({"path": path, "owners": match[1], "rule": match[0], "line": match[2]})
        ownership = {"status": "ok", "file": owners_file, "blob": ws.tree.blob_at(owners_file), "edges": owned}
    edges.sort(key=lambda e: (e["from"], e["line"], e["kind"], e["specifier"] or "", json.dumps(e, sort_keys=True)))
    counts: dict[str, int] = {}
    for e in edges:
        key = f"{e['kind']}:{e['status']}"
        counts[key] = counts.get(key, 0) + 1
    return seal({"schema": GRAPH_SCHEMA, "commit": commit, "tree": index["tree"], "resolver": RESOLVER_VERSION,
                 "index": {"digest": index["digest"], "config": index["config"]["digest"]},
                 "pythonRoots": list(ws.python_roots), "limitations": LIMITATIONS,
                 "notAnalysed": sorted([{"path": p, "status": r["status"]} for p, r in records.items()
                                        if r["language"] and r["status"] != "ok"], key=lambda x: x["path"]),
                 "manifestProblems": ws.problems, "summary": dict(sorted(counts.items())),
                 "ownership": ownership, "edges": edges})


def verify_graph_identity(graph: dict, commit: str, tree: str, index: dict | None = None) -> None:
    if (graph.get("schema") != GRAPH_SCHEMA or graph.get("commit") != commit or graph.get("tree") != tree
            or seal(graph)["digest"] != graph.get("digest")):
        raise ValueError("graph is not bound to the requested commit and tree")
    if index is not None and graph.get("index") != {"digest": index["digest"], "config": index["config"]["digest"]}:
        raise ValueError("graph is not bound to the requested index")


def exported_symbol(records: dict, path: str, name: str, edges_by_file: dict, seen=None,
                    aliases: dict | None = None) -> tuple[str | None, str]:
    """Find `name` exported by `path`, following export lists and re-exports. Returns (symbol id, reason)."""
    seen = seen if seen is not None else set()
    aliases = aliases or {}
    if path in seen:
        return None, "reexport_cycle"
    seen.add(path)
    record = records.get(path)
    if record is None or record["status"] != "ok":
        return None, "target_not_indexed"
    for s in record["symbols"]:
        if s["name"] == name and s["exported"] and s["container"] in (None,):
            return s["id"], ""
    local = aliases.get(path, {}).get(name)
    if local is not None:
        for s in record["symbols"]:
            if s["name"] == local and s["container"] is None:
                return s["id"], ""
        for e in edges_by_file.get(path, []):  # `import x from "./y"; export { x };`
            if e["kind"] == "import":
                for n in e["names"]:
                    if n["local"] == local:
                        if e["status"] != "resolved":
                            return None, f"reexported_from_{e['status']}"
                        if n["imported"] in ("*", "*module*"):
                            return None, "reexported_namespace"
                        return exported_symbol(records, e["to"], n["imported"], edges_by_file, seen, aliases)
    if record["language"] == "python":
        for s in record["symbols"]:
            if s["name"] == name and s["container"] is None:
                return s["id"], ""
    for e in edges_by_file.get(path, []):
        if e["kind"] == "reexport" and e["status"] == "resolved":
            for n in e["names"]:
                if n["imported"] == "*" and n["local"] == "*":
                    found, _ = exported_symbol(records, e["to"], name, edges_by_file, seen, aliases)
                    if found:
                        return found, ""
                elif n["local"] == name and n["imported"] != "*":
                    return exported_symbol(records, e["to"], n["imported"], edges_by_file, seen, aliases)
        if e["kind"] == "import" and record["language"] == "python":
            for n in e["names"]:
                if n["local"] == name:
                    if e["status"] != "resolved":
                        return None, f"reexported_from_{e['status']}"
                    if n["imported"] in ("*module*", "*"):
                        return None, "reexported_module"
                    return exported_symbol(records, e["to"], n["imported"], edges_by_file, seen, aliases)
    return None, "name_not_exported"


def call_edges(edges, records, texts, masked_ts, py_trees, ws) -> list[dict]:
    by_file: dict[str, list[dict]] = {}
    for e in edges:
        by_file.setdefault(e["from"], []).append(e)
    aliases = {path: ts_export_aliases(masked) for path, masked in masked_ts.items()}
    out = []
    for path in sorted(texts):
        language = records[path]["language"]
        if language not in ("typescript", "python"):
            continue
        bindings = {}
        import_lines = set()
        for e in by_file.get(path, []):
            if e["kind"] != "import":
                continue
            if language == "typescript":
                import_lines.update(range(e["line"], e["line"] + 1))
            for n in e["names"]:
                if not n["typeOnly"]:
                    bindings[n["local"]] = (e, n)
        if not bindings:
            continue
        sites: list[tuple[str, str | None, int]] = []  # (local binding, member, line)
        if language == "typescript":
            masked = masked_ts[path]
            at = S.Lines(texts[path])
            scopes = TsScopes(masked)
            names = "|".join(re.escape(b) for b in sorted(bindings, key=len, reverse=True))
            for m in re.finditer(rf"(?<![\w$.])(?:new\s+)?(?P<b>{names})(?:\s*\.\s*(?P<member>[\w$]+))?\s*\(", masked):
                line = at.line(m.start("b"))
                if line not in import_lines and not scopes.rebinds(m.group("b"), m.start("b"), m.end() - 1):
                    sites.append((m.group("b"), m.group("member"), line))
        else:
            sites = python_call_sites(py_trees[path], by_file.get(path, []))
        grouped: dict[tuple, dict] = {}
        for site in sites:
            if len(site) == 3:
                local, member, line = site
                e, n = bindings[local]
            else:
                local, member, line, e, n = site
                if e is None:  # one scope imports this name from two different targets
                    out.append({"kind": "call", "from": path, "line": line, "specifier": None,
                                "names": [{"imported": member or local, "local": local, "typeOnly": False}],
                                "caller": enclosing(records[path]["symbols"], line), "lines": [line],
                                "status": "unresolved", "reason": "ambiguous_binding"})
                    continue
            module_like = n["imported"] in ("*", "*module*")
            if module_like and member is None:
                continue  # calling a namespace object itself is not a call into a named symbol
            name = member if module_like else n["imported"]
            caller = enclosing(records[path]["symbols"], line)
            if e["status"] == "resolved":
                target, reason = exported_symbol(records, e["to"], name, by_file, aliases=aliases)
            else:
                target, reason = None, f"import_{e['status']}"
            key = (caller, e["specifier"], name, target)
            if key not in grouped:
                edge = {"kind": "call", "from": path, "line": line, "specifier": e["specifier"],
                        "names": [{"imported": name, "local": local, "typeOnly": False}], "caller": caller,
                        "lines": []}
                if target:
                    edge.update({"status": "resolved", "to": e["to"], "toSymbol": target, "via": "imported-name"})
                elif e["status"] == "external":
                    edge.update({"status": "external", "via": e["via"]})
                else:
                    edge.update({"status": "unresolved", "reason": reason})
                grouped[key] = edge
            grouped[key]["lines"].append(line)
        out += grouped.values()
    return out


class TsScopes:
    """Where a TypeScript file gives an imported name another meaning. Lexical, on masked text.

    Without this, `function run(post) { post(); }` and the method declaration `post() {}` look like calls into the
    module that `post` was imported from. A parameter renamed inside a pattern (`{ x: post }`) is not seen. When the extent of a rebinding is unclear it is taken too wide, so an edge can
    be missing but is not invented.
    """

    CLOSE = {"(": ")", "[": "]", "{": "}"}
    CONTROL = frozenset({"if", "while", "for", "switch", "with", "return", "await", "typeof"})

    def __init__(self, masked: str):
        self.text = masked
        self.end: dict[int, int] = {}  # opening bracket -> closing bracket
        self.blocks: list[tuple[int, int]] = []
        self.parameters: list[tuple[int, int, int]] = []  # (open, close, end of the body)
        self.regions: dict[str, list[tuple[int, int]]] = {}
        stack = []
        for m in re.finditer(r"[()\[\]{}]", masked):
            if m.group() in self.CLOSE:
                stack.append(m.start())
            elif stack and self.CLOSE[masked[stack[-1]]] == m.group():
                self.end[stack.pop()] = m.start()
        for start, stop in self.end.items():
            if masked[start] == "{":
                self.blocks.append((start, stop))
            elif masked[start] == "(":
                body = self._body(start, stop)
                if body is not None:
                    self.parameters.append((start, stop, body))

    def _expression_end(self, at: int) -> int:
        while at < len(self.text) and self.text[at] not in ";)]}":
            at = self.end.get(at, at) + 1
        return at

    def _body(self, start: int, stop: int) -> int | None:
        """End of the function body if the parentheses hold parameters, else None."""
        after = re.compile(r"\s*(?::[^;=(){}]*)?(=>\s*)?(\{)?").match(self.text, stop + 1)
        arrow, brace = after.group(1), after.start(2)
        if arrow is None and brace < 0:
            return None
        word = re.search(r"([\w$]+)\s*$", self.text[max(0, start - 80):start])
        if arrow is None and word and word.group(1) in self.CONTROL:
            return None
        return self.end.get(brace, len(self.text)) if brace >= 0 else self._expression_end(after.end())

    def _regions(self, name: str) -> list[tuple[int, int]]:
        if name in self.regions:
            return self.regions[name]
        word = rf"(?<![\w$.]){re.escape(name)}(?![\w$])"
        found = []
        for m in re.finditer(word, self.text):
            # A parameter name follows a bracket, a comma, `...` or a modifier; a type annotation follows `:`.
            named = re.search(r"(?:[(,{\[]|\.\.\.|\b(?:public|private|protected|override|readonly))\s*$",
                              self.text[max(0, m.start() - 80):m.start()])
            for start, stop, body in self.parameters:
                if named and start < m.start() < stop and re.match(r"\s*[?]?\s*[:,)=}\]]", self.text[m.end():m.end() + 80]):
                    found.append((start, body))
            arrow = re.compile(r"\s*=>\s*").match(self.text, m.end())
            if arrow:
                brace = arrow.end()
                found.append((m.start(), self.end[brace] if self.text[brace:brace + 1] == "{" and brace in self.end
                              else self._expression_end(brace)))
        declared = [m.start() for m in re.finditer(rf"\b(?:const|let|var|class|function\s*\*?)\s+{word}", self.text)]
        if re.search(rf"{word}\s*[,}}\]=]", self.text):
            for m in re.finditer(r"\b(?:const|let|var)\s*(?=[{\[])", self.text):  # `const { a, b: [c] } = ...`
                pattern = self.text[m.end():self.end.get(m.end(), m.end()) + 1]
                if re.search(rf"{word}\s*[,}}\]=]", pattern):
                    declared.append(m.start())
        for at in declared:
            around = [block for block in self.blocks if block[0] < at < block[1]]
            if around:  # a second declaration at module level would not compile next to the import
                found.append(max(around))
        self.regions[name] = found
        return found

    def rebinds(self, name: str, at: int, paren: int) -> bool:
        if any(start <= at <= stop for start, stop in self._regions(name)):
            return True
        close = self.end.get(paren)
        if close is None:
            return False
        after = self.text[close + 1:close + 80].lstrip()
        if after.startswith("{"):  # `post() {` declares a method
            return True
        before = re.sub(r"(?:\b(?:async|get|set|static|public|private|protected|override|readonly|abstract|declare)\b|\*|\s)+$",
                        "", self.text[max(0, at - 160):at])
        return after.startswith(":") and before[-1:] in ("", "{", "}", ";", ",")  # `post(): void`


def python_call_sites(tree: ast.AST, file_edges: list[dict]) -> list[tuple]:
    """Calls through imported names, with Python scoping: an import inside a function binds only there, and a
    method body does not see names bound in its class body. Returns (local, member, line, edge, name) tuples."""
    by_line: dict[tuple[int, str], tuple[dict, dict]] = {}
    for e in file_edges:
        if e["kind"] == "import":
            for n in e["names"]:
                by_line[(e["line"], n["local"])] = (e, n)
    sites = []

    def lookup(scopes, name):
        for kind, table in reversed(scopes):
            if kind == "class" and scopes[-1][1] is not table:
                continue
            if name in table:
                return table[name]
        return None

    def bind(node, table):
        for alias in node.names:
            local = alias.asname or (alias.name.split(".")[0] if isinstance(node, ast.Import) else alias.name)
            hit = by_line.get((node.lineno, local))
            if hit:
                previous = table.get(local)
                table[local] = hit if previous is None or previous[0].get("to") == hit[0].get("to") else (None, None)

    def shadow(names, table):
        for name in names:
            table.setdefault(name, None)  # an import of the same name in this scope still counts

    def visit(node, scopes):
        if isinstance(node, (ast.ListComp, ast.SetComp, ast.DictComp, ast.GeneratorExp)):
            table = {}
            shadow((n.id for g in node.generators for n in ast.walk(g.target) if isinstance(n, ast.Name)), table)
            for child in ast.iter_child_nodes(node):
                visit(child, scopes + [("function", table)])
            return
        if isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef, ast.Lambda, ast.ClassDef)):
            table: dict = {}
            body = node.body if isinstance(node.body, list) else [node.body]
            for child in _own_imports(body):
                bind(child, table)
            shadow(_own_names(node, body), table)
            inner = scopes + [("class" if isinstance(node, ast.ClassDef) else "function", table)]
            for child in body:
                visit(child, inner)
            return
        if isinstance(node, ast.Call):
            f = node.func
            if isinstance(f, ast.Name):
                hit = lookup(scopes, f.id)
                if hit:
                    sites.append((f.id, None, node.lineno, *hit))
            elif isinstance(f, ast.Attribute) and isinstance(f.value, ast.Name):
                hit = lookup(scopes, f.value.id)
                if hit:
                    sites.append((f.value.id, f.attr, node.lineno, *hit))
        for child in ast.iter_child_nodes(node):
            visit(child, scopes)

    module_table: dict = {}
    for child in _own_imports(tree.body):
        bind(child, module_table)
    for child in tree.body:
        visit(child, [("module", module_table)])
    return sites


def _own_names(node, body: list) -> set[str]:
    """Names that this function or class binds itself: parameters, assignments and nested definitions."""
    names, outer, stack = set(), set(), list(body)
    if not isinstance(node, ast.ClassDef):
        a = node.args
        names |= {arg.arg for arg in (*a.posonlyargs, *a.args, *a.kwonlyargs, a.vararg, a.kwarg) if arg is not None}
    while stack:
        item = stack.pop()
        if isinstance(item, (ast.Global, ast.Nonlocal)):
            outer |= set(item.names)
        elif isinstance(item, (ast.FunctionDef, ast.AsyncFunctionDef, ast.ClassDef)):
            names.add(item.name)
        elif isinstance(item, ast.Name) and isinstance(item.ctx, ast.Store):
            names.add(item.id)
        elif isinstance(item, (ast.ExceptHandler, ast.MatchAs, ast.MatchStar)) and item.name:
            names.add(item.name)
        if not isinstance(item, (ast.FunctionDef, ast.AsyncFunctionDef, ast.Lambda, ast.ClassDef,
                                 ast.ListComp, ast.SetComp, ast.DictComp, ast.GeneratorExp)):
            stack.extend(ast.iter_child_nodes(item))
    return names - outer


def _own_imports(body: list):
    """Import statements in this scope's body, not inside a nested function, lambda or class."""
    stack = list(reversed(body))
    while stack:
        node = stack.pop()
        if isinstance(node, (ast.Import, ast.ImportFrom)):
            yield node
        elif not isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef, ast.Lambda, ast.ClassDef)):
            stack.extend(reversed(list(ast.iter_child_nodes(node))))


def main(argv=None) -> int:
    import argparse
    import os
    parser = argparse.ArgumentParser(prog="repo-graph")
    parser.add_argument("--repo", default=".")
    parser.add_argument("--commit", required=True)
    parser.add_argument("--include", action="append")
    parser.add_argument("--python-root", action="append", default=[])
    parser.add_argument("--out", required=True)
    args = parser.parse_args(argv)
    try:
        graph = build_graph(args.repo, args.commit, tuple(args.include or ("",)), python_roots=tuple(args.python_root))
    except SourceError as error:
        print(json.dumps({"status": "refused", "code": error.code, "detail": error.detail}), file=sys.stderr)
        return 2
    tmp = f"{args.out}.tmp-{os.getpid()}"
    with open(tmp, "wb") as handle:
        handle.write(canonical_bytes(graph))
    os.replace(tmp, args.out)
    print(json.dumps({"digest": graph["digest"], "summary": graph["summary"]}, sort_keys=True))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
