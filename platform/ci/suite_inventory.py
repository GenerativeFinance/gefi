#!/usr/bin/env python3
"""Informational test inventory: the test files and declared tests a change removes, renames or stops collecting.

A lane report holds counts only, so a deleted test lowers `collected` and `passed` together and the report stays
consistent and green. Nothing compares one revision's tests with another's. This tool does, without a checked-in list of
test names (which every pull request that adds a test would have to edit): it reads two trees and lists, per measured
group,

- test files that are gone, renamed, or still in the tree but no longer selected by any measured group;
- declared tests that are gone from a file that is still collected.

Additions are counted, never listed: they are the normal case. A part of either tree that cannot be read (a table,
a test file that does not parse) is stated as incomplete; its tests are absent, never "nothing removed". The result
is a review aid. `diff` exits 0 whatever it finds, and nothing here is read by `Platform / Required`.

By default everything is read statically; no test, producer or `run.py` is imported or executed, so a base revision needs no
checkout and no installed dependencies. Each tree is described by its OWN files, so a change that deselects a test
(a narrower pattern, a new exclude, a suite dropped from a list) shows up as a removal:

- `ci/run.py`, parsed with `ast`: the `groups` and `pinned` tables of `python_tests()`, `POSTGRES_FIXTURES`,
  `FINANCIAL_HELPER_SUITES`, `RESEARCH_REFERENCE_SUITES`, the Vitest package loop of `typescript()` with its `--exclude` arguments, the manifest
  loop of `rust()`, and every other test file a lane function names (group `<function>:<file>`);
- `apps/web/package.json`: the globs of the web package's `test` script (group `web-tests`);
- `ci/financial-conformance.mts`, when `run.py` runs it: the Vitest package (`financial-typescript`) and the unittest
  folder and pattern (`financial-python`) that the financial conformance run selects for itself.

Test identities are declarations, not executions:

- Python: `Class.test_method` for classes that unittest would load. A method inherited from a class in another module
  and a test generated at import time are not seen.
- Node and Vitest: the string title of each `test(...)`/`it(...)`, including `.each(...)`/`.skipIf(...)` forms; a
  repeated title is numbered. `describe` nesting is ignored, so moving a test between blocks is not a removal, and a
  title built in a loop counts once.
- Rust: the function after `#[test]` or `#[<runtime>::test]`.

Test-like files under `research/` that no group collects are listed under `uncollected_research` with their path, their
declared tests and the manual command their README or docstring documents, so a research test that nothing runs is
visible instead of dropped. The research lane itself has no test files of its own here.

Run-time cases (`runtime`, opt-in). Declarations cannot see a case generated from fixture data. `collect --runtime` on
a checkout directory with installed dependencies lists them with collection-only commands, never by running a test:
`vitest list --json` (with run.py's `--exclude` arguments) for the Vitest groups and `financial-typescript`, and
unittest loader enumeration (`discover`, which imports the test modules but runs no test) for the unpinned Python
groups and `financial-python`; a module that does not import is listed under `unlisted_files`, never as cases removed.
`collect --vitest-list GROUP=FILE` reads a saved `vitest list --json` instead. Every other group, and every group of a
git revision, is recorded as `not_enumerated` with the reason: node:test and the web script have no list-only mode,
Rust needs a build, PostgreSQL suites need their fixture, pinned groups need their interpreter. A listed case is
collected, not passed; nothing here counts a pass or a skip. The workflow step compares git revisions only, so it
never enumerates: installing the base tree on every change is an owner decision (#1224).

Usage, from platform/ (BASE and HEAD are each an inventory JSON file, a checkout directory, or a git revision):

    python ci/suite_inventory.py diff HEAD^1 HEAD            # Markdown on stdout
    python ci/suite_inventory.py diff base.json head.json --out summary.md --json diff.json
    python ci/suite_inventory.py collect HEAD --out head.json
    python ci/suite_inventory.py collect . --runtime --out head.json   # with run-time cases, in an installed checkout
    python ci/suite_inventory.py collect HEAD --vitest-list typescript-calc=calc-list.json
"""
import argparse
import ast
import builtins
import fnmatch
import json
import os
from pathlib import Path
import re
import shlex
import subprocess
import sys
import tempfile

SCHEMA = "gefi-test-inventory-v1"
ROOT = Path(__file__).resolve().parents[1]
NODE_TEST = re.compile(r"[^/]+\.(?:test|spec)\.[cm]?[jt]sx?$")
# unittest's default pattern (test*.py, which financial-conformance.mts uses), so a file only it selects is still test-like.
PYTHON_TEST = re.compile(r"test[^/]*\.py$")
# A file only a person runs: `python3 -I research/x/case9_test.py`. Not a unittest discovery name, still a test file.
PYTHON_SCRIPT_TEST = re.compile(r"[^/]*_test\.py$")
# A test file a lane function names outright: "review.test.mts", "src/zk-verifier.integration.test.ts", "test_x.py".
NAMED_SUITE = re.compile(r"(?:[\w.@-]+/)*(?:[\w-][\w.-]*\.(?:test|spec)\.[cm]?[jt]sx?|test_\w+\.py)")
SKIPPED_DIRECTORIES = {".git", "node_modules", "target", "dist", ".next", ".open-next", "__pycache__", "ci-results", ".venv"}
LISTED = 20  # Test names listed per file before "and N more": the summary is read, not parsed.
LIST_TIMEOUT = 180  # Seconds for one collection-only listing; a listing that takes longer is not enumerated.
UNITTEST_DEFAULT = "test*.py"  # unittest.TestLoader.discover's default pattern, used by financial-conformance.mts.


