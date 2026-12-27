"""Fixtures for failure fingerprints and evidence coverage (#1612). Run from `platform/ci`:

    python3 -m unittest tests.test_intelligence_fingerprints

Hosted `python-ci-tests` discovers this file with the rest of `ci/tests`.
"""
import copy
import hashlib
import json
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from intelligence import fingerprints as f  # noqa: E402

HEAD = "6958fd36cf509f1c4be50891d5cc5eedddbe4ccf"
OLD = "49803a8932c1f57b92a8af2047cb36ede35c4fba"
SRC = "a" * 64
# The real first failure of `Platform / Python` on #1435 (head a0a22c43), as the hosted log printed it.
REAL_TEST = "test_model_example_inventory.LiveTree.test_inventory_has_one_row_per_declaration_and_check_reports"
REAL_MESSAGE = "ValueError: too many values to unpack (expected 4)"


def report(revision=HEAD, checks=None, status=None, lane="python", **extra):
    checks = checks if checks is not None else [
        {"name": "python-ci-tests", "status": "failed", "exit_code": 1,
         "counts": {"collected": 883, "passed": 880, "failed": 3, "skipped": 0},
         "reason": f"test_failed:{REAL_TEST}: {REAL_MESSAGE}",
         "failure": {"test_id": REAL_TEST, "file": "platform/ci/tests/test_model_example_inventory.py", "line": 41,
                     "message": REAL_MESSAGE}},
        {"name": "python-evaluation-tests", "status": "passed", "exit_code": 0,
         "counts": {"collected": 120, "passed": 120, "failed": 0, "skipped": 0}},
    ]
    if status is None:
        status = "passed" if all(c["status"] == "passed" for c in checks) else "failed"
    value = {"lane": lane, "revision": revision, "dirty": False, "source_sha256": SRC, "runtimes": {"python": "3.13.18"},
             "producer": {"run_id": "49574037953", "run_attempt": "1", "job": "python", "created_at": "2026-12-15T15:49:03Z"},
             "checks": checks, "status": status}
    value.update(extra)
    return json.dumps(value, indent=2).encode()


def passed(name, collected=10):
    return {"name": name, "status": "passed", "exit_code": 0,
            "counts": {"collected": collected, "passed": collected, "failed": 0, "skipped": 0}}


class Normalization(unittest.TestCase):
    def test_independently_specified_examples(self):
        cases = {
            REAL_MESSAGE: "ValueError: too many values to unpack (expected <n>)",
            "Timed out after 30000ms at 2026-12-15T15:34:11.0058623Z": "Timed out after <duration> at <ts>",
            "commit 6958fd36cf509f1c4be50891d5cc5eedddbe4ccf differs": "commit <hex> differs",
            "open /home/runner/work/gefi/gefi/platform/x.json: no such file": "open <path>: no such file",
            "object at 0x7f3a2b1c not callable": "object at <addr> not callable",
            "id 123e4567-e89b-12d3-a456-426614174000 missing": "id <uuid> missing",
            "\x1b[31mred\x1b[0m   text\n\twrapped": "red text wrapped",
            "py3 and v2 keep their digits": "py3 and v2 keep their digits",
        }
        for raw, normalized in cases.items():
            self.assertEqual(f.normalize_message(raw), normalized, raw)
        self.assertIsNone(f.normalize_message(None))

    def test_long_message_is_bounded(self):
        self.assertEqual(len(f.normalize_message("x" * 2000)), f.MESSAGE_LIMIT)


