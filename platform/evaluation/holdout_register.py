"""File-backed reference register for final-holdout access (#1547).

A study's protocol is frozen before its labels can be read, and its final holdout is reserved once. Every decision is made
inside one SQLite write transaction, so processes that share the file cannot both win, and the history survives a restart.
This is a synthetic reference for the durable store: the caller supplies the tenant and actor, and nothing here
authenticates them. `harness.ProtocolLedger` is unchanged.
"""
from __future__ import annotations

import hashlib
import json
import math
from pathlib import Path
import random
import sqlite3
import statistics

FIELDS = {"benchmarkVersion", "cohort", "metric", "labelVintage", "trialBudget", "exclusions", "stoppingRule", "attemptIds",
          "materialThreshold", "priorExposure"}
OUTCOMES = ("completed", "failed", "cancelled", "inconclusive", "abandoned")
SCHEMA = """
CREATE TABLE IF NOT EXISTS studies (tenant TEXT, study TEXT, protocol_sha256 TEXT NOT NULL, protocol TEXT NOT NULL, labels TEXT NOT NULL,
  labels_sha256 TEXT NOT NULL, registered_by TEXT NOT NULL, parent TEXT, PRIMARY KEY (tenant, study));
CREATE TABLE IF NOT EXISTS history (seq INTEGER PRIMARY KEY AUTOINCREMENT, tenant TEXT NOT NULL, study TEXT NOT NULL, event TEXT NOT NULL,
  actor TEXT NOT NULL, detail TEXT NOT NULL);
"""
APPEND_ONLY = "".join(f"CREATE TRIGGER IF NOT EXISTS {t}_{v.lower()} BEFORE {v} ON {t} BEGIN SELECT RAISE(ABORT, 'append_only'); END;"
                      for t in ("studies", "history") for v in ("UPDATE", "DELETE"))


class RegisterError(ValueError):
    def __init__(self, code: str):
        super().__init__(code)
        self.code = code


def _canonical(value) -> str:
    try:
        return json.dumps(value, sort_keys=True, separators=(",", ":"), ensure_ascii=False, allow_nan=False)
    except (TypeError, ValueError):
        raise RegisterError("PROTOCOL_INVALID") from None


def _sha(text: str) -> str:
    return hashlib.sha256(text.encode()).hexdigest()


def _text(value) -> bool:
    return isinstance(value, str) and bool(value.strip()) and len(value) <= 128


def _day(value) -> bool:
    from datetime import date
    try:
        return isinstance(value, str) and date.fromisoformat(value).isoformat() == value
    except ValueError:
        return False


def _validate(protocol: dict) -> None:
    if not isinstance(protocol, dict) or set(protocol) != FIELDS:
        raise RegisterError("PROTOCOL_FIELDS")
    cohort, attempts, prior = protocol["cohort"], protocol["attemptIds"], protocol["priorExposure"]
    if not (isinstance(cohort, dict) and set(cohort) == {"entities", "from", "to"} and isinstance(cohort["entities"], list) and cohort["entities"]
            and all(map(_text, cohort["entities"])) and len(set(cohort["entities"])) == len(cohort["entities"])
            and _day(cohort["from"]) and _day(cohort["to"]) and cohort["from"] < cohort["to"]):
        raise RegisterError("COHORT_INVALID")
    if not (isinstance(attempts, list) and attempts and all(map(_text, attempts)) and len(set(attempts)) == len(attempts)
            and type(protocol["trialBudget"]) is int and protocol["trialBudget"] >= len(attempts)):
        raise RegisterError("ATTEMPTS_INVALID")
    if not all(_text(protocol[k]) for k in ("benchmarkVersion", "metric", "labelVintage", "stoppingRule", "materialThreshold")):
        raise RegisterError("PROTOCOL_INVALID")
    if not isinstance(protocol["exclusions"], list) or not all(map(_text, protocol["exclusions"])):
        raise RegisterError("PROTOCOL_INVALID")
    # Earlier exposure is either listed (possibly empty) or stated as unknown; it is never left out.
    if prior != "unknown" and not (isinstance(prior, list) and all(map(_text, prior))):
        raise RegisterError("PRIOR_EXPOSURE_INVALID")