class Tree:
    """The files under platform/ of a checkout directory or of a git revision, read as text."""

    def __init__(self, label, paths, read, root=None):
        # `root`: the platform folder of a checkout, where a collection-only listing can run; None for a git revision.
        self.label, self.paths, self._read, self._cache, self.root = label, sorted(paths), read, {}, root

    def text(self, path):
        if path not in self._cache:
            self._cache[path] = self._read(path)
        return self._cache[path]

    @classmethod
    def directory(cls, root):
        root = Path(root).resolve()
        platform = root / "platform" if (root / "platform/ci/run.py").is_file() else root
        if not (platform / "ci/run.py").is_file():
            raise ValueError(f"no platform/ci/run.py under {root}")
        paths = []
        for folder, directories, files in os.walk(platform):
            directories[:] = [name for name in directories if name not in SKIPPED_DIRECTORIES]
            paths += [(Path(folder) / name).relative_to(platform).as_posix() for name in files]
        return cls(str(root), paths, lambda path: (platform / path).read_text(encoding="utf-8", errors="replace"), platform)

    @classmethod
    def revision(cls, revision, repository):
        """Read `revision` from the object database: no checkout, and one `git cat-file` process for all content."""
        def git(*arguments, data=None):
            return subprocess.run(["git", "-C", str(repository), *arguments], input=data, stdout=subprocess.PIPE,
                                  stderr=subprocess.PIPE, check=True).stdout
        try:
            commit = git("rev-parse", "--verify", f"{revision}^{{commit}}").decode().strip()
            listed = git("ls-tree", "-r", "--name-only", "-z", commit, "--", "platform").decode().split("\0")
        except (OSError, subprocess.CalledProcessError) as error:
            raise ValueError(f"cannot read git revision {revision!r}: {getattr(error, 'stderr', b'').decode().strip() or error}")
        # The same folders a directory walk skips, so a revision and its checkout give one inventory.
        paths = [name[len("platform/"):] for name in listed
                 if name.startswith("platform/") and not SKIPPED_DIRECTORIES.intersection(name.split("/")[:-1])]
        if "ci/run.py" not in paths:
            raise ValueError(f"no platform/ci/run.py in git revision {revision!r}")
        wanted = [path for path in paths if _relevant(path)]
        output = git("cat-file", "--batch", data="".join(f"{commit}:platform/{path}\n" for path in wanted).encode())
        content, at = {}, 0
        for path in wanted:
            end = output.index(b"\n", at)
            size = int(output[at:end].split()[2])
            content[path] = output[end + 1:end + 1 + size].decode("utf-8", errors="replace")
            at = end + 2 + size
        def read(path):
            return content[path] if path in content else git("cat-file", "blob", f"{commit}:platform/{path}").decode("utf-8", errors="replace")
        return cls(commit[:8] if commit.startswith(revision) else f"{revision} ({commit[:8]})", paths, read)


def _relevant(path):
    name = path.rsplit("/", 1)[-1]
    return bool(path in ("ci/run.py", "apps/web/package.json", "ci/financial-conformance.mts") or path.endswith(".rs")
                or _test_like(path) or (path.startswith("research/") and name == "README.md"))


def _test_like(path):
    name = path.rsplit("/", 1)[-1]
    return bool(NODE_TEST.fullmatch(name) or PYTHON_TEST.fullmatch(name) or PYTHON_SCRIPT_TEST.fullmatch(name))


def _value(node):
    """A literal of run.py's tables. `ROOT / "a/b"` is the platform-relative path "a/b"."""
    if isinstance(node, ast.Constant):
        return node.value
    if isinstance(node, (ast.Tuple, ast.List)):
        return tuple(_value(item) for item in node.elts)
    if isinstance(node, ast.Dict):
        return {_value(key): _value(value) for key, value in zip(node.keys, node.values)}
    if isinstance(node, ast.Name) and node.id == "ROOT":
        return ""
    if isinstance(node, ast.BinOp) and isinstance(node.op, ast.Div):
        return f"{_value(node.left)}/{_value(node.right)}".lstrip("/")
    raise ValueError(f"not a literal: {ast.dump(node)[:60]}")


