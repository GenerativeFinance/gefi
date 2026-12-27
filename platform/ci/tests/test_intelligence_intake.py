"""Fixtures for the one-transaction intake (#1618, #1619). Run from `platform/ci`:

    python3 -m unittest tests.test_intelligence_intake

Keys, records and the private values are synthetic. Crash recovery uses a real child process that calls `os._exit`
inside the transaction.
"""
import hashlib
import json
import shutil
import sqlite3
import subprocess
import sys
import tempfile
import threading
import unittest
from pathlib import Path

CI = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(CI))
from intelligence import ingest_auth as ia  # noqa: E402
from intelligence import ingest_queue as iq  # noqa: E402
from intelligence import intake, redaction, strict_jsonl  # noqa: E402

NOW = 1_797_688_800
SHA = "6958fd36cf509f1c4be50891d5cc5eedddbe4ccf"
OTHER_SHA = "49803a8932c1f57b92a8af2047cb36ede35c4fba"
AUDIENCE, ISSUER = "gefi-intel-indexer", "gefi-intel-collector"
SCHEMA = "gefi.ci-intel.synthetic-result.v1"
REGISTRY = {SCHEMA: {**{name: strict_jsonl.Field("string") for name in ("schema", "repository", "sha", "test", "note")},
                     "run_id": strict_jsonl.Field("integer")}}
POLICY = {"schema": redaction.Rule("attribution", "schema"), "repository": redaction.Rule("attribution", "repository"),
          "sha": redaction.Rule("attribution", "sha"), "run_id": redaction.Rule("attribution", "positive_int"),
          "test": redaction.Rule("public"), "note": redaction.Rule("secret")}
BINDINGS = {"repository": "repository", "sha": "revision", "run_id": "run_id"}
CANARY = "synthetic private canary"


def key(name, project="gefi", repository="GenerativeFinance/gefi"):
    return ia.Key(name, hashlib.sha256(b"gefi-intake-synthetic-test-key:" + name.encode()).digest(), ISSUER, project,
                  repository)


KEY = key("collector-a")
STUDIO = key("collector-b", "studio", "GenerativeFinance/studio")


def payload(*tests, **change):
    record = {"schema": SCHEMA, "repository": KEY.repository, "sha": SHA, "run_id": 4242, "note": CANARY, **change}
    return b"".join(json.dumps({**record, "test": test}).encode() + b"\n" for test in tests or ("ledger",))


def envelope(body, nonce="a" * 24, signer=KEY, **change):
    fields = {"contract": ia.CONTRACT, "key_id": signer.key_id, "issuer": ISSUER, "audience": AUDIENCE,
              "project": signer.project, "repository": signer.repository, "revision": SHA, "run_id": 4242,
              "payload_digest": ia.payload_digest(body), "issued_at": NOW - 5, "expires_at": NOW + 115, "nonce": nonce}
    return json.dumps(ia.sign({**fields, **change}, signer)).encode()


def build(path, **options):
    return intake.Intake(str(path), AUDIENCE, ia.keyring(KEY, STUDIO), REGISTRY, POLICY, BINDINGS, **options)


class Base(unittest.TestCase):
    def setUp(self):
        self.dir = Path(tempfile.mkdtemp(prefix="gefi-intake-"))
        self.addCleanup(shutil.rmtree, self.dir, True)
        self.path = self.dir / "intake.sqlite"
        self.intake = build(self.path)
        self.addCleanup(self.intake.close)

    def rows(self):
        db = sqlite3.connect(self.path)
        try:
            return tuple(db.execute(f"SELECT count(*) FROM {table}").fetchone()[0]
                         for table in ("ingest_nonces", "messages", "audit"))
        finally:
            db.close()

    def refused(self, kind, reason, raw_envelope, body, **options):
        before = self.rows()
        with self.assertRaises(kind) as caught:
            self.intake.accept(raw_envelope, body, NOW, **options)
        self.assertEqual(caught.exception.reason, reason)
        self.assertEqual(self.rows(), before, "a refusal must write nothing and leave the nonce unused")
        return caught.exception


