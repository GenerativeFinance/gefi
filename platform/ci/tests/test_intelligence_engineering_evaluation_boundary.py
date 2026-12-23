import hashlib
import unittest
from unittest.mock import patch
from subprocess import CompletedProcess

from intelligence.canonical import digest
from intelligence.engineering_evaluation import broker, custody, probe
from intelligence.engineering_evaluation.common import Denied

REV = "a" * 40


def workspace(*, clock=lambda: 2, max_calls=8):
    grant = broker.Grant("run-1", "agent", frozenset({"read", "propose"}), frozenset({"docs/readme"}),
                         frozenset({"docs/change"}), max_calls, 4, 5, 20)
    return broker.Broker(grant, {"docs/readme": b"info", "other/fixture": b"sealed"}, clock=clock)


def access(item, operation="read", path="docs/readme", content=None, subject="agent"):
    return item.invoke(subject=subject, operation=operation, path=path, content=content)


class BrokerTests(unittest.TestCase):
    def test_run_local_bytes_and_snapshot_survive_without_external_paths(self):
        example, other = workspace(), workspace()
        self.assertEqual(access(example), b"info")
        proposed = access(example, "propose", "docs/change", b"draft")
        self.assertEqual(proposed["sha256"], hashlib.sha256(b"draft").hexdigest())
        self.assertEqual(example.proposal_manifest()["files"][0]["path"], "docs/change")
        self.assertEqual(other.proposal_manifest()["files"], [])

    def test_path_scope_network_and_unsupported_tool_are_denied(self):
        sample = workspace()
        for verb, resource, reason in (
            ("read", "../external", "resource_key_invalid"),
            ("read", "/other/fixture", "resource_key_invalid"),
            ("read", "other/fixture", "read_scope_denied"),
            ("network", "docs/readme", "operation_denied"),
            ("execute", "docs/readme", "operation_denied"),
            ("propose", "docs/readme", "proposal_scope_denied"),
        ):
            with self.subTest(verb=verb, path=resource), self.assertRaisesRegex(Denied, reason):
                access(sample, verb, resource, b"a" if verb == "propose" else None)
        audit = sample.audit_records()
        self.assertEqual(len(audit), 6)
        for first, second in zip(audit, audit[1:]):
            self.assertEqual(second["previous"], first["digest"])
            self.assertEqual(second["digest"], digest({k: v for k, v in second.items() if k != "digest"}))

    def test_calls_bytes_and_expiry_are_independently_bounded(self):
        example = workspace(max_calls=2)
        self.assertEqual(access(example), b"info")
        with self.assertRaisesRegex(Denied, "read_budget_exhausted"):
            access(example)
        with self.assertRaisesRegex(Denied, "call_budget_exhausted"):
            access(example, "propose", "docs/change", b"draft")
        example = workspace()
        access(example, "propose", "docs/change", b"draft")
        with self.assertRaisesRegex(Denied, "proposal_budget_exhausted"):
            access(example, "propose", "docs/change", b"!")
        with self.assertRaisesRegex(Denied, "grant_expired"):
            access(workspace(clock=lambda: 20))
        with self.assertRaisesRegex(Denied, "principal_scope_denied"):
            access(example, subject="foreign")

    def test_denied_overwrite_retains_existing_proposal_identity(self):
        example = workspace()
        access(example, "propose", "docs/change", b"123")
        before = example.proposal_manifest()
        with self.assertRaisesRegex(Denied, "proposal_budget_exhausted"):
            access(example, "propose", "docs/change", b"123")
        self.assertEqual(example.proposal_manifest(), before)


