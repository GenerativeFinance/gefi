"""Private content-addressed blob storage for the intelligence store (GEFI-INT-04.02, #1621).

Bytes are addressed by their SHA-256 under a project prefix and a zone:

    v1/<project_id>/<zone>/sha256/<first two hex>/<sha256>

`zone` is `quarantine` (received, not admitted) or `approved` (admitted by a recorded decision). The zones are distinct
keys, so an approved read never returns quarantined bytes. The interface also has no rename that could turn one into
the other.

The target is the private `gefi-intel-artifacts` R2 bucket (#1667's `isolation.v1.json`). `Bucket` is the slice of the
Workers R2 binding this code needs: `put` with a create-only condition and a SHA-256 checksum, `get`, and `head`. It has
no method that yields a URL, presigned link or public domain. `MemoryBucket` is the mock used by the tests; nothing here
talks to Cloudflare.

Every failure is an explicit `BlobError` code. No read returns bytes that were not re-hashed against the manifest
entry that asked for them.
"""
from __future__ import annotations

import hashlib
import re
from dataclasses import dataclass, field
from typing import Protocol

KEY_VERSION = "v1"
ZONES = ("quarantine", "approved")
MAX_OBJECT_BYTES = 100 * 1024 * 1024
_HEX = re.compile(r"^[0-9a-f]{64}$")
_PROJECT = re.compile(r"^[a-z0-9-]{1,64}$")


class BlobError(Exception):
    def __init__(self, code: str, detail: str = ""):
        super().__init__(f"{code}: {detail}" if detail else code)
        self.code = code


class Bucket(Protocol):
    """The R2 binding subset used. `put` returns False when `only_if_absent` and the key exists (R2 `onlyIf`
    `etagDoesNotMatch: "*"`). With `sha256`, the store rejects bytes that do not hash to it (R2 checksum)."""

    def put(self, key: str, data: bytes, *, only_if_absent: bool, sha256: str) -> bool: ...
    def get(self, key: str) -> bytes | None: ...
    def head(self, key: str) -> int | None: ...


@dataclass
class MemoryBucket:
    """In-memory mock of a private R2 bucket, with fault injection for tests."""
    objects: dict[str, bytes] = field(default_factory=dict)
    log: list[tuple[str, str]] = field(default_factory=list)
    corrupt_on_read: set[str] = field(default_factory=set)
    fail_puts: int = 0

    def put(self, key: str, data: bytes, *, only_if_absent: bool, sha256: str) -> bool:
        self.log.append(("put", key))
        if self.fail_puts:
            self.fail_puts -= 1
            raise ConnectionError("injected put failure")
        if hashlib.sha256(data).hexdigest() != sha256:
            raise BlobError("checksum_rejected", key)
        if only_if_absent and key in self.objects:
            return False
        self.objects[key] = bytes(data)
        return True

    def get(self, key: str) -> bytes | None:
        self.log.append(("get", key))
        data = self.objects.get(key)
        if data is not None and key in self.corrupt_on_read:
            data = bytes([data[0] ^ 1]) + data[1:] if data else b"\x00"
        return data

    def head(self, key: str) -> int | None:
        self.log.append(("head", key))
        data = self.objects.get(key)
        return None if data is None else len(data)


@dataclass(frozen=True)
class ManifestEntry:
    """What a reader must already know to read: the project, the zone, and the exact digest and length."""
    project_id: str
    zone: str
    sha256: str
    bytes: int


@dataclass(frozen=True)
class Stored:
    entry: ManifestEntry
    created: bool  # False: identical bytes were already stored, so nothing new was written


def blob_key(project_id: str, zone: str, digest: str) -> str:
    if not isinstance(project_id, str) or not _PROJECT.fullmatch(project_id):
        raise BlobError("project_invalid", project_id)
    if zone not in ZONES:
        raise BlobError("zone_invalid", zone)
    if not isinstance(digest, str) or not _HEX.fullmatch(digest):
        raise BlobError("digest_invalid", digest)
    return f"{KEY_VERSION}/{project_id}/{zone}/sha256/{digest[:2]}/{digest}"