class Accept(Base):
    def test_a_delivery_is_redacted_then_stored_with_its_nonce(self):
        body = payload("ledger", "rounding")
        result = self.intake.accept(envelope(body), body, NOW, expected_revision=SHA)
        self.assertEqual((result["outcome"], result["records"]), ("enqueued", 2))
        self.assertEqual(result["findings"], [{"line": n, "path": "note", "detector": "field", "count": 1} for n in (1, 2)])
        self.assertEqual(self.rows(), (1, 1, 1))
        stored = b"".join(file.read_bytes() for file in self.dir.iterdir())
        self.assertNotIn(CANARY.encode(), stored)
        done = self.intake.queue.process_one(
            lambda project, data: [iq.Record(r["test"], r) for r in map(json.loads, data.splitlines())], NOW)
        self.assertEqual((done["outcome"], done["records"]), ("done", 2))
        db = sqlite3.connect(self.path)
        self.addCleanup(db.close)
        bodies = [json.loads(text) for (text,) in db.execute("SELECT body FROM records ORDER BY record_key")]
        self.assertEqual(bodies, [{"schema": SCHEMA, "repository": "GenerativeFinance/gefi", "sha": SHA, "run_id": 4242,
                                   "note": "[REDACTED:field]", "test": test} for test in ("ledger", "rounding")])

    def test_the_same_evidence_under_a_new_nonce_is_one_message(self):
        body = payload()
        first = self.intake.accept(envelope(body), body, NOW)
        second = self.intake.accept(envelope(body, "b" * 24), body, NOW)
        self.assertEqual((second["outcome"], second["message_id"]), ("duplicate", first["message_id"]))
        self.assertEqual(self.rows()[:2], (2, 1))

    def test_another_run_or_revision_is_another_message(self):
        ids = set()
        for number, (sha, run) in enumerate(((SHA, 4242), (SHA, 4243), (OTHER_SHA, 4242))):
            body = payload(sha=sha, run_id=run)
            ids.add(self.intake.accept(envelope(body, f"{number}" * 24, revision=sha, run_id=run), body, NOW)["message_id"])
        self.assertEqual(len(ids), 3)

    def test_a_string_run_id_binds_to_the_signed_number(self):
        registry = {SCHEMA: {**REGISTRY[SCHEMA], "run_id": strict_jsonl.Field("string")}}
        policy = {**POLICY, "run_id": redaction.Rule("public")}
        other = intake.Intake(str(self.dir / "string.sqlite"), AUDIENCE, ia.keyring(KEY), registry, policy, BINDINGS)
        self.addCleanup(other.close)
        body = payload(run_id="4242")
        self.assertEqual(other.accept(envelope(body), body, NOW)["outcome"], "enqueued")


class Refusals(Base):
    def test_a_replay_is_refused_after_success(self):
        body = payload()
        self.intake.accept(envelope(body), body, NOW)
        self.refused(ia.IngestRefused, "replay", envelope(body), body)
        other = payload("another")
        self.refused(ia.IngestRefused, "replay", envelope(other), other)

    def test_a_valid_key_cannot_submit_records_about_something_else(self):
        for change, field in (({"repository": "GenerativeFinance/studio"}, "repository"), ({"sha": OTHER_SHA}, "sha"),
                              ({"run_id": 4243}, "run_id")):
            with self.subTest(field=field):
                body = payload("ledger") + payload("rounding", **change)
                error = self.refused(intake.IntakeRefused, "record_binding_mismatch", envelope(body), body)
                self.assertEqual((error.line, error.field), (2, field))

    def test_another_projects_key_cannot_write_here(self):
        body = payload()
        self.refused(ia.IngestRefused, "project_mismatch", envelope(body, signer=STUDIO, project="gefi"), body)
        self.refused(ia.IngestRefused, "repository_mismatch",
                     envelope(body, signer=STUDIO, repository="GenerativeFinance/gefi"), body)
        # With its own scope signed correctly, the records still name the other repository.
        self.refused(intake.IntakeRefused, "record_binding_mismatch", envelope(body, signer=STUDIO), body)

    def test_stale_expired_and_modified_deliveries(self):
        body = payload()
        self.refused(ia.IngestRefused, "revision_mismatch", envelope(body), body, expected_revision=OTHER_SHA)
        self.refused(ia.IngestRefused, "expired", envelope(body, issued_at=NOW - 300, expires_at=NOW - 60), body)
        self.refused(ia.IngestRefused, "payload_modified", envelope(body), body.replace(b"ledger", b"budget"))

    def test_malformed_signed_payloads_reach_no_storage(self):
        good = payload().strip()
        cases = [(good[:-1] + b', "test": "again"}\n', strict_jsonl.JsonlRefused, "duplicate_key"),
                 (good[:-1] + b', "extra": 1}\n', strict_jsonl.JsonlRefused, "field_unknown"),
                 (good.replace(b"ledger", b"\xff"), strict_jsonl.JsonlRefused, "utf8_invalid"),
                 (good.replace(b"4242", b"1e999"), strict_jsonl.JsonlRefused, "non_finite_number"),
                 (good.replace(b"ledger", rb"\ud800"), intake.IntakeRefused, "payload_unstorable")]
        for body, kind, reason in cases:
            with self.subTest(reason):
                error = self.refused(kind, reason, envelope(body), body)
                self.assertNotIn(CANARY, str(error))

    def test_a_field_without_a_classification_is_refused_before_storage(self):
        policy = {name: rule for name, rule in POLICY.items() if name != "note"}
        self.intake.policy = policy
        body = payload()
        self.refused(redaction.RedactionRefused, "unclassified_field", envelope(body), body)

    def test_a_schema_without_a_bound_field_is_refused(self):
        self.intake.registry = {SCHEMA: {**REGISTRY[SCHEMA], "sha": strict_jsonl.Field("string", required=False)}}
        record = json.loads(payload())
        del record["sha"]
        body = json.dumps(record).encode() + b"\n"
        self.assertEqual(self.refused(intake.IntakeRefused, "record_binding_missing", envelope(body), body).field, "sha")

    def test_changed_redaction_rules_never_overwrite_the_stored_message(self):
        body = payload()
        self.intake.accept(envelope(body), body, NOW)
        self.intake.policy = {**POLICY, "test": redaction.Rule("secret")}
        self.refused(iq.QueueRefused, "idempotency_conflict", envelope(body, "b" * 24), body)

    def test_every_signed_scope_field_must_be_bound(self):
        for bindings in ({}, None, {"sha": "revision"}, {**BINDINGS, "run": "run_id"}, {**BINDINGS, "run_id": "nonce"}):
            with self.subTest(bindings=bindings), self.assertRaises(intake.IntakeRefused) as caught:
                intake.Intake(str(self.dir / "x.sqlite"), AUDIENCE, ia.keyring(KEY), REGISTRY, POLICY, bindings)
            self.assertEqual(caught.exception.reason, "config_invalid")


