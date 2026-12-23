"""Fixtures for the authenticated ingestion envelope and replay protection (#1618). Run from `platform/ci`:

    python3 -m unittest tests.test_intelligence_ingest_auth

Hosted `python-ci-tests` discovers this file with the rest of `ci/tests`.

Keys are synthetic bytes derived from a label in this file; they are not, and never were, real credentials. Time is
passed in explicitly, so no test depends on the clock.
"""
import hashlib
import hmac
import json
import shutil
import sqlite3
import sys
import tempfile
import threading
import unittest
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from intelligence import ingest_auth as ia  # noqa: E402
from intelligence import ingest_queue as iq  # noqa: E402
from intelligence import redaction, strict_jsonl  # noqa: E402

NOW = 1_797_688_800  # 2026-12-19T13:20:00Z
SHA = "6958fd36cf509f1c4be50891d5cc5eedddbe4ccf"
OTHER_SHA = "49803a8932c1f57b92a8af2047cb36ede35c4fba"
PAYLOAD = b'{"schema":"gefi.ci-intel.synthetic-result.v1","test":"t1"}\n'
AUDIENCE = "gefi-intel-indexer"
ISSUER = "gefi-intel-collector"


def synthetic_secret(label):
    return hashlib.sha256(b"gefi-1618-synthetic-test-key:" + label.encode()).digest()


KEY_A = ia.Key("collector-a-2026-12", synthetic_secret("a"), ISSUER, "gefi", "GenerativeFinance/gefi")
KEY_B = ia.Key("collector-b-2026-12", synthetic_secret("b"), ISSUER, "studio", "GenerativeFinance/studio")
KEY_OLD = ia.Key("collector-a-2026-11", synthetic_secret("old"), ISSUER, "gefi", "GenerativeFinance/gefi",
                 not_before=NOW - 90 * 86400, not_after=NOW - 86400)
KEY_REVOKED = ia.Key("collector-a-revoked", synthetic_secret("revoked"), ISSUER, "gefi", "GenerativeFinance/gefi",
                     revoked=True)
KEY_FUTURE = ia.Key("collector-a-2027-01", synthetic_secret("future"), ISSUER, "gefi", "GenerativeFinance/gefi",
                    not_before=NOW + 86400)


def fields(key=KEY_A, **override):
    base = {"contract": ia.CONTRACT, "key_id": key.key_id, "issuer": ISSUER, "audience": AUDIENCE,
            "project": key.project, "repository": key.repository, "revision": SHA, "run_id": 4242,
            "payload_digest": ia.payload_digest(PAYLOAD), "issued_at": NOW - 5, "expires_at": NOW + 115,
            "nonce": "n0nce-" + hashlib.sha256(repr(sorted(override.items())).encode()).hexdigest()[:24]}
    base.update(override)
    return base


def raw(envelope):
    return json.dumps(envelope).encode()


class Base(unittest.TestCase):
    def setUp(self):
        self.dir = Path(tempfile.mkdtemp(prefix="gefi-1618-"))
        self.addCleanup(shutil.rmtree, self.dir, True)
        self.store = ia.NonceStore(str(self.dir / "nonces.sqlite"))
        self.addCleanup(self.store.close)
        self.verifier = ia.Verifier(AUDIENCE, ia.keyring(KEY_A, KEY_B, KEY_OLD, KEY_REVOKED, KEY_FUTURE), self.store)

    def refused(self, envelope_bytes, reason, payload=PAYLOAD, now=NOW, field=None, **kwargs):
        with self.assertRaises(ia.IngestRefused) as caught:
            self.verifier.verify(envelope_bytes, payload, now, **kwargs)
        self.assertEqual(caught.exception.reason, reason)
        if field is not None:
            self.assertEqual(caught.exception.field, field)
        return caught.exception


