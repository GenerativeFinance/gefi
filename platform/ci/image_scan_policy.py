"""Image scan policy (#1286): decide passed, failed or blocked for one image's scan report.

The rule is #1286's stated default until #1281 records another one. It matches the JavaScript gate
(`platform/scripts/audit-dependencies.mjs`):
- A high or critical finding fails, and no disposition waives it.
- An expired disposition for a finding still present fails.
- A disposition must carry the existing `platform/security/dispositions.json` fields (advisory, package, owner,
  expires, evidence, releaseConsequence). An incomplete disposition fails.
- A finding whose severity the scanner did not state fails: the policy cannot show that it is below high.
- Lower-severity findings without a disposition are reported, as in the JavaScript gate, but do not fail.

Scanner unavailable or did not complete: the result is `blocked`, never `passed`. A report that names a
different image digest or source revision than the build it is attached to fails as `scan_unbound`.

This module only evaluates a report. Running a pinned scanner on each built image, and attaching the result to
the build evidence, needs `platform-docker.yml`, which waits for #1159 and #970 (#971 order).
"""
from datetime import datetime, timezone
import re

SCAN_SCHEMA = "gefi.image-scan/v1"
BLOCKING = {"critical", "high"}
KNOWN = BLOCKING | {"medium", "low", "negligible"}
DISPOSITION_FIELDS = ("advisory", "package", "owner", "expires", "evidence", "releaseConsequence")
DIGEST = re.compile(r"^sha256:[a-f0-9]{64}$")
REVISION = re.compile(r"^[a-f0-9]{40}$")


def _instant(value):
    try:
        parsed = datetime.fromisoformat(str(value).replace("Z", "+00:00"))
    except ValueError:
        return None
    return parsed if parsed.tzinfo else None


def assess(report, dispositions, image_digest, source_revision, now):
    """{status, reasons, findings, dispositions}; `now` is an aware datetime."""
    reasons = []
    if not isinstance(report, dict) or report.get("schema") != SCAN_SCHEMA:
        return {"status": "failed", "reasons": ["scan_report_malformed"], "findings": [], "dispositions": []}
    scanner = report.get("scanner")
    if not (isinstance(scanner, dict) and scanner.get("name") and scanner.get("version") and DIGEST.fullmatch(str(scanner.get("sha256", "")))):
        reasons.append("scanner_unpinned")
    if report.get("imageDigest") != image_digest or report.get("sourceRevision") != source_revision \
            or not DIGEST.fullmatch(str(image_digest)) or not REVISION.fullmatch(str(source_revision)):
        reasons.append("scan_unbound")
    if report.get("completed") is not True:
        reason = report.get("unavailableReason") or "scan_not_completed"
        return {"status": "failed" if reasons else "blocked", "reasons": reasons + [f"scanner_unavailable:{reason}"],
                "findings": [], "dispositions": []}
    findings = report.get("findings")
    if not isinstance(findings, list):
        return {"status": "failed", "reasons": reasons + ["scan_report_malformed"], "findings": [], "dispositions": []}

    if not isinstance(dispositions, list):
        return {"status": "failed", "reasons": reasons + ["dispositions_malformed"], "findings": [], "dispositions": []}
    keyed = {}
    for disposition in dispositions:
        if isinstance(disposition, dict):
            keyed.setdefault((disposition.get("advisory"), disposition.get("package")), []).append(disposition)

    evaluated, applied = [], []
    for finding in findings:
        if not isinstance(finding, dict) or not finding.get("advisory") or not finding.get("package"):
            reasons.append("finding_malformed")
            continue
        severity = str(finding.get("severity", "")).lower()
        key = (finding["advisory"], finding["package"])
        matches = keyed.get(key, [])
        outcome = "reported"
        if severity not in KNOWN:
            outcome = "failed"
            reasons.append(f"severity_unknown:{key[0]}:{key[1]}")
        elif severity in BLOCKING:
            outcome = "failed"
            reasons.append(f"{severity}:{key[0]}:{key[1]}" + (":disposition_does_not_waive" if matches else ""))
        for disposition in matches:
            expires = _instant(disposition.get("expires"))
            complete = all(isinstance(disposition.get(field), str) and disposition[field] for field in DISPOSITION_FIELDS) and expires
            state = "incomplete" if not complete else ("expired" if now >= expires else "active")
            applied.append({"advisory": key[0], "package": key[1], "state": state})
            if state != "active":
                outcome = "failed"
                reasons.append(f"disposition_{state}:{key[0]}:{key[1]}")
            elif outcome == "reported":
                outcome = "disposed"
        evaluated.append({"advisory": key[0], "package": key[1], "severity": severity, "outcome": outcome})
    return {"status": "failed" if reasons else "passed", "reasons": reasons, "findings": evaluated, "dispositions": applied}


def utc_now():
    return datetime.now(timezone.utc)