def runner_groups(source, read=None):
    """What a tree's own ci/run.py selects, by lane function. A table that cannot be read is a note, not a guess.

    `read(path)` returns another platform file of the same tree, for a table run.py imports (rust_targets.CRATES)."""
    module = ast.parse(source)
    found = {"python": [], "postgres": {}, "helpers": (), "research": {}, "packages": [], "rust": [], "named": [], "notes": [],
             # The financial lane runs ci/financial-conformance.mts, which selects its own suites (financial_suites).
             "financial": any(isinstance(node, ast.Constant) and isinstance(node.value, str)
                              and node.value.endswith("financial-conformance.mts") for node in ast.walk(module))}
    functions = {node.name: node for node in module.body if isinstance(node, ast.FunctionDef)}

    def attempt(what, read):
        try:
            read()
        except (ValueError, TypeError, KeyError, IndexError, AttributeError, StopIteration) as error:
            found["notes"].append(f"run.py: {what} not read ({type(error).__name__}); its groups are missing from this inventory")

    def tables():
        for node in module.body:
            if isinstance(node, ast.Assign) and isinstance(node.targets[0], ast.Name):
                if node.targets[0].id == "POSTGRES_FIXTURES":
                    found["postgres"] = {name: suite for script in _value(node.value).values() for name, suite in script.items()}
                elif node.targets[0].id == "FINANCIAL_HELPER_SUITES":
                    found["helpers"] = _value(node.value)
                elif node.targets[0].id == "RESEARCH_REFERENCE_SUITES":
                    found["research"] = {f"research-{name}-tests": f"research/{name}/{suite}" for name, suite in _value(node.value).items()}
    attempt("POSTGRES_FIXTURES, FINANCIAL_HELPER_SUITES and RESEARCH_REFERENCE_SUITES", tables)

    def python():
        assigned = {node.targets[0].id: _value(node.value) for node in ast.walk(functions["python_tests"])
                    if isinstance(node, ast.Assign) and isinstance(node.targets[0], ast.Name)
                    and node.targets[0].id in ("groups", "pinned")}
        # run_python_suite(folder, pattern, extra_paths=(), exclude=()): import paths do not select tests.
        # (name, folder, pattern, exclude, import paths, pinned interpreter variable or None)
        found["python"] += [(name, folder, pattern, tuple(rest[1]) if len(rest) > 1 else (), tuple(rest[0]) if rest else (), None)
                            for name, folder, pattern, *rest in assigned["groups"]]
        found["python"] += [(name, folder, "test_*.py", (), tuple(rest[0]) if rest else (), variable)
                            for name, folder, variable, *rest in assigned.get("pinned", ())]
    attempt("python_tests() groups", python)

    def vitest():
        loop = next(node for node in ast.walk(functions["typescript"]) if isinstance(node, ast.For)
                    and isinstance(node.target, ast.Name) and node.target.id == "package")
        excludes = {package: [] for package in _value(loop.iter)}
        for branch in ast.walk(loop):
            if not (isinstance(branch, ast.If) and isinstance(branch.test, ast.Compare) and isinstance(branch.test.ops[0], ast.Eq)
                    and isinstance(branch.test.left, ast.Name) and branch.test.left.id == "package"):
                continue
            package = excludes.setdefault(_value(branch.test.comparators[0]), [])
            for node in ast.walk(branch):
                # `for suite in POSTGRES_SUITES.values(): command += ["--exclude", suite]`: each has its own postgres check.
                if isinstance(node, ast.Name) and node.id == "POSTGRES_SUITES":
                    package += found["postgres"].values()
                package += _excluded(node)
        found["packages"] = sorted(excludes.items())
    attempt("typescript() Vitest packages", vitest)

    def rust():
        loop = next(node for node in ast.walk(functions["rust"]) if isinstance(node, ast.For))
        uses = {f"{node.value.id}.{node.attr}" for node in ast.walk(loop.iter)
                if isinstance(node, ast.Attribute) and isinstance(node.value, ast.Name)}
        if "rust_targets.CRATES" not in uses:
            found["rust"] = [(service, manifest) for service, manifest in _value(loop.iter)]
            return
        # `for service, manifest in ((service, crate["manifest"]) for service, crate in rust_targets.CRATES.items())`
        if read is None:
            raise ValueError("rust_targets.CRATES needs ci/rust_targets.py")
        table = next(node.value for node in ast.parse(read("ci/rust_targets.py")).body if isinstance(node, ast.Assign)
                     and isinstance(node.targets[0], ast.Name) and node.targets[0].id == "CRATES")
        found["rust"] = [(service, crate["manifest"]) for service, crate in _value(table).items()]
    attempt("rust() manifests", rust)

    for name, function in functions.items():
        if name == "python_tests":
            continue
        excluded = {item for node in ast.walk(function) for item in _excluded(node)}
        for node in ast.walk(function):
            if (isinstance(node, ast.Constant) and isinstance(node.value, str) and NAMED_SUITE.fullmatch(node.value)
                    and node.value not in excluded and (name, node.value) not in found["named"]):
                found["named"].append((name, node.value))
    return found


def _excluded(node):
    """The paths after "--exclude" in a command list literal."""
    if not isinstance(node, ast.List):
        return []
    items = [item.value if isinstance(item, ast.Constant) else None for item in node.elts]
    return [items[at + 1] for at, item in enumerate(items[:-1]) if item == "--exclude" and isinstance(items[at + 1], str)]


def _glob(pattern):
    """A Path.glob pattern as a regular expression over a posix path: `*` and `?` stay inside one segment."""
    parts = re.split(r"(\*\*/|\*|\?)", pattern)
    return re.compile("".join({"**/": "(?:.*/)?", "*": "[^/]*", "?": "[^/]"}.get(part) or re.escape(part) for part in parts))


def python_ids(text):
    """`Class.test_method` for the classes unittest would load from this module, without importing it."""
    classes = {node.name: node for node in ast.parse(text).body if isinstance(node, ast.ClassDef)}

    def base_names(node):
        return [base.id if isinstance(base, ast.Name) else base.attr if isinstance(base, ast.Attribute) else "?" for base in node.bases]

    def loaded(node, seen=()):
        # A TestCase by name, through a class of this module, or through an imported base (assumed to be one).
        return any(name.endswith("TestCase") or (loaded(classes[name], (*seen, node.name)) if name in classes
                                                 else not hasattr(builtins, name))
                   for name in base_names(node) if name not in seen)

    def methods(node, seen=()):
        names = {item.name for item in node.body
                 if isinstance(item, (ast.FunctionDef, ast.AsyncFunctionDef)) and item.name.startswith("test")}
        for name in base_names(node):
            if name in classes and name not in seen:
                names |= methods(classes[name], (*seen, node.name))
        return names

    return sorted(f"{name}.{method}" for name, node in classes.items() if loaded(node) for method in methods(node))


_NODE_CALL = re.compile(r"(?<![\w$.])(?:test|it)((?:\.\w+)*)\s*\(")
_DYNAMIC = re.compile(r"\s*([A-Za-z_$][\w$.\[\]]*)\s*,")
_CURRIED = ("each", "for", "skipIf", "runIf")  # test.each(rows)("title", ...): the title is in the second call.


def _numbered(names):
    """Keep a repeated declaration distinct ("title", "title #2"), so removing one copy is still a removal."""
    seen, result = {}, []
    for name in names:
        seen[name] = seen.get(name, 0) + 1
        result.append(name if seen[name] == 1 else f"{name} #{seen[name]}")
    return sorted(result)


def _literal(text, at):
    """The string literal starting at the first non-space character from `at`, or None."""
    while at < len(text) and text[at].isspace():
        at += 1
    if at >= len(text) or text[at] not in "\"'`":
        return None
    quote, end = text[at], at + 1
    while end < len(text) and text[end] != quote:
        end += 2 if text[end] == "\\" else 1
    return text[at + 1:end] if end < len(text) else None


def _after_call(text, at):
    """The index after the `)` closing the call opened just before `at`; string contents are skipped."""
    depth = 1
    while at < len(text) and depth:
        if text[at] in "\"'`":
            literal = _literal(text, at)
            if literal is None:
                return None
            at += len(literal) + 1
        elif text[at] in "([{":
            depth += 1
        elif text[at] in ")]}":
            depth -= 1
        at += 1
    return at if depth == 0 else None


