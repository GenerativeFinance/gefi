"""Historical backfill checkpoints for CI intelligence (#1613, parent #1594).

Contract: `gefi.ci-intel.backfill-checkpoint.v1`.

A backfill walks historical run artifacts and hands each one to a `process` callable, for example the trusted collector
(#1614). The walk can stop at any point (crash, cancellation, limit) and resume without:
- processing an artifact twice;
- counting a failure or a refusal as done;
- silently accepting a checkpoint that was edited, belongs to another repository or was written by another revision of
  the ingester.

**Inputs**
- Descriptors (one per artifact):
  `{repository, run_id, run_attempt, sha, created_at, artifact_id, artifact_digest}`. `repository`, `sha`, `run_id` and
  `run_attempt` follow the #1609 attribution (`intelligence/manifest.py`): `sha` is 40 lower-case hex, `run_id` a
  decimal string and `run_attempt` an integer from 1 to 1000.
  They come from the caller, for example a saved listing; this module makes no network call.
- A `Binding` of `{repository, ingester_revision, process_contract}`.

**Order**
Descriptors are processed by `(created_at, run_id, run_attempt, artifact_id)`, whatever order they arrive in. `run_id`
is compared as a number, so run 9 comes before run 10.

**Idempotency**
The item key is `run_id/run_attempt/artifact_id`.
- A key already `done` with the same digest is a `duplicate` and is not processed again.
- The same key with another digest is a `conflict`. It is recorded, and the original result is kept.

**Outcomes**
- `process` returns a document with `status`. Only `collected` (or `duplicate` from the processor) marks an item
  `done`.
- Anything else, a missing or malformed outcome, or an exception from `process`, is `failed` and retried on a later run,
  up to `max_attempts`. After that the item moves to `dead_letter` and is no longer retried automatically.
- Descriptors that fail validation go to `rejected` with a reason and are never processed.

**Checkpoint file**
- Canonical JSON with `checkpoint_sha256` over the rest of the body.
- Written to a temporary file in the same directory, flushed and fsynced, then moved into place with `os.replace`.
- Saved before and after every item. A crash loses at most the item in flight: it was not recorded as done and is
  processed again, but the attempt counts (`process_lost`), so an item that always kills the process ends in
  `dead_letter`. A deliberate stop also uses one attempt of the item in flight.

Stdlib only.
"""
from __future__ import annotations

import dataclasses
import datetime
import hashlib
import json
import os
import re
import tempfile
from pathlib import Path
from typing import Callable, Iterable, Mapping

from .canonical import strict_loads
from .collector import REASONS as COLLECTOR_REASONS

CONTRACT = "gefi.ci-intel.backfill-checkpoint.v2"
RUN_ID = re.compile(r"^[1-9][0-9]{0,19}\Z")
SHA = re.compile(r"^[0-9a-f]{40}\Z")
DIGEST = re.compile(r"^sha256:[0-9a-f]{64}\Z")
REPOSITORY = re.compile(r"^[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+\Z")
CONTRACT_NAME = re.compile(r"^[a-z0-9.-]+\.v[0-9]+\Z")
TIMESTAMP = re.compile(r"^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}Z\Z")
PROCESS_LOST = "process_lost"  # the process ended during the attempt, so no outcome was recorded
DONE_STATUSES = frozenset({"collected", "duplicate"})

CHECKPOINT_REASONS = frozenset({"checkpoint_not_json", "checkpoint_contract_mismatch", "checkpoint_tampered",
                                "checkpoint_binding_mismatch", "checkpoint_shape_invalid"})
DESCRIPTOR_REASONS = frozenset({"descriptor_not_object", "repository_mismatch", "run_id_invalid", "run_attempt_invalid",
                                "sha_invalid", "created_at_invalid", "artifact_id_invalid", "artifact_digest_invalid"})


class CheckpointRefused(Exception):
    def __init__(self, reason: str, detail: str = ""):
        assert reason in CHECKPOINT_REASONS, reason
        super().__init__(f"{reason}: {detail}" if detail else reason)
        self.reason, self.detail = reason, detail


@dataclasses.dataclass(frozen=True)
class Binding:
    repository: str
    ingester_revision: str
    process_contract: str

    def __post_init__(self):
        if not REPOSITORY.match(self.repository) or not SHA.match(self.ingester_revision) \
                or not CONTRACT_NAME.match(self.process_contract):
            raise ValueError("binding_invalid")

    def as_dict(self) -> dict:
        return dataclasses.asdict(self)


def _canonical(value) -> bytes:
    return json.dumps(value, sort_keys=True, separators=(",", ":"), ensure_ascii=False).encode("utf-8")


def _positive_int(value) -> bool:
    return isinstance(value, int) and not isinstance(value, bool) and value > 0


