"""Recorded L0–L5 levels: independent promotion, automatic demotion on evidence loss.

The assessor in ``levels`` is stateless and takes the previous level from its
caller. This ledger owns that state. Evaluators can only hold or lower a level.
Raising one needs a named human approver and the subject's newest assessment.
"""

from contextlib import contextmanager
import sqlite3

from ..canonical import SHA256, digest, dumps, strict_loads
from . import levels
from .common import Denied, count, identify

EVENT = "gefi.int11.level-event.v1"


class LevelLedger:
    """An authority-owned SQLite file, outside agent access. Synthetic reference only."""

    def __init__(self, path, *, evaluators, human_approvers, revokers):
        self._path = path
        sets = [frozenset(identify(name) for name in group) for group in (evaluators, human_approvers, revokers)]
        if any(not group for group in sets) or len(set().union(*sets)) != sum(map(len, sets)):
            raise Denied("authority_roles_must_be_distinct")
        self._evaluators, self._humans, self._revokers = sets
        roles = digest([sorted(group) for group in sets])
        with self._transaction() as conn:
            conn.execute("CREATE TABLE IF NOT EXISTS authority (one INTEGER PRIMARY KEY CHECK(one=1), roles TEXT NOT NULL)")
            conn.execute("""CREATE TABLE IF NOT EXISTS assessments (
                seq INTEGER PRIMARY KEY, id TEXT NOT NULL, subject TEXT NOT NULL,
                evidence TEXT, body BLOB NOT NULL)""")
            conn.execute("CREATE TABLE IF NOT EXISTS revocations (id TEXT PRIMARY KEY)")
            conn.execute("""CREATE TABLE IF NOT EXISTS events (
                seq INTEGER PRIMARY KEY, subject TEXT NOT NULL, action TEXT NOT NULL, level INTEGER,
                assessment TEXT, body BLOB NOT NULL, digest TEXT NOT NULL)""")
            conn.execute("INSERT OR IGNORE INTO authority VALUES (1, ?)", (roles,))
            if conn.execute("SELECT roles FROM authority").fetchone()[0] != roles:
                raise Denied("level_authority_changed")

    @contextmanager
    def _transaction(self):
        conn = sqlite3.connect(self._path, isolation_level=None)
        try:
            conn.execute("BEGIN IMMEDIATE")
            yield conn
            conn.commit()
        except BaseException:
            conn.rollback()
            raise
        finally:
            conn.close()

    @staticmethod
    def _level(conn, subject):
        row = conn.execute("SELECT level FROM events WHERE subject=? ORDER BY seq DESC LIMIT 1", (subject,)).fetchone()
        return row[0] if row else None

    @staticmethod
    def _event(conn, subject, action, actor, level, assessment, reason):
        prior = conn.execute("SELECT seq, digest FROM events ORDER BY seq DESC LIMIT 1").fetchone()
        seq, last = prior or (0, None)
        body = {"schema": EVENT, "sequence": seq + 1, "previous_digest": last, "subject": subject, "action": action,
                "actor": actor, "from_level": LevelLedger._level(conn, subject), "level": level,
                "assessment": assessment, "reason": reason, "scope": "synthetic", "production_authorized": False}
        identity = digest(body)
        conn.execute("INSERT INTO events VALUES (?, ?, ?, ?, ?, ?, ?)",
                     (seq + 1, subject, action, level, assessment, dumps(body), identity))
        return {**body, "digest": identity}

    @staticmethod
    def _assessment(conn, identity):
        row = conn.execute("SELECT body FROM assessments WHERE id=?", (identity,)).fetchone()
        if row is None:
            raise Denied("level_assessment_unknown")
        body = strict_loads(row[0])
        if body["assessment_digest"] != identity or identity != digest(
                {k: v for k, v in body.items() if k != "assessment_digest"}):
            raise Denied("level_assessment_integrity_failed")
        return body

    @staticmethod
    def _revoked(conn):
        return {row[0] for row in conn.execute("SELECT id FROM revocations")}

    @staticmethod
    def _clean(body, revoked):
        return not revoked & {body["assessment_digest"], body["plan_digest"], body.get("evidence_digest")}

    def current(self, subject):
        with self._transaction() as conn:
            return self._level(conn, identify(subject))

    def events(self):
        with self._transaction() as conn:
            rows = conn.execute("SELECT body, digest FROM events ORDER BY seq").fetchall()
        previous, result = None, []
        for raw, identity in rows:
            body = strict_loads(raw)
            if digest(body) != identity or body["previous_digest"] != previous:
                raise Denied("level_event_chain_broken")
            previous = identity
            result.append({**body, "digest": identity})
        return result

    def record(self, *, evaluator, subject, plan, observation):
        """Score with the ledger's own level and revocations. Can hold or lower the level, never raise it.

        An evidence set supports a level once. A repeated failure, or repeated missing evidence, is a new event:
        it is recorded again and lowers the level again.
        """
        if evaluator not in self._evaluators:
            raise Denied("independent_evaluator_required")
        with self._transaction() as conn:
            held = self._level(conn, identify(subject))
            body = levels.assess(plan=plan, subject=subject, evaluator=evaluator,
                                 independent_evaluators=self._evaluators, previous_level=held,
                                 observation=observation, revoked_evidence=self._revoked(conn))
            evidence = body.get("evidence_digest")
            if body["state"] == "criteria_met_for_review" and conn.execute(
                    "SELECT 1 FROM assessments WHERE evidence=?", (evidence,)).fetchone():
                raise Denied("level_evidence_already_recorded")
            conn.execute("INSERT INTO assessments (id, subject, evidence, body) VALUES (?, ?, ?, ?)",
                         (body["assessment_digest"], subject, evidence, dumps(body)))
            if held is not None and body["effective_level_ceiling"] != held:
                self._event(conn, subject, "demote", evaluator, body["effective_level_ceiling"],
                            body["assessment_digest"], body["reason"] or body["state"])
        return body

    def promote(self, *, human, subject, assessment, level):
        """Record a human decision. Only the newest assessment counts, so a worse later run cannot be left out."""
        if human not in self._humans or human == subject:
            raise Denied("independent_human_required")
        identify(assessment, SHA256)
        count(level, 0, 5)
        with self._transaction() as conn:
            body = self._assessment(conn, assessment)
            if body["subject"] != identify(subject):
                raise Denied("level_assessment_subject_mismatch")
            newest = conn.execute("SELECT id FROM assessments WHERE subject=? ORDER BY seq DESC LIMIT 1",
                                  (subject,)).fetchone()[0]
            if newest != assessment:
                raise Denied("level_assessment_superseded")
            first = conn.execute("SELECT subject FROM assessments WHERE evidence=? ORDER BY seq LIMIT 1",
                                 (body.get("evidence_digest"),)).fetchone()
            if first is not None and first[0] != subject:
                raise Denied("level_evidence_already_recorded")
            if not self._clean(body, self._revoked(conn)):
                raise Denied("qualification_evidence_revoked")
            if body["state"] != "criteria_met_for_review" or level > body["highest_meeting_criteria"]:
                raise Denied("level_criteria_not_met")
            held = self._level(conn, subject)
            if held is not None and level <= held:
                raise Denied("level_not_a_promotion")
            return self._event(conn, subject, "promote", human, level, assessment, "independent_human_approval")

    def withdraw(self, *, actor, identity):
        """Revoke evidence, a plan or an assessment, and lower every level that depended on it."""
        if actor not in self._revokers:
            raise Denied("independent_revoker_required")
        identify(identity, SHA256)
        with self._transaction() as conn:
            if conn.execute("INSERT OR IGNORE INTO revocations VALUES (?)", (identity,)).rowcount != 1:
                raise Denied("revocation_already_recorded")
            revoked, changes = self._revoked(conn), []
            for (subject,) in conn.execute("SELECT DISTINCT subject FROM events ORDER BY subject").fetchall():
                held, level = self._level(conn, subject), self._supported(conn, subject, revoked)
                if held is not None and level != held:
                    changes.append(self._event(conn, subject, "demote", actor, level, None, "evidence_revoked"))
        return changes

    def _supported(self, conn, subject, revoked):
        """Replay the history without revoked promotions. Every earlier demotion still applies."""
        level = None
        for action, value, assessment in conn.execute(
                "SELECT action, level, assessment FROM events WHERE subject=? ORDER BY seq", (subject,)).fetchall():
            if action == "promote":
                if self._clean(self._assessment(conn, assessment), revoked):
                    level = value
            else:
                level = None if level is None or value is None else min(level, value)
        return level
