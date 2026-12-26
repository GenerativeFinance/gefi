#!/usr/bin/env python3
"""Stable assertion identities and test mapping (#1610).

A lane report holds counts. This module gives each executed test case a stable identity, its outcome, and its place
in the declared test inventory (`suite_inventory.py`, #1224), so that "which assertions ran, and which did not" can be
answered per commit instead of "how many".

Identity (`ga1:`). The id is `ga1:` followed by the first 32 hex characters of the SHA-256 of the canonical JSON
array `[lane, group, file, path, ordinal]`:

- `lane` and `group`: the CI lane and the check (measured group) that ran the case, such as `python` and
  `python-ci-tests`;
- `file`: the repository-relative POSIX path of the test file;
- `path`: the titles from the outermost `describe`/suite (or unittest class) to the case. Each title is NFC-normalised,
  with runs of whitespace collapsed to one space and the ends stripped. Durations, line numbers, run ids and outcomes
  are never part of an identity;
- `ordinal`: 1 for the first case with this `[lane, group, file, path]` in source order, 2 for a repeat, and so on. A
  repeat is also reported as a `duplicate_identity` finding, because its identity depends on order (#1213 asks the
  owner whether titles must be unique).

The same case therefore has the same id from Vitest JSON and from node TAP, on every run, attempt and commit, until
its file, titles or position among same-named cases change. Renaming a `describe` block changes the ids under it.

Outcomes: `passed`, `failed`, `skipped`, `todo`. `compare()` adds `missing` for an expected id with no outcome. A
missing assertion is never counted as passed, and it is reported apart from a failed one.

Formats read (each fails closed on input it cannot attribute):

- `vitest-json`: `vitest --reporter=json` output, files made relative to `--root`;
- `node-tap`: `node --test --test-reporter=tap` output for ONE test file (`--file`). Node prints no file for a passing
  case, so TAP from several files cannot be attributed and is refused unless every case carries a `location`;
- `node-events`: the JSON lines `ci/web-cases.mjs` writes for a run over several files. Node ends each file's events with
  a summary that names the file, so a case belongs to the file that ran it, even when a shared helper registered it;
- `cargo-test`: `cargo test` output with one line per case. Cargo names the target, not the module's own file, so `file`
  is the target's root file (`src/lib.rs`, `tests/x.rs`) and `path` is the module path. A doc test names its own file;
- `unittest-verbose`: `unittest -v` progress lines (`test_x (module.Class.test_x) ... ok`), files resolved as
  `<--root>/<module path>.py`.

Usage, from platform/:

    python ci/intelligence/assertions.py extract --format vitest-json --input raw.json --lane typescript \\
        --group typescript-calc --root packages/calc --sha <40-hex> [--run-id N --run-attempt N --job J --repository R]
    python ci/intelligence/assertions.py compare --observed assertions.json --expected expected-ids.json

Stdlib only. Nothing here is read by `aggregate.py` or `Platform / Required`.
"""
import argparse
import hashlib
import json
from pathlib import Path, PurePosixPath
import re
import sys
import unicodedata

if __package__ in (None, ""):
    sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from intelligence import canonical, manifest  # noqa: E402

SCHEMA = "gefi-ci-assertions/v1"
ID_PREFIX = "ga1:"
ID = re.compile(r"ga1:[0-9a-f]{32}")
OUTCOMES = ("passed", "failed", "skipped", "todo")
FORMATS = ("vitest-json", "node-tap", "node-events", "cargo-test", "unittest-verbose")
VERDICTS = ("passed", "failed", "evidence_missing", "incomplete")
MAX_ASSERTIONS = 200_000
_CONTROL = re.compile(r"[\x00-\x1f\x7f]")


class AssertionInputError(ValueError):
    """Input that cannot be mapped to identities without guessing."""


def normalise_title(title):
    if not isinstance(title, str):
        raise AssertionInputError("title_not_string")
    text = " ".join(unicodedata.normalize("NFC", title).split())
    if not text or _CONTROL.search(text):
        raise AssertionInputError(f"title_invalid:{title!r}")
    return text


