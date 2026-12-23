"""Synthetic independent test receipts and an atomic human-review consumption gate."""

from contextlib import contextmanager
from dataclasses import asdict, dataclass
import hashlib
import sqlite3

from ..canonical import CanonicalError, SHA256, digest, dumps, strict_loads
from .common import Denied, SHA, count, identify

_TEST_STATES = frozenset({"passed", "failed", "skipped"})
_LIMIT = 256 * 1024
_WITHDRAWN, _VOIDED = 1, 2  # `observations.withdrawn`; 0 is current
_REPO = "GenerativeFinance/gefi"
_PLAN = "gefi.int11.required-tests.v1"
_MANIFEST = "gefi.int11.test-observation.v1"
_RECEIPT = "gefi.int11.independent-patch-receipt.v1"


@dataclass(frozen=True)
class Candidate:
    base_sha: str
    head_sha: str
    proposer: str
    patch_sha256: str

    def snapshot(self, patch):
        identify(self.base_sha, SHA)
        identify(self.head_sha, SHA)
        identify(self.proposer)
        identify(self.patch_sha256, SHA256)
        if (self.base_sha == self.head_sha or not isinstance(patch, bytes) or not 0 < len(patch) <= _LIMIT
                or hashlib.sha256(patch).hexdigest() != self.patch_sha256):
            raise Denied("candidate_bytes_or_revision_mismatch")
        return {"repository": _REPO, "target": "main", **asdict(self)}


@dataclass(frozen=True)
class TestPlan:
    plan_id: str
    required: tuple[str, ...]
    fixture_digests: tuple[str, ...]

    def identity(self):
        identify(self.plan_id)
        if (not 1 <= len(self.required) <= 128 or tuple(sorted(set(self.required))) != self.required
                or not 1 <= len(self.fixture_digests) <= 128
                or tuple(sorted(set(self.fixture_digests))) != self.fixture_digests):
            raise Denied("test_plan_missing_or_ambiguous")
        for test in self.required:
            identify(test)
        for item in self.fixture_digests:
            identify(item, SHA256)
        return digest({"schema": _PLAN, "plan_id": self.plan_id, "tests": list(self.required),
                       "fixture_digests": list(self.fixture_digests)})


def _observation(raw, candidate, plan_id, expected_tests):
    if not isinstance(raw, bytes) or not 0 < len(raw) <= _LIMIT:
        raise Denied("test_manifest_missing")
    try:
        data = strict_loads(raw)
    except (CanonicalError, ValueError, RecursionError):
        raise Denied("test_manifest_invalid") from None
    required = {"schema", "run_id", "head_sha", "patch_sha256", "plan_digest", "tests", "source"}
    if not isinstance(data, dict) or set(data) != required or data["schema"] != _MANIFEST:
        raise Denied("test_manifest_invalid")
    if (data["head_sha"] != candidate["head_sha"] or data["patch_sha256"] != candidate["patch_sha256"]
            or data["plan_digest"] != plan_id or data["source"] != "synthetic-evaluator"):
        raise Denied("test_manifest_scope_mismatch")
    run = identify(data["run_id"])
    rows = data["tests"]
    if not isinstance(rows, list) or len(rows) != len(expected_tests):
        raise Denied("mandatory_test_population_mismatch")
    observed = {}
    for row in rows:
        if not isinstance(row, dict) or set(row) != {"id", "status"}:
            raise Denied("test_manifest_invalid")
        test = identify(row["id"])
        if test in observed or not isinstance(row["status"], str) or row["status"] not in _TEST_STATES:
            raise Denied("test_manifest_invalid")
        observed[test] = row["status"]
    if set(observed) != set(expected_tests):
        raise Denied("mandatory_test_population_mismatch")
    return run, observed


