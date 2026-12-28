"""First-failure extraction for canonical CI (#967).

Each helper reads one kind of tool output and returns the first real failure it can name, as
`{"test_id", "file", "line", "message"}` (any field may be None), or None when the output names none. The
runner attaches the result to the failing check and writes the lane's first one to `first-failure.json`;
`aggregate.py` copies it into `required.json`. Nothing here decides whether a check passed.

Stdlib only.
"""
import json
import os
from pathlib import Path
import re

ROOT = Path(__file__).resolve().parents[1]
REPOSITORY = ROOT.parent
MESSAGE_LIMIT = 500
_ANSI = re.compile(r"\x1b\[[0-9;]*m")
_TSC = re.compile(r"^(?:##\[error\])?(?P<file>[^\s()]+\.(?:[cm]?tsx?|[cm]?jsx?))\((?P<line>\d+),(?P<column>\d+)\): error (?P<code>TS\d+): (?P<message>.*)$")
_TAP_NOT_OK = re.compile(r"^(?P<indent>\s*)not ok \d+ - (?P<name>.*?)(?:\s+#\s.*)?$")
_TAP_FIELD = re.compile(r"^\s+(?P<key>error|location|failureType):\s*(?P<value>.*)$")
_YAML_BLOCK = re.compile(r"[|>][-+]?")
_UNITTEST = re.compile(r"^(?P<kind>FAIL|ERROR): (?P<test>\S+) \((?P<where>[^)]+)\)")
_LOCATION = re.compile(r"^(?:file://)?(?P<path>.+?):(?P<line>\d+)(?::\d+)?$")
# unittest -v prints "name (module.Class.name) ... " and the result after the test returns; anything a test prints
# itself (a nested unittest or node:test run it drives) lands between the two.
_PROGRESS = re.compile(r"^(?P<desc>\w+ \([\w.]+\)) \.\.\. (?P<rest>.*)$")
_RESULT = re.compile(r"^(?:ok|FAIL|ERROR|expected failure|unexpected success|skipped(?: .*)?)$")


def clip(text, limit=MESSAGE_LIMIT):
    text = _ANSI.sub("", str(text)).strip()
    return text if len(text) <= limit else text[:limit - 1] + "…"


def _unquote(value):
    value = value.strip()
    if len(value) >= 2 and value[0] == value[-1] and value[0] in "'\"":
        value = value[1:-1].replace("\\'", "'")
    return value


def failure(test_id=None, file=None, line=None, message=None):
    return {"test_id": test_id, "file": file, "line": line, "message": None if message is None else clip(message)}


def repo_path(path, base=None):
    """A repository-relative path for a tool-reported file, or None if it cannot be placed unambiguously.

    Absolute paths and `file://` URLs inside the repository are made relative. A relative path is resolved
    against `base` (the tool's working directory) when given; otherwise against the platform packages and
    apps, and only accepted when exactly one of them holds it.
    """
    if not path:
        return None
    path = path.removeprefix("file://")
    candidate = Path(path)
    if candidate.is_absolute():
        try:
            return candidate.resolve().relative_to(REPOSITORY.resolve()).as_posix()
        except ValueError:
            return None
    roots = [Path(base)] if base else [ROOT, *sorted((ROOT / "packages").glob("*")), *sorted((ROOT / "apps").glob("*")),
                                       *sorted((ROOT / "services").glob("*"))]
    found = {(root / path).resolve() for root in roots if (root / path).is_file()}
    if len(found) != 1:
        return None
    try:
        return found.pop().relative_to(REPOSITORY.resolve()).as_posix()
    except ValueError:
        return None


def compiler_error(output, base=None):
    """The first TypeScript compiler error, e.g. `tests/x.test.ts(170,57): error TS2345: ...`."""
    for raw in output.splitlines():
        match = _TSC.match(_ANSI.sub("", raw).strip())
        if match:
            file = repo_path(match["file"], base) or match["file"]
            return failure(test_id=match["code"], file=file, line=int(match["line"]),
                           message=f'{match["file"]}({match["line"]},{match["column"]}): {match["code"]}: {match["message"]}')
    return None