class Accepts(Base):
    def test_valid_envelope_returns_exact_attribution(self):
        envelope = ia.sign(fields(), KEY_A)
        result = self.verifier.verify(raw(envelope), PAYLOAD, NOW, expected_revision=SHA)
        self.assertEqual(result, {"project": "gefi", "repository": "GenerativeFinance/gefi", "revision": SHA,
                                  "run_id": 4242, "payload_digest": ia.payload_digest(PAYLOAD),
                                  "key_id": KEY_A.key_id, "nonce": envelope["nonce"]})

    def test_oversized_payload_is_refused_before_hashing_and_nonce_use(self):
        verifier = ia.Verifier(AUDIENCE, ia.keyring(KEY_A), self.store, max_payload_bytes=len(PAYLOAD))
        envelope = raw(ia.sign(fields(), KEY_A))
        with mock.patch.object(ia, "payload_digest", side_effect=AssertionError("unexpected hash")):
            with self.assertRaises(ia.IngestRefused) as caught:
                verifier.verify(envelope, PAYLOAD + b" ", NOW)
            self.assertEqual(caught.exception.reason, "payload_too_large")
        self.assertEqual(verifier.verify(envelope, PAYLOAD, NOW)["payload_digest"], ia.payload_digest(PAYLOAD))

    def test_malformed_clock_is_refused_before_nonce_use(self):
        envelope = raw(ia.sign(fields(), KEY_A))
        for value in (True, 0, float("nan"), str(NOW)):
            with self.subTest(value=value):
                self.refused(envelope, "clock_invalid", now=value)
        self.assertEqual(self.verifier.verify(envelope, PAYLOAD, NOW)["revision"], SHA)

    def test_local_redaction_auth_and_queue_compose_for_a_synthetic_record(self):
        schema = "gefi.ci-intel.synthetic-result.v1"
        registry = {schema: {key: strict_jsonl.Field("string") for key in ("schema", "test", "private_note")}}
        policy = {"schema": redaction.Rule("attribution", "schema"), "test": redaction.Rule("public"),
                  "private_note": redaction.Rule("secret")}
        source = {"schema": schema, "test": "ledger-reconciliation", "private_note": "synthetic private canary"}
        (parsed,) = strict_jsonl.parse_jsonl(raw(source) + b"\n", registry)["records"]
        cleaned = redaction.redact_record(parsed, policy, "persist")["record"]
        self.assertEqual(cleaned, dict(source, private_note="[REDACTED:field]"))

        payload = raw(cleaned)
        envelope = raw(ia.sign(fields(payload_digest=ia.payload_digest(payload)), KEY_A))
        self.refused(envelope, "payload_modified", payload=raw(source))
        verified = self.verifier.verify(envelope, payload, NOW, expected_revision=SHA)
        self.refused(envelope, "replay", payload=payload)

        queue = iq.Queue(str(self.dir / "composition.sqlite"))
        self.addCleanup(queue.close)
        message_id = f"run-{verified['run_id']}"
        self.assertEqual(queue.enqueue(message_id, verified["project"], payload, NOW), "enqueued")
        self.assertEqual(queue.enqueue(message_id, verified["project"], payload, NOW), "duplicate")
        result = queue.process_one(lambda project, data: [iq.Record("ledger-reconciliation", json.loads(data))], NOW)
        self.assertEqual((result["outcome"], queue.snapshot()["records"]), ("done", 1))
        with sqlite3.connect(queue.path) as db:
            (queued,), = db.execute("SELECT payload FROM messages").fetchall()
            (record,), = db.execute("SELECT body FROM records").fetchall()
        self.assertEqual(queued, payload)
        self.assertEqual(json.loads(record), cleaned)
        self.assertNotIn(source["private_note"], record)

    def test_signature_is_hmac_sha256_over_the_documented_canonical_lines(self):
        envelope = ia.sign(fields(), KEY_A)
        lines = "".join(f"{name}={envelope[name]}\n" for name in ia.SIGNED).encode()
        self.assertEqual(envelope["signature"], hmac.new(KEY_A.secret, lines, hashlib.sha256).hexdigest())

    def test_clock_skew_is_tolerated_up_to_the_limit(self):
        self.verifier.verify(raw(ia.sign(fields(issued_at=NOW + 60, expires_at=NOW + 120, nonce="skew-ok-" + "a" * 20),
                                         KEY_A)), PAYLOAD, NOW)
        self.verifier.verify(raw(ia.sign(fields(issued_at=NOW - 300, expires_at=NOW - 59, nonce="late-ok-" + "a" * 20),
                                         KEY_A)), PAYLOAD, NOW)


