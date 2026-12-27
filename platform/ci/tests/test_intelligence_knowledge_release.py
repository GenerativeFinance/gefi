"""Functional Ed25519 verification and local recovery with ephemeral synthetic identities."""

import hashlib
import sqlite3
import subprocess
import tempfile
import unittest
from dataclasses import replace
from pathlib import Path

from intelligence import canonical
from intelligence.knowledge.admission import Ledger, Refused
from intelligence.knowledge.release import (ED25519_SPKI, REVOCATIONS, PublicKey, Signed, Trust,
                                            create_generation, verify_generation)
from intelligence.knowledge.sync import LocalStore
from tests.test_intelligence_knowledge_admission import PAYLOAD, POLICY, PRODUCER, REVIEWER, SIGNER, fixture

NOW = 1_798_000_000
REVOKER = "fixture-revocation-authority"


class FixtureKey:
    def __init__(self, root: Path, actor: str):
        self.path = root / actor
        subprocess.run(["openssl", "genpkey", "-algorithm", "Ed25519", "-out", str(self.path)],
                       stdin=subprocess.DEVNULL, capture_output=True, check=True, timeout=5)
        public = subprocess.run(["openssl", "pkey", "-in", str(self.path), "-pubout", "-outform", "DER"],
                                stdin=subprocess.DEVNULL, capture_output=True, check=True, timeout=5).stdout
        if not public.startswith(ED25519_SPKI):
            raise AssertionError("unexpected fixture key encoding")
        self.public = PublicKey(actor, public[len(ED25519_SPKI):])

    def sign(self, body):
        message = self.path.with_suffix(".body")
        message.write_bytes(body)
        return subprocess.run(["openssl", "pkeyutl", "-sign", "-rawin", "-inkey", str(self.path), "-in", str(message)],
                              stdin=subprocess.DEVNULL, capture_output=True, check=True, timeout=5).stdout


class ReleaseTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        directory = tempfile.TemporaryDirectory()
        cls.addClassCleanup(directory.cleanup)
        cls.signer = FixtureKey(Path(directory.name), SIGNER)
        cls.revoker = FixtureKey(Path(directory.name), REVOKER)
        cls.trust = Trust(POLICY, {"fixture-sign": cls.signer.public}, {"fixture-revoke": cls.revoker.public})

    def setUp(self):
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.root = Path(directory.name)
        self.candidate, evidence = fixture()
        ledger = Ledger(str(self.root / "admission.sqlite"), lambda project, id: evidence)
        self.addCleanup(ledger.close)
        ledger.submit(self.candidate, POLICY, PRODUCER)
        ledger.review(self.candidate, POLICY, REVIEWER)
        ledger.admit(self.candidate, POLICY, REVIEWER)
        self.ledger = ledger
        self.members = {self.candidate.id: PAYLOAD}
        self.database = str(self.root / "local.sqlite")
        self.local = LocalStore(self.database, self.trust, minimum_epoch=1)
        self.addCleanup(self.local.close)

    def release(self, generation=1, epoch=1, nonce=None):
        nonce = nonce or hashlib.sha256(str(generation).encode()).hexdigest()
        return create_generation(self.ledger, POLICY, SIGNER, "fixture-sign", generation, epoch, nonce,
                                 (self.candidate,), self.members, self.signer.sign)

    def feed(self, epoch=1, *, generations=(), candidates=(), issued=NOW):
        raw = canonical.dumps({"contract": REVOCATIONS, "project": POLICY.project, "policy_sha256": POLICY.sha256,
                               "issuer": REVOKER, "key_id": "fixture-revoke", "epoch": epoch, "issued_at": issued,
                               "expires_at": issued + 300, "generations": list(generations),
                               "candidate_digests": list(candidates)})
        return Signed(raw, self.revoker.sign(raw))

    def test_revocation_history_and_minimum_epoch_guards_hold(self):
        revoked = "a" * 64
        self.local.refresh_revocations(self.feed(2, candidates=(revoked,)), NOW)
        with self.assertRaisesRegex(Refused, "^revocation_history_missing$"):
            self.local.refresh_revocations(self.feed(3), NOW)
        with self.assertRaisesRegex(Refused, "^revocations_behind_generation$"):
            self.local.activate(self.release(1, epoch=3), self.members, NOW)
        # A database restored from before the operator's recorded epoch is not usable, and an old feed cannot repair it.
        restored = LocalStore(self.database, self.trust, minimum_epoch=5)
        self.addCleanup(restored.close)
        with self.assertRaisesRegex(Refused, "^revocation_rollback$"):
            restored.context(NOW)
        with self.assertRaisesRegex(Refused, "^revocation_rollback$"):
            restored.refresh_revocations(self.feed(4, candidates=(revoked,)), NOW)

    def test_a_corrupt_stored_feed_has_a_stable_refusal(self):
        self.local.refresh_revocations(self.feed(2), NOW)
        for body in (b"{", b"[]", b"{}", b"\xff"):
            with self.subTest(body=body), self.assertRaisesRegex(Refused, "^stored_revocations_corrupt$"):
                self.local.db.execute("UPDATE local_knowledge_state SET revocations = ?", (body,))
                self.local.refresh_revocations(self.feed(3), NOW)

    def test_generation_is_deterministic_and_verifies_original_bytes(self):
        first = self.release()
        self.assertEqual(first, self.release())
        data = verify_generation(first, self.members, self.trust)
        self.assertEqual(data["generation"], 1)
        self.assertEqual(data["entries"][0]["candidate_sha256"], self.candidate.sha256)
        with self.assertRaisesRegex(Refused, "^revocations_missing$"):
            self.local.activate(first, self.members, NOW)
        self.local.refresh_revocations(self.feed(), NOW)
        self.local.activate(first, self.members, NOW)
        self.local.activate(first, self.members, NOW)
        context = self.local.context(NOW)
        self.assertEqual(context["records"][0]["evidence_text"], PAYLOAD.decode())
        self.assertEqual(context["manifest_sha256"], hashlib.sha256(first.body).hexdigest())

    def test_changed_bytes_missing_members_and_wrong_key_fail(self):
        signed = self.release()
        modified = canonical.strict_loads(signed.body)
        modified["generation"] = 2
        cases = (
            (Signed(canonical.dumps(modified), signed.signature), self.members, self.trust, "signature_invalid"),
            (signed, {}, self.trust, "member_set_mismatch"),
            (signed, {self.candidate.id: PAYLOAD + b" "}, self.trust, "member_binding_mismatch"),
            (signed, self.members,
             Trust(POLICY, {"fixture-sign": PublicKey(SIGNER, self.revoker.public.raw)},
                   {"fixture-revoke": PublicKey(REVOKER, self.signer.public.raw)}), "signature_invalid"),
        )
        for package, members, trust, code in cases:
            with self.subTest(code=code), self.assertRaisesRegex(Refused, f"^{code}$"):
                verify_generation(package, members, trust)

    def test_interrupted_activation_keeps_previous_generation_after_restart(self):
        self.local.refresh_revocations(self.feed(), NOW)
        self.local.activate(self.release(), self.members, NOW)
        self.local.db.execute("CREATE TRIGGER interrupt BEFORE UPDATE OF active ON local_knowledge_state"
                              " BEGIN SELECT RAISE(ABORT, 'synthetic interruption'); END")
        with self.assertRaises(sqlite3.IntegrityError):
            self.local.activate(self.release(2), self.members, NOW)
        restarted = LocalStore(self.database, self.trust, minimum_epoch=1)
        self.addCleanup(restarted.close)
        self.assertEqual(restarted.context(NOW)["generation"], 1)
        self.assertEqual(restarted.db.execute("SELECT count(*) FROM local_knowledge_packages").fetchone(), (1,))
        restarted.db.execute("DROP TRIGGER interrupt")
        restarted.activate(self.release(2), self.members, NOW)
        self.assertEqual(restarted.context(NOW)["generation"], 2)

    def test_rollback_is_explicit_and_cannot_replay_highest_or_a_nonce(self):
        self.local.refresh_revocations(self.feed(), NOW)
        first, second = self.release(), self.release(2)
        self.local.activate(first, self.members, NOW)
        self.local.activate(second, self.members, NOW)
        self.local.rollback(NOW)
        self.assertEqual(self.local.context(NOW)["generation"], 1)
        with self.assertRaisesRegex(Refused, "^generation_replay$"):
            self.local.activate(second, self.members, NOW)
        reused = canonical.strict_loads(second.body)["nonce"]
        with self.assertRaisesRegex(Refused, "^generation_nonce_replay$"):
            self.local.activate(self.release(3, nonce=reused), self.members, NOW)

    def test_revoked_generation_cannot_be_read_reactivated_or_restored(self):
        genesis = self.feed()
        self.local.refresh_revocations(genesis, NOW)
        self.local.activate(self.release(), self.members, NOW)
        self.local.activate(self.release(2), self.members, NOW)
        self.local.refresh_revocations(self.feed(2, generations=(1, 2)), NOW)
        with self.assertRaisesRegex(Refused, "^generation_revoked$"):
            self.local.context(NOW)
        with self.assertRaisesRegex(Refused, "^generation_revoked$"):
            self.local.rollback(NOW)
        with self.assertRaisesRegex(Refused, "^generation_revoked$"):
            self.local.activate(self.release(2), self.members, NOW)
        with self.assertRaisesRegex(Refused, "^revocation_rollback$"):
            self.local.refresh_revocations(genesis, NOW)
        with self.assertRaisesRegex(Refused, "^revocation_history_missing$"):
            self.local.refresh_revocations(self.feed(3), NOW)

    def test_revoked_candidate_blocks_future_releases_and_old_feed_expires(self):
        self.local.refresh_revocations(self.feed(), NOW)
        self.local.activate(self.release(), self.members, NOW)
        with self.assertRaisesRegex(Refused, "^revocations_stale$"):
            self.local.context(NOW + 300)
        self.local.refresh_revocations(self.feed(2, candidates=(self.candidate.sha256,), issued=NOW + 300), NOW + 300)
        with self.assertRaisesRegex(Refused, "^generation_revoked$"):
            self.local.activate(self.release(2, epoch=2), self.members, NOW + 300)
        with self.assertRaisesRegex(Refused, "^revocation_epoch_conflict$"):
            self.local.refresh_revocations(self.feed(2, issued=NOW + 300), NOW + 300)
