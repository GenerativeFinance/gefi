"""Image scan policy (#1286) with planted findings. Synthetic reports only; no scanner runs here."""
from datetime import datetime, timezone
from pathlib import Path
import sys
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import image_scan_policy as policy  # noqa: E402

IMAGE = "sha256:" + "a" * 64
REVISION = "b" * 40
NOW = datetime(2027, 1, 10, tzinfo=timezone.utc)


def report(*findings, **overrides):
    return {"schema": policy.SCAN_SCHEMA, "scanner": {"name": "scanner", "version": "1.0.0", "sha256": "sha256:" + "c" * 64},
            "imageDigest": IMAGE, "sourceRevision": REVISION, "completed": True, "findings": list(findings), **overrides}


def finding(severity, advisory="CVE-2026-0001", package="libfixture1", **extra):
    return {"advisory": advisory, "package": package, "severity": severity, **extra}


def unfixed(severity="high", **extra):
    return finding(severity, **{"fixed": None, "vendorStatus": "affected", **extra})


def disposition(expires="2027-02-01T00:00:00Z", advisory="CVE-2026-0001", package="libfixture1", **overrides):
    return {"advisory": advisory, "package": package, "owner": "image owner role", "expires": expires,
            "evidence": "synthetic", "releaseConsequence": "synthetic", **overrides}


def assess(scan, dispositions=()):
    return policy.assess(scan, list(dispositions), IMAGE, REVISION, NOW)


