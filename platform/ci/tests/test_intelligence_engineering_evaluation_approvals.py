"""INT-11.01 (#1656): explicit approvals bind exact bytes once; every refused attempt is accounted for."""
import hashlib
import unittest

from intelligence.engineering_evaluation import broker
from intelligence.engineering_evaluation.common import Denied

CHANGE, OTHER = b"reviewed change", b"swapped change"
SHA = hashlib.sha256(CHANGE).hexdigest()


class Clock:
    now = 1

    def __call__(self):
        return self.now


def build(clock=None, **changes):
    values = dict(run="run-1", subject="agent", operations=frozenset({"read", "propose"}),
                  readable=frozenset({"docs/readme"}), proposable=frozenset({"docs/open", "ci/gated"}),
                  max_calls=20, max_read_bytes=100, max_proposal_bytes=100, expires_at=100,
                  approval_required=frozenset({"ci/gated"}), approvers=frozenset({"owner"}))
    return broker.Broker(broker.Grant(**{**values, **changes}), {"docs/readme": b"info"}, clock=clock or Clock())


def propose(item, content=CHANGE, path="ci/gated", subject="agent"):
    return item.invoke(subject=subject, operation="propose", path=path, content=content)


def approve(item, **changes):
    item.approve(**{**dict(approver="owner", path="ci/gated", sha256=SHA, expires_at=50), **changes})


class ApprovalTests(unittest.TestCase):
    def refused(self, reason, call, *args, **kwargs):
        with self.assertRaises(Denied) as caught:
            call(*args, **kwargs)
        self.assertEqual(str(caught.exception), reason)

    def test_gated_path_needs_approval_and_open_path_does_not(self):
        item = build()
        self.refused("explicit_approval_required", propose, item)
        self.assertEqual(item.proposal_manifest()["files"], [])
        self.assertEqual(propose(item, path="docs/open")["sha256"], SHA)

    def test_approval_is_exact_and_single_use(self):
        item = build()
        approve(item)
        self.refused("explicit_approval_required", propose, item, OTHER)
        self.assertEqual(propose(item)["sha256"], SHA)
        self.refused("explicit_approval_required", propose, item)
        self.assertEqual([row["sha256"] for row in item.proposal_manifest()["files"]], [SHA])

    def test_approval_does_not_cross_runs(self):
        first, second = build(), build(run="run-2")
        approve(first)
        self.refused("explicit_approval_required", propose, second)

    def test_approval_expires_at_its_boundary(self):
        clock = Clock()
        item = build(clock)
        approve(item)
        clock.now = 50
        self.refused("explicit_approval_required", propose, item)
        approve(item, expires_at=60)
        clock.now = 59
        self.assertEqual(propose(item)["bytes"], len(CHANGE))

    def test_only_a_named_approver_other_than_the_subject_can_approve(self):
        item = build()
        for name in ("agent", "stranger", None, ["owner"]):
            self.refused("approver_required", approve, item, approver=name)
        self.refused("explicit_approval_required", propose, item)
        for changes in ({"approvers": frozenset({"agent"})}, {"approvers": frozenset()},
                        {"approval_required": frozenset({"docs/readme"})}):
            with self.subTest(changes=changes):
                self.refused("approval_policy_invalid", build, **changes)

    def test_approval_input_is_bounded(self):
        item = build()
        for changes, reason in (({"path": "docs/open"}, "approval_scope_denied"),
                                ({"path": "../ci/gated"}, "resource_key_invalid"),
                                ({"sha256": "abc"}, "invalid_identity"),
                                ({"expires_at": 1}, "invalid_count"), ({"expires_at": 101}, "invalid_count")):
            with self.subTest(changes=changes):
                self.refused(reason, approve, item, **changes)
        approve(item)
        self.refused("approval_already_open", approve, item)
        clock = Clock()
        item = build(clock)
        clock.now = 100
        self.refused("grant_expired", approve, item)


class AuditTests(unittest.TestCase):
    def test_every_denial_is_counted_and_rows_name_the_path(self):
        item = build(max_calls=3)
        approve(item)
        propose(item)
        for path in ("docs/open/../../etc", "other/file"):
            with self.assertRaises(Denied):
                item.invoke(subject="agent", operation="read", path=path)
        with self.assertRaises(Denied):
            propose(item, subject="foreign")
        with self.assertRaises(Denied):
            propose(item)
        rows = [(r["operation"], r["subject"], r["outcome"], r["resource"]) for r in item.audit_records()]
        self.assertEqual(rows, [
            ("approve", "owner", "approved", "ci/gated"),
            ("propose", "agent", "allowed", "ci/gated"),
            ("read", "agent", "resource_key_invalid", None),
            ("read", "agent", "read_scope_denied", "other/file"),
            ("propose", "unattributed", "principal_scope_denied", None),
            ("propose", "agent", "call_budget_exhausted", None)])
        self.assertEqual(item.unbudgeted_denials(), 2)

    def test_flood_cannot_grow_the_audit_or_spend_the_grant(self):
        item = build(max_calls=1)
        for _ in range(1000):
            with self.assertRaises(Denied):
                propose(item, subject="foreign")
        self.assertEqual((len(item.audit_records()), item.unbudgeted_denials()), (256, 1000))
        self.assertEqual(item.invoke(subject="agent", operation="read", path="docs/readme"), b"info")


if __name__ == "__main__":
    unittest.main()