def validate_descriptor(descriptor, binding: Binding) -> str | None:
    """The first reason the descriptor is unusable, or None."""
    if not isinstance(descriptor, Mapping):
        return "descriptor_not_object"
    if descriptor.get("repository") != binding.repository:
        return "repository_mismatch"
    run_id = descriptor.get("run_id")
    if not isinstance(run_id, str) or not RUN_ID.match(run_id):
        return "run_id_invalid"
    if not _positive_int(descriptor.get("run_attempt")) or descriptor["run_attempt"] > 1000:
        return "run_attempt_invalid"
    if not isinstance(descriptor.get("sha"), str) or not SHA.fullmatch(descriptor["sha"]):
        return "sha_invalid"
    created = descriptor.get("created_at")
    if not isinstance(created, str) or not TIMESTAMP.match(created):
        return "created_at_invalid"
    try:
        datetime.datetime.strptime(created, "%Y-%m-%dT%H:%M:%SZ")
    except ValueError:
        return "created_at_invalid"
    if not _positive_int(descriptor.get("artifact_id")):
        return "artifact_id_invalid"
    if not isinstance(descriptor.get("artifact_digest"), str) or not DIGEST.fullmatch(descriptor["artifact_digest"]):
        return "artifact_digest_invalid"
    return None


def item_key(descriptor: Mapping) -> str:
    return f"{descriptor['run_id']}/{descriptor['run_attempt']}/{descriptor['artifact_id']}"


def order_key(descriptor: Mapping) -> tuple:
    return descriptor["created_at"], int(descriptor["run_id"]), descriptor["run_attempt"], descriptor["artifact_id"]


def new_checkpoint(binding: Binding, max_attempts: int = 3) -> dict:
    if not _positive_int(max_attempts):
        raise ValueError("max_attempts_invalid")
    return {"contract": CONTRACT, "binding": binding.as_dict(), "max_attempts": max_attempts, "cursor": None,
            "done": {}, "failed": {}, "dead_letter": {}, "conflicts": {}, "rejected": {}, "runs": 0}


def seal(checkpoint: Mapping) -> dict:
    body = {k: v for k, v in checkpoint.items() if k != "checkpoint_sha256"}
    return dict(body, checkpoint_sha256=hashlib.sha256(_canonical(body)).hexdigest())


def save(path: Path, checkpoint: Mapping) -> None:
    """Atomically replace `path` with the sealed checkpoint."""
    path = Path(path)
    data = json.dumps(seal(checkpoint), sort_keys=True, indent=2).encode("utf-8") + b"\n"
    handle, temporary = tempfile.mkstemp(prefix=f".{path.name}.", suffix=".tmp", dir=path.parent)
    try:
        with os.fdopen(handle, "wb") as stream:
            stream.write(data)
            stream.flush()
            os.fsync(stream.fileno())
        os.replace(temporary, path)
    except BaseException:
        if os.path.exists(temporary):
            os.unlink(temporary)
        raise


_KEYS = {"contract", "binding", "max_attempts", "cursor", "done", "failed", "dead_letter", "conflicts", "rejected",
         "runs", "checkpoint_sha256"}


def _entries_valid(value: Mapping) -> bool:
    for entry in (*value["done"].values(), *value["failed"].values(), *value["dead_letter"].values()):
        if not isinstance(entry, dict) or not isinstance(entry.get("artifact_digest"), str) \
                or not DIGEST.fullmatch(entry["artifact_digest"]):
            return False
    if not all(isinstance(e.get("sha"), str) and SHA.fullmatch(e["sha"]) for e in value["done"].values()):
        return False
    if not all(_positive_int(e.get("attempts")) for e in (*value["failed"].values(), *value["dead_letter"].values())):
        return False
    cursor = value["cursor"]
    return cursor is None or (isinstance(cursor, list) and len(cursor) == 4 and isinstance(cursor[0], str)
                              and all(_positive_int(part) for part in cursor[1:]))


def load(path: Path, binding: Binding) -> dict:
    """Read and verify a checkpoint; a missing file gives a new one. Raises `CheckpointRefused`."""
    path = Path(path)
    if not path.exists():
        return new_checkpoint(binding)
    try:
        value = strict_loads(path.read_bytes())
    except (ValueError, RecursionError):
        raise CheckpointRefused("checkpoint_not_json") from None
    if not isinstance(value, dict) or set(value) != _KEYS:
        raise CheckpointRefused("checkpoint_shape_invalid")
    if value["contract"] != CONTRACT:
        raise CheckpointRefused("checkpoint_contract_mismatch")
    try:
        sealed = seal(value)
    except (ValueError, RecursionError):  # an unpaired surrogate parses as JSON but cannot be hashed
        raise CheckpointRefused("checkpoint_not_json") from None
    if sealed["checkpoint_sha256"] != value["checkpoint_sha256"]:
        raise CheckpointRefused("checkpoint_tampered")
    if value["binding"] != binding.as_dict():
        stored = value["binding"] if isinstance(value["binding"], dict) else {}
        changed = sorted(k for k in binding.as_dict() if stored.get(k) != getattr(binding, k))
        raise CheckpointRefused("checkpoint_binding_mismatch", ",".join(changed))
    if not all(isinstance(value[k], dict) for k in ("done", "failed", "dead_letter", "conflicts", "rejected")) \
            or not _positive_int(value["max_attempts"]) or type(value["runs"]) is not int or not _entries_valid(value):
        raise CheckpointRefused("checkpoint_shape_invalid")
    return {k: v for k, v in value.items() if k != "checkpoint_sha256"}