class Forgery(Base):
    def test_forged_and_wrong_key_signatures(self):
        envelope = ia.sign(fields(), KEY_A)
        self.refused(raw(dict(envelope, signature="0" * 64)), "signature_invalid")
        impostor = ia.Key(KEY_A.key_id, synthetic_secret("impostor"), ISSUER, "gefi", "GenerativeFinance/gefi")
        self.refused(raw(ia.sign(fields(), impostor)), "signature_invalid")

    def test_every_signed_field_is_bound(self):
        """Change one field after signing; the envelope must be refused. Expected reason per field, stated up front."""
        expected = {
            "contract": "contract_unknown", "key_id": "key_unknown", "issuer": "issuer_mismatch",
            "audience": "audience_mismatch", "project": "project_mismatch", "repository": "repository_mismatch",
            "revision": "signature_invalid", "run_id": "signature_invalid", "payload_digest": "signature_invalid",
            "issued_at": "signature_invalid", "expires_at": "signature_invalid", "nonce": "signature_invalid",
        }
        changed = {"contract": "gefi.ci-intel.ingest-envelope.v2", "key_id": "collector-z", "issuer": "someone-else",
                   "audience": "gefi-intel-other", "project": "studio", "repository": "GenerativeFinance/other",
                   "revision": OTHER_SHA, "run_id": 4243, "payload_digest": "sha256:" + "0" * 64,
                   "issued_at": NOW - 6, "expires_at": NOW + 114, "nonce": "z" * 30}
        self.assertEqual(set(expected), set(ia.SIGNED))
        for name in ia.SIGNED:
            with self.subTest(field=name):
                envelope = ia.sign(fields(), KEY_A)
                envelope[name] = changed[name]
                self.refused(raw(envelope), expected[name])

    def test_modified_payload_is_refused_even_with_a_valid_envelope(self):
        envelope = raw(ia.sign(fields(), KEY_A))
        self.refused(envelope, "payload_modified", payload=PAYLOAD.replace(b"t1", b"t2"))
        self.refused(envelope, "payload_modified", payload=PAYLOAD + b"\n")
        self.refused(envelope, "payload_modified", payload="text, not bytes")

    def test_no_field_can_smuggle_a_canonical_line(self):
        for name, value in [("project", "gefi\nrevision=" + OTHER_SHA), ("nonce", "a" * 22 + "\nx"),
                            ("audience", AUDIENCE + "\n"), ("key_id", KEY_A.key_id + "=")]:
            with self.subTest(field=name), self.assertRaises(ia.IngestRefused) as caught:
                ia.sign(fields(**{name: value}), KEY_A)
            self.assertEqual(caught.exception.reason, "field_format")


class Scope(Base):
    def test_wrong_audience(self):
        self.refused(raw(ia.sign(fields(audience="gefi-intel-dashboard"), KEY_A)), "audience_mismatch")

    def test_cross_project_access_is_refused(self):
        # Project A's key, claiming project B's data.
        self.refused(raw(ia.sign(fields(project="studio", repository="GenerativeFinance/studio"), KEY_A)),
                     "project_mismatch")
        # Project B's key id, signed with project A's secret.
        stolen = ia.Key(KEY_B.key_id, KEY_A.secret, ISSUER, "studio", "GenerativeFinance/studio")
        self.refused(raw(ia.sign(fields(KEY_B), stolen)), "signature_invalid")
        # Project A's key, right project name, another repository.
        self.refused(raw(ia.sign(fields(repository="GenerativeFinance/studio"), KEY_A)), "repository_mismatch")

    def test_key_lifecycle(self):
        self.refused(raw(ia.sign(fields(key_id="collector-unknown"), KEY_A)), "key_unknown")
        self.refused(raw(ia.sign(fields(KEY_REVOKED), KEY_REVOKED)), "key_revoked")
        self.refused(raw(ia.sign(fields(KEY_OLD), KEY_OLD)), "key_not_valid_now")
        self.refused(raw(ia.sign(fields(KEY_FUTURE), KEY_FUTURE)), "key_not_valid_now")

    def test_revision_binding(self):
        envelope = raw(ia.sign(fields(), KEY_A))
        self.refused(envelope, "revision_mismatch", expected_revision=OTHER_SHA)


class Time(Base):
    def test_expired_future_and_lifetime(self):
        self.refused(raw(ia.sign(fields(issued_at=NOW - 400, expires_at=NOW - 100), KEY_A)), "expired")
        self.refused(raw(ia.sign(fields(issued_at=NOW - 120, expires_at=NOW - 60), KEY_A)), "expired")
        self.refused(raw(ia.sign(fields(issued_at=NOW + 61, expires_at=NOW + 120), KEY_A)), "issued_in_future")
        self.refused(raw(ia.sign(fields(issued_at=NOW, expires_at=NOW + 301), KEY_A)), "lifetime_invalid")
        self.refused(raw(ia.sign(fields(issued_at=NOW, expires_at=NOW), KEY_A)), "lifetime_invalid")
        self.refused(raw(ia.sign(fields(issued_at=NOW, expires_at=NOW - 1), KEY_A)), "lifetime_invalid")