class Fingerprint(unittest.TestCase):
    def test_golden_fingerprint_from_hand_written_identity(self):
        (receipt,) = f.fingerprints(report())
        # The identity, written by hand as canonical JSON (sorted keys do not apply: it is a list).
        identity = ('["gefi.ci-intel.failure-fingerprint.v1","gefi.ci-intel.message-normalization.v1","python",'
                    '"python-ci-tests","test_failed",'
                    f'"{REAL_TEST}","platform/ci/tests/test_model_example_inventory.py",'
                    '"ValueError: too many values to unpack (expected <n>)"]')
        self.assertEqual(receipt["fingerprint"], "sha256:" + hashlib.sha256(identity.encode()).hexdigest())
        self.assertEqual((receipt["lane"], receipt["check"], receipt["kind"], receipt["line"]),
                         ("python", "python-ci-tests", "test_failed", 41))

    def test_identity_tag_is_frozen_across_the_v2_receipt(self):
        # The golden test above hashes the v1 tag by hand; this pins why: v2 renamed receipt fields, not the identity.
        self.assertEqual(f.FINGERPRINT_IDENTITY, "gefi.ci-intel.failure-fingerprint.v1")
        self.assertNotEqual(f.FINGERPRINT_IDENTITY, f.FINGERPRINT_CONTRACT)

    def test_receipt_binds_revision_source_producer_and_report_digest(self):
        data = report()
        (receipt,) = f.fingerprints(data)
        self.assertEqual(receipt["contract"], "gefi.ci-intel.failure-fingerprint.v2")
        self.assertEqual((receipt["sha"], receipt["source_sha256"]), (HEAD, SRC))
        self.assertNotIn("revision", receipt)
        self.assertEqual(receipt["report_sha256"], hashlib.sha256(data).hexdigest())
        self.assertEqual(receipt["producer"], {"run_id": "49574037953", "run_attempt": "1", "job": "python", "job_id": None})

    def test_same_failure_on_another_revision_attempt_or_line_keeps_fingerprint(self):
        base = f.fingerprints(report())[0]["fingerprint"]
        checks = json.loads(report())["checks"]
        moved = copy.deepcopy(checks)
        moved[0]["failure"]["line"] = 99
        moved[0]["counts"] = {"collected": 900, "passed": 897, "failed": 3, "skipped": 0}
        for data in (report(revision=OLD), report(checks=moved),
                     report(producer={"run_id": "1", "run_attempt": "3", "job": "python"})):
            self.assertEqual(f.fingerprints(data)[0]["fingerprint"], base)

    def test_any_identity_field_changes_fingerprint(self):
        base = f.fingerprints(report())[0]["fingerprint"]
        changes = {
            "test": ("failure", "test_id", REAL_TEST + "_2"),
            "file": ("failure", "file", "platform/ci/tests/other.py"),
            "message": ("failure", "message", "KeyError: 'rows'"),
        }
        for label, (outer, key, value) in changes.items():
            checks = json.loads(report())["checks"]
            checks[0][outer][key] = value
            self.assertNotEqual(f.fingerprints(report(checks=checks))[0]["fingerprint"], base, label)
        checks = json.loads(report())["checks"]
        checks[0]["reason"] = "counts_invalid"
        self.assertNotEqual(f.fingerprints(report(checks=checks))[0]["fingerprint"], base, "kind")
        self.assertNotEqual(f.fingerprints(report(lane="financial"))[0]["fingerprint"], base, "lane")

    def test_distinct_numbered_tests_stay_distinct(self):
        prints = set()
        for title in ("case 1", "case 2"):
            checks = json.loads(report())["checks"]
            checks[0]["failure"]["test_id"] = title
            prints.add(f.fingerprints(report(checks=checks))[0]["fingerprint"])
        self.assertEqual(len(prints), 2)

    def test_unexplained_and_blocked_checks_are_still_fingerprinted(self):
        checks = [{"name": "rust", "status": "failed"}, {"name": "financial-python", "status": "blocked"}]
        receipts = f.fingerprints(report(checks=checks))
        self.assertEqual([r["kind"] for r in receipts], ["unexplained", "status:blocked"])
        self.assertEqual(len({r["fingerprint"] for r in receipts}), 2)

    def test_passed_report_has_no_receipts(self):
        self.assertEqual(f.fingerprints(report(checks=[passed("a")])), [])


