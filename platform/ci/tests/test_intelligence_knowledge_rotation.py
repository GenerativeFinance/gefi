"""Trust rotation and killed activations for the local knowledge store (#1627, #1628). Ephemeral synthetic keys only."""

import json
import os
import signal
import subprocess
import sys
import tempfile
import unittest
from dataclasses import replace
from pathlib import Path

from intelligence import canonical
from intelligence.knowledge.admission import Refused
from intelligence.knowledge.release import REVOCATIONS, Signed, Trust, create_generation
from intelligence.knowledge.sync import LocalStore
from tests import test_intelligence_knowledge_release as release
from tests.test_intelligence_knowledge_admission import POLICY, PRODUCER, REVIEWER, SIGNER, fixture
from tests.test_intelligence_knowledge_release import NOW, REVOKER, FixtureKey

NEXT = replace(POLICY, version="fixture-v2")
CHILD = """
import json, os, signal, sys
from intelligence.knowledge.admission import Policy
from intelligence.knowledge.release import PublicKey, Signed, Trust
from intelligence.knowledge.sync import LocalStore
from tests.test_intelligence_knowledge_admission import POLICY
spec = json.load(sys.stdin)
raw = bytes.fromhex
keys = lambda rows: {name: PublicKey(actor, raw(key)) for name, (actor, key) in rows.items()}
store = LocalStore(spec["database"], Trust(POLICY, keys(spec["release"]), keys(spec["revoke"])), minimum_epoch=1)
seen = 0
def trace(statement):
    global seen
    seen += 1
    if seen == spec["kill_at"]:
        os.kill(os.getpid(), signal.SIGKILL)
store.db.set_trace_callback(trace)
store.activate(Signed(raw(spec["body"]), raw(spec["signature"])), {k: raw(v) for k, v in spec["members"].items()}, spec["now"])
print(seen)
"""