class Atomicity(Base):
    def test_a_crash_inside_the_transaction_keeps_the_nonce_usable(self):
        body = payload()
        script = (f"import os, sys\nsys.path[:0] = [{str(CI)!r}, {str(CI / 'tests')!r}]\n"
                  "import test_intelligence_intake as t\n"
                  f"t.build({str(self.path)!r}, crash_hook=lambda point: os._exit(17) if point == 'after_enqueue' else None)"
                  f".accept(t.envelope({body!r}), {body!r}, t.NOW)\n")
        child = subprocess.run([sys.executable, "-c", script], capture_output=True, text=True, timeout=60)
        self.assertEqual(child.returncode, 17, child.stderr)
        self.assertEqual(self.rows(), (0, 0, 0))
        self.assertEqual(self.intake.accept(envelope(body), body, NOW)["outcome"], "enqueued")
        self.refused(ia.IngestRefused, "replay", envelope(body), body)

    def test_of_many_concurrent_deliveries_exactly_one_is_stored(self):
        body, outcomes, barrier = payload(), [], threading.Barrier(16)
        raw = envelope(body)

        def deliver():
            own = build(self.path)
            try:
                barrier.wait()
                outcomes.append(own.accept(raw, body, NOW)["outcome"])
            except ia.IngestRefused as refusal:
                outcomes.append(refusal.reason)
            finally:
                own.close()
        threads = [threading.Thread(target=deliver) for _ in range(16)]
        for thread in threads:
            thread.start()
        for thread in threads:
            thread.join()
        self.assertEqual(sorted(outcomes), ["enqueued"] + ["replay"] * 15)
        self.assertEqual(self.rows(), (1, 1, 1))

    def test_an_unavailable_store_consumes_nothing(self):
        body = payload()
        lock = sqlite3.connect(self.path, isolation_level=None)
        self.intake.queue._db().execute("PRAGMA busy_timeout = 10")
        lock.execute("BEGIN IMMEDIATE")
        with self.assertRaises(iq.QueueRefused) as caught:
            self.intake.accept(envelope(body), body, NOW)
        self.assertEqual(caught.exception.reason, "store_unavailable")
        lock.execute("ROLLBACK")
        lock.close()
        self.assertEqual(self.intake.accept(envelope(body), body, NOW)["outcome"], "enqueued")


if __name__ == "__main__":
    unittest.main()
