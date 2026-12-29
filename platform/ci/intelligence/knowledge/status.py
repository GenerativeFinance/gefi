"""What is known about each item, as seven separate facts (#1623, #1625). It reads and records; it decides nothing.

A row in a research register is a lead, not knowledge. So no fact here is derived from another one, and an item can hold
facts that disagree: an `admitted` revision whose review went stale is still shown as admitted and as not reviewed. Only
`Ledger.attest` says what may be released.

| Fact | True when |
|---|---|
| `discovered` | the item is recorded: a register row, a stored artifact or a submitted revision |
| `reviewed` | an independent review is recorded and still holds for the policy, evidence and rights of today |
| `rights_verified` | every right admission needs is granted now, for every artifact behind the item |
| `tested` | at least one suite was recorded for this exact revision, and the latest result of every suite is a pass |
| `admitted` | the ledger's current state is `admitted` |
| `withdrawn` | an artifact behind it is withdrawn, its claim is retracted, or a newer revision replaced it |
| `revoked` | the revision or its text is revoked |

`null` means the fact cannot apply (a register row has no review) or could not be established. It never means yes.

Test results are recorded by a reviewer who did not produce the revision, with the digest of the result file. They do not
gate admission: making them a condition is an owner decision.
"""
from __future__ import annotations

import hashlib

from .. import canonical
from ..store.metadata import ProjectStore
from .admission import ID, REQUIRED_RIGHTS, Candidate, Ledger, Policy, Refused, matches, same_actor

CONTRACT = "gefi.intel-knowledge.status.v1"
FACTS = ("discovered", "reviewed", "rights_verified", "tested", "admitted", "withdrawn", "revoked")
OUTCOMES = ("passed", "failed", "inconclusive")

_TESTS = """
CREATE TABLE IF NOT EXISTS knowledge_tests (
  sequence INTEGER PRIMARY KEY, candidate_sha256 TEXT NOT NULL, suite TEXT NOT NULL, outcome TEXT NOT NULL
    CHECK (outcome IN ('passed', 'failed', 'inconclusive')), actor TEXT NOT NULL, result_sha256 TEXT NOT NULL
) STRICT;
CREATE TRIGGER IF NOT EXISTS knowledge_tests_no_update BEFORE UPDATE ON knowledge_tests
  BEGIN SELECT RAISE(ABORT, 'immutable knowledge test'); END;
CREATE TRIGGER IF NOT EXISTS knowledge_tests_no_delete BEFORE DELETE ON knowledge_tests
  BEGIN SELECT RAISE(ABORT, 'immutable knowledge test'); END;
CREATE TRIGGER IF NOT EXISTS knowledge_tests_no_replace BEFORE INSERT ON knowledge_tests
  WHEN EXISTS (SELECT 1 FROM knowledge_tests WHERE sequence = NEW.sequence)
  BEGIN SELECT RAISE(ABORT, 'immutable knowledge test'); END;
"""


def record_test(ledger: Ledger, candidate: Candidate, policy: Policy, actor: str, *, suite: str, outcome: str, result: bytes) -> str:
    """Append one test result for a submitted revision and return the digest of its result file."""
    policy.require("reviewers", actor)
    if not matches(ID, suite) or outcome not in OUTCOMES or not isinstance(result, bytes) or not result:
        raise Refused("test_result_invalid")
    ledger.db.executescript(_TESTS)
    digest = hashlib.sha256(result).hexdigest()
    with ledger._transaction():
        if same_actor(ledger._record(candidate, policy)[0], actor):
            raise Refused("reviewer_is_producer")
        ledger.db.execute("INSERT INTO knowledge_tests (candidate_sha256, suite, outcome, actor, result_sha256) VALUES (?, ?, ?, ?, ?)",
                          (candidate.sha256, suite, outcome, actor, digest))
    return digest


def _facts(**known) -> dict:
    return {fact: known.get(fact) for fact in FACTS}


def _granted(store: ProjectStore, artifact_id: str) -> bool:
    rows = store.select("SELECT right_kind FROM rights WHERE project_id = ? AND artifact_id = ? AND decision = 'granted'", (artifact_id,))
    return REQUIRED_RIGHTS <= {kind for (kind,) in rows}


def _tests(ledger: Ledger, digest: str) -> dict[str, str]:
    """The latest outcome of each suite."""
    if not ledger.db.execute("SELECT 1 FROM sqlite_master WHERE name = 'knowledge_tests'").fetchone():
        return {}
    return dict(ledger.db.execute("SELECT suite, outcome FROM knowledge_tests WHERE candidate_sha256 = ? ORDER BY sequence", (digest,)))


