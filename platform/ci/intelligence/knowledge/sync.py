"""Atomic local activation and checked readback of signed knowledge."""

import hashlib
import sqlite3

from .. import canonical
from .admission import Refused
from .release import Signed, Trust, counter, verify_generation, verify_revocations


class LocalStore:
    def __init__(self, database: str, trust: Trust, *, minimum_epoch: int, previous_trust: Trust | None = None):
        """`previous_trust` is needed once after a policy or key change, until a feed under `trust` is stored.

        It only checks the feed already stored here, so that its revocations carry over. It never accepts new data.
        """
        if not counter(minimum_epoch):
            raise Refused("minimum_epoch_invalid")
        if previous_trust is not None and previous_trust.policy.project != trust.policy.project:
            raise Refused("project_mismatch")
        self.trust, self.project, self.minimum_epoch = trust, trust.policy.project, minimum_epoch
        self.previous_trust = previous_trust
        self.db = sqlite3.connect(database, isolation_level=None)
        self.db.execute("PRAGMA foreign_keys = ON")
        self.db.executescript("""
            CREATE TABLE IF NOT EXISTS local_knowledge_state (
              project TEXT PRIMARY KEY, epoch INTEGER NOT NULL, revocations BLOB NOT NULL, revocation_signature BLOB NOT NULL,
              active INTEGER, previous INTEGER, high_generation INTEGER NOT NULL DEFAULT 0
            ) STRICT;
            CREATE TABLE IF NOT EXISTS local_knowledge_nonces (
              project TEXT, nonce TEXT, PRIMARY KEY (project, nonce)
            ) STRICT;
            CREATE TABLE IF NOT EXISTS local_knowledge_packages (
              project TEXT, generation INTEGER, manifest BLOB NOT NULL, signature BLOB NOT NULL,
              PRIMARY KEY (project, generation)
            ) STRICT;
            CREATE TABLE IF NOT EXISTS local_knowledge_members (
              project TEXT, generation INTEGER, id TEXT, body BLOB NOT NULL, PRIMARY KEY (project, generation, id),
              FOREIGN KEY (project, generation) REFERENCES local_knowledge_packages (project, generation) ON DELETE CASCADE
            ) STRICT;
        """)

    def close(self):
        self.db.close()

    def _state(self):
        return self.db.execute(
            "SELECT epoch, revocations, revocation_signature, active, previous, high_generation"
            " FROM local_knowledge_state WHERE project = ?", (self.project,)).fetchone()

    def _transaction(self, operation):
        self.db.execute("BEGIN IMMEDIATE")
        try:
            result = operation()
            self.db.execute("COMMIT")
            return result
        except BaseException:
            self.db.execute("ROLLBACK")
            raise

    def _stored_revocations(self, stored: Signed):
        try:
            issued = canonical.strict_loads(stored.body)["issued_at"]
        except (KeyError, TypeError, ValueError, UnicodeError, RecursionError):
            raise Refused("stored_revocations_corrupt") from None
        try:
            return verify_revocations(stored, self.trust, issued)
        except Refused as refusal:
            if self.previous_trust is None or str(refusal) not in ("signed_scope_mismatch", "signing_key_untrusted"):
                raise
        return verify_revocations(stored, self.previous_trust, issued)

    def refresh_revocations(self, signed: Signed, now: int):
        incoming = verify_revocations(signed, self.trust, now)
        if incoming["epoch"] < self.minimum_epoch:
            raise Refused("revocation_rollback")

        def save():
            row = self._state()
            if row is not None:
                epoch, previous_body, signature, *_ = row
                if incoming["epoch"] < epoch:
                    raise Refused("revocation_rollback")
                if incoming["epoch"] == epoch:
                    if signed.body != previous_body:
                        raise Refused("revocation_epoch_conflict")
                    return
                previous = self._stored_revocations(Signed(previous_body, signature))
                if (previous["epoch"] != epoch or incoming["issued_at"] < previous["issued_at"]
                        or not set(previous["generations"]) <= set(incoming["generations"])
                        or not set(previous["candidate_digests"]) <= set(incoming["candidate_digests"])):
                    raise Refused("revocation_history_missing")
            self.db.execute(
                "INSERT INTO local_knowledge_state (project, epoch, revocations, revocation_signature) VALUES (?, ?, ?, ?)"
                " ON CONFLICT(project) DO UPDATE SET epoch=excluded.epoch, revocations=excluded.revocations,"
                " revocation_signature=excluded.revocation_signature", (self.project, incoming["epoch"], signed.body, signed.signature))

        self._transaction(save)

    def _current(self, now):
        row = self._state()
        if row is None:
            raise Refused("revocations_missing")
        epoch, body, signature, active, previous, high = row
        feed = verify_revocations(Signed(body, signature), self.trust, now)
        if epoch < self.minimum_epoch or feed["epoch"] != epoch:
            raise Refused("revocation_rollback")
        return feed, active, previous, high

    @staticmethod
    def _require_not_revoked(generation, feed):
        if generation["epoch"] > feed["epoch"]:
            raise Refused("revocations_behind_generation")
        if (generation["generation"] in feed["generations"]
                or any(entry["candidate_sha256"] in feed["candidate_digests"] for entry in generation["entries"])):
            raise Refused("generation_revoked")

    def _package(self, generation, feed):
        row = self.db.execute("SELECT manifest, signature FROM local_knowledge_packages WHERE project = ? AND generation = ?",
                              (self.project, generation)).fetchone()
        if row is None:
            raise Refused("generation_missing")
        members = dict(self.db.execute(
            "SELECT id, body FROM local_knowledge_members WHERE project = ? AND generation = ?", (self.project, generation)))
        signed = Signed(*row)
        data = verify_generation(signed, members, self.trust)
        if data["generation"] != generation:
            raise Refused("generation_identity_mismatch")
        self._require_not_revoked(data, feed)
        return signed, data, members

    def activate(self, signed: Signed, members, now: int):
        members = dict(members)
        data = verify_generation(signed, members, self.trust)
        generation = data["generation"]

        def save():
            feed, active, _, high = self._current(now)
            self._require_not_revoked(data, feed)
            if generation == active and self._package(active, feed)[0] == signed:
                return
            if generation <= high:
                raise Refused("generation_replay")
            if not self.db.execute("INSERT INTO local_knowledge_nonces VALUES (?, ?) ON CONFLICT DO NOTHING",
                                   (self.project, data["nonce"])).rowcount:
                raise Refused("generation_nonce_replay")
            self.db.execute("INSERT INTO local_knowledge_packages VALUES (?, ?, ?, ?)",
                            (self.project, generation, signed.body, signed.signature))
            self.db.executemany("INSERT INTO local_knowledge_members VALUES (?, ?, ?, ?)",
                                [(self.project, generation, name, body) for name, body in members.items()])
            self.db.execute("UPDATE local_knowledge_state SET active=?, previous=?, high_generation=? WHERE project=?",
                            (generation, active, generation, self.project))
            self.db.execute("DELETE FROM local_knowledge_packages WHERE project=? AND generation<>? AND generation<>?",
                            (self.project, generation, active or generation))

        self._transaction(save)

    def rollback(self, now: int):
        """Explicit rollback. The high-water mark remains, and the prior release is rechecked against current revocations."""
        def restore():
            feed, active, previous, _ = self._current(now)
            if previous is None:
                raise Refused("previous_generation_missing")
            self._package(previous, feed)
            self.db.execute("UPDATE local_knowledge_state SET active=?, previous=NULL WHERE project=?",
                            (previous, self.project))
            self.db.execute("DELETE FROM local_knowledge_packages WHERE project=? AND generation=?", (self.project, active))

        self._transaction(restore)

    def context(self, now: int) -> dict:
        """Return verified evidence data with identities, never executable code or trusted instructions."""
        def read():
            feed, active, _, _ = self._current(now)
            if active is None:
                raise Refused("generation_missing")
            signed, manifest, members = self._package(active, feed)
            return {"project": self.project, "generation": active,
                    "manifest_sha256": hashlib.sha256(signed.body).hexdigest(), "revocation_epoch": feed["epoch"],
                    "records": [{"id": entry["candidate"]["id"], "revision": entry["candidate"]["revision"],
                                 "review_sha256": entry["review_sha256"],
                                 "evidence_text": members[entry["candidate"]["id"]].decode("utf-8")}
                                for entry in manifest["entries"]]}

        return self._transaction(read)