def identity(lane, group, file, path, ordinal=1):
    """The `ga1:` id of one case. Inputs are validated, not coerced."""
    for name, value in (("lane", lane), ("group", group)):
        if not isinstance(value, str) or not manifest._NAME.fullmatch(value):
            raise AssertionInputError(f"{name}_invalid")
    if not manifest.safe_path(file):
        raise AssertionInputError(f"file_invalid:{file!r}")
    if not isinstance(path, (list, tuple)) or not path:
        raise AssertionInputError("path_empty")
    titles = [normalise_title(title) for title in path]
    if type(ordinal) is not int or ordinal < 1:
        raise AssertionInputError("ordinal_invalid")
    return ID_PREFIX + hashlib.sha256(canonical.dumps([lane, group, file, titles, ordinal])).hexdigest()[:32]


def declared_id(file_records):
    """suite_inventory's declared id for each record of one file, in order (#1224 mapping).

    Node and Vitest: the case's own title, numbered `title #2` on a repeat within the file whatever its describe
    block. Python: `Class.test_method`.
    """
    seen, result = {}, []
    for record in file_records:
        if record["file"].endswith(".py"):
            result.append(".".join(record["path"][-2:]))
            continue
        title = record["path"][-1]
        seen[title] = seen.get(title, 0) + 1
        result.append(title if seen[title] == 1 else f"{title} #{seen[title]}")
    return result


def _records(lane, group, cases):
    """Records with ids and ordinals from (file, path, outcome) in source order, plus duplicate findings."""
    counts, records, findings = {}, [], []
    for file, path, outcome in cases:
        if outcome not in OUTCOMES:
            raise AssertionInputError(f"outcome_invalid:{outcome!r}")
        titles = [normalise_title(title) for title in path]
        key = (file, tuple(titles))
        counts[key] = counts.get(key, 0) + 1
        ordinal = counts[key]
        record = {"id": identity(lane, group, file, titles, ordinal), "file": file, "path": titles, "ordinal": ordinal,
                  "outcome": outcome}
        if ordinal == 2:
            findings.append({"code": "duplicate_identity", "file": file, "path": titles})
        records.append(record)
        if len(records) > MAX_ASSERTIONS:
            raise AssertionInputError("too_many_assertions")
    by_file = {}
    for record in records:
        by_file.setdefault(record["file"], []).append(record)
    for file_records in by_file.values():
        for record, declared in zip(file_records, declared_id(file_records)):
            record["declared"] = declared
    return records, findings


def _relative(path, root):
    """A repository-relative path for a tool-reported file under `root`, or AssertionInputError."""
    if not isinstance(path, str) or not path:
        raise AssertionInputError("file_missing")
    path = path.removeprefix("file://")
    pure = PurePosixPath(path)
    if pure.is_absolute():
        anchor = PurePosixPath(root.get("absolute") or "/nonexistent")
        try:
            pure = PurePosixPath(root["relative"]) / pure.relative_to(anchor)
        except ValueError as error:
            raise AssertionInputError(f"file_outside_root:{path}") from error
    else:
        pure = PurePosixPath(root["relative"]) / pure
    text = pure.as_posix()
    if not manifest.safe_path(text):
        raise AssertionInputError(f"file_invalid:{text}")
    return text


FILE_FAILURE = "(failure outside any test case)"
VITEST_STATUS = {"passed": "passed", "failed": "failed", "skipped": "skipped", "pending": "skipped",
                 "disabled": "skipped", "todo": "todo"}


def from_vitest(raw, root):
    """(file, path, outcome) cases from a Vitest JSON report."""
    try:
        report = canonical.strict_loads(raw)
    except canonical.CanonicalError as error:
        raise AssertionInputError(f"vitest_malformed:{error}") from error
    results = report.get("testResults") if isinstance(report, dict) else None
    if not isinstance(results, list):
        raise AssertionInputError("vitest_malformed:testResults")
    cases = []
    for result in results:
        if not isinstance(result, dict) or not isinstance(result.get("assertionResults"), list):
            raise AssertionInputError("vitest_malformed:assertionResults")
        file = _relative(result.get("name"), root)
        file_cases = []
        for item in result["assertionResults"]:
            if not isinstance(item, dict) or not isinstance(item.get("ancestorTitles"), list):
                raise AssertionInputError("vitest_malformed:assertion")
            status = VITEST_STATUS.get(item.get("status"))
            if status is None:
                raise AssertionInputError(f"vitest_status_unknown:{item.get('status')!r}")
            file_cases.append((file, [*item["ancestorTitles"], item.get("title")], status))
        if result.get("status") == "failed" and not any(outcome == "failed" for _, _, outcome in file_cases):
            # A file that failed outside any case (load error, hook) is one failed case, never zero cases.
            file_cases.append((file, [FILE_FAILURE], "failed"))
        cases.extend(file_cases)
    return cases


