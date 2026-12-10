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
_UNITTEST = re.compile(r"^(?P<kind>FAIL|ERROR): (?P<test>\S+) \((?P<where>[^)]+)\)")
_LOCATION = re.compile(r"^(?:file://)?(?P<path>.+?):(?P<line>\d+)(?::\d+)?$")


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


def tap_failure(output):
    """The first `not ok` test in node:test TAP output, with its error and location."""
    lines = output.splitlines()
    for index, raw in enumerate(lines):
        match = _TAP_NOT_OK.match(raw)
        if not match:
            continue
        fields = {}
        for follow in lines[index + 1:index + 40]:
            if _TAP_NOT_OK.match(follow) or re.match(r"^\s*ok \d+ - ", follow):
                break
            field = _TAP_FIELD.match(follow)
            if field and field["key"] not in fields:
                fields[field["key"]] = _unquote(field["value"])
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
    lines = output.splitlines()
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