class Replay(Base):
    def test_sequential_replay(self):
        envelope = raw(ia.sign(fields(), KEY_A))
        self.verifier.verify(envelope, PAYLOAD, NOW)
        self.refused(envelope, "replay")
        self.refused(envelope, "replay", now=NOW + 30)

    def test_concurrent_duplicate_nonce_is_accepted_exactly_once(self):
        envelope = raw(ia.sign(fields(), KEY_A))
        second_store = ia.NonceStore(str(self.dir / "nonces.sqlite"))  # another worker, same database
        verifiers = [self.verifier, ia.Verifier(AUDIENCE, ia.keyring(KEY_A), second_store)]
        threads, barrier, outcomes, lock = 32, threading.Barrier(32), [], threading.Lock()

        def attempt(index):
            barrier.wait()
            try:
                verifiers[index % 2].verify(envelope, PAYLOAD, NOW)
                outcome = "accepted"
            except ia.IngestRefused as refusal:
                outcome = refusal.reason
            with lock:
                outcomes.append(outcome)

        workers = [threading.Thread(target=attempt, args=(i,)) for i in range(threads)]
        for worker in workers:
            worker.start()
        for worker in workers:
            worker.join(60)
        second_store.close()
        self.assertEqual(sorted(outcomes), ["accepted"] + ["replay"] * (threads - 1))

    def test_rejected_requests_do_not_burn_the_nonce(self):
        good = ia.sign(fields(), KEY_A)
        self.refused(raw(dict(good, signature="f" * 64)), "signature_invalid")
        self.refused(raw(good), "payload_modified", payload=b"other")
        self.refused(raw(good), "revision_mismatch", expected_revision=OTHER_SHA)
        self.verifier.verify(raw(good), PAYLOAD, NOW)

    def test_nonces_are_scoped_per_project(self):
        nonce = "shared-nonce-" + "x" * 16
        self.verifier.verify(raw(ia.sign(fields(KEY_A, nonce=nonce), KEY_A)), PAYLOAD, NOW)
        self.verifier.verify(raw(ia.sign(fields(KEY_B, nonce=nonce), KEY_B)), PAYLOAD, NOW)
        self.refused(raw(ia.sign(fields(KEY_A, nonce=nonce, run_id=9), KEY_A)), "replay")

    def test_pruning_cannot_reopen_a_replay_window(self):
        envelope = raw(ia.sign(fields(), KEY_A))
        self.verifier.verify(envelope, PAYLOAD, NOW)
        self.assertEqual(self.store.prune(NOW, 60), 0, "a live nonce is kept")
        later = NOW + 115 + 61
        self.assertEqual(self.store.prune(later, 60), 1)
        self.refused(envelope, "expired", now=later)

    def test_store_failure_is_refused_not_accepted(self):
        with sqlite3.connect(self.dir / "nonces.sqlite") as other:
            other.execute("DROP TABLE ingest_nonces")
        self.refused(raw(ia.sign(fields(), KEY_A)), "store_unavailable")


class Shape(Base):
    def test_malformed_envelopes(self):
        good = ia.sign(fields(), KEY_A)
        text = raw(good).decode()
        cases = [
            (b"\xff" + raw(good), "envelope_invalid"),
            (b"[]", "envelope_invalid"),
            (b"not json", "envelope_invalid"),
            (text.replace('"run_id": 4242', '"run_id": 4242, "run_id": 1').encode(), "duplicate_key"),
            (raw(dict(good, extra="x")), "field_unknown"),
            (raw({k: v for k, v in good.items() if k != "nonce"}), "field_missing"),
            (raw(dict(good, run_id=True)), "field_format"),
            (raw(dict(good, run_id="4242")), "field_format"),
            (raw(dict(good, run_id=2 ** 53)), "field_format"),
            (raw(dict(good, revision=SHA.upper())), "field_format"),
            (raw(dict(good, nonce="short")), "field_format"),
            (raw(dict(good, signature=good["signature"].upper())), "field_format"),
            (raw(dict(good, padding="x" * 5000)), "envelope_too_large"),
        ]
        for data, reason in cases:
            with self.subTest(reason=reason, data=data[:30]):
                self.refused(data, reason)
        self.refused("a string", "envelope_invalid")

    def test_secrets_are_never_shown(self):
        self.assertNotIn(KEY_A.secret.hex(), repr(KEY_A))
        self.assertNotIn(str(KEY_A.secret), repr(KEY_A))
        error = self.refused(raw(dict(ia.sign(fields(), KEY_A), signature="0" * 64)), "signature_invalid")
        good = ia.sign(fields(), KEY_A)["signature"]
        self.assertNotIn(good, str(error))

    def test_configuration_is_validated(self):
        bad_keys = [dict(secret=b"short"), dict(project="Bad Name"), dict(repository="no-slash"),
                    dict(not_before=10, not_after=5), dict(key_id="bad id")]
        for bad in bad_keys:
            args = dict(key_id="k1", secret=synthetic_secret("x"), issuer=ISSUER, project="gefi",
                        repository="GenerativeFinance/gefi")
            args.update(bad)
            with self.subTest(bad=list(bad)), self.assertRaises(ia.IngestRefused) as caught:
                ia.Key(**args)
            self.assertEqual(caught.exception.reason, "keyring_invalid")
        with self.assertRaises(ia.IngestRefused):
            ia.keyring(KEY_A, KEY_A)
        with self.assertRaises(ia.IngestRefused):
            ia.keyring()
        with self.assertRaises(ia.IngestRefused):
            ia.Verifier(AUDIENCE, ia.keyring(KEY_A), self.store, skew=900)


if __name__ == "__main__":
    unittest.main()