class Rotation(release.ReleaseTests):
    """Reuses the signed fixtures of the release tests, not their cases."""

    @classmethod
    def setUpClass(cls):
        super().setUpClass()
        other = tempfile.TemporaryDirectory()
        cls.addClassCleanup(other.cleanup)
        cls.new_revoker = FixtureKey(Path(other.name), REVOKER)
        cls.next_trust = Trust(NEXT, {"fixture-sign": cls.signer.public}, {"next-revoke": cls.new_revoker.public})

    def next_feed(self, epoch, *, generations=(), key=None, policy=NEXT):
        raw = canonical.dumps({"contract": REVOCATIONS, "project": policy.project, "policy_sha256": policy.sha256, "issuer": REVOKER,
                               "key_id": "next-revoke", "epoch": epoch, "issued_at": NOW, "expires_at": NOW + 300,
                               "generations": list(generations), "candidate_digests": []})
        return Signed(raw, (key or self.new_revoker).sign(raw))

    def reopen(self, trust, **kwargs):
        store = LocalStore(self.database, trust, minimum_epoch=1, **kwargs)
        self.addCleanup(store.close)
        return store

    def started(self):
        self.local.refresh_revocations(self.feed(1, generations=(9,)), NOW)
        self.local.activate(self.release(), self.members, NOW)

    def refuses(self, code, call, *args):
        with self.assertRaises(Refused) as caught:
            call(*args)
        self.assertEqual(str(caught.exception), code)

    def test_policy_and_key_change_keeps_revocations_and_replay_history(self):
        self.started()
        store = self.reopen(self.next_trust, previous_trust=self.trust)
        self.refuses("revocation_history_missing", store.refresh_revocations, self.next_feed(2), NOW)
        self.refuses("revocation_epoch_conflict", store.refresh_revocations, self.next_feed(1, generations=(9,)), NOW)
        store.refresh_revocations(self.next_feed(2, generations=(9,)), NOW)
        self.refuses("signed_scope_mismatch", store.context, NOW)  # generation 1 was signed under the old policy
        self.refuses("signed_scope_mismatch", store.activate, self.release(2), self.members, NOW)
        used = canonical.strict_loads(self.release(1).body)["nonce"]
        self.ledger.evidence = lambda project, proof: fixture("e" * 40)[1]
        renewed = fixture("e" * 40)[0]
        self.ledger.submit(renewed, NEXT, PRODUCER)
        self.ledger.review(renewed, NEXT, REVIEWER)
        self.ledger.admit(renewed, NEXT, REVIEWER)
        make = lambda generation, nonce: create_generation(self.ledger, NEXT, SIGNER, "fixture-sign", generation, 2, nonce,
                                                           (renewed,), self.members, self.signer.sign)
        # Generation 1 is still active, so its old signature is checked before the replay rule is reached.
        self.refuses("signed_scope_mismatch", store.activate, make(1, "1" * 64), self.members, NOW)
        self.refuses("generation_nonce_replay", store.activate, make(2, used), self.members, NOW)
        self.refuses("generation_revoked", store.activate, make(9, "2" * 64), self.members, NOW)
        store.activate(make(2, "3" * 64), self.members, NOW)
        self.assertEqual(store.context(NOW)["generation"], 2)
        self.refuses("signed_scope_mismatch", store.rollback, NOW)  # nor can the old one be restored
        self.assertEqual(store.context(NOW)["generation"], 2)
        # From here the old trust is no longer needed.
        self.reopen(self.next_trust).refresh_revocations(self.next_feed(3, generations=(9,)), NOW)

    def test_key_change_under_the_same_policy_keeps_the_active_generation(self):
        self.started()
        trust = Trust(POLICY, {"fixture-sign": self.signer.public}, {"next-revoke": self.new_revoker.public})
        feed = self.next_feed(2, generations=(9,), policy=POLICY)
        self.refuses("signing_key_untrusted", self.reopen(trust).refresh_revocations, feed, NOW)
        store = self.reopen(trust, previous_trust=self.trust)
        store.refresh_revocations(feed, NOW)
        self.assertEqual(store.context(NOW)["generation"], 1)

    def test_the_old_trust_never_accepts_new_data(self):
        self.started()
        store = self.reopen(self.next_trust, previous_trust=self.trust)
        self.refuses("signed_scope_mismatch", store.refresh_revocations, self.feed(2, generations=(9,)), NOW)
        self.refuses("signature_invalid", store.refresh_revocations, self.next_feed(2, generations=(9,), key=self.revoker), NOW)
        self.refuses("signed_scope_mismatch", store.context, NOW)
        self.refuses("signed_scope_mismatch", self.reopen(self.next_trust).refresh_revocations, self.next_feed(2, generations=(9,)), NOW)
        self.refuses("project_mismatch", lambda: self.reopen(self.next_trust, previous_trust=replace(
            self.trust, policy=replace(POLICY, project="another"))))

    def test_an_altered_stored_feed_is_not_carried_over(self):
        self.started()
        body = self.local.db.execute("SELECT revocations FROM local_knowledge_state").fetchone()[0]
        self.local.db.execute("UPDATE local_knowledge_state SET revocations = ?", (body.replace(b'"generations":[9]', b'"generations":[]'),))
        store = self.reopen(self.next_trust, previous_trust=self.trust)
        self.refuses("signature_invalid", store.refresh_revocations, self.next_feed(2), NOW)

    def test_a_killed_activation_leaves_the_previous_generation(self):
        self.started()
        second = self.release(2)
        original = Path(self.database).read_bytes()
        keys = lambda rows: {name: [key.actor, key.raw.hex()] for name, key in rows.items()}
        killed = 0
        for kill_at in range(1, 40):
            Path(self.database).write_bytes(original)
            Path(self.database + "-journal").unlink(missing_ok=True)
            result = subprocess.run([sys.executable, "-c", CHILD], text=True, capture_output=True, timeout=30, env={**os.environ, "PYTHONPATH": os.pathsep.join(sys.path)},
                                    input=json.dumps({
                                        "database": self.database, "release": keys(self.trust.release_keys), "revoke": keys(self.trust.revocation_keys),
                                        "body": second.body.hex(), "signature": second.signature.hex(), "now": NOW, "kill_at": kill_at,
                                        "members": {name: data.hex() for name, data in self.members.items()}}))
            store = LocalStore(self.database, self.trust, minimum_epoch=1)
            try:
                if result.returncode == 0:
                    self.assertEqual(store.context(NOW)["generation"], 2)
                    break
                self.assertEqual(result.returncode, -signal.SIGKILL, result.stderr)
                killed += 1
                self.assertEqual(store.context(NOW)["generation"], 1)
                store.activate(second, self.members, NOW)  # the retry is neither a replay nor a duplicate
                self.assertEqual(store.context(NOW)["generation"], 2)
            finally:
                store.close()
        else:
            self.fail("the activation never finished")
        self.assertGreaterEqual(killed, 8)


for _name in dir(release.ReleaseTests):  # keep the inherited fixtures, not the inherited cases
    if _name.startswith("test_") and _name not in vars(Rotation):
        setattr(Rotation, _name, None)
del _name


if __name__ == "__main__":
    unittest.main()
