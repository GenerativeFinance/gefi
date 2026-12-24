"""Image scan policy (#1286): decide passed, failed or blocked for one image's scan report.

The owner's rule of 24 December 2026 (recorded on #1281). It is for container images only; the JavaScript gate
(`platform/scripts/audit-dependencies.mjs`) still waives nothing:
- A high or critical finding with a fix fails, and no disposition waives it.
- A high or critical finding without a fix fails unless an active disposition accepts it, for at most 90 days at a time.
  The scanner must say that there is no fix: a finding that does not state it, or an unsupported release, is not accepted.
- An expired disposition for a finding still present fails.
- A disposition must carry the existing `platform/security/dispositions.json` fields (advisory, package, owner,
  expires, evidence, releaseConsequence). An incomplete disposition fails.
- A finding whose severity the scanner did not state fails: the policy cannot show that it is below high.
- Lower-severity findings without a disposition are reported, as in the JavaScript gate, but do not fail.

Scanner unavailable or did not complete: the result is `blocked`, never `passed`. A report that names a
different image digest or source revision than the build it is attached to fails as `scan_unbound`.

This module only evaluates a report. `image_evidence.py` runs the scanner.
"""
from datetime import datetime, timedelta, timezone
import re

SCAN_SCHEMA = "gefi.image-scan/v1"
BLOCKING = {"critical", "high"}
KNOWN = BLOCKING | {"medium", "low", "negligible"}
DISPOSITION_FIELDS = ("advisory", "package", "owner", "expires", "evidence", "releaseConsequence")
# Trivy's statuses for an affected package that has no fixed version. "end_of_life" is not one: it will never get a fix.
UNFIXED = {"affected", "under_investigation", "will_not_fix", "fix_deferred"}
LONGEST_ACCEPTANCE = timedelta(days=90)
DIGEST = re.compile(r"^sha256:[a-f0-9]{64}$")
REVISION = re.compile(r"^[a-f0-9]{40}$")


def _instant(value):
    try:
        parsed = datetime.fromisoformat(str(value).replace("Z", "+00:00"))
    except ValueError:
        return None
    return parsed if parsed.tzinfo else None


def _without_fix(finding):
    return "fixed" in finding and not finding["fixed"] and finding.get("vendorStatus") in UNFIXED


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
            # An active disposition below turns "acceptable" into "accepted"; otherwise the finding fails.
            outcome = "acceptable" if matches and _without_fix(finding) else "failed"
            if outcome == "failed":
                reasons.append(f"{severity}:{key[0]}:{key[1]}" + (":disposition_does_not_waive" if matches else ""))
        for disposition in matches:
            expires = _instant(disposition.get("expires"))
            complete = all(isinstance(disposition.get(field), str) and disposition[field] for field in DISPOSITION_FIELDS) and expires
            state = "incomplete" if not complete else ("expired" if now >= expires else "active")
            if state == "active" and severity in BLOCKING and expires - now > LONGEST_ACCEPTANCE:
                state = "too_long"
            applied.append({"advisory": key[0], "package": key[1], "state": state})
            if state != "active":
                outcome = "failed"
                reasons.append(f"disposition_{state}:{key[0]}:{key[1]}")
            elif outcome in ("reported", "acceptable"):
                outcome = "disposed" if outcome == "reported" else "accepted"
        evaluated.append({"advisory": key[0], "package": key[1], "severity": severity, "outcome": outcome})
    return {"status": "failed" if reasons else "passed", "reasons": reasons, "findings": evaluated, "dispositions": applied}


def utc_now():
    return datetime.now(timezone.utc)
