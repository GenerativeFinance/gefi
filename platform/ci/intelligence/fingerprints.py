"""Failure fingerprints and evidence coverage for CI intelligence (#1612, parent #1594).

Contracts:
- `gefi.ci-intel.failure-fingerprint.v2`: one receipt per non-passed check of a lane report. It carries a
  `fingerprint` that stays the same when the same failure recurs on another revision, attempt or line, and changes when
  the lane, check, failure kind, test, file or normalised message changes.
- `gefi.ci-intel.coverage.v2`: for an expected set of `(lane, check)` pairs and one head SHA, the state of each pair
  in the lane reports supplied. It is `complete` only when every expected pair has a valid, current, non-empty passed
  result.

Input is the lane report that `platform/ci/run.py` `write_report` writes today:
`{lane, revision, dirty, source_sha256, runtimes, producer, checks[{name, status, exit_code?, counts?, reason?,
failure?}], status, first_failure?}`. Reports are read as bytes and parsed as data; nothing in them is executed.

Fail-closed rules:
- A report with a repeated JSON key is not JSON here: a second `status` could hide the first.
- A report that does not have that shape is `report_invalid` with one reason code, and none of its checks count as
  covered.
- A lane whose `status` disagrees with its checks is invalid.
- A passed check whose `counts` say nothing ran is `empty`, not covered.
- An expected pair with no report is `missing`.
- A report for another revision is `stale`.
- Two different reports for the same lane and revision are both `conflict`.
- Line and branch coverage are not produced by CI today and are reported as `not_measured`.

Stdlib only.
"""
from __future__ import annotations

import hashlib
import json
import re
from typing import Iterable, Mapping

from . import canonical
from .redaction import Redactor

FINGERPRINT_CONTRACT = "gefi.ci-intel.failure-fingerprint.v2"
# Frozen: the tag hashed into every fingerprint. The v2 receipt renamed attribution fields only, so fingerprints
# computed under v1 and v2 are the same value and stay comparable. Change this only with a new identity.
FINGERPRINT_IDENTITY = "gefi.ci-intel.failure-fingerprint.v1"
COVERAGE_CONTRACT = "gefi.ci-intel.coverage.v2"
NORMALIZATION = "gefi.ci-intel.message-normalization.v1"
SHA = re.compile(r"^[0-9a-f]{40}\Z")
SHA256 = re.compile(r"^[0-9a-f]{64}\Z")
NAME = re.compile(r"^[A-Za-z0-9][A-Za-z0-9_.:/-]{0,199}\Z")
STATUSES = frozenset({"passed", "failed", "blocked", "skipped", "not_run", "cancelled", "error"})
COUNT_KEYS = ("collected", "passed", "failed", "skipped")
MESSAGE_LIMIT = 500

REPORT_REASONS = frozenset({
    "report_not_json", "report_not_object", "lane_invalid", "revision_invalid", "source_sha256_invalid",
    "checks_invalid", "check_invalid", "check_name_duplicate", "status_invalid", "status_inconsistent", "no_checks",
    "counts_invalid",
})


class ReportInvalid(Exception):
    def __init__(self, reason: str, detail: str = ""):
        assert reason in REPORT_REASONS, reason
        super().__init__(f"{reason}: {detail}" if detail else reason)
        self.reason, self.detail = reason, detail


# Message normalisation: each rule replaces text that varies between otherwise identical failures. Order matters:
# specific shapes first, plain numbers last.
_RULES = (
    (re.compile(r"\x1b\[[0-9;]*m"), ""),
    (re.compile(r"\b\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:?\d{2})?"), "<ts>"),
    (re.compile(r"\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b", re.I), "<uuid>"),
    (re.compile(r"\b0x[0-9a-f]+\b", re.I), "<addr>"),
    (re.compile(r"\b[0-9a-f]{7,64}\b"), "<hex>"),
    (re.compile(r"(?:/(?:home|tmp|var|private|Users|runner|github|opt)/[^\s:'\"),]+)"), "<path>"),
    (re.compile(r"[A-Za-z]:\\[^\s:'\"),]+"), "<path>"),
    (re.compile(r"\b\d+(?:\.\d+)?(?:e[+-]?\d+)?\s*(?:ms|s|sec|seconds)\b", re.I), "<duration>"),
    (re.compile(r"(?<![A-Za-z_])\d+(?:\.\d+)?(?![A-Za-z_])"), "<n>"),
    (re.compile(r"\s+"), " "),
)


