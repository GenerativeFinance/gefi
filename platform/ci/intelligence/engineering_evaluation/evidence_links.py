"""Record what each score rests on, so that withdrawn evidence reaches every score built on it.

Custody names the solution checkouts behind an invalidated fixture. The review and level ledgers know
only their own digests. This authority-owned register joins them: an evaluator binds each score to its
sources when it is recorded, and a withdrawal is followed through every binding.
"""

from contextlib import contextmanager
import sqlite3

from ..canonical import SHA256, digest
from .common import Denied, identify

_MAX_SOURCES = 512


class EvidenceLinks:
    """An authority-owned SQLite file, outside agent access. Synthetic reference only."""

    def __init__(self, path, *, evaluators, revokers):
        self._path = path
        self._evaluators, self._revokers = (frozenset(identify(name) for name in group) for group in (evaluators, revokers))
        if not self._evaluators or not self._revokers or self._evaluators & self._revokers:
            raise Denied("authority_roles_must_be_distinct")
        roles = digest([sorted(self._evaluators), sorted(self._revokers)])
        with self._transaction() as conn:
            conn.execute("CREATE TABLE IF NOT EXISTS authority (one INTEGER PRIMARY KEY CHECK(one=1), roles TEXT NOT NULL)")
            conn.execute("""CREATE TABLE IF NOT EXISTS links (
                evidence TEXT NOT NULL, source TEXT NOT NULL, evaluator TEXT NOT NULL, PRIMARY KEY (evidence, source))""")
            conn.execute("CREATE TABLE IF NOT EXISTS withdrawn (id TEXT PRIMARY KEY, actor TEXT NOT NULL)")
            conn.execute("INSERT OR IGNORE INTO authority VALUES (1, ?)", (roles,))
            if conn.execute("SELECT roles FROM authority").fetchone()[0] != roles:
                raise Denied("evidence_authority_changed")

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
    def _withdrawn(conn):
        """Every withdrawn identity and everything that rests on one, directly or through other evidence."""
        return {row[0] for row in conn.execute("""WITH RECURSIVE affected(id) AS (
            SELECT id FROM withdrawn UNION SELECT links.evidence FROM links JOIN affected ON links.source = affected.id)
            SELECT id FROM affected""")}

    def bind(self, *, evaluator, evidence, rests_on):
        """Record the sources of one score, once. A score with no source, or a withdrawn one, is refused."""
        if evaluator not in self._evaluators:
            raise Denied("independent_evaluator_required")
        identify(evidence, SHA256)
        sources = {identify(source, SHA256) for source in rests_on}
        if not 1 <= len(sources) <= _MAX_SOURCES or evidence in sources:
            raise Denied("evidence_sources_invalid")
        with self._transaction() as conn:
            held = {row[0] for row in conn.execute("SELECT source FROM links WHERE evidence=?", (evidence,))}
            if held and held != sources:
                raise Denied("evidence_sources_immutable")
            if self._withdrawn(conn) & (sources | {evidence}):
                raise Denied("evidence_source_withdrawn")
            if not held:
                conn.executemany("INSERT INTO links VALUES (?, ?, ?)", [(evidence, source, evaluator) for source in sorted(sources)])

    def require_clean(self, evidence):
        """Raise unless the score is bound and nothing beneath it has been withdrawn."""
        identify(evidence, SHA256)
        with self._transaction() as conn:
            if conn.execute("SELECT 1 FROM links WHERE evidence=?", (evidence,)).fetchone() is None:
                raise Denied("evidence_not_bound")
            if evidence in self._withdrawn(conn):
                raise Denied("evidence_source_withdrawn")

    def withdraw(self, *, actor, identities):
        """Withdraw evidence and return every bound score it reaches. Repeating a withdrawal is safe."""
        if actor not in self._revokers:
            raise Denied("independent_revoker_required")
        names = {identify(name, SHA256) for name in identities}
        with self._transaction() as conn:
            conn.executemany("INSERT OR IGNORE INTO withdrawn VALUES (?, ?)", [(name, actor) for name in sorted(names)])
            bound = {row[0] for row in conn.execute("SELECT DISTINCT evidence FROM links")}
            return sorted(bound & self._withdrawn(conn))


def void_scores(affected, *, reviews, reviewer, levels, revoker):
    """Void each affected score in the ledger that holds it. A voided failure still blocks its candidate.

    Safe to repeat after an interruption. Every affected digest is also revoked in the level ledger,
    which accepts digests it has not seen, so evidence that is recorded there later is refused too.
    """
    changes = []
    for identity in affected:
        try:
            reviews.void(actor=reviewer, receipt=identity)
        except Denied as error:
            if str(error) != "independent_receipt_unavailable":
                raise
        try:
            changes += levels.withdraw(actor=revoker, identity=identity)
        except Denied as error:
            if str(error) != "revocation_already_recorded":
                raise
    return changes
