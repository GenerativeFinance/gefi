"""Validate platform/security/release-gates.json (#1281).

The register lists security gate rows. It never edits or restates platform/ci/gates.json.
"""
import copy
import json
import re
import sys
import unittest
from datetime import timedelta
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import image_scan_policy  # noqa: E402

PLATFORM = Path(__file__).resolve().parents[2]
REGISTER = PLATFORM / "security" / "release-gates.json"
GATES = PLATFORM / "ci" / "gates.json"
COMMON = PLATFORM / "packages" / "schemas" / "src" / "domain" / "common.ts"
THREAT_MODEL = PLATFORM / "docs" / "security" / "platform-threat-model.md"
PRIORITIES = {"P0", "P1", "P2", "supporting"}
REQUIRED = ("id", "priority", "title", "source", "owner", "issues", "evidence", "result")
ALLOWED = set(REQUIRED) | {"reason", "gates_json", "checked_at"}
LINK = re.compile(r"^https://github\.com/GenerativeFinance/gefi/(issues|pull|blob|actions/runs|commit)/\S+$")


def statuses():
    match = re.search(r"Status\s*=\s*z\.enum\(\[([^\]]+)\]\)", COMMON.read_text())
    if not match:
        raise AssertionError("Status enum not found in common.ts")
    return set(re.findall(r'"([a-z_]+)"', match.group(1)))


def validate(register, status_values, gate_keys):
    errors = []
    rows = register.get("rows")
    if not isinstance(rows, list) or not rows:
        return ["register has no rows"]
    seen = set()
    for row in rows:
        rid = row.get("id", "<missing id>")
        for field in REQUIRED:
            if field not in row or row[field] in ("", None):
                errors.append(f"{rid}: missing {field}")
        for field in set(row) - ALLOWED:
            errors.append(f"{rid}: unknown field {field}")
        if rid in seen:
            errors.append(f"{rid}: duplicate id")
        seen.add(rid)
        if row.get("priority") not in PRIORITIES:
            errors.append(f"{rid}: unknown priority {row.get('priority')!r}")
        result = row.get("result")
        if result not in status_values:
            errors.append(f"{rid}: unknown result {result!r}")
        for key in row.get("gates_json", []) or []:
            if key not in gate_keys:
                errors.append(f"{rid}: unknown gates.json key {key!r}")
        evidence = row.get("evidence") or []
        if not isinstance(evidence, list) or any(not isinstance(e, str) or not LINK.match(e) for e in evidence):
            errors.append(f"{rid}: evidence must be a list of repository links")
        if result != "not_run" and not evidence:
            errors.append(f"{rid}: result {result} has no evidence link")
        if result != "passed" and not (row.get("reason") or "").strip():
            errors.append(f"{rid}: result {result} has no reason")
        if result != "not_run" and not row.get("checked_at"):
            errors.append(f"{rid}: result {result} has no checked_at")
        if not isinstance(row.get("issues"), list) or not all(isinstance(n, int) for n in row.get("issues", [])):
            errors.append(f"{rid}: issues must be a list of issue numbers")
    return errors


class ReleaseGateRegisterTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.register = json.loads(REGISTER.read_text())
        cls.statuses = statuses()
        cls.gate_keys = set(json.loads(GATES.read_text()))

    def check(self, register):
        return validate(register, self.statuses, self.gate_keys)

    def test_committed_register_is_valid(self):
        self.assertEqual(self.check(self.register), [])

    def test_status_vocabulary_is_read_from_common_ts(self):
        self.assertEqual(self.statuses, {"not_run", "blocked", "failed", "passed", "inconclusive"})

    def test_first_merge_results_are_all_not_run(self):
        self.assertEqual({row["result"] for row in self.register["rows"]}, {"not_run"})

    def test_row_counts_match_research_gates(self):
        counts = {}
        for row in self.register["rows"]:
            counts[row["priority"]] = counts.get(row["priority"], 0) + 1
        self.assertEqual(counts, {"P0": 11, "P1": 6, "P2": 6, "supporting": 3})
        issues = {n for row in self.register["rows"] for n in row["issues"]}
        self.assertTrue({1215, 1219, 1220} <= issues)

    def test_recovery_targets_and_scanning_threshold(self):
        recovery = self.register["recovery_targets"]
        self.assertEqual((recovery["recovery_point_minutes"], recovery["recovery_time_minutes"]), (15, 240))
        self.assertIn("hypothesis", recovery["nature"])
        scan = self.register["scanning_threshold"]
        self.assertEqual(scan["fail_at"], ["high", "critical"])
        self.assertIs(scan["dispositions_may_waive"], False)
        # The one exception (owner, 24 December 2026) is for images, and the register states the limit the policy enforces.
        exception = scan["image_exception"]
        self.assertEqual(timedelta(days=exception["longest_acceptance_days"]), image_scan_policy.LONGEST_ACCEPTANCE)
        self.assertTrue((Path(__file__).resolve().parents[3] / exception["enforced_by"]).is_file())

    def test_register_does_not_restate_gates_json_status(self):
        for row in self.register["rows"]:
            if row.get("gates_json"):
                text = json.dumps(row)
                for word in ("implemented", "blocked"):
                    self.assertNotIn(f'"{word}"', text, row["id"])

    def test_threat_model_row_references_exist(self):
        ids = {row["id"] for row in self.register["rows"]}
        referenced = set(re.findall(r"`((?:P[0-2]|S)-[a-z0-9-]+)`", THREAT_MODEL.read_text()))
        self.assertTrue(referenced)
        self.assertEqual(referenced - ids, set())

    def mutated(self, change):
        register = copy.deepcopy(self.register)
        change(register["rows"][0])
        return self.check(register)

    def test_rejects_unknown_result(self):
        errors = self.mutated(lambda row: row.update(result="green"))
        self.assertTrue(any("unknown result" in e for e in errors), errors)

    def test_rejects_unknown_gates_json_key(self):
        errors = self.mutated(lambda row: row.update(gates_json=["no-such-gate"]))
        self.assertTrue(any("unknown gates.json key" in e for e in errors), errors)

    def test_rejects_missing_owner(self):
        errors = self.mutated(lambda row: row.pop("owner"))
        self.assertTrue(any("missing owner" in e for e in errors), errors)

    def test_rejects_result_without_evidence_link(self):
        errors = self.mutated(lambda row: row.update(result="blocked", evidence=[], checked_at="2026-12-14"))
        self.assertTrue(any("has no evidence link" in e for e in errors), errors)

    def test_rejects_non_passed_row_without_reason(self):
        errors = self.mutated(lambda row: row.pop("reason"))
        self.assertTrue(any("has no reason" in e for e in errors), errors)

    def test_passed_row_with_evidence_and_no_reason_is_accepted(self):
        def change(row):
            row.update(result="passed", checked_at="2026-12-14")
            row.pop("reason")
        self.assertEqual(self.mutated(change), [])


if __name__ == "__main__":
    unittest.main()