def node_ids(text):
    """The declared title of each `test(...)`/`it(...)`; method calls such as `pattern.test(value)` are not tests."""
    titles = []
    for match in _NODE_CALL.finditer(text):
        if text[text.rfind("\n", 0, match.start()) + 1:match.start()].lstrip().startswith(("//", "*", "/*")):
            continue
        at = match.end()
        if match.group(1).rsplit(".", 1)[-1] in _CURRIED:
            at = _after_call(text, at)
            second = re.compile(r"\s*\(").match(text, at) if at is not None else None
            if second is None:
                continue
            at = second.end()
        title = _literal(text, at)
        if title is not None:
            titles.append(" ".join(title.split()))
            continue
        # test(name, ...) in a loop over cases: one declaration, named by its expression.
        dynamic = _DYNAMIC.match(text, at)
        if dynamic and not text[:match.start()].rstrip().endswith("function"):
            titles.append("{" + dynamic.group(1) + "}")
    return _numbered(titles)


_RUST_TEST = re.compile(r"#\[(?:\w+::)*test(?:\([^\]]*\))?\]\s*(?:#\[[^\]]*\]\s*)*(?:pub\s+)?(?:async\s+)?fn\s+(\w+)")


def rust_ids(text):
    return _numbered(_RUST_TEST.findall(text))


def financial_suites(text):
    """What ci/financial-conformance.mts selects: the Vitest package it runs and the unittest folder and pattern it discovers.

    Read with regular expressions over the source; a form that is not found is a note, not a guess."""
    found, notes = {}, []
    package = re.search(r'"--filter",\s*"@gefi/([\w-]+)",\s*"exec",\s*"vitest",\s*"run"([^\]]*)', text)
    if package:
        found["financial-typescript"] = (package.group(1), re.findall(r'"--exclude",\s*"([^"]+)"', package.group(2)))
    else:
        notes.append("financial-conformance.mts: its Vitest package not read; financial-typescript is missing from this inventory")
    discover = re.search(r"discover\(sys\.argv\[1\](?:\s*,\s*pattern\s*=\s*['\"]([^'\"]+)['\"])?\)", text)
    folder = re.search(r"pythonTestRunner\s*,\s*join\((\w+)\s*,\s*\"([^\"]+)\"\)", text)
    base = folder and re.search(rf"const\s+{folder.group(1)}\s*=\s*join\(root\s*,\s*\"([^\"]+)\"\)", text)
    if discover and base:
        import_root = base.group(1).strip("/")
        found["financial-python"] = (f"{import_root}/{folder.group(2).strip('/')}", discover.group(1) or UNITTEST_DEFAULT, import_root)
    else:
        notes.append("financial-conformance.mts: its unittest folder not read; financial-python is missing from this inventory")
    return found, notes


def _documented_command(tree, path):
    """The manual command a research README (or the file's own docstring) gives for `path`, or None."""
    name = path.rsplit("/", 1)[-1]
    for source in (f"{path.rsplit('/', 1)[0]}/README.md", path):
        if source not in tree.paths:
            continue
        for line in tree.text(source).splitlines():
            line = line.strip()
            if name in line and re.match(r"(?:pnpm|python3?|node|npx|tsx)\b", line):
                return line
    return None