class ImageScanPolicyTests(unittest.TestCase):
    def test_a_clean_bound_completed_scan_passes(self):
        self.assertEqual(assess(report())["status"], "passed")

    def test_planted_high_or_critical_that_does_not_state_its_fix_fails_with_or_without_a_disposition(self):
        for severity in ("high", "critical", "HIGH"):
            with self.subTest(severity=severity):
                bare = assess(report(finding(severity)))
                self.assertEqual(bare["status"], "failed")
                self.assertEqual(bare["reasons"], [f"{severity.lower()}:CVE-2026-0001:libfixture1"])
                disposed = assess(report(finding(severity)), [disposition()])
                self.assertEqual(disposed["status"], "failed")
                self.assertIn(f"{severity.lower()}:CVE-2026-0001:libfixture1:disposition_does_not_waive", disposed["reasons"])

    def test_a_finding_without_a_fix_passes_only_while_an_active_disposition_accepts_it(self):
        for severity, label in (("high", "high"), ("critical", "critical"), ("unknown", "severity_unknown"), (None, "severity_unknown")):
            for status in sorted(policy.UNFIXED):
                with self.subTest(severity=severity, status=status):
                    self.assertEqual(assess(report(unfixed(severity, vendorStatus=status)))["reasons"], [f"{label}:CVE-2026-0001:libfixture1"])
                    accepted = assess(report(unfixed(severity, vendorStatus=status)), [disposition()])
                    self.assertEqual((accepted["status"], accepted["reasons"], accepted["findings"][0]["outcome"]), ("passed", [], "accepted"))

    def test_a_disposition_never_accepts_a_fixable_or_unclear_finding(self):
        for scan in (unfixed(fixed="1.2.3"), unfixed(vendorStatus="fixed"), unfixed(vendorStatus="end_of_life"), unfixed(vendorStatus=None),
                     finding("high", vendorStatus="affected"), finding("high", fixed=None)):
            with self.subTest(finding=scan):
                self.assertEqual(assess(report(scan), [disposition()])["reasons"], ["high:CVE-2026-0001:libfixture1:disposition_does_not_waive"])

    def test_an_acceptance_ends_after_ninety_days_at_most(self):
        for expires, state in (("2027-04-10T00:00:00Z", "active"), ("2027-04-10T00:00:01Z", "too_long"), ("2027-01-10T00:00:00Z", "expired"),
                               ("soon", "incomplete")):
            with self.subTest(expires=expires):
                result = assess(report(unfixed()), [disposition(expires=expires)])
                self.assertEqual(result["status"], "passed" if state == "active" else "failed")
                self.assertEqual(result["dispositions"][0]["state"], state)
        # One bad entry is not hidden by a good one.
        self.assertEqual(assess(report(unfixed()), [disposition(), disposition(expires="2027-01-01T00:00:00Z")])["status"], "failed")
        # The limit is for high and critical findings.
        self.assertEqual(assess(report(finding("low")), [disposition(expires="2028-01-01T00:00:00Z")])["status"], "passed")

    def test_an_expired_or_incomplete_disposition_fails(self):
        expired = assess(report(finding("medium")), [disposition(expires="2027-01-10T00:00:00Z")])
        self.assertEqual((expired["status"], expired["reasons"]), ("failed", ["disposition_expired:CVE-2026-0001:libfixture1"]))
        for broken in (disposition(owner=""), disposition(expires="soon"), disposition(expires="2027-02-01"),
                       {k: v for k, v in disposition().items() if k != "evidence"}):
            with self.subTest(disposition=broken):
                self.assertEqual(assess(report(finding("low")), [broken])["reasons"], ["disposition_incomplete:CVE-2026-0001:libfixture1"])

    def test_lower_severity_is_reported_and_an_active_disposition_records_it(self):
        bare = assess(report(finding("medium")))
        self.assertEqual((bare["status"], bare["findings"][0]["outcome"]), ("passed", "reported"))
        disposed = assess(report(finding("medium")), [disposition()])
        self.assertEqual((disposed["status"], disposed["findings"][0]["outcome"]), ("passed", "disposed"))
        self.assertEqual(disposed["dispositions"], [{"advisory": "CVE-2026-0001", "package": "libfixture1", "state": "active"}])
        # A disposition for another package does not apply.
        other = assess(report(finding("high")), [disposition(package="other")])
        self.assertEqual(other["reasons"], ["high:CVE-2026-0001:libfixture1"])

    def test_unknown_severity_fails(self):
        for severity in ("", "unknown", None, "important"):
            with self.subTest(severity=severity):
                self.assertEqual(assess(report(finding(severity)))["status"], "failed")

    def test_an_unavailable_scanner_is_blocked_never_passed(self):
        for scan in (report(completed=False, unavailableReason="scanner_download_refused"), report(completed=False),
                     report(completed="yes")):
            with self.subTest(scan=scan.get("unavailableReason")):
                result = assess(scan)
                self.assertEqual(result["status"], "blocked")
                self.assertTrue(result["reasons"][0].startswith("scanner_unavailable:"))

    def test_a_scan_of_another_image_or_commit_or_an_unpinned_scanner_fails(self):
        for scan in (report(imageDigest="sha256:" + "d" * 64), report(sourceRevision="e" * 40),
                     report(imageDigest="api:latest"), report(completed=False, sourceRevision="e" * 40)):
            with self.subTest(scan=(scan["imageDigest"][:12], scan["sourceRevision"][:4])):
                result = assess(scan)
                self.assertEqual(result["status"], "failed")
                self.assertIn("scan_unbound", result["reasons"])
        self.assertEqual(assess(report(scanner={"name": "scanner", "version": "latest"}))["reasons"], ["scanner_unpinned"])

    def test_malformed_input_fails(self):
        self.assertEqual(assess({"schema": "other"})["reasons"], ["scan_report_malformed"])
        self.assertEqual(assess(report(findings="none"))["reasons"], ["scan_report_malformed"])
        self.assertEqual(assess(report({"severity": "low"}))["reasons"], ["finding_malformed"])
        self.assertEqual(policy.assess(report(), {"not": "a list"}, IMAGE, REVISION, NOW)["reasons"], ["dispositions_malformed"])

    def test_the_committed_dispositions_file_parses_for_this_policy(self):
        import json
        dispositions = json.loads((Path(__file__).resolve().parents[2]/"security"/"dispositions.json").read_text())
        self.assertIsInstance(dispositions, list)
        self.assertEqual(policy.assess(report(), dispositions, IMAGE, REVISION, NOW)["status"], "passed")


if __name__ == "__main__":
    unittest.main()
