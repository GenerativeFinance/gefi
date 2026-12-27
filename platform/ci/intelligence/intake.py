"""Verified, redacted and replay-safe intake in one transaction (#1618, #1619, parent #1595).

Contract: `gefi.ci-intel.intake.v1`.

`ingest_auth.Verifier.verify` consumes a nonce in one database transaction and `ingest_queue.Queue.enqueue` stores the
message in another. A crash between them spends the nonce without keeping the delivery, and the sender's retry is then
refused as a replay: the evidence is lost. `Intake.accept` closes that gap. It does, in order:

1. authenticate the envelope and payload (`Verifier.authenticate`, checks 1 to 7);
2. parse the payload as strict JSONL against the caller's closed schema registry;
3. bind every record to the signed envelope: each field in `bindings` must be present and equal the signed value, so a
   valid key cannot submit records about another repository, revision or run;
4. redact every record for the `persist` sink under the caller's classification policy;
5. in one `BEGIN IMMEDIATE` transaction: consume the nonce and queue the redacted bytes.

Nothing is written before step 5, and step 5 is all or nothing. After a crash the sender retries the same envelope.
The unredacted payload is never stored.

The message ID is the digest of the project, repository, revision, run and original payload digest, so the same
evidence sent again under a new nonce is a `duplicate`, and one project cannot take another project's IDs. If the
redaction rules changed in between, the redacted bytes differ and the queue refuses `idempotency_conflict` rather than
overwrite what it holds.

Stdlib only. Python 3.11 or later.
"""
from __future__ import annotations

import sqlite3
from typing import Callable, Mapping

from . import canonical, ingest_auth, ingest_queue, redaction, strict_jsonl

CONTRACT = "gefi.ci-intel.intake.v1"
BINDABLE = frozenset({"repository", "revision", "run_id"})

REASONS = frozenset({"config_invalid", "record_binding_missing", "record_binding_mismatch", "payload_unstorable"})


class IntakeRefused(Exception):
    """`reason` is one of `REASONS`; `line` is the 1-based record and `field` its field name. Never a value."""

    def __init__(self, reason: str, line: int | None = None, field: str | None = None):
        assert reason in REASONS, reason
        super().__init__(" ".join(str(part) for part in (reason, line, field) if part is not None))
        self.reason, self.line, self.field = reason, line, field


class Intake:
    """`bindings` maps a top-level record field to the signed field it must equal, for example
    `{"repository": "repository", "sha": "revision", "run_id": "run_id"}`. All three signed fields must be covered.
    A run ID may be a string in the record, because the artifact manifest (#1609) writes it as one."""

    def __init__(self, path: str, audience: str, keys: Mapping[str, ingest_auth.Key], registry: Mapping, policy: Mapping,
                 bindings: Mapping[str, str], redactor: redaction.Redactor | None = None,
                 config: ingest_queue.Config | None = None, crash_hook: Callable[[str], None] | None = None):
        if not isinstance(bindings, Mapping) or sorted(map(str, bindings.values())) != sorted(BINDABLE) \
                or not all(isinstance(name, str) and name for name in bindings):
            raise IntakeRefused("config_invalid")
        strict_jsonl.check_registry(registry)
        redaction.check_policy(policy)
        self.registry, self.policy, self.bindings, self.redactor = registry, policy, dict(bindings), redactor
        self.queue = ingest_queue.Queue(path, config, crash_hook)
        self.nonces = ingest_auth.NonceStore(path)
        self.verifier = ingest_auth.Verifier(audience, keys, self.nonces,
                                             max_payload_bytes=min(ingest_auth.MAX_PAYLOAD_BYTES,
                                                                   self.queue.config.max_payload_bytes))

    def close(self) -> None:
        self.nonces.close()
        self.queue.close()

    def accept(self, raw_envelope: bytes, payload: bytes, now: int, expected_revision: str | None = None) -> dict:
        """`{contract, outcome, message_id, attribution, records, findings}` with `outcome` `enqueued` or `duplicate`.

        Raises `IngestRefused`, `JsonlRefused`, `IntakeRefused`, `RedactionRefused` or `QueueRefused`. A refusal
        writes nothing and leaves the nonce unused.
        """
        verified, expires = self.verifier.authenticate(raw_envelope, payload, now, expected_revision)
        records = strict_jsonl.parse_jsonl(bytes(payload), self.registry)["records"]
        lines, findings = [], []
        for number, record in enumerate(records, start=1):
            self._bind(record, verified, number)
            result = redaction.redact_record(record, self.policy, "persist", self.redactor)
            findings += [{"line": number, **finding} for finding in result["findings"]]
            try:
                lines.append(ingest_queue._canonical(result["record"]).encode("utf-8"))
            except ValueError:  # an unpaired surrogate parses as JSON but has no UTF-8 form
                raise IntakeRefused("payload_unstorable", number) from None
        identity = {name: verified[name] for name in ("project", "repository", "revision", "run_id", "payload_digest")}
        message_id = f"intake:{canonical.digest(identity)}"

        def consume(db):
            try:
                ingest_auth.insert_nonce(db, verified["project"], verified["nonce"], verified["key_id"], expires)
            except sqlite3.IntegrityError:
                raise ingest_auth.IngestRefused("replay") from None

        outcome = self.queue.enqueue(message_id, verified["project"], b"".join(line + b"\n" for line in lines), now,
                                     within=consume)
        return {"contract": CONTRACT, "outcome": outcome, "message_id": message_id, "attribution": verified,
                "records": len(lines), "findings": findings}

    def _bind(self, record: dict, verified: dict, line: int) -> None:
        for name, signed in self.bindings.items():
            if name not in record:
                raise IntakeRefused("record_binding_missing", line, name)
            value = record[name]
            if signed == "run_id" and type(value) is int:
                value = str(value)
            if type(value) is not str or value != str(verified[signed]):
                raise IntakeRefused("record_binding_mismatch", line, name)