def collect(tree, runtime=False, vitest_lists=None, runner=None):
    """{"groups": {group: {file: [declared tests]}}, "unassigned": [test-like files no group selects],
    "uncollected_research": [...], "runtime": {group: {...}}, "notes": [...]}.

    `runtime` lists run-time cases with collection-only commands where `tree` is a checkout; `vitest_lists` maps a
    group to a saved `vitest list --json` file. `runner` replaces subprocess.run (tests)."""
    def read(path):
        if path not in tree.paths:
            raise KeyError(path)
        return tree.text(path)
    found = runner_groups(tree.text("ci/run.py"), read)
    notes = list(found["notes"])
    available = set(tree.paths)

    parsed = {}  # A file in several groups (financial-python and the quant-engine groups) is parsed once.

    def tests(path):
        if path not in parsed:
            try:
                text = tree.text(path)
                parsed[path] = python_ids(text) if path.endswith(".py") else rust_ids(text) if path.endswith(".rs") else node_ids(text)
            except SyntaxError:
                notes.append(f"{path}: not parsed; listed with no declared tests")
                parsed[path] = []
        return list(parsed[path])

    groups, plans = {}, {}

    def add(group, paths, plan):
        groups.setdefault(group, {}).update({path: tests(path) for path in sorted(paths)})
        plans.setdefault(group, plan)

    def python_files(folder, pattern, exclude):
        # unittest discovery: the pattern is matched on the file name, and only packages are entered.
        packages = {folder}
        for path in tree.paths:
            if path.endswith("/__init__.py") and path.startswith(folder + "/"):
                packages.add(path.rsplit("/", 1)[0])
        entered = {package for package in packages
                   if all(package[:at] in packages for at in range(len(folder), len(package)) if package[at] == "/")}
        return [path for path in tree.paths if path.rsplit("/", 1)[0] in entered
                and fnmatch.fnmatch(path.rsplit("/", 1)[-1], pattern)
                and not any(fnmatch.fnmatch(path.rsplit("/", 1)[-1], rule) for rule in exclude)]

    def package_folder(package):
        return next((f"{parent}/{package}" for parent in ("apps", "packages") if f"{parent}/{package}/package.json" in available), None)

    def vitest_files(folder, excluded):
        return [path for path in tree.paths if path.startswith(folder + "/") and NODE_TEST.fullmatch(path.rsplit("/", 1)[-1])
                and not any(fnmatch.fnmatch(path[len(folder) + 1:], rule) for rule in excluded)]

    for name, folder, pattern, exclude, paths, pinned in found["python"]:
        plan = ({"kind": "unittest", "folder": folder, "pattern": pattern, "exclude": list(exclude), "paths": list(paths)} if pinned is None
                else {"kind": None, "reason": f"runs under its pinned interpreter ({pinned}); the loader is not run with another one"})
        add(name, python_files(folder, pattern, exclude), plan)
    for package, excluded in found["packages"]:
        folder = package_folder(package)
        if folder is None:
            notes.append(f"typescript-{package}: no package folder found")
            continue
        if any(path.startswith(f"{folder}/vitest.config.") for path in tree.paths):
            notes.append(f"typescript-{package}: has a vitest.config; Vitest's default include is assumed")
        add(f"typescript-{package}", vitest_files(folder, excluded),
            {"kind": "vitest", "package": package, "folder": folder, "exclude": list(excluded)})
    for name, suite in found["postgres"].items():
        add(name, [path for path in (f"packages/db/{suite}",) if path in available],
            {"kind": None, "reason": "runs under its PostgreSQL fixture script; listing needs that database"})
    node_test = {"kind": None, "reason": "node:test has no list-only mode; listing its cases would run the suite"}
    for name in found["helpers"]:
        add(f"{name}-tests", [path for path in (f"ci/tests/{name}.test.mts",) if path in available], node_test)
    for name, path in found["research"].items():
        add(name, [path] if path in available else [], node_test)
    for function, suite in found["named"]:
        selected = [path for path in tree.paths if path == suite or path.endswith("/" + suite)]
        # A named Python module runs as run_python_suite(folder, "<file>"): the loader can list it.
        python = len(selected) == 1 and selected[0].endswith(".py")
        add(f"{function}:{suite}", selected, node_test if not python else
            {"kind": "unittest", "folder": selected[0].rsplit("/", 1)[0], "pattern": selected[0].rsplit("/", 1)[1], "exclude": [], "paths": []})
    try:
        script = shlex.split(json.loads(tree.text("apps/web/package.json"))["scripts"]["test"])
        patterns = [_glob("apps/web/" + token) for token in script[script.index("--test") + 1:] if not token.startswith("-")]
        add("web-tests", [path for path in tree.paths if any(pattern.fullmatch(path) for pattern in patterns)], node_test)
    except (KeyError, ValueError, OSError, subprocess.CalledProcessError):
        notes.append("web-tests: apps/web/package.json has no readable `test` script")
    if found["financial"]:
        try:
            financial, more = financial_suites(read("ci/financial-conformance.mts"))
        except KeyError:
            financial, more = {}, ["financial-conformance.mts: run.py names it but the file is missing; financial groups are missing from this inventory"]
        notes += more
        if "financial-typescript" in financial:
            package, excluded = financial["financial-typescript"]
            folder = package_folder(package)
            if folder is None:
                notes.append(f"financial-typescript: no package folder found for @gefi/{package}")
            else:
                add("financial-typescript", vitest_files(folder, excluded),
                    {"kind": "vitest", "package": package, "folder": folder, "exclude": excluded})
        if "financial-python" in financial:
            folder, pattern, import_root = financial["financial-python"]
            add("financial-python", python_files(folder, pattern, ()),
                {"kind": "unittest", "folder": folder, "pattern": pattern, "exclude": [], "paths": [import_root], "only": True})
    for service, manifest in found["rust"]:
        folder = manifest.rsplit("/", 1)[0]
        declared = {path: tests(path) for path in tree.paths if path.startswith(folder + "/") and path.endswith(".rs")}
        groups.setdefault(f"{service}-tests", {}).update({path: names for path, names in declared.items() if names})
        plans.setdefault(f"{service}-tests", {"kind": None, "reason": "`cargo test -- --list` needs a build of the crate"})

    assigned = {path for files in groups.values() for path in files}
    unassigned = [path for path in tree.paths if path not in assigned and _test_like(path)]
    # #1224: a research test that no measured group collects is listed by path, never dropped from the inventory.
    research = [{"path": path, "tests": len(tests(path)), "documented_command": _documented_command(tree, path),
                 "reason": "no measured group collects it"} for path in unassigned if path.startswith("research/")]
    inventory = {"schema": SCHEMA, "source": tree.label, "groups": {name: groups[name] for name in sorted(groups)},
                 "unassigned": unassigned, "uncollected_research": research, "notes": notes}
    inventory["runtime"] = runtime_cases(tree, inventory["groups"], plans, runtime, vitest_lists or {}, runner or subprocess.run)
    return inventory


_UNITTEST_LISTER = """import fnmatch, json, os, sys, unittest
output, folder, pattern, exclude, *import_paths = sys.argv[1:]
sys.path[:0] = import_paths
excluded = json.loads(exclude)

class Loader(unittest.TestLoader):
    def _match_path(self, path, full_path, pattern):
        return super()._match_path(path, full_path, pattern) and not any(fnmatch.fnmatch(path, rule) for rule in excluded)

def walk(suite):
    for test in suite:
        yield from walk(test) if isinstance(test, unittest.TestSuite) else [test]

listed = []
for test in walk(Loader().discover(folder, pattern=pattern, top_level_dir=folder)):
    if type(test).__name__ == "_FailedTest":  # A module that did not import: no cases, said so.
        listed.append({"file": os.path.join(folder, *test._testMethodName.split(".")) + ".py", "failed": True})
    else:
        module = sys.modules.get(type(test).__module__)
        listed.append({"file": getattr(module, "__file__", None), "name": type(test).__qualname__ + "." + test._testMethodName})
with open(output, "w") as stream:  # Not stdout: a module may print when it is imported.
    json.dump(listed, stream)
"""


def runtime_cases(tree, groups, plans, requested, vitest_lists, runner):
    """{group: {"status": "enumerated", "command", "files": {path: [cases]}, "unlisted_files": [...]} or
    {"status": "not_enumerated", "reason"}}. Only collection-only commands run; nothing here runs a test."""
    result = {}
    for group in groups:
        plan = plans.get(group, {"kind": None, "reason": "no listing is defined for this group"})
        if group in vitest_lists:
            try:
                items = json.loads(Path(vitest_lists[group]).read_text())
                result[group] = _listed(tree, groups[group], items, f"saved vitest list --json: {vitest_lists[group]}")
            except (OSError, ValueError, TypeError, KeyError) as error:
                result[group] = {"status": "not_enumerated", "reason": f"saved vitest list not read ({type(error).__name__})"}
            continue
        if plan["kind"] is None:
            result[group] = {"status": "not_enumerated", "reason": plan["reason"]}
        elif not requested:
            result[group] = {"status": "not_enumerated", "reason": "not requested: listing run-time cases needs a checkout with "
                             "installed dependencies (`collect <directory> --runtime`)"}
        elif tree.root is None:
            result[group] = {"status": "not_enumerated", "reason": "a git revision has no checkout or installed dependencies to list from"}
        else:
            result[group] = _enumerate(tree, groups[group], plan, runner)
    return result


