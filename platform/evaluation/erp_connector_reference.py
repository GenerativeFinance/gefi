"""One read-only receivables connector, held to the same totals as its file export (#1539).

Offline reference with synthetic batches. It opens no connection, holds no credential and calls no institution.
"""
from __future__ import annotations

import hashlib
import hmac
import json

CONTRACT = {
    "version": "receivables-connector-v1", "access": "read_only", "identity": "id", "order": "sequence", "watermark": "last applied sequence",
    "correction": "same id, next revision", "deletion": "tombstone with the next revision", "amount_unit": "integer minor units",
    "time_zone": "UTC", "page_limit": 500,
    "fields": ["entry_id", "type", "date", "party", "invoice", "currency", "minor", "reverses"],
}
BATCH = {"connection", "schema", "sequence", "batch_id", "final", "records"}


class ConnectorError(ValueError):
    pass


def canonical(value):
    return json.dumps(value, sort_keys=True, separators=(",", ":"), ensure_ascii=False, allow_nan=False)


def digest(value):
    return hashlib.sha256(canonical(value).encode()).hexdigest()


class Sync:
    """Applies batches in order. A refused batch changes nothing, so the same one can be sent again."""

    def __init__(self, connection, schema=CONTRACT["version"]):
        self.connection, self.schema, self.active = connection, schema, True
        self.watermark, self.final, self.gaps, self._batches, self._records = 0, False, [], {}, {}

    def disconnect(self):
        self.active = False

    def apply(self, batch):
        if not self.active:
            raise ConnectorError("connection_removed")
        if not isinstance(batch, dict) or set(batch) != BATCH or batch["connection"] != self.connection:
            raise ConnectorError("batch_invalid")
        if batch["schema"] != self.schema:
            raise ConnectorError("schema_incompatible")
        records = batch["records"]
        if not isinstance(records, list) or len(records) > CONTRACT["page_limit"]:
            raise ConnectorError("batch_invalid")
        seen = digest(batch)
        if batch["batch_id"] in self._batches:
            if self._batches[batch["batch_id"]] != seen:
                raise ConnectorError("batch_conflict")
            return "duplicate"
        if type(batch["sequence"]) is not int or batch["sequence"] <= self.watermark or self.final:
            raise ConnectorError("batch_conflict")
        if batch["sequence"] != self.watermark + 1:
            gap = [self.watermark + 1, batch["sequence"] - 1]
            if gap not in self.gaps:
                self.gaps.append(gap)
            raise ConnectorError("gap")
        staged = dict(self._records)
        for record in records:
            self._stage(staged, record)
        self._records, self._batches[batch["batch_id"]] = staged, seen
        self.watermark, self.final = batch["sequence"], batch["final"] is True
        return "applied"

    @staticmethod
    def _stage(staged, record):
        if not isinstance(record, dict) or set(record) != {"id", "revision", "deleted", "value"} or type(record["revision"]) is not int or record["revision"] < 1:
            raise ConnectorError("record_invalid")
        value = record["value"]
        if (value is None) != (record["deleted"] is True):
            raise ConnectorError("record_invalid")
        if value is not None and (set(value) != set(CONTRACT["fields"]) or value["entry_id"] != record["id"] or type(value["minor"]) is not int or value["minor"] < 0):
            raise ConnectorError("record_invalid")
        old = staged.get(record["id"])
        if old and record["revision"] == old["revision"] and record != old:
            raise ConnectorError("record_conflict")
        if old is None or record["revision"] > old["revision"]:
            staged[record["id"]] = record

    def rows(self):
        return [dict(r["value"]) for _, r in sorted(self._records.items()) if r["value"] is not None]

    def open_gaps(self):
        """Gaps that later batches have not filled."""
        return [g for g in self.gaps if g[1] > self.watermark]


def compare_with_file(sync, file_rows):
    """The snapshot is usable only when it is complete and equals the institution's own file, row by row."""
    clean = [{k: r[k] for k in CONTRACT["fields"]} for r in file_rows]
    ours, theirs = {r["entry_id"]: r for r in sync.rows()}, {r["entry_id"]: r for r in clean}

    def totals(rows):
        result = {}
        for row in rows:
            key = f"{row['type']}:{row['currency']}"
            count, minor = result.get(key, (0, 0))
            result[key] = (count + 1, minor + row["minor"])
        return result

    differences = sorted([f"only_in_connector:{k}" for k in ours.keys() - theirs.keys()] + [f"only_in_file:{k}" for k in theirs.keys() - ours.keys()]
                         + [f"changed:{k}" for k in ours.keys() & theirs.keys() if ours[k] != theirs[k]])
    problems = ([] if sync.final else ["incomplete"]) + ([] if sync.active else ["connection_removed"]) + (["gap"] if sync.open_gaps() else [])
    if len(theirs) != len(clean):
        problems.append("file_duplicate")
    return {"usable": not differences and not problems, "problems": problems, "differences": differences, "connector": totals(ours.values()), "file": totals(theirs.values()),
            "snapshot_sha256": digest({"schema": sync.schema, "rows": sync.rows()})}


def export_snapshot(sync):
    return canonical({"schema": sync.schema, "rows": sync.rows()}).encode()


def read_snapshot(raw, expected_sha256):
    if hashlib.sha256(raw).hexdigest() != expected_sha256:
        raise ConnectorError("snapshot_changed")
    value = json.loads(raw)
    if value["schema"] != CONTRACT["version"]:
        raise ConnectorError("schema_incompatible")
    return value["rows"]


def sign_notification(key, *, notification_id, reference, expires_at):
    """Carries a reference only. The receiver still needs its own permission to read the data."""
    body = {"id": notification_id, "reference": reference, "expires_at": expires_at}
    return {"body": body, "signature": hmac.new(key, canonical(body).encode(), hashlib.sha256).hexdigest()}


class NotificationReceiver:
    def __init__(self, key):
        self._key, self._seen = key, {}

    def receive(self, message, now):
        expected = hmac.new(self._key, canonical(message["body"]).encode(), hashlib.sha256).hexdigest()
        if not hmac.compare_digest(expected, message["signature"]):
            raise ConnectorError("signature_invalid")
        body = message["body"]
        if now >= body["expires_at"]:
            raise ConnectorError("notification_expired")
        if body["id"] in self._seen:
            if self._seen[body["id"]] != body:
                raise ConnectorError("notification_conflict")
            return "duplicate"
        self._seen[body["id"]] = body
        return "received"


def send_with_retry(send, limit=3):
    """Try a bounded number of times and report every attempt. Exhaustion is a visible failure."""
    attempts = []
    for _ in range(limit):
        try:
            send()
        except OSError as error:
            attempts.append(type(error).__name__)
        else:
            return {"delivered": True, "attempts": [*attempts, "ok"]}
    return {"delivered": False, "attempts": attempts}