_TAP_SUBTEST = re.compile(r"^(?P<indent>(?: {4})*)# Subtest: (?P<name>.*)$")
_TAP_POINT = re.compile(r"^(?P<indent>(?: {4})*)(?P<not>not )?ok \d+ - (?P<rest>.*)$")
_TAP_DIRECTIVE = re.compile(r"^(?P<name>(?:[^\\#]|\\.)*?)(?: # (?P<directive>SKIP|TODO)\b.*)?$", re.IGNORECASE)
_TAP_LOCATION = re.compile(r"^\s+location: '(?P<file>.+?):\d+:\d+'$")
_TAP_BAIL = re.compile(r"^\s*Bail out!")


_TAP_ESCAPE = re.compile(r"\\\\([ntrvf])|\\\\|\\(.)")


def _unescape_tap(text):
    """Undo node:test's TAP escaping: `\\t` (and n, r, v, f) is that whitespace, `\\\\` a backslash, `\\#` a hash.

    Node escapes the control character first and then every backslash, so a title holding a real backslash followed by
    `t` prints the same as one holding a tab. Both read as whitespace here; titles are whitespace-normalised anyway.
    """
    return _TAP_ESCAPE.sub(lambda m: " " if m.group(1) else "\\" if m.group(2) is None else m.group(2), text)


def from_node_tap(text, root, file=None):
    """(file, path, outcome) cases from node:test TAP. A suite (a point with nested points) is not a case."""
    if not isinstance(text, str) or "TAP version" not in text:
        raise AssertionInputError("tap_malformed:no_header")
    lines = text.splitlines()
    open_names = {}  # depth -> current subtest name
    had_children = {}  # depth -> whether a deeper point closed under the open subtest at that depth
    points, failed_suites, top_points, plan = [], [], 0, None
    for index, line in enumerate(lines):
        if re.fullmatch(r"1\.\.\d+", line):
            plan = int(line[3:])
            continue
        if _TAP_BAIL.match(line):
            raise AssertionInputError("tap_bail_out")
        sub = _TAP_SUBTEST.match(line)
        if sub:
            depth = len(sub["indent"]) // 4
            open_names[depth] = _unescape_tap(sub["name"])
            had_children[depth] = False
            for deeper in [d for d in open_names if d > depth]:
                open_names.pop(deeper)
                had_children.pop(deeper, None)
            continue
        point = _TAP_POINT.match(line)
        if not point:
            continue
        depth = len(point["indent"]) // 4
        parsed = _TAP_DIRECTIVE.match(point["rest"])
        name = _unescape_tap(parsed["name"])
        if open_names.get(depth) != name:
            raise AssertionInputError(f"tap_malformed:unannounced_point:{name}")
        path = [open_names[d] for d in range(depth + 1)]
        if any(d not in open_names for d in range(depth + 1)):
            raise AssertionInputError("tap_malformed:nesting")
        is_suite = had_children.get(depth, False)
        if depth > 0:
            had_children[depth - 1] = True
        location = None
        for follow in lines[index + 1:index + 40]:
            if _TAP_SUBTEST.match(follow) or _TAP_POINT.match(follow):
                break
            found = _TAP_LOCATION.match(follow)
            if found:
                location = found["file"]
                break
        directive = (parsed["directive"] or "").upper()
        outcome = "failed" if point["not"] and directive != "TODO" else {"SKIP": "skipped", "TODO": "todo"}.get(directive, "passed")
        if depth == 0:
            top_points += 1
        if not is_suite:
            points.append((path, outcome, location))
        elif outcome == "failed":
            failed_suites.append((path, location))
        open_names.pop(depth, None)
        had_children.pop(depth, None)
    if open_names or plan is None or plan != top_points:
        raise AssertionInputError("tap_truncated")
    for path, location in failed_suites:
        # A suite that failed with no failed case under it (a hook, a load error) is one failed case.
        if not any(outcome == "failed" and case[:len(path)] == path for case, outcome, _ in points):
            points.append((path, "failed", location))
    cases = []
    for path, outcome, location in points:
        if file is not None:
            resolved = _relative(file, root)
            if location is not None and _relative(location, root) != resolved:
                raise AssertionInputError(f"tap_location_mismatch:{location}")
        elif location is not None:
            resolved = _relative(location, root)
        else:
            raise AssertionInputError("tap_file_unattributed: pass --file for single-file TAP")
        cases.append((resolved, path, outcome))
    return cases