def _enumerate(tree, files, plan, runner):
    platform = Path(tree.root)
    with tempfile.TemporaryDirectory(prefix="gefi-inventory-") as directory:
        output = Path(directory) / "list.json"
        if plan["kind"] == "vitest":
            command = ["pnpm", "--filter", f"@gefi/{plan['package']}", "exec", "vitest", "list", f"--json={output}"]
            command += [item for rule in plan["exclude"] for item in ("--exclude", rule)]
            shown = " ".join(command[:6] + ["--json"] + command[7:])
        else:
            # run.py's own import roots follow the group's; financial-conformance.mts sets only the quant-engine root.
            roots = [*plan["paths"], *(() if plan.get("only") else ("evaluation", "services/contracts", "ci"))]
            command = [sys.executable, "-c", _UNITTEST_LISTER, str(output), str(platform / plan["folder"]), plan["pattern"],
                       json.dumps(plan["exclude"]), *(str(platform / root) for root in roots)]
            shown = f"unittest discover {plan['folder']} -p {plan['pattern']} (loader only)"
        try:
            done = runner(command, cwd=platform, stdout=subprocess.PIPE, stderr=subprocess.PIPE, timeout=LIST_TIMEOUT,
                          env={**os.environ, "PYTHONDONTWRITEBYTECODE": "1"})
            if done.returncode != 0:
                tail = (done.stderr or b"").decode(errors="replace").strip().splitlines()[-1:] or ["no output"]
                return {"status": "not_enumerated", "reason": f"`{shown}` exited {done.returncode}: {tail[0][:200]}"}
            items = json.loads(output.read_text())
        except subprocess.TimeoutExpired:
            return {"status": "not_enumerated", "reason": f"`{shown}` took longer than {LIST_TIMEOUT} s"}
        except (OSError, ValueError) as error:
            return {"status": "not_enumerated", "reason": f"`{shown}` not listed ({type(error).__name__})"}
    return _listed(tree, files, items, shown)


def _listed(tree, files, items, command):
    """Cases per platform-relative file. A file is matched by its path under the tree, else by the longest known suffix."""
    known = sorted(set(files) | set(tree.paths), key=len, reverse=True)
    root = f"{Path(tree.root).as_posix()}/" if tree.root is not None else None
    cases, unlisted = {}, set()
    for item in items:
        file = (item.get("file") or "").replace(os.sep, "/")
        path = file[len(root):] if root and file.startswith(root) else next((p for p in known if file.endswith("/" + p)), file)
        if item.get("failed"):
            unlisted.add(path)
        else:
            cases.setdefault(path, []).append(" ".join(str(item["name"]).split()))
    return {"status": "enumerated", "command": command, "files": {path: _numbered(names) for path, names in sorted(cases.items())},
            "unlisted_files": sorted(unlisted)}


# Notes that mean part of a tree was not read. Its tests are then absent from the inventory, which is not the same
# as having none: a comparison against that side cannot say that nothing was removed.
UNREAD = ("missing from this inventory", "not parsed;", "no package folder found", "has no readable")


def _unread(inventory):
    return [note for note in inventory.get("notes", []) if any(marker in note for marker in UNREAD)]


def _added(base, head, groups):
    """Test files and declared tests at head that the base did not have; a renamed file carries its tests along."""
    before = {(path, name) for files in base["groups"].values() for path, tests in files.items() for name in tests}
    renamed = {item["from"]: item["to"] for entry in groups.values() for item in entry["renamed_files"]}
    before |= {(renamed[path], name) for path, name in before if path in renamed}
    after = {(path, name) for files in head["groups"].values() for path, tests in files.items() for name in tests}
    known = {path for files in base["groups"].values() for path in files} | set(renamed.values())
    return {"files": len({path for files in head["groups"].values() for path in files} - known), "tests": len(after - before)}