def _overlap(a: dict, b: dict) -> bool:
    return bool(set(a["entities"]) & set(b["entities"])) and a["from"] < b["to"] and b["from"] < a["to"]


class HoldoutRegister:
    def __init__(self, path: str | Path):
        self.path = str(path)
        with self._write() as db:
            pass

    def _write(self):
        return _Transaction(self.path)

    @staticmethod
    def _study(db, tenant, study):
        row = db.execute("SELECT * FROM studies WHERE tenant = ? AND study = ?", (tenant, study)).fetchone()
        if row is None:
            # The same answer for an absent study and for another tenant's study.
            raise RegisterError("STUDY_NOT_FOUND")
        return row

    @staticmethod
    def _events(db, tenant, study):
        return [{"seq": r["seq"], "event": r["event"], "actor": r["actor"], **json.loads(r["detail"])}
                for r in db.execute("SELECT * FROM history WHERE tenant = ? AND study = ? ORDER BY seq", (tenant, study))]

    @staticmethod
    def _append(db, tenant, study, event, actor, **detail):
        db.execute("INSERT INTO history (tenant, study, event, actor, detail) VALUES (?, ?, ?, ?, ?)",
                   (tenant, study, event, actor, _canonical(detail)))

    def register(self, tenant, study, protocol, labels, *, registered_by, parent=None) -> str:
        """Freeze a protocol. A changed protocol is a new study that names its parent; repeating the same one is harmless."""
        if not all(map(_text, (tenant, study, registered_by))):
            raise RegisterError("IDENTITY_INVALID")
        _validate(protocol)
        body, label_text = _canonical(protocol), _canonical(labels)
        digest = _sha("gefi.holdout-protocol.v1\0" + body)
        with self._write() as db:
            row = db.execute("SELECT * FROM studies WHERE tenant = ? AND study = ?", (tenant, study)).fetchone()
            if row:
                if (row["protocol_sha256"], row["labels_sha256"], row["registered_by"], row["parent"]) != (digest, _sha(label_text), registered_by, parent):
                    raise RegisterError("STUDY_IMMUTABLE")
                return digest
            if parent is not None:
                self._study(db, tenant, parent)
            db.execute("INSERT INTO studies VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
                       (tenant, study, digest, body, label_text, _sha(label_text), registered_by, parent))
            self._append(db, tenant, study, "registered", registered_by, protocolSha256=digest)
        return digest

    @classmethod
    def _current(cls, events):
        """The reservation that still holds the holdout. Only one cancelled before its labels were read gives it back."""
        held = None
        for e in events:
            if e["event"] == "reserved" and e["purpose"] == "evaluation":
                held = {**e, "read": False}
            elif held and e.get("attemptId") == held["attemptId"]:
                if e["event"] == "labels_read":
                    held["read"] = True
                elif e["event"] == "outcome" and e["status"] == "cancelled" and not held["read"]:
                    held = None
        return held

    def reserve(self, tenant, study, protocol_sha256, attempt_id, request_id, actor, *, reproduces=None) -> dict:
        """Reserve the final evaluation, or a reproduction of it. Delivering the same request again returns the first answer."""
        if not all(map(_text, (attempt_id, request_id, actor))):
            raise RegisterError("IDENTITY_INVALID")
        with self._write() as db:
            row = self._study(db, tenant, study)
            events = self._events(db, tenant, study)
            asked = {"attemptId": attempt_id, "purpose": "reproduction" if reproduces else "evaluation", "reproduces": reproduces,
                     "protocolSha256": protocol_sha256}
            for e in events:
                if e["event"] == "reserved" and e["requestId"] == request_id:
                    if e["actor"] != actor or {k: e[k] for k in asked} != asked:
                        raise RegisterError("REQUEST_CONFLICT")
                    return {**asked, "requestId": request_id, "delivery": "repeated"}
            if row["protocol_sha256"] != protocol_sha256:
                raise RegisterError("PROTOCOL_MISMATCH")
            if any(e["event"] == "reserved" and e["attemptId"] == attempt_id for e in events):
                raise RegisterError("ATTEMPT_ALREADY_USED")
            if reproduces:
                if not any(e["event"] == "outcome" and e["attemptId"] == reproduces and e["status"] == "completed" for e in events):
                    raise RegisterError("ORIGINAL_NOT_COMPLETED")
            else:
                if attempt_id not in json.loads(row["protocol"])["attemptIds"]:
                    raise RegisterError("ATTEMPT_NOT_DECLARED")
                if self._current(events):
                    raise RegisterError("HOLDOUT_ALREADY_RESERVED")
            self._append(db, tenant, study, "reserved", actor, requestId=request_id, **asked)
        return {**asked, "requestId": request_id, "delivery": "first"}

    def read_labels(self, tenant, study, attempt_id, request_id, actor):
        """Record the exposure and commit it, and only then return the labels. A crash in between still counts as exposure."""
        with self._write() as db:
            row = self._study(db, tenant, study)
            events = self._events(db, tenant, study)
            if not any(e["event"] == "reserved" and (e["attemptId"], e["requestId"], e["actor"]) == (attempt_id, request_id, actor) for e in events):
                raise RegisterError("NO_RESERVATION")
            if any(e["event"] == "outcome" and e["attemptId"] == attempt_id for e in events):
                raise RegisterError("ATTEMPT_CLOSED")
            self._append(db, tenant, study, "labels_read", actor, attemptId=attempt_id)
        return json.loads(row["labels"])

    def record_outcome(self, tenant, study, attempt_id, status, actor, *, reason=None) -> None:
        if status not in OUTCOMES or (status != "completed" and not _text(reason)):
            raise RegisterError("OUTCOME_INVALID")
        with self._write() as db:
            self._study(db, tenant, study)
            events = self._events(db, tenant, study)
            if not any(e["event"] == "reserved" and (e["attemptId"], e["actor"]) == (attempt_id, actor) for e in events):
                raise RegisterError("NO_RESERVATION")
            if any(e["event"] == "outcome" and e["attemptId"] == attempt_id for e in events):
                raise RegisterError("ATTEMPT_CLOSED")
            if status == "completed" and not any(e["event"] == "labels_read" and e["attemptId"] == attempt_id for e in events):
                raise RegisterError("COMPLETED_WITHOUT_LABELS")
            self._append(db, tenant, study, "outcome", actor, attemptId=attempt_id, status=status, reason=reason)

    def approve_fresh_cohort(self, tenant, study, reviewer) -> None:
        with self._write() as db:
            row = self._study(db, tenant, study)
            if not _text(reviewer) or reviewer == row["registered_by"]:
                raise RegisterError("INDEPENDENT_REVIEWER_REQUIRED")
            if any(e["event"] == "labels_read" for e in self._events(db, tenant, study)):
                raise RegisterError("COHORT_ALREADY_READ")
            if self._overlapping_reads(db, tenant, row, None):
                raise RegisterError("COHORT_NOT_FRESH")
            self._append(db, tenant, study, "cohort_approved", reviewer)

    def _overlapping_reads(self, db, tenant, row, before):
        """Other studies of this tenant whose labels were read on overlapping entities and dates, whatever they are called."""
        cohort, found = json.loads(row["protocol"])["cohort"], []
        for other in db.execute("SELECT * FROM studies WHERE tenant = ? AND study != ? ORDER BY study", (tenant, row["study"])).fetchall():
            reads = [e["seq"] for e in self._events(db, tenant, other["study"]) if e["event"] == "labels_read"]
            if reads and (before is None or reads[0] < before) and _overlap(cohort, json.loads(other["protocol"])["cohort"]):
                found.append(other["study"])
        return found

    def report(self, tenant, study) -> dict:
        """What an independent reviewer needs: the frozen protocol, every access and attempt, and whether the result can confirm."""
        with self._write() as db:
            row = self._study(db, tenant, study)
            events, protocol = self._events(db, tenant, study), json.loads(row["protocol"])
            first_read = next((e["seq"] for e in events if e["event"] == "labels_read"), None)
            overlaps = self._overlapping_reads(db, tenant, row, first_read)
            approved = any(e["event"] == "cohort_approved" for e in events)
            reasons = [f"overlapping_cohort_read:{name}" for name in overlaps]
            if protocol["priorExposure"] == "unknown":
                reasons.append("prior_exposure_unknown")
            elif protocol["priorExposure"]:
                reasons.append("prior_exposure_declared")
            if row["parent"] is not None and not approved and self._family_was_read(db, tenant, row["parent"]):
                reasons.append("adaptive_reuse_without_approval")
        held = self._current(events)
        done = {e["attemptId"]: e["status"] for e in events if e["event"] == "outcome"}
        attempts = [{"attemptId": e["attemptId"], "purpose": e["purpose"], "reproduces": e["reproduces"], "actor": e["actor"],
                     "status": done.get(e["attemptId"], "open"),
                     "labelsRead": any(x["event"] == "labels_read" and x["attemptId"] == e["attemptId"] for x in events)}
                    for e in events if e["event"] == "reserved"]
        completed = bool(held) and done.get(held["attemptId"]) == "completed"
        return {"protocolSha256": row["protocol_sha256"], "parent": row["parent"], "attempts": attempts, "history": events,
                "holdoutConsumed": bool(held and held["read"]), "classification": "exploratory" if reasons else "confirmatory", "reasons": reasons,
                "independentEvaluations": int(completed and not reasons)}

    def _family_was_read(self, db, tenant, study):
        while study is not None:
            if any(e["event"] == "labels_read" for e in self._events(db, tenant, study)):
                return True
            study = self._study(db, tenant, study)["parent"]
        return False