def _events(ledger: Ledger) -> str:
    """Which ledger history the report was made from."""
    return canonical.digest([list(row) for row in ledger.db.execute("SELECT * FROM knowledge_events ORDER BY sequence")])


def _review_holds(ledger: Ledger, candidate: Candidate, policy: Policy, reviewer, review) -> bool:
    if review is None:
        return False
    try:
        return ledger._current(candidate, policy, reviewer, review)
    except Refused as refusal:
        if str(refusal) in ("evidence_unverified", "evidence_binding_mismatch", "rights_unverified"):
            return False
        raise  # a restored store that forgot a decision must not produce a report


def _candidate_facts(store: ProjectStore, ledger: Ledger, candidate: Candidate, policy: Policy) -> dict:
    _, state, reviewer, review = ledger._record(candidate, policy)
    marks = ", ".join("?" for _ in candidate.evidence)
    behind = store.select("SELECT e.evidence_id, a.artifact_id, a.storage_state, a.sha256 FROM evidence e JOIN artifacts a ON a.project_id = e.project_id"
                          f" AND a.artifact_id = e.artifact_id WHERE e.project_id = ? AND e.claim_id = ? AND e.evidence_id IN ({marks})",
                          (candidate.id, *(ref.id for ref in candidate.evidence)))
    found = {row[0]: row[3] for row in behind} == {ref.id: ref.sha256 for ref in candidate.evidence}
    retracted = store.select("SELECT 1 FROM claims WHERE project_id = ? AND claim_id = ? AND status = 'retracted'", (candidate.id,))
    revoked_text = ledger.db.execute("SELECT 1 FROM knowledge_revoked_content WHERE project = ? AND content_sha256 = ?",
                                     (candidate.project, candidate.content_sha256)).fetchone()
    tests = _tests(ledger, candidate.sha256)
    return _facts(discovered=True, reviewed=_review_holds(ledger, candidate, policy, reviewer, review),
                  rights_verified=all(_granted(store, row[1]) for row in behind) if found else None,
                  tested=set(tests.values()) == {"passed"}, admitted=state == "admitted",
                  withdrawn=bool(retracted) or state == "superseded" or any(row[2] == "withdrawn" for row in behind),
                  revoked=state == "revoked" or revoked_text is not None)


def report(store: ProjectStore, ledger: Ledger, candidates: tuple[Candidate, ...], policy: Policy) -> dict:
    """Every register row, artifact and submitted revision of one project, each with its seven facts.

    The ledger keeps only a digest of each revision, so the caller passes the revisions themselves. One that is in the
    ledger but was not passed is listed with what the ledger alone shows, and `null` for the rest.
    """
    if store.project_id != policy.project:
        raise Refused("project_mismatch")
    given = {(c.id, c.revision): c for c in candidates}
    if len(given) != len(candidates):
        raise Refused("candidate_repeated")
    revisions = []
    rows = ledger.db.execute("SELECT id, revision, candidate_sha256, state FROM knowledge_candidates WHERE project = ? ORDER BY id, revision",
                             (policy.project,)).fetchall()
    for name, revision, digest, state in rows:
        candidate = given.pop((name, revision), None)
        facts = _candidate_facts(store, ledger, candidate, policy) if candidate else _facts(
            discovered=True, admitted=state == "admitted", revoked=state == "revoked" or None, withdrawn=state == "superseded" or None)
        revisions.append({"id": name, "revision": revision, "candidate_sha256": digest, "facts": facts})
    if given:
        raise Refused("candidate_missing")
    artifacts = [{"id": name, "facts": _facts(discovered=True, rights_verified=_granted(store, name), withdrawn=state == "withdrawn")}
                 for name, state in store.select("SELECT artifact_id, storage_state FROM artifacts WHERE project_id = ? ORDER BY artifact_id")]
    register = [{"id": name, "facts": _facts(discovered=True)}
                for (name,) in store.select("SELECT resource_id FROM register_resources WHERE project_id = ? ORDER BY resource_id")]
    body = {"contract": CONTRACT, "project": policy.project, "policy_sha256": policy.sha256, "ledger_events_sha256": _events(ledger),
            "register": register, "artifacts": artifacts, "revisions": revisions,
            "counts": {kind: {fact: sum(item["facts"][fact] is True for item in items) for fact in FACTS}
                       for kind, items in (("register", register), ("artifacts", artifacts), ("revisions", revisions))}}
    return {**body, "report_sha256": canonical.digest(body)}