_EVENT_FIELDS = {"start": {"kind", "file", "nesting", "name", "suite", "skip", "todo"}, "summary": {"kind", "file", "tests"}}
_EVENT_FIELDS["pass"] = _EVENT_FIELDS["fail"] = _EVENT_FIELDS["start"]


def _events(text):
    for line in text.splitlines():
        try:
            row = canonical.strict_loads(line.encode("utf-8"))
        except canonical.CanonicalError as error:
            raise AssertionInputError("events_malformed") from error
        if not isinstance(row, dict) or not isinstance(row.get("kind"), str) or set(row) != _EVENT_FIELDS.get(row["kind"]) \
                or not isinstance(row["file"], (str, type(None))):
            raise AssertionInputError("events_malformed")
        if row["kind"] == "summary":
            valid = type(row["tests"]) is int and row["tests"] >= 0
        else:
            valid = type(row["nesting"]) is int and row["nesting"] >= 0 and isinstance(row["name"], str) \
                and all(type(row[key]) is bool for key in ("suite", "skip", "todo"))
        if not valid:
            raise AssertionInputError("events_malformed")
        yield row


def from_node_events(text, root):
    """(file, path, outcome) cases from `ci/web-cases.mjs`, where a file's summary closes that file's events."""
    cases, pending, open_names, seen_files, total, tests = [], [], [], set(), None, 0

    def close(file, declared=None):
        """Give the events since the previous file to `file`."""
        nonlocal pending, tests
        if open_names:
            raise AssertionInputError("events_truncated:open_test")
        if file in seen_files:
            raise AssertionInputError(f"events_repeated_file:{file}")
        seen_files.add(file)
        counted = [(path, outcome) for path, outcome, suite in pending if not suite]
        if declared is not None and len(counted) != declared:
            raise AssertionInputError(f"events_count_mismatch:{file}")
        tests += len(counted)
        for path, outcome, suite in pending:
            # A suite that failed with no failed case under it (a hook, for example) is one failed case.
            if suite and outcome == "failed" and not any(result == "failed" and case[:len(path)] == path for case, result in counted):
                counted.append((path, "failed"))
        cases.extend((_relative(file, root), path, outcome) for path, outcome in counted)
        pending = []

    last = None  # the file-level event of a file that ended without a summary
    for row in _events(text):
        if total is not None:
            raise AssertionInputError("events_malformed:after_total")
        if last is not None and not (row["kind"] == "summary" and row["file"] == last):
            close(last)
        last = None
        if row["kind"] == "summary":
            if row["file"] is None:
                if pending or open_names:
                    raise AssertionInputError("events_unattributed")
                total = row["tests"]
            else:
                close(row["file"], row["tests"])
            continue
        depth = row["nesting"]
        if row["kind"] == "start":
            if depth != len(open_names):
                raise AssertionInputError("events_malformed:nesting")
            open_names.append(row["name"])
            continue
        if depth != len(open_names) - 1 or open_names[-1] != row["name"]:
            raise AssertionInputError("events_malformed:unannounced_result")
        outcome = "todo" if row["todo"] else "failed" if row["kind"] == "fail" else "skipped" if row["skip"] else "passed"
        pending.append((list(open_names), outcome, row["suite"]))
        open_names.pop()
        if depth == 0 and row["name"] == row["file"]:
            last = row["file"]  # Node reports a file that crashed or declared no test under the file's own name
    if total is None:
        raise AssertionInputError("events_truncated:no_total")
    if total != tests:
        raise AssertionInputError("events_count_mismatch:total")
    return cases