class _Transaction:
    """One connection and one write transaction, taken before the first read so a decision cannot be based on old state."""
    def __init__(self, path):
        self.path = path

    def __enter__(self):
        self.db = sqlite3.connect(self.path, timeout=30, isolation_level=None)
        self.db.row_factory = sqlite3.Row
        try:
            self.db.execute("PRAGMA synchronous = FULL")
            self.db.execute("BEGIN IMMEDIATE")
            for statement in SCHEMA.split(";\n"):
                if statement.strip():
                    self.db.execute(statement)
            for statement in APPEND_ONLY.split("END;"):
                if statement:
                    self.db.execute(statement + "END")
        except BaseException:
            self.db.close()
            raise
        return self.db

    def __exit__(self, kind, value, traceback):
        try:
            self.db.execute("ROLLBACK" if kind else "COMMIT")
        finally:
            self.db.close()


def zero_signal_selection(seed: int, candidates: int = 100, observations: int = 50) -> dict:
    """Pick the best of many candidates that have no signal, then score all of them on data the choice never saw.

    Every score is a mean of independent standard normal draws, so every true score is zero. Whatever the winner shows on
    the selection data is selection, not skill.
    """
    if any(type(v) is not int for v in (seed, candidates, observations)) or candidates < 2 or observations < 2:
        raise RegisterError("STUDY_SIZE")
    rng, trials = random.Random(seed), []
    for index in range(candidates):
        row = {"trialId": f"trial-{index + 1:03d}"}
        for name in ("selection", "untouched"):
            draws = [rng.gauss(0, 1) for _ in range(observations)]
            row[name] = {"mean": statistics.fmean(draws), "standardError": statistics.stdev(draws) / math.sqrt(observations)}
        trials.append(row)
    best = max(trials, key=lambda t: (t["selection"]["mean"], t["trialId"]))
    return {"seed": seed, "candidates": candidates, "observations": observations, "rule": "highest selection mean, ties to the later trial ID",
            "selected": best["trialId"], "selectionEstimate": best["selection"], "untouchedEstimate": best["untouched"], "trials": trials}