class InvalidReports(unittest.TestCase):
    def refused(self, data, reason):
        with self.assertRaises(f.ReportInvalid) as caught:
            f.fingerprints(data)
        self.assertEqual(caught.exception.reason, reason)

    def test_malformed_inputs_fail_closed(self):
        good = json.loads(report())
        self.refused(b"{not json", "report_not_json")
        self.refused(b"\xff", "report_not_json")
        self.refused(b'{"x": NaN}', "report_not_json")
        self.refused(b"[]", "report_not_object")
        for key, value, reason in (("lane", "", "lane_invalid"), ("lane", "../x", "lane_invalid"),
                                   ("revision", "abc", "revision_invalid"), ("revision", None, "revision_invalid"),
                                   ("source_sha256", "z" * 64, "source_sha256_invalid"), ("checks", {}, "checks_invalid"),
                                   ("checks", [], "no_checks")):
            bad = dict(good, **{key: value})
            self.refused(json.dumps(bad).encode(), reason)

    def test_ambiguous_or_unhashable_json_is_refused(self):
        good = report(checks=[passed("a"), {"name": "b", "status": "failed"}])
        # Without the refusal the later `status` would win and the failed check would read as passed.
        self.refused(good.replace(b'"status": "failed"', b'"status": "failed", "status": "passed"', 1), "report_not_json")
        self.refused(b'{"checks": ' + b"[" * 100_000 + b"]" * 100_000 + b"}", "report_not_json")
        self.refused(report(checks=[dict(passed("a"), reason="\ud800")]), "report_not_json")
        self.refused(report(checks=[{"name": "a", "status": ["passed"]}]), "status_invalid")

    def test_identifiers_do_not_accept_a_trailing_newline(self):
        good = json.loads(report())
        for name in ("lane", "revision", "source_sha256"):
            with self.subTest(name):
                self.refused(json.dumps(dict(good, **{name: good[name] + "\n"})).encode(), f"{name}_invalid")

    def test_check_level_problems(self):
        self.refused(report(checks=[{"status": "passed"}]), "check_invalid")
        self.refused(report(checks=[passed("a"), passed("a")]), "check_name_duplicate")
        self.refused(report(checks=[{"name": "a", "status": "green"}]), "status_invalid")
        bad = passed("a")
        bad["counts"] = {"collected": 5, "passed": 1, "failed": 0, "skipped": 0}
        self.refused(report(checks=[bad]), "counts_invalid")
        bad = passed("a")
        bad["counts"]["passed"] = True
        self.refused(report(checks=[bad]), "counts_invalid")
        self.refused(report(checks=[dict(passed("a"), failure="boom")]), "check_invalid")

    def test_lane_status_must_agree_with_checks(self):
        self.refused(report(checks=[passed("a"), {"name": "b", "status": "failed"}], status="passed"), "status_inconsistent")
        self.refused(report(checks=[passed("a")], status="failed"), "status_inconsistent")
        self.refused(report(checks=[passed("a")], status=None) .replace(b'"status": "passed"\n}', b'"status": null\n}'),
                     "status_inconsistent")


EXPECTED = {"python": ["python-ci-tests", "python-evaluation-tests"], "rust": ["rust-tests"]}