_ANSI = re.compile(r"\x1b\[[0-9;]*m")
_CARGO_TARGET = re.compile(r"^\s+Running (?:unittests )?(?P<file>[^\s`]+) \(.*\)$")
_CARGO_DOCS = re.compile(r"^\s+Doc-tests \S+$")
_CARGO_OPEN = re.compile(r"^running (?P<n>\d+) tests?$")
_CARGO_CASE = re.compile(r"^test (?P<name>.+?)(?: - should panic)? \.\.\. (?P<word>ok|FAILED|ignored)(?:, .*)?$")
_CARGO_RESULT = re.compile(r"^test result: (?P<word>ok|FAILED)\. (?P<passed>\d+) passed; (?P<failed>\d+) failed; (?P<ignored>\d+) ignored;")
_CARGO_DOC_CASE = re.compile(r"^(?P<file>\S+) - (?P<item>.*?) ?\(line \d+\)(?: - .+)?$")
CARGO_OUTCOME = {"ok": "passed", "FAILED": "failed", "ignored": "skipped"}


def from_cargo(text, root):
    """(file, path, outcome) cases from `cargo test`. Each target's cases must equal its own result line."""
    cases, target, block, expected, listing, results = [], None, None, 0, False, 0
    for line in _ANSI.sub("", text).splitlines():
        if block is None:
            if (match := _CARGO_TARGET.match(line)):
                target = match["file"]
            elif _CARGO_DOCS.match(line):
                target = ""
            elif (match := _CARGO_OPEN.match(line)):
                if target is None:
                    raise AssertionInputError("cargo_target_missing")
                block, expected, listing = [], int(match["n"]), True
            elif _CARGO_RESULT.match(line):
                raise AssertionInputError("cargo_malformed:unannounced_result")
            continue
        if line == "failures:":
            listing = False  # captured output of failed cases follows, and it can hold any text
        elif listing and (match := _CARGO_CASE.match(line)):
            if target:
                file, path = target, match["name"].split("::")
            else:
                doc = _CARGO_DOC_CASE.match(match["name"])
                if not doc:
                    raise AssertionInputError("cargo_malformed:doc_test")
                file, path = doc["file"], ["(doc test)", *(doc["item"].split("::") if doc["item"] else ())]
            block.append((_relative(file, root), path, CARGO_OUTCOME[match["word"]]))
        elif (match := _CARGO_RESULT.match(line)):
            outcomes = [outcome for _, _, outcome in block]
            if len(block) != expected or any(outcomes.count(key) != int(match[group]) for key, group in
                                             (("passed", "passed"), ("failed", "failed"), ("skipped", "ignored"))):
                raise AssertionInputError("cargo_count_mismatch")
            cases.extend(block)
            target, block, results = None, None, results + 1
    if block is not None or not results:
        raise AssertionInputError("cargo_truncated")
    return cases


_UNITTEST = re.compile(r"^(?P<sub>  )?(?P<method>\w+) \((?P<qualified>[\w.]+)\)(?P<params>(?: \[[^\]]*\])?(?: \(.*?\))?)"
                       r"(?: \.\.\. (?P<rest>.*))?$")
_UNITTEST_RESULT = re.compile(r"^(?P<word>ok|FAIL|ERROR|expected failure|unexpected success|skipped(?: .*)?)$")
_UNITTEST_RAN = re.compile(r"^Ran (?P<n>\d+) tests? in \d+(?:\.\d+)?s$")
_UNITTEST_FINAL = re.compile(r"^(?P<status>OK|FAILED|NO TESTS RAN)(?: \((?P<counts>[^()]*)\))?$")
UNITTEST_OUTCOME = {"ok": "passed", "FAIL": "failed", "ERROR": "failed", "unexpected success": "failed",
                    "expected failure": "skipped", "skipped": "skipped"}