class BlobStore:
    """Content-addressed access to one project's blobs. There is no method that lists or reads another project."""

    def __init__(self, bucket: Bucket, project_id: str, *, max_bytes: int = MAX_OBJECT_BYTES):
        blob_key(project_id, "quarantine", "0" * 64)  # validates the project id
        self._bucket, self.project_id, self._max = bucket, project_id, max_bytes

    def _write(self, zone: str, data: bytes, digest: str) -> Stored:
        key = blob_key(self.project_id, zone, digest)
        created = self._bucket.put(key, data, only_if_absent=True, sha256=digest)
        if not created:
            # Create-only write lost to an existing object: it must be the same bytes, or the store is corrupt.
            size = self._bucket.head(key)
            if size != len(data):
                raise BlobError("existing_object_mismatch", key)
            existing = self._bucket.get(key)
            if existing is None or len(existing) != size or hashlib.sha256(existing).hexdigest() != digest:
                raise BlobError("existing_object_mismatch", key)
        return Stored(ManifestEntry(self.project_id, zone, digest, len(data)), created)

    def receive(self, data: bytes, *, expected_sha256: str | None = None) -> Stored:
        """Stores received bytes in quarantine. Duplicate bytes deduplicate to the existing object."""
        if len(data) > self._max:
            raise BlobError("object_too_large", f"{len(data)} > {self._max}")
        digest = hashlib.sha256(data).hexdigest()
        if expected_sha256 is not None and expected_sha256 != digest:
            raise BlobError("digest_mismatch", f"expected {expected_sha256}, received {digest}")
        return self._write("quarantine", data, digest)

    def approve(self, entry: ManifestEntry, *, decision_receipt: str) -> Stored:
        """Copies quarantined bytes to the approved zone after re-verifying them. Needs a recorded admission decision.

        Which decisions count is #1625's admission state machine. This method requires only that one is named.
        """
        if not decision_receipt.strip():
            raise BlobError("decision_missing", "approval needs the admission decision receipt")
        if entry.zone != "quarantine":
            raise BlobError("zone_invalid", "only quarantined bytes are approved")
        data = self.read(entry, allow_quarantine=True)
        return self._write("approved", data, entry.sha256)

    def read(self, entry: ManifestEntry, *, allow_quarantine: bool = False) -> bytes:
        """Returns bytes only when they match the manifest entry exactly: project, zone, length and SHA-256."""
        if entry.project_id != self.project_id:
            raise BlobError("cross_project_read", f"{entry.project_id} from store for {self.project_id}")
        if entry.zone == "quarantine" and not allow_quarantine:
            raise BlobError("quarantined", "quarantined bytes are read only by review, with allow_quarantine")
        data = self._bucket.get(blob_key(self.project_id, entry.zone, entry.sha256))
        if data is None:
            raise BlobError("object_missing", entry.sha256)
        if len(data) != entry.bytes or hashlib.sha256(data).hexdigest() != entry.sha256:
            raise BlobError("digest_mismatch", f"stored bytes do not match {entry.sha256}")
        return data

    def exists(self, entry: ManifestEntry) -> bool:
        if entry.project_id != self.project_id:
            raise BlobError("cross_project_read", entry.project_id)
        return self._bucket.head(blob_key(self.project_id, entry.zone, entry.sha256)) == entry.bytes


# Bucket access policy: the declared settings a provisioned bucket must have. Checked before any binding is created
# (INT-01 dry run, #1607). This code can't set them; it only refuses a declaration that would make the bucket public.
PRIVATE_POLICY = {"public_access": False, "r2_dev_url": False, "custom_domains": [], "cors_origins": [],
                  "presigned_urls": False}


def check_private(policy: dict) -> list[str]:
    """Returns the policy violations; an empty list means the declaration is private."""
    problems = [f"unknown_setting:{k}" for k in sorted(set(policy) - set(PRIVATE_POLICY))]
    problems += [f"missing_setting:{k}" for k in sorted(set(PRIVATE_POLICY) - set(policy))]
    for key, required in PRIVATE_POLICY.items():
        if key in policy and (type(policy[key]) is not type(required) or policy[key] != required):
            problems.append(f"not_private:{key}")
    return problems


def record_artifact(writer, store: BlobStore, data: bytes, artifact_id: str, media_type: str) -> Stored:
    """Bytes first, then the metadata row inside the caller's batch (`metadata.ProjectStore.batch`).

    This order means a metadata row never names bytes that are not stored. If the batch then rolls back, the bytes
    remain as an unreferenced quarantine object. A retry deduplicates onto it only after checking its bytes.
    Unreferenced objects are not discoverable through artifact metadata.
    """
    if writer.project_id != store.project_id:
        raise BlobError("cross_project_write", f"{writer.project_id} != {store.project_id}")
    stored = store.receive(data)
    writer.artifact(artifact_id, stored.entry.sha256, stored.entry.bytes, media_type, state="quarantine")
    return stored