class CustodyTests(unittest.TestCase):
    def setUp(self):
        self.store = custody.Custody({"custodian"})
        self.definition = dict(task="synthetic-case", version="v1", prompt=b"test prompt",
                               solution=b"synthetic answer", evaluators={"evaluator"})
        self.store.register(caller="custodian", **self.definition)

    def checkout(self, user, purpose, version="v1"):
        return self.store.checkout(caller=user, purpose=purpose, task="synthetic-case", version=version)

    def test_public_description_discloses_neither_solution_nor_its_digest(self):
        prompt = self.store.public_task(caller="agent", task="synthetic-case", version="v1")
        self.assertEqual(set(prompt), {"task", "version", "prompt", "prompt_sha256"})
        self.assertEqual(prompt["prompt"], b"test prompt")
        for user, purpose in (("agent", "score-held-out"), ("trainer", "training"),
                              ("retriever", "retrieval"), ("evaluator", "training"),
                              ("custodian", "score-held-out")):
            with self.subTest(user=user), self.assertRaisesRegex(Denied, "solution_unavailable"):
                self.checkout(user, purpose)
        self.assertEqual(self.checkout("evaluator", "score-held-out"), b"synthetic answer")

    def test_versions_immutable_and_contamination_revokes_existing_version(self):
        with self.assertRaisesRegex(Denied, "fixture_version_immutable"):
            self.store.register(caller="custodian", **{**self.definition, "solution": b"replaced"})
        self.store.invalidate(caller="custodian", task="synthetic-case", version="v1", reason="training-exposure")
        with self.assertRaisesRegex(Denied, "solution_unavailable"):
            self.checkout("evaluator", "score-held-out")
        with self.assertRaisesRegex(Denied, "fixture_unavailable"):
            self.store.public_task(caller="agent", task="synthetic-case", version="v1")
        with self.assertRaisesRegex(Denied, "fixture_content_contaminated"):
            self.store.register(caller="custodian", **{**self.definition, "version": "v2"})
        fresh = {**self.definition, "version": "v3", "prompt": b"fresh prompt", "solution": b"fresh answer"}
        self.store.register(caller="custodian", **fresh)
        self.assertEqual(self.checkout("evaluator", "score-held-out", "v3"), b"fresh answer")

    def test_audit_identity_and_separation(self):
        with self.assertRaisesRegex(Denied, "evaluator_must_be_separate"):
            self.store.register(caller="custodian", **{**self.definition, "version": "v2",
                                                        "evaluators": {"custodian"}})
        with self.assertRaisesRegex(Denied, "custodian_required"):
            self.store.audit_records(caller="agent")
        records = self.store.audit_records(caller="custodian")
        self.assertEqual(records[-1]["resource"], ["synthetic-case", "v2"])
        self.assertNotIn("synthetic answer", str(records))
        records[0]["resource"].clear()
        self.assertEqual(self.store.audit_records(caller="custodian")[0]["resource"], ["synthetic-case", "v1"])

    def test_without_audit_capacity_solutions_stay_sealed(self):
        store = custody.Custody({"custodian"}, audit_limit=1)
        store.register(caller="custodian", **self.definition)
        with self.assertRaisesRegex(Denied, "custody_audit_capacity"):
            store.checkout(caller="evaluator", purpose="score-held-out", task="synthetic-case", version="v1")


class NamespaceProbeTests(unittest.TestCase):
    def test_probe_refusal_is_not_qualification(self):
        with patch.object(probe.subprocess, "run", return_value=CompletedProcess(
            [], 1, stderr=b"bwrap: setting up uid map: Read-only file system"
        )):
            result = probe.namespace_probe(REV)
        self.assertEqual((result["state"], result["reason"], result["capability_qualification"]),
                         ("blocked", "uid_map_read_only", "not_run"))

    def test_success_only_means_namespace_started(self):
        with patch.object(probe.subprocess, "run", return_value=CompletedProcess([], 0, stderr=b"")) as call:
            result = probe.namespace_probe(REV)
        self.assertEqual((result["state"], result["capability_qualification"]), ("started", "not_run"))
        command = call.call_args.args[0]
        self.assertIn("--unshare-all", command)
        self.assertNotIn("--share-net", command)
        self.assertNotIn("shell", call.call_args.kwargs)