def compare(base, head):
    """Per base group: files removed, renamed or no longer collected, and declared tests removed from kept files."""
    owners = {}
    for group, files in head["groups"].items():
        for path in files:
            owners.setdefault(path, []).append(group)
    uncollected = set(head["unassigned"])
    known = {path for files in base["groups"].values() for path in files}
    arrivals = {path: set(tests) for files in head["groups"].values() for path, tests in files.items() if path not in known}
    groups, removed_groups = {}, []
    for group, files in base["groups"].items():
        now = head["groups"].get(group)
        if now is None:
            removed_groups.append(group)
            now = {}
        entry = {"defined": group in head["groups"], "files": [len(files), len(now)], "tests": [sum(map(len, files.values())), sum(map(len, now.values()))],
                 "removed_files": [], "renamed_files": [], "uncollected_files": [], "moved_files": [], "removed_tests": {}}
        taken = set()
        for path, tests in files.items():
            if path in now:
                gone = sorted(set(tests) - set(now[path]))
                if gone:
                    entry["removed_tests"][path] = {"removed": gone, "added": len(set(now[path]) - set(tests))}
                continue
            if path in owners:
                entry["moved_files"].append({"path": path, "groups": sorted(owners[path])})
            elif path in uncollected:
                entry["uncollected_files"].append({"path": path, "tests": len(tests)})
            else:
                # A rename keeps at least half of the declared tests; failing that, the same file name elsewhere.
                kept, target = max(((len(arrivals[other] & set(tests)), other) for other in arrivals if other not in taken),
                                   default=(0, None))
                if not tests or 2 * kept < len(tests):
                    kept, target = None, next((other for other in sorted((set(arrivals) - taken) | uncollected)
                                               if other.rsplit("/", 1)[-1] == path.rsplit("/", 1)[-1]), None)
                if target is None:
                    entry["removed_files"].append({"path": path, "tests": len(tests)})
                    continue
                taken.add(target)
                entry["renamed_files"].append({"from": path, "to": target, "kept": kept, "of": len(tests), "groups": sorted(owners.get(target, [])),
                                               "removed": sorted(set(tests) - arrivals[target]) if kept is not None else []})
        entry.update(_runtime_difference(base.get("runtime", {}).get(group), head.get("runtime", {}).get(group), files, now))
        groups[group] = entry

    def paths(key, field="path", only=lambda item: True):
        return {item[field] for entry in groups.values() for item in entry[key] if only(item)}

    removed_tests = {(path, name) for entry in groups.values() for path, change in entry["removed_tests"].items() for name in change["removed"]}
    removed_tests |= {(item["from"], name) for entry in groups.values() for item in entry["renamed_files"] for name in item["removed"]}
    totals = {"groups": len(base["groups"]), "groups_changed": sum(1 for entry in groups.values() if _changed(entry)),
              "removed_files": len(paths("removed_files")), "renamed_files": len(paths("renamed_files", "from")),
              "uncollected_files": len(paths("uncollected_files") | paths("renamed_files", "from", lambda item: not item["groups"])),
              "moved_files": len(paths("moved_files")), "removed_tests": len(removed_tests), "removed_groups": len(removed_groups),
              "head_files": len(owners), "head_tests": sum(len(tests) for files in head["groups"].values() for tests in files.values()),
              "removed_cases": sum(len(change["removed"]) for entry in groups.values() for change in entry["removed_cases"].values()),
              "runtime_compared": sum(1 for entry in groups.values() if entry["runtime"] == "compared"),
              "head_cases": sum(len(cases) for listing in head.get("runtime", {}).values() if listing["status"] == "enumerated"
                                for cases in listing["files"].values())}
    return {"schema": SCHEMA, "base": base["source"], "head": head["source"], "totals": totals, "groups": groups,
            "removed_groups": removed_groups, "added_groups": sorted(set(head["groups"]) - set(base["groups"])),
            "uncollected_research": head.get("uncollected_research", []), "notes": sorted(set(base["notes"]) | set(head["notes"])),
            "added": _added(base, head, groups), "incomplete": {"base": _unread(base), "head": _unread(head)}}


def _runtime_difference(base, head, files, now):
    """Run-time cases removed from a file collected on both sides, when both sides listed the group's cases.

    A file the static comparison already reports (removed, renamed, deselected) is not repeated here; a file whose
    listing failed on either side is not compared, so a module that did not import is never read as cases removed."""
    if not (base and head and base["status"] == head["status"] == "enumerated"):
        reasons = {side: "no run-time listing" if not listing else listing.get("reason") for side, listing in (("base", base), ("head", head))
                   if not listing or listing["status"] != "enumerated"}
        if len(reasons) == 2 and len(set(reasons.values())) == 1:
            return {"runtime": f"not compared: {reasons['base']}", "removed_cases": {}}
        return {"runtime": "not compared: " + "; ".join(f"{side}: {reason}" for side, reason in reasons.items()), "removed_cases": {}}
    removed, skipped = {}, set(base["unlisted_files"]) | set(head["unlisted_files"])
    for path, cases in base["files"].items():
        if path in skipped or path not in now or path not in files:
            continue
        gone = sorted(set(cases) - set(head["files"].get(path, [])))
        if gone:
            removed[path] = {"removed": gone, "added": len(set(head["files"].get(path, [])) - set(cases))}
    return {"runtime": "compared", "removed_cases": removed}


def _changed(entry):
    return not entry["defined"] or any(entry.get(key) for key in ("removed_files", "renamed_files", "uncollected_files", "moved_files",
                                                                  "removed_tests", "removed_cases"))


