#!/usr/bin/env python3
"""Informational test inventory: the test files and declared tests a change removes, renames or stops collecting.

A lane report holds counts only, so a deleted test lowers `collected` and `passed` together and the report stays
consistent and green. Nothing compares one revision's tests with another's. This tool does, without a checked-in list of
test names (which every pull request that adds a test would have to edit): it reads two trees and lists, per measured
group,

- test files that are gone, renamed, or still in the tree but no longer selected by any measured group;
- declared tests that are gone from a file that is still collected.

Additions are counted, never listed: they are the normal case. The result is a review aid. `diff` exits 0 whatever it
finds, and nothing here is read by `Platform / Required`.

Everything is read statically; no test, producer or `run.py` is imported or executed, so a base revision needs no
checkout and no installed dependencies. Each tree is described by its OWN files, so a change that deselects a test
(a narrower pattern, a new exclude, a suite dropped from a list) shows up as a removal:

- `ci/run.py`, parsed with `ast`: the `groups` and `pinned` tables of `python_tests()`, `POSTGRES_FIXTURES`,
  `FINANCIAL_HELPER_SUITES`, the Vitest package loop of `typescript()` with its `--exclude` arguments, the manifest
  loop of `rust()`, and every other test file a lane function names (group `<function>:<file>`);
- `apps/web/package.json`: the globs of the web package's `test` script (group `web-tests`).

Test identities are declarations, not executions:

- Python: `Class.test_method` for classes that unittest would load. A method inherited from a class in another module
  and a test generated at import time are not seen.
- Node and Vitest: the string title of each `test(...)`/`it(...)`, including `.each(...)`/`.skipIf(...)` forms; a
  repeated title is numbered. `describe` nesting is ignored, so moving a test between blocks is not a removal, and a
  title built in a loop counts once.
- Rust: the function after `#[test]` or `#[<runtime>::test]`.

Not inventoried: the Python and TypeScript suites the financial conformance run selects for itself
(`financial-python`, `financial-typescript`) and the research lane, which have no test files of their own here.

Usage, from platform/ (BASE and HEAD are each an inventory JSON file, a checkout directory, or a git revision):

    python ci/suite_inventory.py diff HEAD^1 HEAD            # Markdown on stdout
    python ci/suite_inventory.py diff base.json head.json --out summary.md --json diff.json
    python ci/suite_inventory.py collect HEAD --out head.json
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

SCHEMA = "gefi-test-inventory-v1"
ROOT = Path(__file__).resolve().parents[1]
NODE_TEST = re.compile(r"[^/]+\.(?:test|spec)\.[cm]?[jt]sx?$")
PYTHON_TEST = re.compile(r"test_[^/]*\.py$")
# A test file a lane function names outright: "review.test.mts", "src/zk-verifier.integration.test.ts", "test_x.py".
NAMED_SUITE = re.compile(r"(?:[\w.@-]+/)*(?:[\w-][\w.-]*\.(?:test|spec)\.[cm]?[jt]sx?|test_\w+\.py)")
SKIPPED_DIRECTORIES = {".git", "node_modules", "target", "dist", ".next", ".open-next", "__pycache__", "ci-results", ".venv"}
LISTED = 20  # Test names listed per file before "and N more": the summary is read, not parsed.


class Tree:
    """The files under platform/ of a checkout directory or of a git revision, read as text."""

    def __init__(self, label, paths, read):
        self.label, self.paths, self._read, self._cache = label, sorted(paths), read, {}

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
        return cls(str(root), paths, lambda path: (platform / path).read_text(encoding="utf-8", errors="replace"))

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
    return bool(path in ("ci/run.py", "apps/web/package.json") or path.endswith(".rs")
                or NODE_TEST.fullmatch(name) or PYTHON_TEST.fullmatch(name))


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
    found = {"python": [], "postgres": {}, "helpers": (), "packages": [], "rust": [], "named": [], "notes": []}
    module = ast.parse(source)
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
    attempt("POSTGRES_FIXTURES and FINANCIAL_HELPER_SUITES", tables)

    def python():
        assigned = {node.targets[0].id: _value(node.value) for node in ast.walk(functions["python_tests"])
                    if isinstance(node, ast.Assign) and isinstance(node.targets[0], ast.Name)
                    and node.targets[0].id in ("groups", "pinned")}
        # run_python_suite(folder, pattern, extra_paths=(), exclude=()): import paths do not select tests.
        found["python"] += [(name, folder, pattern, tuple(rest[1]) if len(rest) > 1 else ())
                            for name, folder, pattern, *rest in assigned["groups"]]
        found["python"] += [(name, folder, "test_*.py", ()) for name, folder, *_ in assigned.get("pinned", ())]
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


def collect(tree):
    """{"groups": {group: {file: [declared tests]}}, "unassigned": [test-like files no group selects], "notes": [...]}."""
    def read(path):
        if path not in tree.paths:
            raise KeyError(path)
        return tree.text(path)
    runner = runner_groups(tree.text("ci/run.py"), read)
    notes = list(runner["notes"])
    available = set(tree.paths)

    def tests(path):
        try:
            text = tree.text(path)
            return python_ids(text) if path.endswith(".py") else rust_ids(text) if path.endswith(".rs") else node_ids(text)
        except SyntaxError:
            notes.append(f"{path}: not parsed; listed with no declared tests")
            return []

    groups = {}

    def add(group, paths):
        groups.setdefault(group, {}).update({path: tests(path) for path in sorted(paths)})

    for name, folder, pattern, exclude in runner["python"]:
        # unittest discovery: the pattern is matched on the file name, and only packages are entered.
        packages = {folder}
        for path in tree.paths:
            if path.endswith("/__init__.py") and path.startswith(folder + "/"):
                packages.add(path.rsplit("/", 1)[0])
        entered = {package for package in packages
                   if all(package[:at] in packages for at in range(len(folder), len(package)) if package[at] == "/")}
        add(name, [path for path in tree.paths if path.rsplit("/", 1)[0] in entered
                   and fnmatch.fnmatch(path.rsplit("/", 1)[-1], pattern)
                   and not any(fnmatch.fnmatch(path.rsplit("/", 1)[-1], rule) for rule in exclude)])
    for package, excluded in runner["packages"]:
        folder = next((f"{parent}/{package}" for parent in ("apps", "packages") if f"{parent}/{package}/package.json" in available), None)
        if folder is None:
            notes.append(f"typescript-{package}: no package folder found")
            continue
        if any(path.startswith(f"{folder}/vitest.config.") for path in tree.paths):
            notes.append(f"typescript-{package}: has a vitest.config; Vitest's default include is assumed")
        add(f"typescript-{package}", [path for path in tree.paths if path.startswith(folder + "/") and NODE_TEST.fullmatch(path.rsplit("/", 1)[-1])
                                      and not any(fnmatch.fnmatch(path[len(folder) + 1:], rule) for rule in excluded)])
    for name, suite in runner["postgres"].items():
        add(name, [path for path in (f"packages/db/{suite}",) if path in available])
    for name in runner["helpers"]:
        add(f"{name}-tests", [path for path in (f"ci/tests/{name}.test.mts",) if path in available])
    for function, suite in runner["named"]:
        add(f"{function}:{suite}", [path for path in tree.paths if path == suite or path.endswith("/" + suite)])
    try:
        script = shlex.split(json.loads(tree.text("apps/web/package.json"))["scripts"]["test"])
        patterns = [_glob("apps/web/" + token) for token in script[script.index("--test") + 1:] if not token.startswith("-")]
        add("web-tests", [path for path in tree.paths if any(pattern.fullmatch(path) for pattern in patterns)])
    except (KeyError, ValueError, OSError, subprocess.CalledProcessError):
        notes.append("web-tests: apps/web/package.json has no readable `test` script")
    for service, manifest in runner["rust"]:
        folder = manifest.rsplit("/", 1)[0]
        declared = {path: tests(path) for path in tree.paths if path.startswith(folder + "/") and path.endswith(".rs")}
        groups.setdefault(f"{service}-tests", {}).update({path: names for path, names in declared.items() if names})

    assigned = {path for files in groups.values() for path in files}
    unassigned = [path for path in tree.paths if path not in assigned
                  and (NODE_TEST.fullmatch(path.rsplit("/", 1)[-1]) or PYTHON_TEST.fullmatch(path.rsplit("/", 1)[-1]))]
    return {"schema": SCHEMA, "source": tree.label, "groups": {name: groups[name] for name in sorted(groups)},
            "unassigned": unassigned, "notes": notes}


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
        groups[group] = entry

    def paths(key, field="path", only=lambda item: True):
        return {item[field] for entry in groups.values() for item in entry[key] if only(item)}

    removed_tests = {(path, name) for entry in groups.values() for path, change in entry["removed_tests"].items() for name in change["removed"]}
    removed_tests |= {(item["from"], name) for entry in groups.values() for item in entry["renamed_files"] for name in item["removed"]}
    totals = {"groups": len(base["groups"]), "groups_changed": sum(1 for entry in groups.values() if _changed(entry)),
              "removed_files": len(paths("removed_files")), "renamed_files": len(paths("renamed_files", "from")),
              "uncollected_files": len(paths("uncollected_files") | paths("renamed_files", "from", lambda item: not item["groups"])),
              "moved_files": len(paths("moved_files")), "removed_tests": len(removed_tests), "removed_groups": len(removed_groups),
              "head_files": len(owners), "head_tests": sum(len(tests) for files in head["groups"].values() for tests in files.values())}
    return {"schema": SCHEMA, "base": base["source"], "head": head["source"], "totals": totals, "groups": groups,
            "removed_groups": removed_groups, "added_groups": sorted(set(head["groups"]) - set(base["groups"])),
            "notes": sorted(set(base["notes"]) | set(head["notes"]))}


def _changed(entry):
    return not entry["defined"] or any(entry[key] for key in ("removed_files", "renamed_files", "uncollected_files", "moved_files", "removed_tests"))


def markdown(result):
    totals = result["totals"]
    lines = ["## Test inventory (informational)", "",
             f"Base `{result['base']}`, head `{result['head']}`. Read from test declarations without running them; "
             "this never changes a required result.", ""]
    flagged = [f"{totals[key]} {text}" for key, text in (
        ("removed_files", "test file(s) removed"), ("renamed_files", "renamed or moved"),
        ("uncollected_files", "no longer collected by a measured group"), ("moved_files", "now collected by another group"),
        ("removed_tests", "declared test(s) removed"), ("removed_groups", "measured group(s) no longer defined")) if totals[key]]
    if not flagged:
        lines.append(f"**No test file or declared test was removed, renamed or deselected** in {totals['groups']} measured "
                     f"groups ({totals['head_files']} files, {totals['head_tests']} declared tests at head).")
    else:
        lines += [f"**{'; '.join(flagged)}** in {totals['groups_changed']} of {totals['groups']} measured groups. "
                  "Each is a difference to review, not necessarily a regression.", "",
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
    if result["added_groups"]:
        lines += ["", f"New groups at head: {', '.join(result['added_groups'])}."]
    if result["notes"]:
        lines += ["", "Notes:", *(f"- {note}" for note in result["notes"])]
    return "\n".join(lines) + "\n"


def _names(names, prefix):
    if not names:
        return ""
    more = f" and {len(names) - LISTED} more" if len(names) > LISTED else ""
    return prefix + ", ".join(f"`{name.replace('`', chr(39))}`" for name in names[:LISTED]) + more


def load(source, repository=ROOT.parent):
    """An inventory from a JSON file, a checkout directory or a git revision of `repository`."""
    path = Path(source)
    if path.is_file():
        inventory = json.loads(path.read_text())
        if not isinstance(inventory, dict) or inventory.get("schema") != SCHEMA:
            raise ValueError(f"{source} is not a {SCHEMA} inventory")
        return inventory
    return collect(Tree.directory(path) if path.is_dir() else Tree.revision(source, repository))


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    commands = parser.add_subparsers(dest="command", required=True)
    for name in ("collect", "diff"):
        command = commands.add_parser(name)
        command.add_argument("sources", nargs=1 if name == "collect" else 2, metavar="SOURCE",
                             help="inventory JSON file, checkout directory, or git revision")
        command.add_argument("--repo", default=ROOT.parent, help="repository that git revisions are read from")
        command.add_argument("--out", help="write the inventory (collect) or the Markdown summary (diff) here instead of stdout")
    commands.choices["diff"].add_argument("--json", help="also write the structured difference here")
    commands.choices["diff"].add_argument("--summary", action="store_true", help="also append the Markdown to $GITHUB_STEP_SUMMARY")
    arguments = parser.parse_args(argv)
    try:
        inventories = [load(source, arguments.repo) for source in arguments.sources]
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