Process = Callable[[Mapping], Mapping]


def run(path: Path, binding: Binding, descriptors: Iterable, process: Process, limit: int | None = None) -> dict:
    """Process pending descriptors in order, saving after each one. Returns a summary of this run.

    Raises `CheckpointRefused` before processing anything if the checkpoint cannot be trusted.
    """
    checkpoint = load(path, binding)
    checkpoint["runs"] += 1
    summary = {"contract": CONTRACT, "processed": 0, "done": 0, "duplicate": 0, "failed": 0, "dead_letter": 0,
               "conflict": 0, "rejected": 0, "remaining": 0}
    valid = []
    for index, descriptor in enumerate(descriptors):
        reason = validate_descriptor(descriptor, binding)
        if reason:
            # Keyed by the descriptor's own digest, so the same bad input is recorded once across runs.
            try:
                label = "sha256:" + hashlib.sha256(_canonical(descriptor)).hexdigest()
            except (TypeError, ValueError):
                label = f"unserializable:{index}"
            checkpoint["rejected"][label] = reason
            summary["rejected"] += 1
            continue
        valid.append(descriptor)
    save(path, checkpoint)
    attempted = set()
    for descriptor in sorted(valid, key=order_key):
        key, digest = item_key(descriptor), descriptor["artifact_digest"]
        previous = (checkpoint["done"].get(key) or checkpoint["failed"].get(key)
                    or checkpoint["dead_letter"].get(key))
        if previous is not None and (previous["artifact_digest"] != digest
                                     or previous.get("sha", descriptor["sha"]) != descriptor["sha"]):
            checkpoint["conflicts"][key] = {"kept": previous["artifact_digest"], "seen": digest,
                                            "kept_sha": previous.get("sha"), "seen_sha": descriptor["sha"]}
            summary["conflict"] += 1
            save(path, checkpoint)
            continue
        if key in checkpoint["done"]:
            summary["duplicate"] += 1
            continue
        if key in checkpoint["dead_letter"]:
            summary["dead_letter"] += 1
            continue
        if key in attempted:  # listed twice: a failed item is retried on a later run, not in this one
            summary["duplicate"] += 1
            continue
        attempts = checkpoint["failed"].get(key, {}).get("attempts", 0)
        entry = {"artifact_digest": digest, "sha": descriptor["sha"], "attempts": attempts, "reason": PROCESS_LOST}
        if attempts >= checkpoint["max_attempts"]:  # the last attempt ended with the process
            checkpoint["failed"].pop(key, None)
            checkpoint["dead_letter"][key] = entry
            summary["dead_letter"] += 1
            save(path, checkpoint)
            continue
        if limit is not None and summary["processed"] >= limit:
            summary["remaining"] += 1
            continue
        summary["processed"] += 1
        attempted.add(key)
        # Recorded before the call. If the item kills the process, the attempt still counts, and the item cannot block
        # the ones behind it forever.
        attempts += 1
        checkpoint["failed"][key] = {**entry, "attempts": attempts}
        save(path, checkpoint)
        try:
            outcome = process(dict(descriptor))
            status = outcome.get("status") if isinstance(outcome, Mapping) else None
            if isinstance(status, str) and status in DONE_STATUSES:
                reason = None
            elif status in ("refused", "quarantined"):
                code = outcome.get("reason")
                if not isinstance(code, str) or code not in COLLECTOR_REASONS:
                    code = "unspecified"
                reason = f"outcome:{status}:{code}"
            else:
                reason = "outcome_invalid"
        except Exception:  # a processor failure is recorded with a fixed code
            reason = "process_error"
        if reason is None:
            checkpoint["done"][key] = {"artifact_digest": digest, "sha": descriptor["sha"],
                                       "created_at": descriptor["created_at"], "status": status}
            checkpoint["failed"].pop(key, None)
            if checkpoint["cursor"] is None or list(order_key(descriptor)) > checkpoint["cursor"]:
                checkpoint["cursor"] = list(order_key(descriptor))
            summary["done"] += 1
        else:
            entry = {**entry, "attempts": attempts, "reason": str(reason)[:200]}
            if attempts >= checkpoint["max_attempts"]:
                checkpoint["failed"].pop(key, None)
                checkpoint["dead_letter"][key] = entry
                summary["dead_letter"] += 1
            else:
                checkpoint["failed"][key] = entry
                summary["failed"] += 1
        save(path, checkpoint)
    summary["complete"] = not checkpoint["failed"] and summary["remaining"] == 0 and not summary["rejected"] \
        and not checkpoint["dead_letter"] and not checkpoint["conflicts"] \
        and bool(valid)  # an empty listing is missing evidence, not a finished backfill
    return summary