_REDACTOR = Redactor()


def normalize_message(message) -> str | None:
    """The message with run-specific values replaced; `None` stays `None`."""
    if message is None:
        return None
    text = _REDACTOR.redact_text(str(message))[0]  # the receipt is uploaded, and a hash can be guessed from
    for pattern, replacement in _RULES:
        text = pattern.sub(replacement, text)
    text = text.strip()
    return text if len(text) <= MESSAGE_LIMIT else text[:MESSAGE_LIMIT - 1] + "…"


def failure_kind(check: Mapping) -> str:
    """The reason's leading code (`test_failed`, `compile_error`, `counts_invalid`, `preflight_failed`, ...), or
    `status:<status>` when no reason is given. A non-passed check with neither is still fingerprinted, as `unexplained`."""
    reason = check.get("reason")
    if isinstance(reason, str) and reason:
        return re.split(r"[:\s]", reason, maxsplit=1)[0] or "unexplained"
    status = check.get("status")
    return f"status:{status}" if status and status != "failed" else "unexplained"


def _canonical(value) -> bytes:
    return json.dumps(value, sort_keys=True, separators=(",", ":"), ensure_ascii=False).encode("utf-8")


def _valid_counts(value) -> bool:
    return (isinstance(value, dict) and all(type(value.get(k)) is int and value[k] >= 0 for k in COUNT_KEYS)
            and value["collected"] == value["passed"] + value["failed"] + value["skipped"])


def parse_report(data: bytes) -> dict:
    """Parse and validate one lane report. Raises `ReportInvalid`."""
    try:
        report = canonical.strict_loads(bytes(data))
        _canonical(report)  # an unpaired surrogate decodes but cannot be hashed
    except (ValueError, RecursionError):
        raise ReportInvalid("report_not_json")
    if not isinstance(report, dict):
        raise ReportInvalid("report_not_object")
    if not isinstance(report.get("lane"), str) or not NAME.match(report["lane"]):
        raise ReportInvalid("lane_invalid")
    if not isinstance(report.get("revision"), str) or not SHA.match(report["revision"]):
        raise ReportInvalid("revision_invalid")
    if not isinstance(report.get("source_sha256"), str) or not SHA256.match(report["source_sha256"]):
        raise ReportInvalid("source_sha256_invalid")
    checks = report.get("checks")
    if not isinstance(checks, list):
        raise ReportInvalid("checks_invalid")
    if not checks:
        raise ReportInvalid("no_checks")
    names = set()
    for check in checks:
        if not isinstance(check, dict) or not isinstance(check.get("name"), str) or not NAME.match(check["name"]):
            raise ReportInvalid("check_invalid")
        if check["name"] in names:
            raise ReportInvalid("check_name_duplicate", check["name"])
        names.add(check["name"])
        if not isinstance(check.get("status"), str) or check["status"] not in STATUSES:
            raise ReportInvalid("status_invalid", check["name"])
        if check.get("counts") is not None and not _valid_counts(check["counts"]):
            raise ReportInvalid("counts_invalid", check["name"])
        failure = check.get("failure")
        if failure is not None and not isinstance(failure, dict):
            raise ReportInvalid("check_invalid", check["name"])
    expected = "passed" if all(check["status"] == "passed" for check in checks) else "failed"
    if report.get("status") != expected:
        raise ReportInvalid("status_inconsistent")
    return report