class ReviewLedger:
    """An authority-owned SQLite file. No PR publication operation is exposed."""

    def __init__(self, path, *, evaluators, human_approvers, reviewers, publishers, approved_plans):
        self._path = path
        sets = [frozenset(identify(x) for x in group) for group in
                (evaluators, human_approvers, reviewers, publishers)]
        if any(not group for group in sets) or sum(map(len, sets)) != len(set.union(set(), *sets)):
            raise Denied("authority_roles_must_be_distinct")
        self._evaluators, self._humans, self._reviewers, self._publishers = sets
        self._plans = frozenset(identify(x, SHA256) for x in approved_plans)
        if not self._plans:
            raise Denied("approved_test_plan_required")
        with self._transaction() as conn:
            conn.execute("""CREATE TABLE IF NOT EXISTS observations (
                id TEXT PRIMARY KEY, run TEXT NOT NULL UNIQUE, body BLOB NOT NULL,
                withdrawn INTEGER NOT NULL DEFAULT 0)""")
            conn.execute("""CREATE TABLE IF NOT EXISTS reviews (
                id TEXT PRIMARY KEY, receipt TEXT NOT NULL UNIQUE, reviewer TEXT NOT NULL,
                reviewed_at INTEGER NOT NULL, expires_at INTEGER NOT NULL, consumed INTEGER NOT NULL DEFAULT 0,
                FOREIGN KEY(receipt) REFERENCES observations(id))""")
            conn.execute("""CREATE TABLE IF NOT EXISTS consumed_candidates (
                candidate_digest TEXT PRIMARY KEY, approval TEXT NOT NULL)""")

    @contextmanager
    def _transaction(self):
        conn = sqlite3.connect(self._path, isolation_level=None)
        try:
            conn.execute("PRAGMA foreign_keys=ON")
            conn.execute("BEGIN IMMEDIATE")
            yield conn
            conn.commit()
        except BaseException:
            conn.rollback()
            raise
        finally:
            conn.close()

    @staticmethod
    def _related(conn, candidate):
        """Observations of the same patch bytes or head: the recorded proposers, and unresolved failures of this head.

        A failure stays unresolved when its evidence is only voided. It clears when a reviewer withdraws it.
        """
        proposers, failed = {candidate["proposer"]}, False
        for raw, withdrawn in conn.execute("SELECT body, withdrawn FROM observations"):
            body = strict_loads(raw)
            other = body["candidate"]
            same_head = other["head_sha"] == candidate["head_sha"]
            if not same_head and other["patch_sha256"] != candidate["patch_sha256"]:
                continue
            proposers.add(other["proposer"])
            if withdrawn != _WITHDRAWN and body["status"] != "passed" and same_head:
                failed = True
        return proposers, failed

    def record(self, *, actor, candidate, patch, plan, manifest):
        target = candidate.snapshot(patch)
        if actor not in self._evaluators or actor == candidate.proposer:
            raise Denied("independent_evaluator_required")
        plan_id = plan.identity()
        if plan_id not in self._plans:
            raise Denied("test_plan_not_approved")
        run, results = _observation(manifest, target, plan_id, plan.required)
        counts = {state: sum(result == state for result in results.values()) for state in sorted(_TEST_STATES)}
        body = {"schema": _RECEIPT, "candidate": target, "evaluator": actor, "plan_digest": plan_id,
                "manifest_sha256": hashlib.sha256(manifest).hexdigest(), "test_run": run,
                "fixture_digests": list(plan.fixture_digests), "tests": results, "counts": counts,
                "status": "passed" if counts["passed"] == len(results) else "failed",
                "qualification_scope": "synthetic_only"}
        identity = digest(body)
        try:
            with self._transaction() as conn:
                if actor in self._related(conn, target)[0]:
                    raise Denied("independent_evaluator_required")
                # Two commits have one difference. Other bytes for it are the same change under another digest.
                for (raw,) in conn.execute("SELECT body FROM observations"):
                    other = strict_loads(raw)["candidate"]
                    if (all(other[key] == target[key] for key in ("base_sha", "head_sha"))
                            and other["patch_sha256"] != target["patch_sha256"]):
                        raise Denied("candidate_patch_changed")
                conn.execute("INSERT INTO observations (id, run, body) VALUES (?, ?, ?)",
                             (identity, run, dumps(body)))
        except sqlite3.IntegrityError:
            raise Denied("evaluation_run_already_recorded") from None
        return {**body, "receipt_digest": identity}

    def _current_receipt(self, conn, identity, candidate, plan, current_base_sha):
        identify(identity, SHA256)
        identify(current_base_sha, SHA)
        row = conn.execute("SELECT body, withdrawn FROM observations WHERE id=?", (identity,)).fetchone()
        if row is None or row[1]:
            raise Denied("independent_receipt_unavailable")
        body = strict_loads(row[0])
        if digest(body) != identity:
            raise Denied("independent_receipt_integrity_failed")
        if body["candidate"] != candidate or candidate["base_sha"] != current_base_sha or body["plan_digest"] != plan.identity():
            raise Denied("approval_target_stale_or_changed")
        if body["status"] != "passed" or body["counts"]["passed"] <= 0:
            raise Denied("independent_tests_not_passed")
        if body["plan_digest"] not in self._plans:
            raise Denied("test_plan_not_approved")
        proposers, failed = self._related(conn, candidate)
        if body["evaluator"] in proposers:
            raise Denied("independent_evaluator_required")
        if failed:
            raise Denied("failed_observation_unresolved")
        return body, proposers

    def approve(self, *, human, receipt, candidate, patch, plan, current_base_sha, now, expires_at):
        target = candidate.snapshot(patch)
        if human not in self._humans or human == candidate.proposer:
            raise Denied("independent_human_required")
        count(now, 0, 2**63 - 1)
        count(expires_at, now + 1, min(now + 86_400, 2**63 - 1))
        with self._transaction() as conn:
            body, proposers = self._current_receipt(conn, receipt, target, plan, current_base_sha)
            if human == body["evaluator"] or human in proposers:
                raise Denied("independent_human_required")
            identity = digest({"schema": "gefi.int11.human-approval.v1", "receipt": receipt, "human": human,
                               "reviewed_at": now, "expires_at": expires_at})
            try:
                conn.execute("INSERT INTO reviews (id, receipt, reviewer, reviewed_at, expires_at) VALUES (?, ?, ?, ?, ?)",
                             (identity, receipt, human, now, expires_at))
            except sqlite3.IntegrityError:
                raise Denied("receipt_already_reviewed") from None
        return identity

    def consume_review(self, *, publisher, approval, candidate, patch, plan, current_base_sha, now):
        if publisher not in self._publishers or publisher == candidate.proposer:
            raise Denied("separate_publisher_required")
        identify(approval, SHA256)
        count(now, 0, 2**63 - 1)
        target = candidate.snapshot(patch)
        with self._transaction() as conn:
            row = conn.execute(
                "SELECT receipt, reviewed_at, expires_at, consumed, reviewer FROM reviews WHERE id=?", (approval,)
            ).fetchone()
            if not row or row[3] or not row[1] <= now < row[2]:
                raise Denied("human_approval_unavailable_or_consumed")
            _, proposers = self._current_receipt(conn, row[0], target, plan, current_base_sha)
            if row[4] in proposers:
                raise Denied("independent_human_required")
            if publisher in proposers:
                raise Denied("separate_publisher_required")
            try:
                conn.execute("INSERT INTO consumed_candidates (candidate_digest, approval) VALUES (?, ?)",
                             (digest({k: target[k] for k in ("repository", "target", "base_sha", "head_sha")}), approval))
            except sqlite3.IntegrityError:
                raise Denied("candidate_already_consumed") from None
            conn.execute("UPDATE reviews SET consumed=1 WHERE id=?", (approval,))
        return {"state": "synthetic_review_consumed", "publication": "not_enabled",
                "candidate": target, "receipt_digest": row[0], "approval_digest": approval}

    def withdraw(self, *, actor, receipt):
        if actor not in self._reviewers:
            raise Denied("independent_reviewer_required")
        identify(receipt, SHA256)
        with self._transaction() as conn:
            body = self._observation_body(conn, receipt)
            if actor in self._related(conn, body["candidate"])[0]:
                raise Denied("independent_reviewer_required")
            conn.execute("UPDATE observations SET withdrawn=? WHERE id=?", (_WITHDRAWN, receipt))

    def void(self, *, actor, receipt):
        """Mark evidence that was withdrawn elsewhere, such as a leaked fixture.

        A voided pass supports nothing. A voided failure still blocks its head, because a leak can only help a
        candidate pass; a reviewer who is not a proposer can withdraw it.
        """
        if actor not in self._reviewers:
            raise Denied("independent_reviewer_required")
        identify(receipt, SHA256)
        with self._transaction() as conn:
            self._observation_body(conn, receipt)
            conn.execute("UPDATE observations SET withdrawn=? WHERE id=? AND withdrawn=0", (_VOIDED, receipt))

    @staticmethod
    def _observation_body(conn, receipt):
        row = conn.execute("SELECT body FROM observations WHERE id=?", (receipt,)).fetchone()
        if row is None:
            raise Denied("independent_receipt_unavailable")
        return strict_loads(row[0])
