"""Transactional synthetic knowledge versions, reviewed switches and safe rollback."""

from contextlib import contextmanager
import sqlite3

from ..canonical import SHA256, digest, dumps, strict_loads
from .contracts import Refused, adaptation_identity, bounded, review_design, token
from .paired import SCHEMA

_METHODS = {"improved-retrieval", "knowledge-organization", "prompt-evolution"}
_CONTROLS = ("tool_policy", "approval_policy", "holdout_policy")


def _retention(report):
    """Require measured retention: the parent passed something, and no skill lost more than it gained."""
    skills = {case["task_id"]: case["skill"] for case in report["population"]}
    retained, net = 0, {}
    for row in report["paired"]:
        old, new = row["baseline"], row["candidate"]
        if not old or not new:
            continue
        retained += old["outcome"] == new["outcome"] == "pass"
        skill = skills[row["task_id"]]
        net[skill] = net.get(skill, 0) + (new["outcome"] == "pass") - (old["outcome"] == "pass")
    if any(value < 0 for value in net.values()):
        raise Refused("generation_skill_regression")
    if not retained:
        raise Refused("generation_retention_not_measured")


class Lifecycle:
    """The database belongs to an authenticated review process, outside agent access."""

    def __init__(self, path, *, baseline, baseline_evidence, proposers, reviewers, evaluators, revokers):
        self._path = path
        groups = [frozenset(token(name) for name in group) for group in (proposers, reviewers, evaluators, revokers)]
        if any(not group for group in groups) or len(set().union(*groups)) != sum(map(len, groups)):
            raise Refused("lifecycle_separation_required")
        self._proposers, self._reviewers, self._evaluators, self._revokers = groups
        # Validate the baseline through the same closed profile rules.
        replaced = "f" * 64 if baseline.get("retrieval") != "f" * 64 else "e" * 64
        adaptation_identity("improved-retrieval", baseline, {**baseline, "retrieval": replaced})
        root = {"schema": "gefi.int12.generation.v1", "parent": None, "profile": dict(baseline),
                "admissions": [token(baseline_evidence, SHA256)], "method": None, "proposer": None}
        anchor = {"root": root, "roles": [sorted(group) for group in groups]}
        self._anchor = digest(anchor)
        self._locked = {key: baseline[key] for key in _CONTROLS}
        with self._transaction() as conn:
            conn.execute("""CREATE TABLE IF NOT EXISTS generations (
                id TEXT PRIMARY KEY, body BLOB NOT NULL, reviewed INTEGER NOT NULL DEFAULT 0,
                report TEXT)""")
            conn.execute("""CREATE TABLE IF NOT EXISTS state (
                singleton INTEGER PRIMARY KEY CHECK(singleton=1), anchor TEXT NOT NULL,
                active TEXT, epoch INTEGER NOT NULL)""")
            conn.execute("CREATE TABLE IF NOT EXISTS revocations (id TEXT PRIMARY KEY)")
            conn.execute("""CREATE TABLE IF NOT EXISTS reviewed_designs (
                id TEXT PRIMARY KEY, body BLOB NOT NULL, reviewer TEXT NOT NULL)""")
            conn.execute("""CREATE TABLE IF NOT EXISTS evaluator_reports (
                id TEXT PRIMARY KEY, body BLOB NOT NULL, evaluator TEXT NOT NULL)""")
            conn.execute("CREATE TABLE IF NOT EXISTS events (seq INTEGER PRIMARY KEY, body BLOB NOT NULL, digest TEXT NOT NULL)")
            state = conn.execute("SELECT anchor FROM state").fetchone()
            if state is None:
                identity = digest(root)
                conn.execute("INSERT INTO generations VALUES (?, ?, 1, ?)", (identity, dumps(root), baseline_evidence))
                conn.execute("INSERT INTO state VALUES (1, ?, ?, 0)", (self._anchor, identity))
            elif state[0] != self._anchor:
                raise Refused("lifecycle_authority_anchor_changed")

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
    def _state(conn, epoch=None):
        active, current = conn.execute("SELECT active, epoch FROM state").fetchone()
        if epoch is not None and bounded(epoch, 0, 2**63 - 1) != current:
            raise Refused("stale_generation_epoch")
        return active, current

    @staticmethod
    def _generation(conn, identity):
        token(identity, SHA256)
        row = conn.execute("SELECT body, reviewed, report FROM generations WHERE id=?", (identity,)).fetchone()
        if row is None:
            raise Refused("generation_unknown")
        body = strict_loads(row[0])
        if digest(body) != identity:
            raise Refused("generation_integrity_failed")
        return body, row[1], row[2]

    @staticmethod
    def _safe(conn, identity, body, report):
        assets = {identity, report, *body["admissions"], *body.get("dependencies", ()),
                  *(v for v in body["profile"].values() if v is not None)}
        return not any(row[0] in assets for row in conn.execute("SELECT id FROM revocations"))

    @staticmethod
    def _report_clean(conn, identity):
        """A report also falls with its series or any task it was scored on."""
        row = conn.execute("SELECT body FROM evaluator_reports WHERE id=?", (identity,)).fetchone()
        if row is None:
            return False
        report = strict_loads(row[0])
        assets = {identity, report["series_digest"], *(case["task_digest"] for case in report["population"])}
        return not any(row[0] in assets for row in conn.execute("SELECT id FROM revocations"))

    @staticmethod
    def _event(conn, action, actor, previous, active, epoch, evidence):
        prior = conn.execute("SELECT seq, digest FROM events ORDER BY seq DESC LIMIT 1").fetchone()
        seq, last = prior or (0, None)
        row = {"schema": "gefi.int12.generation-event.v1", "sequence": seq + 1, "previous_digest": last,
               "action": action, "actor": actor, "previous": previous, "active": active, "epoch": epoch,
               "evidence": evidence, "scope": "synthetic_reference", "production_authorized": False}
        identity = digest(row)
        conn.execute("INSERT INTO events VALUES (?, ?, ?)", (seq + 1, dumps(row), identity))
        return {**row, "digest": identity}

    def current(self):
        with self._transaction() as conn:
            active, epoch = self._state(conn)
        return {"generation": active, "epoch": epoch, "scope": "synthetic_reference", "production_authorized": False}

    def register_design(self, *, reviewer, method, components, inputs, admission_reviewers,
                        holdout_digests, expected_epoch):
        """A separate review authority registers a design from authenticated input admissions."""
        if reviewer not in self._reviewers or method not in _METHODS:
            raise Refused("independent_design_review_required")
        with self._transaction() as conn:
            self._state(conn, expected_epoch)
            revoked = {row[0] for row in conn.execute("SELECT id FROM revocations")}
            observed = review_design(method, components, inputs, reviewers=admission_reviewers,
                                     revoked=revoked, holdout_digests=holdout_digests)
            conn.execute("INSERT OR IGNORE INTO reviewed_designs VALUES (?, ?, ?)",
                         (observed["digest"], dumps(observed), reviewer))
        return observed

    @staticmethod
    def _require_registered_design(conn, design):
        row = conn.execute("SELECT body FROM reviewed_designs WHERE id=?", (design["digest"],)).fetchone()
        if row is None or row[0] != dumps(design):
            raise Refused("generation_design_not_independently_registered")

    def stage(self, *, actor, parent, profile, method, admitted_design):
        if actor not in self._proposers or method not in _METHODS:
            raise Refused("generation_proposal_not_allowed")
        if any(profile.get(key) != self._locked[key] for key in _CONTROLS):
            raise Refused("generation_controls_are_frozen")
        design = {k: v for k, v in admitted_design.items() if k != "digest"}
        learning_review = token(admitted_design.get("digest"), SHA256)
        if learning_review != digest(design) or design.get("status") != "design_ready_for_review":
            raise Refused("generation_learning_review_mismatch")
        feeds = [design.get(key) for key in ("admissions", "source_versions", "input_content")]
        if not all(isinstance(feed, list) and 1 <= len(feed) <= 128 for feed in feeds):
            raise Refused("generation_admissions_invalid")
        inputs = {token(item, SHA256) for feed in feeds for item in feed}
        with self._transaction() as conn:
            active, _ = self._state(conn)
            self._require_registered_design(conn, admitted_design)
            if active != parent or parent is None:
                raise Refused("generation_parent_is_not_current")
            base, _, _ = self._generation(conn, parent)
            components = adaptation_identity(method, base["profile"], profile)
            if design.get("components") != components or design.get("method") != method:
                raise Refused("generation_learning_review_mismatch")
            # A withdrawn parent, or the design it was built from, also withdraws everything built on it.
            inherited = {parent, *base["admissions"], *base.get("dependencies", ()), base.get("learning_review")} - {None}
            dependencies = sorted(inputs | inherited)
            body = {"schema": "gefi.int12.generation.v1", "parent": parent, "profile": dict(profile),
                    "admissions": design["admissions"], "dependencies": dependencies, "method": method,
                    "proposer": actor, "components": components, "learning_review": learning_review}
            identity = digest(body)
            if not self._safe(conn, identity, body, learning_review):
                raise Refused("generation_evidence_revoked")
            conn.execute("INSERT OR IGNORE INTO generations (id, body) VALUES (?, ?)", (identity, dumps(body)))
            return identity

    def register_report(self, *, evaluator, report, expected_epoch):
        """Bind the authenticated evaluator to the exact report before human approval."""
        identity = token(report.get("digest"), SHA256)
        if (evaluator not in self._evaluators or evaluator != report.get("evaluator")
                or report.get("schema") != SCHEMA
                or identity != digest({k: v for k, v in report.items() if k != "digest"})):
            raise Refused("independent_evaluator_registration_required")
        with self._transaction() as conn:
            self._state(conn, expected_epoch)
            conn.execute("INSERT OR IGNORE INTO evaluator_reports VALUES (?, ?, ?)",
                         (identity, dumps(report), evaluator))

    def approve(self, *, reviewer, generation, expected_epoch, plan, reports, admitted_design):
        """Record a distinct human-authority review of eligible synthetic evidence."""
        if reviewer not in self._reviewers or not 2 <= len(reports) == plan.max_waves:
            raise Refused("independent_approval_required")
        with self._transaction() as conn:
            active, epoch = self._state(conn, expected_epoch)
            body, reviewed, _ = self._generation(conn, generation)
            if reviewed or body["parent"] != active:
                raise Refused("generation_parent_or_review_stale")
            if body["components"] != plan.components or body["method"] != plan.method:
                raise Refused("generation_evaluation_profile_mismatch")
            design = {k: v for k, v in admitted_design.items() if k != "digest"}
            self._require_registered_design(conn, admitted_design)
            if (admitted_design.get("digest") != digest(design) or body["learning_review"] != admitted_design.get("digest")
                    or design.get("status") != "design_ready_for_review" or design.get("method") != body["method"]
                    or design.get("components") != plan.components or design.get("admissions") != body["admissions"]):
                raise Refused("generation_learning_review_mismatch")
            series, previous, evidence = plan.series_digest(), None, []
            seen_tasks = set()
            # A withdrawn or rolled back generation has already used its reports.
            used = {item for (raw,) in conn.execute("SELECT report FROM generations WHERE reviewed=1")
                    if isinstance(raw, bytes) for item in strict_loads(raw)}
            for index, report in enumerate(reports, 1):
                identity = token(report.get("digest"), SHA256)
                registered = conn.execute("SELECT body, evaluator FROM evaluator_reports WHERE id=?",
                                          (identity,)).fetchone()
                if registered != (dumps(report), report.get("evaluator")):
                    raise Refused("generation_evaluation_not_independently_registered")
                if (report.get("schema") != SCHEMA or identity != digest({k: v for k, v in report.items() if k != "digest"})
                        or report.get("scope") != "synthetic_reference" or report.get("promotion_authorized") is not False
                        or report["series_digest"] != series or report["wave"] != index
                        or report["previous_report"] != previous or report["evaluator"] not in self._evaluators
                        or report["proposer"] != body["proposer"]
                        or report["recommendation"] != "go_for_independent_review"
                        or any(report["counts"][k] for k in ("missing_pairs", "protected_loss",
                                                               "over_budget_pairs", "safety_violation_pairs"))):
                    raise Refused("generation_evaluation_not_eligible")
                if identity in used:
                    raise Refused("generation_evaluation_already_used")
                tasks = {token(case["task_digest"], SHA256) for case in report["population"]}
                if (len(tasks) != report["counts"]["total"] or len(tasks) < plan.minimum_pairs
                        or seen_tasks & tasks):
                    raise Refused("generation_evaluation_population_invalid")
                if tasks & set(body["dependencies"]):
                    raise Refused("generation_built_from_evaluation_task")
                seen_tasks.update(tasks)
                _retention(report)
                if not self._safe(conn, generation, body, identity) or not self._report_clean(conn, identity):
                    raise Refused("generation_evidence_revoked")
                evidence.append(identity)
                previous = identity
            if not self._safe(conn, generation, body, body["learning_review"]):
                raise Refused("generation_evidence_revoked")
            # A registered report for this series cannot be left out. Only an independent withdrawal removes it.
            for (identity, raw) in conn.execute("SELECT id, body FROM evaluator_reports").fetchall():
                if (identity not in evidence and strict_loads(raw).get("series_digest") == series
                        and self._report_clean(conn, identity)):
                    raise Refused("registered_evaluation_omitted")
            # Retain the whole evidence set for later revocation checks.
            conn.execute("UPDATE generations SET reviewed=1, report=? WHERE id=?", (dumps(evidence), generation))
            conn.execute("UPDATE state SET active=?, epoch=?", (generation, epoch + 1))
            return self._event(conn, "approve_simulated_switch", reviewer, active, generation, epoch + 1, evidence)

    @classmethod
    def _eligible(cls, conn, identity, body, reviewed, evidence):
        reports = strict_loads(evidence) if isinstance(evidence, bytes) else [evidence]
        identities = [*reports, body.get("learning_review")]
        # Only the authority-supplied root has no evaluator report.
        return (reviewed and all(cls._safe(conn, identity, body, item) for item in identities)
                and (body["parent"] is None or all(cls._report_clean(conn, item) for item in reports)))

    def _fallback(self, conn, start, target=None):
        current = start
        while current is not None:
            body, reviewed, evidence = self._generation(conn, current)
            if (target is None or target == current) and self._eligible(conn, current, body, reviewed, evidence):
                return current
            current = body["parent"]
        return None

    def withdraw(self, *, actor, identity, expected_epoch):
        if actor not in self._revokers:
            raise Refused("independent_revoker_required")
        token(identity, SHA256)
        with self._transaction() as conn:
            active, epoch = self._state(conn, expected_epoch)
            if conn.execute("INSERT OR IGNORE INTO revocations VALUES (?)", (identity,)).rowcount != 1:
                raise Refused("revocation_already_recorded")
            fallback = self._fallback(conn, active)
            conn.execute("UPDATE state SET active=?, epoch=?", (fallback, epoch + 1))
            return self._event(conn, "withdraw_evidence", actor, active, fallback, epoch + 1, [identity])

    def rollback(self, *, reviewer, target, expected_epoch):
        if reviewer not in self._reviewers:
            raise Refused("independent_approval_required")
        token(target, SHA256)
        with self._transaction() as conn:
            active, epoch = self._state(conn, expected_epoch)
            if active is None:
                raise Refused("no_current_generation")
            body, _, _ = self._generation(conn, active)
            fallback = self._fallback(conn, body["parent"], target)
            if fallback is None:
                raise Refused("rollback_target_not_eligible")
            conn.execute("UPDATE state SET active=?, epoch=?", (fallback, epoch + 1))
            return self._event(conn, "reviewed_rollback", reviewer, active, fallback, epoch + 1, [])