class Coverage(unittest.TestCase):
    def test_complete_only_when_every_expected_check_passed_at_head(self):
        reports = [report(checks=[passed("python-ci-tests"), passed("python-evaluation-tests")]),
                   report(lane="rust", checks=[passed("rust-tests")])]
        result = f.coverage(EXPECTED, reports, HEAD)
        self.assertEqual(result["contract"], "gefi.ci-intel.coverage.v2")
        self.assertEqual(result["sha"], HEAD)
        self.assertNotIn("head_sha", result)
        self.assertEqual((result["complete"], result["states"], result["expected"]), (True, {"passed": 3}, 3))
        self.assertEqual((result["line_coverage"], result["branch_coverage"]), ("not_measured", "not_measured"))
        self.assertTrue(all(e["report_sha256"] for e in result["entries"]))

    def test_missing_lane_report_is_not_success(self):
        result = f.coverage(EXPECTED, [report(checks=[passed("python-ci-tests"), passed("python-evaluation-tests")])], HEAD)
        self.assertFalse(result["complete"])
        self.assertEqual(result["states"], {"missing": 1, "passed": 2})
        self.assertEqual([e["check"] for e in result["entries"] if e["state"] == "missing"], ["rust-tests"])

    def test_no_reports_at_all(self):
        result = f.coverage(EXPECTED, [], HEAD)
        self.assertEqual((result["complete"], result["states"]), (False, {"missing": 3}))

    def test_missing_check_inside_a_present_report(self):
        result = f.coverage(EXPECTED, [report(checks=[passed("python-ci-tests")])], HEAD)
        self.assertEqual(result["states"], {"missing": 2, "passed": 1})

    def test_stale_revision_is_not_covered(self):
        reports = [report(revision=OLD, checks=[passed("python-ci-tests"), passed("python-evaluation-tests")]),
                   report(lane="rust", checks=[passed("rust-tests")])]
        result = f.coverage(EXPECTED, reports, HEAD)
        self.assertFalse(result["complete"])
        self.assertEqual(result["states"], {"passed": 1, "stale": 2})
        stale = [e for e in result["entries"] if e["state"] == "stale"]
        self.assertEqual(stale[0]["observed_shas"], [OLD])

    def test_failed_and_empty_checks(self):
        empty = passed("python-evaluation-tests", collected=0)
        result = f.coverage(EXPECTED, [report(), report(lane="rust", checks=[passed("rust-tests")]),
                                       report(checks=[json.loads(report())["checks"][0], empty])], HEAD)
        # Two different python reports at HEAD conflict; neither is trusted.
        self.assertEqual(result["states"], {"conflict": 2, "passed": 1})
        result = f.coverage(EXPECTED, [report(checks=[json.loads(report())["checks"][0], empty]),
                                       report(lane="rust", checks=[passed("rust-tests")])], HEAD)
        self.assertEqual(result["states"], {"empty": 1, "not_passed": 1, "passed": 1})
        self.assertFalse(result["complete"])

    def test_identical_duplicate_report_is_not_a_conflict(self):
        data = report(checks=[passed("python-ci-tests"), passed("python-evaluation-tests")])
        result = f.coverage({"python": EXPECTED["python"]}, [data, data], HEAD)
        self.assertEqual(result["states"], {"passed": 2})

    def test_invalid_report_is_listed_and_covers_nothing(self):
        bad = report(checks=[passed("python-ci-tests"), passed("python-evaluation-tests")], status="failed")
        result = f.coverage(EXPECTED, [bad, report(lane="rust", checks=[passed("rust-tests")])], HEAD)
        self.assertEqual(result["invalid_reports"], [{"index": 0, "report_sha256": hashlib.sha256(bad).hexdigest(),
                                                      "reason": "status_inconsistent"}])
        self.assertEqual(result["states"], {"missing": 2, "passed": 1})

    def test_unexpected_checks_are_reported_but_do_not_count(self):
        reports = [report(checks=[passed("python-ci-tests"), passed("python-evaluation-tests"), passed("extra")]),
                   report(lane="rust", checks=[passed("rust-tests")]), report(lane="web", checks=[passed("e2e")])]
        result = f.coverage(EXPECTED, reports, HEAD)
        self.assertTrue(result["complete"])
        self.assertEqual(result["unexpected"], [{"lane": "python", "check": "extra", "status": "passed"},
                                                {"lane": "web", "check": "e2e", "status": "passed"}])

    def test_bad_arguments(self):
        for head in ("abc", None, HEAD.upper()):
            with self.assertRaises(ValueError) as caught:
                f.coverage(EXPECTED, [], head)
            self.assertEqual(str(caught.exception), "sha_invalid")
        for expected in ({}, {"python": []}, {"../x": ["a"]}):
            with self.assertRaises(ValueError):
                f.coverage(expected, [], HEAD)


if __name__ == "__main__":
    unittest.main()