def fingerprints(data: bytes) -> list[dict]:
    """One `failure-fingerprint.v2` receipt per non-passed check, in report order. Raises `ReportInvalid`."""
    report = parse_report(data)
    report_sha256 = hashlib.sha256(data).hexdigest()
    producer = report.get("producer") if isinstance(report.get("producer"), dict) else {}
    receipts = []
    for check in report["checks"]:
        if check["status"] == "passed":
            continue
        failure = check.get("failure") or {}
        kind = failure_kind(check)
        test_id, file = failure.get("test_id"), failure.get("file")
        message = normalize_message(failure.get("message") or check.get("reason"))
        # The test id is kept exactly: normalising it would merge distinct tests such as "case 1" and "case 2".
        identity = [FINGERPRINT_IDENTITY, NORMALIZATION, report["lane"], check["name"], kind, test_id, file, message]
        receipts.append({
            "contract": FINGERPRINT_CONTRACT, "normalization": NORMALIZATION,
            "fingerprint": "sha256:" + hashlib.sha256(_canonical(identity)).hexdigest(),
            "lane": report["lane"], "check": check["name"], "status": check["status"], "kind": kind,
            "test_id": test_id, "file": file, "line": failure.get("line"), "normalized_message": message,
            "sha": report["revision"], "source_sha256": report["source_sha256"], "dirty": report.get("dirty"),
            "producer": {key: producer.get(key) for key in ("run_id", "run_attempt", "job", "job_id")},
            "report_sha256": report_sha256,
        })
    return receipts


def coverage(expected: Mapping[str, Iterable[str]], reports: Iterable[bytes], sha: str, *,
             counted: Mapping[str, Iterable[str]] | None = None) -> dict:
    """Coverage at commit `sha`, with optional check names that require actual test counts."""
    counted = {lane: set(names) for lane, names in (counted or {}).items()}
    if not isinstance(sha, str) or not SHA.match(sha):
        raise ValueError("sha_invalid")
    wanted = {(lane, check) for lane, checks in expected.items() for check in checks}
    if not wanted or any(not NAME.match(lane) or not NAME.match(check) for lane, check in wanted):
        raise ValueError("expected_invalid")
    invalid, by_lane = [], {}
    for index, data in enumerate(reports):
        digest = hashlib.sha256(data).hexdigest()
        try:
            report = parse_report(data)
        except ReportInvalid as error:
            invalid.append({"index": index, "report_sha256": digest, "reason": error.reason})
            continue
        by_lane.setdefault(report["lane"], []).append((digest, report))
    entries, unexpected = [], []
    for lane in sorted({lane for lane, _ in wanted} | set(by_lane)):
        current = {digest: report for digest, report in by_lane.get(lane, []) if report["revision"] == sha}
        stale = [report["revision"] for _, report in by_lane.get(lane, []) if report["revision"] != sha]
        conflict = len(current) > 1
        report_sha256, report = next(iter(current.items())) if len(current) == 1 else (None, None)
        checks = {check["name"]: check for check in report["checks"]} if report else {}
        for name in sorted({c for l, c in wanted if l == lane}):
            entry = {"lane": lane, "check": name, "report_sha256": report_sha256, "status": None, "counts": None}
            if conflict:
                entry.update(state="conflict", report_sha256=None)
            elif report is None:
                entry["state"] = "stale" if stale else "missing"
                if stale:
                    entry["observed_shas"] = sorted(set(stale))
            elif name not in checks:
                entry["state"] = "missing"
            else:
                check = checks[name]
                entry.update(status=check["status"], counts=check.get("counts"))
                counts = check.get("counts")
                requires_counts = name in counted.get(lane, ())
                exit_code = check.get("exit_code", 0)
                command_failed = type(exit_code) is not int or exit_code != 0
                if check["status"] != "passed" or command_failed or (counts is not None and counts["failed"]):
                    entry["state"] = "not_passed"
                elif counts is None and requires_counts:
                    entry["state"] = "missing"
                elif counts is not None and counts["passed"] == 0:
                    entry["state"] = "empty"
                elif requires_counts and counts["skipped"]:
                    entry["state"] = "not_passed"
                else:
                    entry["state"] = "passed"
            entries.append(entry)
        for name in sorted(set(checks) - {c for l, c in wanted if l == lane}):
            unexpected.append({"lane": lane, "check": name, "status": checks[name]["status"]})
    states = {}
    for entry in entries:
        states[entry["state"]] = states.get(entry["state"], 0) + 1
    return {
        "contract": COVERAGE_CONTRACT, "sha": sha, "expected": len(wanted),
        "states": dict(sorted(states.items())), "complete": states.get("passed", 0) == len(wanted),
        "line_coverage": "not_measured", "branch_coverage": "not_measured",
        "entries": entries, "unexpected": unexpected, "invalid_reports": invalid,
    }