def markdown(result):
    totals = result["totals"]
    lines = ["## Test inventory (informational)", "",
             f"Base `{result['base']}`, head `{result['head']}`. Read from test declarations without running them; "
             "this never changes a required result.", ""]
    flagged = [f"{totals[key]} {text}" for key, text in (
        ("removed_files", "test file(s) removed"), ("renamed_files", "renamed or moved"),
        ("uncollected_files", "no longer collected by a measured group"), ("moved_files", "now collected by another group"),
        ("removed_tests", "declared test(s) removed"), ("removed_cases", "run-time case(s) removed"),
        ("removed_groups", "measured group(s) no longer defined")) if totals.get(key)]
    # A side that was not fully read has absent tests, not removed ones: never present that as a clean result.
    incomplete = [f"{len(parts)} part(s) of the {side} could not be read" for side, parts in result.get("incomplete", {}).items() if parts]
    if incomplete:
        lines += [f"**Incomplete: {'; '.join(incomplete)}** (see Notes). Tests there are absent from this comparison, "
                  "so they are neither listed as removed nor counted as kept.", ""]
    added = result.get("added")
    added = f" {added['files']} test file(s) and {added['tests']} declared test(s) added; additions are not listed." if added else ""
    if not flagged and not incomplete:
        lines.append(f"**No test file or declared test was removed, renamed or deselected** in {totals['groups']} measured "
                     f"groups ({totals['head_files']} files, {totals['head_tests']} declared tests at head).{added}")
    elif not flagged:
        lines.append(f"Nothing removed, renamed or deselected was found in the parts that were read ({totals['groups']} measured "
                     f"groups at base; {totals['head_files']} files, {totals['head_tests']} declared tests at head).{added}")
    else:
        lines += [f"**{'; '.join(flagged)}** in {totals['groups_changed']} of {totals['groups']} measured groups. "
                  f"Each is a difference to review, not necessarily a regression.{added}", "",
                  "| Group | Files (base → head) | Declared tests (base → head) |", "| --- | --- | --- |"]
        changed = {group: entry for group, entry in result["groups"].items() if _changed(entry)}
        lines += [f"| {group} | {entry['files'][0]} → {entry['files'][1]} | {entry['tests'][0]} → {entry['tests'][1]} |"
                  for group, entry in changed.items()]
        for group, entry in changed.items():
            lines += ["", f"### {group}", ""]
            if not entry["defined"]:
                lines.append("- The head's `ci/run.py` no longer defines this group.")
            lines += [f"- Removed: `{item['path']}` ({item['tests']} declared tests)" for item in entry["removed_files"]]
            lines += [f"- Still in the tree but no measured group collects it: `{item['path']}` ({item['tests']} declared tests)"
                      for item in entry["uncollected_files"]]
            lines += [f"- No longer in this group, now collected by {', '.join(item['groups'])}: `{item['path']}`" for item in entry["moved_files"]]
            for item in entry["renamed_files"]:
                kept = f"{item['kept']} of {item['of']} declared tests kept" if item["kept"] is not None else "matched by file name"
                where = ("; **no measured group collects the new path**" if not item["groups"]
                         else "" if group in item["groups"] else f"; now collected by {', '.join(item['groups'])}")
                lines.append(f"- Renamed: `{item['from']}` → `{item['to']}` ({kept}{where}){_names(item['removed'], '; removed: ')}")
            lines += [f"- `{path}`: {len(change['removed'])} removed, {change['added']} added{_names(change['removed'], ': ')}"
                      for path, change in entry["removed_tests"].items()]
            lines += [f"- `{path}`: {len(change['removed'])} run-time case(s) removed, {change['added']} added{_names(change['removed'], ': ')}"
                      for path, change in entry.get("removed_cases", {}).items()]
    if result["added_groups"]:
        lines += ["", f"New groups at head: {', '.join(result['added_groups'])}."]
    # Run-time cases: say where they were compared and why not elsewhere, never imply coverage that was not listed.
    reasons = {}
    for group, entry in result["groups"].items():
        if entry.get("runtime", "compared") != "compared":
            reasons.setdefault(entry["runtime"], []).append(group)
    lines += ["", f"Run-time cases (`vitest list`, unittest loader; listed, not run) compared in {totals.get('runtime_compared', 0)} of "
              f"{totals['groups']} groups ({totals.get('head_cases', 0)} cases listed at head)."
              + (" Not compared:" if reasons else "")]
    lines += [f"- {len(groups)} group(s), {reason[len('not compared: '):]}" for reason, groups in sorted(reasons.items(), key=lambda item: (-len(item[1]), item[0]))]
    if result.get("uncollected_research"):
        lines += ["", "Research tests that no measured group collects (listed so they are not lost):"]
        lines += [f"- `{item['path']}` ({item['tests']} declared tests); "
                  + (f"documented command: `{item['documented_command']}`" if item["documented_command"] else "no documented command found")
                  for item in result["uncollected_research"]]
    if result["notes"]:
        lines += ["", "Notes:", *(f"- {note}" for note in result["notes"])]
    return "\n".join(lines) + "\n"


def _names(names, prefix):
    if not names:
        return ""
    more = f" and {len(names) - LISTED} more" if len(names) > LISTED else ""
    return prefix + ", ".join(f"`{name.replace('`', chr(39))}`" for name in names[:LISTED]) + more


def load(source, repository=ROOT.parent, runtime=False, vitest_lists=None):
    """An inventory from a JSON file, a checkout directory or a git revision of `repository`."""
    path = Path(source)
    if path.is_file():
        inventory = json.loads(path.read_text())
        if not isinstance(inventory, dict) or inventory.get("schema") != SCHEMA:
            raise ValueError(f"{source} is not a {SCHEMA} inventory")
        return inventory
    return collect(Tree.directory(path) if path.is_dir() else Tree.revision(source, repository), runtime, vitest_lists)


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    commands = parser.add_subparsers(dest="command", required=True)
    for name in ("collect", "diff"):
        command = commands.add_parser(name)
        command.add_argument("sources", nargs=1 if name == "collect" else 2, metavar="SOURCE",
                             help="inventory JSON file, checkout directory, or git revision")
        command.add_argument("--repo", default=ROOT.parent, help="repository that git revisions are read from")
        command.add_argument("--out", help="write the inventory (collect) or the Markdown summary (diff) here instead of stdout")
        command.add_argument("--runtime", action="store_true",
                             help="list run-time cases of checkout directories with collection-only commands (vitest list, unittest loader)")
    commands.choices["collect"].add_argument("--vitest-list", action="append", default=[], metavar="GROUP=FILE",
                                             help="read GROUP's run-time cases from a saved `vitest list --json` file")
    commands.choices["diff"].add_argument("--json", help="also write the structured difference here")
    commands.choices["diff"].add_argument("--summary", action="store_true", help="also append the Markdown to $GITHUB_STEP_SUMMARY")
    arguments = parser.parse_args(argv)
    try:
        lists = dict(item.split("=", 1) for item in getattr(arguments, "vitest_list", []))
        inventories = [load(source, arguments.repo, arguments.runtime, lists) for source in arguments.sources]
    except (OSError, ValueError, SyntaxError) as error:
        print(f"suite_inventory: {error}", file=sys.stderr)
        return 2
    if arguments.command == "collect":
        text = json.dumps(inventories[0], indent=1, sort_keys=True) + "\n"
    else:
        result = compare(*inventories)
        text = markdown(result)
        if arguments.json:
            Path(arguments.json).parent.mkdir(parents=True, exist_ok=True)
            Path(arguments.json).write_text(json.dumps(result, indent=1, sort_keys=True) + "\n")
        if arguments.summary and os.environ.get("GITHUB_STEP_SUMMARY"):
            with open(os.environ["GITHUB_STEP_SUMMARY"], "a") as stream:
                stream.write(text)
    if arguments.out:
        Path(arguments.out).parent.mkdir(parents=True, exist_ok=True)
        Path(arguments.out).write_text(text)
    else:
        print(text, end="")
    # Informational: a difference is something to read, never an exit code.
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