def outer_output(output):
    """`output` without what tests printed between their unittest progress line and its result.

    A Python test that drives a nested unittest or node:test run (as test_runner.py does with deliberately broken
    fixtures) prints that run's FAIL/ERROR blocks and `not ok` lines into the outer log, so the first failure in the
    text is not the outer run's. If a progress line is never closed by a result, the output is returned unchanged.
    """
    kept, nested = [], False
    for raw in output.splitlines():
        if nested:
            if _RESULT.match(raw):
                nested = False
                kept.append(raw)
            continue
        match = _PROGRESS.match(raw)
        if match and not _RESULT.match(match["rest"]):
            nested = True
            kept.append(f"{match['desc']} ...")
            continue
        kept.append(raw)
    return output if nested else "\n".join(kept)


def _yaml_block(lines, start):
    """The text of a YAML block whose marker is on `lines[start]`, on one line. Node writes multi-line errors this way."""
    indent, text = len(lines[start]) - len(lines[start].lstrip()), []
    for raw in lines[start + 1:start + 40]:
        if raw.strip() and len(raw) - len(raw.lstrip()) <= indent:
            break
        text.append(raw.strip())
    return " ".join(part for part in text if part)


def tap_failure(output):
    """The first `not ok` test in node:test TAP output, with its error and location."""
    lines = outer_output(output).splitlines()
    for index, raw in enumerate(lines):
        match = _TAP_NOT_OK.match(raw)
        if not match:
            continue
        fields = {}
        for position, follow in enumerate(lines[index + 1:index + 40], index + 1):
            if _TAP_NOT_OK.match(follow) or re.match(r"^\s*ok \d+ - ", follow):
                break
            field = _TAP_FIELD.match(follow)
            if field and field["key"] not in fields:
                block = _YAML_BLOCK.fullmatch(field["value"].strip())
                fields[field["key"]] = _yaml_block(lines, position) if block else _unquote(field["value"])
        file = line = None
        location = _LOCATION.match(fields.get("location", ""))
        if location:
            file, line = repo_path(location["path"]), int(location["line"])
        message = fields.get("error") or fields.get("failureType") or "not ok"
        return failure(test_id=match["name"].strip(), file=file, line=line, message=message)
    return None


def vitest_failure(raw):
    """The first failed assertion in a vitest JSON report, or a file that failed to load."""
    for result in raw.get("testResults", []) if isinstance(raw, dict) else []:
        file = repo_path(result.get("name"))
        for assertion in result.get("assertionResults", []):
            if assertion.get("status") == "failed":
                messages = assertion.get("failureMessages") or ["failed"]
                location = assertion.get("location") or {}
                return failure(test_id=assertion.get("fullName"), file=file, line=location.get("line"),
                               message=str(messages[0]).splitlines()[0] if str(messages[0]) else "failed")
        if result.get("status") == "failed" and result.get("message"):
            return failure(test_id=None, file=file, line=None, message=str(result["message"]).splitlines()[0])
    return None


def unittest_failure(output):
    """The first FAIL/ERROR block of unittest's verbose output, with its last traceback line."""
    lines = outer_output(output).splitlines()
    for index, raw in enumerate(lines):
        match = _UNITTEST.match(raw)
        if not match:
            continue
        message, file, line = None, None, None
        for follow in lines[index + 1:]:
            if _UNITTEST.match(follow) or follow.startswith("-" * 20) and message:
                break
            frame = re.match(r'^\s+File "(?P<path>[^"]+)", line (?P<line>\d+)', follow)
            if frame:
                file, line = repo_path(frame["path"]) or file, int(frame["line"])
            elif follow and not follow.startswith((" ", "=", "-", "Traceback")):
                message = follow
        return failure(test_id=f'{match["where"]}', file=file, line=line, message=message or match["kind"])
    return None


def first(*candidates):
    return next((candidate for candidate in candidates if candidate), None)


def from_output(output, base=None):
    """The most specific failure any parser finds in a mixed log; compiler errors first (they stop everything)."""
    return first(compiler_error(output, base), tap_failure(output), unittest_failure(output))