# Result word -> the trailer category unittest counts it under ("ok" is not counted there).
UNITTEST_CATEGORY = {"FAIL": "failures", "ERROR": "errors", "unexpected success": "unexpected successes",
                     "skipped": "skipped", "expected failure": "expected failures"}
UNITTEST_FIXTURES = ("setUpClass", "tearDownClass", "setUpModule", "tearDownModule")
IMPORT_FAILURE = "(module failed to import)"


def _unittest_word(text):
    found = _UNITTEST_RESULT.match(text.strip())
    if not found:
        return None
    return "skipped" if found["word"].startswith("skipped") else found["word"]


def _unittest_trailer(lines):
    """(index of the `Ran N tests` line, N, category counts) from the end of the output, or None if it is not there.

    The trailer is written after every test has finished, so nothing a test prints can come after it.
    """
    end = len(lines)
    while end and not lines[end - 1].strip():
        end -= 1
    if end < 2:
        return None
    final = _UNITTEST_FINAL.match(lines[end - 1].strip())
    if not final:
        return None
    index = end - 2
    while index >= 0 and not lines[index].strip():
        index -= 1
    ran = _UNITTEST_RAN.match(lines[index].strip()) if index >= 0 else None
    if not ran:
        return None
    counts = dict.fromkeys(UNITTEST_CATEGORY.values(), 0)
    for part in filter(None, (final["counts"] or "").split(", ")):
        key, _, value = part.partition("=")
        if key not in counts or not value.isdigit():
            raise AssertionInputError(f"unittest_malformed:trailer:{part}")
        counts[key] = int(value)
    return index, int(ran["n"]), counts


def from_unittest(text, root):
    """(file, path, outcome) cases from `unittest -v` output (Python 3.12 format).

    Read: one case per test method, a docstring's first line printed under its header, a test's own output before
    its result word, subtests (indented lines under the parent; the parent is failed if any subtest failed, skipped
    if any was skipped), class and module fixture errors (`setUpClass (module.Class) ... ERROR`) as failed cases
    `[Class, setUpClass]`, and a module that failed to import (`unittest.loader._FailedTest`) as one failed case.

    Refused, never guessed: output without unittest's closing `Ran N tests` and `OK`/`FAILED (...)` lines, a case
    with no result, an unqualified name, and any disagreement between the cases read here and that trailer, either
    in the number of tests run or in any count (failures, errors, skipped, expected failures, unexpected successes).
    A test that prints a result word itself is caught by that comparison.
    """
    if not isinstance(text, str):
        raise AssertionInputError("unittest_malformed")
    lines = text.splitlines()
    trailer = _unittest_trailer(lines)
    progress = lines if trailer is None else lines[:trailer[0]]
    cases, events, methods = [], dict.fromkeys(UNITTEST_CATEGORY.values(), 0), 0
    parent = None      # {"file", "path", "words", "awaiting", "key"} of the open top-level case
    target = None      # the case or subtest whose result word is still expected
    doc_for = None     # the case or subtest whose docstring line comes next

    def close():
        nonlocal parent, target
        if parent is None:
            return
        if target is not None or not parent["words"]:
            raise AssertionInputError(f"unittest_truncated:{'.'.join(parent['path'])}")
        outcomes = {UNITTEST_OUTCOME[word] for word in parent["words"]}
        outcome = "failed" if "failed" in outcomes else "skipped" if "skipped" in outcomes else "passed"
        cases.append((parent["file"], parent["path"], outcome))
        parent, target = None, None

    def apply(entry, rest):
        nonlocal target
        word = _unittest_word(rest) if rest.strip() else None
        if word is None:
            target = entry     # its own output, or subtests, come before the result
            return
        if word in UNITTEST_CATEGORY:
            events[UNITTEST_CATEGORY[word]] += 1
        parent["words"].append(word)
        target = None

    for line in progress:
        if doc_for is not None:
            entry, doc_for = doc_for, None
            if line.endswith(" ..."):
                apply(entry, "")
            elif " ... " in line:
                apply(entry, line.split(" ... ", 1)[1])
            else:
                raise AssertionInputError(f"unittest_malformed:docstring:{'.'.join(parent['path'])}")
            continue
        match = _UNITTEST.match(line)
        if match and match["sub"]:
            if parent is None or match["method"] != parent["path"][-1] or match["qualified"] != parent["key"] \
                    or not match["params"]:
                raise AssertionInputError(f"unittest_malformed:subtest:{match['qualified']}")
            entry = {"subtest": True}
            if match["rest"] is None:
                doc_for = entry
            else:
                apply(entry, match["rest"])
            continue
        if match and not match["params"]:
            close()
            method, qualified, parts = match["method"], match["qualified"], match["qualified"].split(".")
            if method in UNITTEST_FIXTURES:
                if method.endswith("Module"):
                    file, path = _relative("/".join(parts) + ".py", root), [method]
                elif len(parts) >= 2:
                    file, path = _relative("/".join(parts[:-1]) + ".py", root), [parts[-1], method]
                else:
                    raise AssertionInputError(f"unittest_unqualified:{qualified}")
                parent = {"file": file, "path": path, "words": [], "key": qualified}
                apply(parent, match["rest"] or "")
                if parent["words"]:
                    close()
                continue
            if qualified == f"unittest.loader._FailedTest.{method}":
                file, path = _relative(method + ".py", root), [IMPORT_FAILURE]
            elif len(parts) < 3 or parts[-1] != method:
                raise AssertionInputError(f"unittest_unqualified:{qualified}")
            else:
                file, path = _relative("/".join(parts[:-2]) + ".py", root), parts[-2:]
            methods += 1
            parent = {"file": file, "path": path, "words": [], "key": qualified}
            if match["rest"] is None:
                doc_for = parent
            else:
                apply(parent, match["rest"])
            continue
        if target is not None and _unittest_word(line) is not None:
            apply(target, line)
    if doc_for is not None:
        raise AssertionInputError(f"unittest_truncated:{'.'.join(parent['path'])}")
    close()
    if trailer is None:
        raise AssertionInputError("unittest_truncated:no_trailer")
    _, ran, counts = trailer
    if ran != methods:
        raise AssertionInputError(f"unittest_count_mismatch:ran:{ran}!={methods}")
    for key in counts:
        if counts[key] != events[key]:
            raise AssertionInputError(f"unittest_count_mismatch:{key}:{counts[key]}!={events[key]}")
    return cases


