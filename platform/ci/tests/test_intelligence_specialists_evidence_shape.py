"""INT-10.05 (#1655): invalid or revoked evidence never reads back as passed; platform subroles stay separate."""
import hashlib
import unittest

from intelligence.local_runtime.common import canonical
from intelligence.specialists import dispatch as d

REV = "a" * 40
SUBJECT = {"subject_id": "round-a", "artifact_sha256": "1" * 64}
MODEL = ("model-report", "fixture-1")
# Written by hand from the README, not read from the code under test.
PASSING = {
    "verification-readback": ("verification-readback", {"recorded_outcome": "verified"}),
    "secure-review-readback": ("secure-code-review", {"recorded_outcome": "reviewed"}),
    "privacy-readback": ("privacy-audit", {"recorded_outcome": "conditional_bound"}),
}
SUBROLES = {**{tool: subrole for tool, (subrole, _) in PASSING.items()}, "platform-config-review": "platform-config"}


def run(tool, evidence, args=SUBJECT, *, role=d.PLATFORM, subrole=None, grants=None, model=None):
    subrole = subrole if subrole is not None else SUBROLES.get(tool)
    payload = canonical(evidence)
    row = d.Reference("reference-a", REV, role, SUBROLES.get(tool), tool, "model" if model else "domain", model,
                      True, True, hashlib.sha256(payload).hexdigest(), payload)
    grant = d.Grant(REV, frozenset(grants or {(role, subrole)}), frozenset({MODEL}))
    return d.dispatch({"schema": d.REQUEST, "role": role, "subrole": subrole, "tool": tool,
                       "model": {"model_id": model[0], "version": model[1]} if model else None,
                       "knowledge_mode": "model", "arguments": args}, grant=grant, library=d.Library([row]))


class EvidenceShapeTests(unittest.TestCase):
    def assert_refused(self, output, reason):
        self.assertEqual((output["status"], output["reason"], output["result"]), ("refused", reason, None))

    def test_passing_evidence_with_a_contradicting_field_is_refused(self):
        for tool, (_, outcome) in PASSING.items():
            self.assertEqual(run(tool, {**SUBJECT, **outcome})["status"], "completed")
            for extra in ({"revoked": True}, {"withdrawn": True}, {"proof_valid": False}, {"expires_at": 1}):
                with self.subTest(tool=tool, extra=extra):
                    self.assert_refused(run(tool, {**SUBJECT, **outcome, **extra}), "reference_fields_unsupported")

    def test_missing_outcome_or_binding_is_refused(self):
        for tool, (_, outcome) in PASSING.items():
            for evidence in (SUBJECT, outcome, {}):
                with self.subTest(tool=tool, evidence=evidence):
                    self.assert_refused(run(tool, evidence), "reference_fields_unsupported")

    def test_invalid_proof_and_unknown_outcomes_are_refused(self):
        for outcome in ("invalid", "unknown", "", None, True, ["verified"]):
            with self.subTest(outcome=outcome):
                self.assert_refused(run("verification-readback", {**SUBJECT, "recorded_outcome": outcome}),
                                    "verification_receipt_not_passed")

    def test_report_lineage_with_a_revocation_is_refused(self):
        evidence = {**SUBJECT, "review": "recorded", "complete": True}
        self.assertEqual(run("report-lineage", evidence, role=d.DATA, model=MODEL)["status"], "completed")
        self.assert_refused(run("report-lineage", {**evidence, "revoked": True}, role=d.DATA, model=MODEL),
                            "reference_fields_unsupported")

    def test_malformed_or_revoked_binding_scope_is_refused(self):
        args = {"binding_ids": ["metrics"]}
        self.assertEqual(run("platform-config-review", {"approved_binding_ids": ["metrics"]}, args)["status"],
                         "completed")
        for approved in ("metrics", ["metrics", "metrics"], ["metrics", 5], ["metrics", "bad name"], None):
            with self.subTest(approved=approved):
                self.assert_refused(run("platform-config-review", {"approved_binding_ids": approved}, args),
                                    "reference_payload_invalid")
        self.assert_refused(run("platform-config-review", {"approved_binding_ids": ["metrics"], "revoked": True}, args),
                            "reference_fields_unsupported")
        self.assert_refused(run("platform-config-review", {"approved_binding_ids": []}, args),
                            "configuration_binding_outside_review")


class SubroleSeparationTests(unittest.TestCase):
    def test_no_platform_subrole_can_use_another_subroles_tool(self):
        attempts = 0
        for held in SUBROLES.values():
            for tool, owner in SUBROLES.items():
                if owner == held:
                    continue
                evidence = {**SUBJECT, "recorded_outcome": "verified"}
                claimed = run(tool, evidence, subrole=owner, grants={(d.PLATFORM, held)})
                own = run(tool, evidence, subrole=held, grants={(d.PLATFORM, held)})
                self.assertEqual((claimed["status"], claimed["reason"]), ("refused", "role_or_subrole_not_granted"))
                self.assertEqual((own["status"], own["reason"]), ("refused", "tool_outside_role"))
                attempts += 2
        self.assertEqual(attempts, 24)


if __name__ == "__main__":
    unittest.main()