def record(lane, check, identity):
    """The `first-failure.json` document for a lane's first non-passed check.

    A Required entry already carries its lane's first failure (`first_failure`), which is copied as it is.
    """
    if isinstance(check.get("first_failure"), dict):
        return dict(check["first_failure"], required_reason=check.get("reason"))
    detail = check.get("failure") or {}
    return {"lane": lane, "check": check["name"], "status": check.get("status"), "reason": check.get("reason"),
            "test_id": detail.get("test_id"), "file": detail.get("file"), "line": detail.get("line"),
            "message": detail.get("message") or check.get("reason"),
            "source_sha": identity["revision"], "source_sha256": identity["source_sha256"],
            "run_id": os.environ.get("GITHUB_RUN_ID"), "job_id": os.environ.get("CI_JOB_ID") or os.environ.get("GITHUB_JOB")}


def write(path, document):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(document, indent=2) + "\n")


def _escape(value, property=False):
    """GitHub workflow-command escaping; properties also escape the separators `:` and `,`."""
    value = str(value).replace("%", "%25").replace("\r", "%0D").replace("\n", "%0A")
    return value.replace(":", "%3A").replace(",", "%2C") if property else value


def annotation(document):
    """One `::error` line for a first-failure document, placed on its file and line when both are known."""
    properties = []
    line = document.get("line")
    if document.get("file") and str(line or "").isdecimal():
        properties += [f"file={_escape(document['file'], True)}", f"line={int(line)}"]
    properties.append(f"title={_escape(document.get('lane') or 'CI', True)} / {_escape(document.get('check') or 'lane', True)}")
    message = document.get("message") or document.get("reason") or "failed"
    if document.get("reason") and document.get("reason") not in message:
        message = f"{document['reason']}: {message}"
    return f"::error {','.join(properties)}::{_escape(clip(message))}"


def summary(document):
    rows = [("Lane", document.get("lane")), ("Check", document.get("check")), ("Reason", document.get("reason")),
            ("Test", document.get("test_id")), ("Location", ":".join(str(v) for v in (document.get("file"), document.get("line")) if v)),
            ("Message", document.get("message")), ("Source", document.get("source_sha")), ("Run / job", f"{document.get('run_id')} / {document.get('job_id')}")]
    def cell(value):
        # #967: HTML-escape too, so a `<word>` in a message is shown rather than swallowed as a tag.
        text = str(value).replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")
        return "–" if value in (None, "") else text.replace("|", "\\|").replace("\n", " ")
    cells = "\n".join(f"| {name} | {cell(value)} |" for name, value in rows)
    return f"### First failure\n\n| Field | Value |\n| --- | --- |\n{cells}\n"


def annotate(lane, results=ROOT / "ci-results", out=print):
    """Surface a lane's `first-failure.json` in the job summary, as one annotation and as `first-failure/<lane>.json`.

    Diagnostic only: it never changes the lane's outcome, so it always returns 0. The per-lane copy keeps the file
    distinct when Required merges the `platform-<lane>` artifacts into one directory.
    """
    source = Path(results) / "first-failure.json"
    report = Path(results) / f"{lane}.json"
    step_summary = os.environ.get("GITHUB_STEP_SUMMARY")
    if not source.is_file():
        if not report.is_file():
            note = f"### First failure\n\nNo `{lane}.json` report was written; the job failed before the lane runner finished.\n"
            out(f"::error title={_escape(lane, True)}::No {lane}.json lane report was written")
            if step_summary:
                with open(step_summary, "a") as handle:
                    handle.write(note)
        return 0
    try:
        document = json.loads(source.read_text())
    except (OSError, ValueError) as error:
        out(f"::warning title={_escape(lane, True)}::first-failure.json is unreadable: {_escape(error)}")
        return 0
    write(Path(results) / "first-failure" / f"{lane}.json", document)
    out(annotation(document))
    if step_summary:
        with open(step_summary, "a") as handle:
            handle.write(summary(document))
    return 0


if __name__ == "__main__":
    import sys
    if len(sys.argv) == 3 and sys.argv[1] == "annotate":
        sys.exit(annotate(sys.argv[2]))
    print("usage: failures.py annotate <lane>", file=sys.stderr)
    sys.exit(2)