def extract(raw, form, lane, group, attribution, root_relative, root_absolute=None, file=None):
    """The `gefi-ci-assertions/v1` document for one raw report. Raises AssertionInputError or AttributionError."""
    problem = manifest.attribution_error(attribution)
    if problem:
        raise manifest.AttributionError(problem)
    if form not in FORMATS:
        raise AssertionInputError(f"format_unknown:{form}")
    root = {"relative": root_relative, "absolute": root_absolute}
    if not isinstance(root_relative, str) or (root_relative not in ("", ".") and not manifest.safe_path(root_relative)):
        raise AssertionInputError("root_invalid")
    root["relative"] = "" if root_relative in ("", ".") else root_relative
    data = raw if isinstance(raw, bytes) else raw.encode("utf-8")
    try:
        text = data.decode("utf-8")
    except UnicodeDecodeError as error:
        raise AssertionInputError("input_not_utf8") from error
    if form == "vitest-json":
        cases = from_vitest(data, root)
    elif form == "node-tap":
        cases = from_node_tap(text, root, file)
    elif form == "node-events":
        cases = from_node_events(text, root)
    elif form == "cargo-test":
        cases = from_cargo(text, root)
    else:
        cases = from_unittest(text, root)
    records, findings = _records(lane, group, cases)
    return {"schema": SCHEMA, "lane": lane, "group": group, "attribution": dict(attribution),
            "source": {"format": form, "sha256": hashlib.sha256(data).hexdigest(), "bytes": len(data)},
            "assertions": sorted(records, key=lambda r: r["id"]), "findings": findings}


def compare(document, expected_ids=None):
    """Outcome per expected id, with missing apart from failed. Without `expected_ids`, the observed ids are expected.

    Verdict: `failed` if any case failed; else `evidence_missing` if an expected id has no outcome or nothing ran;
    else `incomplete` if an expected case was skipped or todo; else `passed`.
    """
    observed = {}
    for record in document["assertions"]:
        value, outcome = record["id"], record["outcome"]
        if not isinstance(value, str) or not ID.fullmatch(value):
            raise AssertionInputError("observed_id_invalid")
        if not isinstance(outcome, str) or outcome not in OUTCOMES:
            raise AssertionInputError("observed_outcome_invalid")
        if value in observed:
            raise AssertionInputError("observed_id_conflict" if observed[value] != outcome else "observed_id_duplicate")
        observed[value] = outcome
    supplied = list(observed) if expected_ids is None else list(expected_ids)
    if any(not isinstance(value, str) or not ID.fullmatch(value) for value in supplied):
        raise AssertionInputError("expected_id_invalid")
    expected = sorted(set(supplied))
    result = {outcome: [] for outcome in (*OUTCOMES, "missing")}
    for value in expected:
        result[observed.get(value, "missing")].append(value)
    result["unexpected"] = sorted(set(observed) - set(expected))
    result["failed"] = sorted(set(result["failed"]) | {i for i in result["unexpected"] if observed[i] == "failed"})
    if result["failed"]:
        verdict = "failed"
    elif result["missing"] or not observed or not expected:  # an empty expected list shows nothing
        verdict = "evidence_missing"
    elif result["skipped"] or result["todo"]:
        verdict = "incomplete"
    else:
        verdict = "passed"
    return {"verdict": verdict, **result}


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    sub = parser.add_subparsers(dest="command", required=True)
    ex = sub.add_parser("extract")
    ex.add_argument("--format", required=True, choices=FORMATS)
    ex.add_argument("--input", required=True)
    ex.add_argument("--lane", required=True)
    ex.add_argument("--group", required=True)
    ex.add_argument("--root", required=True, help="repository-relative directory test files are relative to")
    ex.add_argument("--absolute-root", help="absolute path of --root, for tools that print absolute paths")
    ex.add_argument("--file", help="node-tap: the one test file the TAP is for, relative to --root")
    ex.add_argument("--out")
    for name in ("sha", "repository", "run-id", "job", "job-id"):
        ex.add_argument(f"--{name}", required=name in ("sha", "repository", "run-id", "job"))
    ex.add_argument("--run-attempt", type=int, required=True)
    cmp_ = sub.add_parser("compare")
    cmp_.add_argument("--observed", required=True)
    cmp_.add_argument("--expected", help="JSON array of ga1: ids")
    args = parser.parse_args(argv)
    if args.command == "extract":
        attribution = {"repository": args.repository, "sha": args.sha, "run_id": args.run_id,
                       "run_attempt": args.run_attempt, "job": args.job, "job_id": args.job_id}
        try:
            document = extract(Path(args.input).read_bytes(), args.format, args.lane, args.group, attribution,
                               args.root, args.absolute_root, args.file)
        except (OSError, ValueError) as error:
            print(json.dumps({"written": False, "error": str(error)}))
            return 2
        text = json.dumps(document, indent=2, sort_keys=True, ensure_ascii=False) + "\n"
        if args.out:
            Path(args.out).write_text(text)
        else:
            sys.stdout.write(text)
        return 0
    try:
        document = canonical.strict_loads(Path(args.observed).read_bytes())
        if not isinstance(document, dict) or document.get("schema") != SCHEMA or not isinstance(document.get("assertions"), list):
            raise AssertionInputError("observed_not_assertions_v1")
        expected = canonical.strict_loads(Path(args.expected).read_bytes()) if args.expected else None
        if expected is not None and not isinstance(expected, list):
            raise AssertionInputError("expected_not_array")
        result = compare(document, expected)
    except (OSError, ValueError) as error:
        print(json.dumps({"verdict": "malformed", "error": str(error)}))
        return 2
    print(json.dumps(result, indent=2, sort_keys=True))
    return {"passed": 0, "failed": 1, "evidence_missing": 3, "incomplete": 4}[result["verdict"]]


if __name__ == "__main__":
    raise SystemExit(main())
