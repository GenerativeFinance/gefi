"""Deterministic knowledge releases verified with OpenSSL Ed25519 and pinned public keys."""

import hashlib
import subprocess
import tempfile
from dataclasses import dataclass
from pathlib import Path
from typing import Callable, Mapping

from .. import canonical
from .admission import Candidate, EvidenceRef, HEX, ID, Policy, Refused, matches

GENERATION = "gefi.intel-knowledge.generation.v1"
REVOCATIONS = "gefi.intel-knowledge.revocations.v1"
MAX_MEMBERS = 128
MAX_MEMBER_BYTES = 128 * 1024
MAX_PACKAGE_BYTES = 4 * 1024 * 1024
MAX_MANIFEST_BYTES = 256 * 1024
MAX_REVOCATIONS_AGE = 300
# Standard DER SubjectPublicKeyInfo header for a raw Ed25519 public key.
ED25519_SPKI = bytes.fromhex("302a300506032b6570032100")


def counter(value):
    return type(value) is int and 0 < value < 2**53


@dataclass(frozen=True)
class Signed:
    body: bytes
    signature: bytes


@dataclass(frozen=True)
class PublicKey:
    actor: str
    raw: bytes


@dataclass(frozen=True)
class Trust:
    policy: Policy
    release_keys: Mapping[str, PublicKey]
    revocation_keys: Mapping[str, PublicKey]

    def __post_init__(self):
        releases = dict(self.release_keys)
        revocations = dict(self.revocation_keys)
        for keys in (releases, revocations):
            if not keys or any(not matches(ID, key_id) or not isinstance(key, PublicKey)
                               or not matches(ID, key.actor) or not isinstance(key.raw, bytes) or len(key.raw) != 32
                               for key_id, key in keys.items()):
                raise Refused("trust_invalid")
        protected = self.policy.producers | self.policy.reviewers | self.policy.signers
        if (not all(key.actor in self.policy.signers for key in releases.values())
                or any(key.actor in protected for key in revocations.values())
                or set(releases) & set(revocations)
                or {key.raw for key in releases.values()} & {key.raw for key in revocations.values()}):
            raise Refused("signing_roles_overlap")
        from types import MappingProxyType
        object.__setattr__(self, "release_keys", MappingProxyType(releases))
        object.__setattr__(self, "revocation_keys", MappingProxyType(revocations))


def _verify_ed25519(key: PublicKey, signed: Signed):
    with tempfile.TemporaryDirectory(prefix="gefi-knowledge-verify-") as directory:
        root = Path(directory)
        (root / "public").write_bytes(ED25519_SPKI + key.raw)
        (root / "body").write_bytes(signed.body)
        (root / "signature").write_bytes(signed.signature)
        try:
            result = subprocess.run(
                ["openssl", "pkeyutl", "-verify", "-pubin", "-keyform", "DER", "-inkey", str(root / "public"),
                 "-rawin", "-in", str(root / "body"), "-sigfile", str(root / "signature")],
                stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=5, check=False)
        except (OSError, subprocess.TimeoutExpired):
            raise Refused("signature_backend_unavailable") from None
        if result.returncode != 0:
            raise Refused("signature_invalid")


def _verified(signed: Signed, trust: Trust, contract: str, fields: set[str]) -> dict:
    if (not isinstance(signed, Signed) or not isinstance(signed.body, bytes)
            or not 1 <= len(signed.body) <= MAX_MANIFEST_BYTES
            or not isinstance(signed.signature, bytes) or len(signed.signature) != 64):
        raise Refused("signed_package_invalid")
    try:
        data = canonical.strict_loads(signed.body)
        if not isinstance(data, dict) or set(data) != fields or canonical.dumps(data) != signed.body:
            raise Refused("signed_package_invalid")
    except (ValueError, UnicodeError, RecursionError):
        raise Refused("signed_package_invalid") from None
    if (data["contract"], data["project"], data["policy_sha256"]) != (
            contract, trust.policy.project, trust.policy.sha256):
        raise Refused("signed_scope_mismatch")
    keys = trust.release_keys if contract == GENERATION else trust.revocation_keys
    key = keys.get(data["key_id"]) if matches(ID, data["key_id"]) else None
    if key is None or key.actor != data["issuer"]:
        raise Refused("signing_key_untrusted")
    _verify_ed25519(key, signed)
    return data


def _content(candidate: Candidate, data: bytes) -> str:
    if (not isinstance(data, bytes) or not 1 <= len(data) <= MAX_MEMBER_BYTES
            or hashlib.sha256(data).hexdigest() != candidate.content_sha256):
        raise Refused("member_binding_mismatch")
    try:
        return data.decode("utf-8", errors="strict")
    except UnicodeDecodeError:
        raise Refused("member_encoding_invalid") from None


def create_generation(ledger, policy: Policy, signer: str, key_id: str, generation: int, epoch: int, nonce: str,
                      candidates: tuple[Candidate, ...], members: Mapping[str, bytes],
                      sign: Callable[[bytes], bytes]) -> Signed:
    """Build release bytes for a separately authenticated signer. The signing key stays in the caller."""
    if (not matches(ID, key_id) or not counter(generation) or not counter(epoch) or not matches(HEX, nonce)
            or not 1 <= len(candidates) <= MAX_MEMBERS or len({c.id for c in candidates}) != len(candidates)
            or set(members) != {c.id for c in candidates}):
        raise Refused("generation_invalid")
    _check_members(candidates, members)
    receipts = ledger.attest(tuple(sorted(candidates, key=lambda c: c.id)), policy, signer)
    body = canonical.dumps({"contract": GENERATION, "project": policy.project, "policy_sha256": policy.sha256,
                            "issuer": signer, "key_id": key_id, "generation": generation, "epoch": epoch,
                            "nonce": nonce, "entries": receipts})
    if len(body) > MAX_MANIFEST_BYTES:
        raise Refused("generation_invalid")
    return Signed(body, sign(body))


def _check_members(candidates, members):
    total = 0
    for candidate in candidates:
        data = members[candidate.id]
        _content(candidate, data)
        total += len(data)
        if total > MAX_PACKAGE_BYTES:
            raise Refused("package_too_large")


def _candidate(document):
    try:
        fields = dict(document)
        fields["evidence"] = tuple(EvidenceRef(**value) for value in fields["evidence"])
        candidate = Candidate(**fields)
    except (KeyError, TypeError, ValueError):
        raise Refused("review_binding_invalid") from None
    if document != candidate.document():
        raise Refused("review_binding_invalid")
    return candidate


def verify_generation(signed: Signed, members: Mapping[str, bytes], trust: Trust) -> dict:
    data = _verified(signed, trust, GENERATION,
                     {"contract", "project", "policy_sha256", "issuer", "key_id", "generation", "epoch", "nonce", "entries"})
    if (not counter(data["generation"]) or not counter(data["epoch"]) or not matches(HEX, data["nonce"])
            or not isinstance(data["entries"], list) or not 1 <= len(data["entries"]) <= MAX_MEMBERS):
        raise Refused("generation_invalid")
    candidates = []
    for entry in data["entries"]:
        if not isinstance(entry, dict) or set(entry) != {
                "candidate", "candidate_sha256", "producer", "reviewer", "review_sha256"}:
            raise Refused("review_binding_invalid")
        candidate = _candidate(entry["candidate"])
        producer, reviewer = entry["producer"], entry["reviewer"]
        if (candidate.project != trust.policy.project or candidate.sha256 != entry["candidate_sha256"]
                or not matches(HEX, entry["review_sha256"]) or not matches(ID, producer)
                or not matches(ID, reviewer) or reviewer not in trust.policy.reviewers
                or len({actor.casefold() for actor in (producer, reviewer, data["issuer"])}) != 3):
            raise Refused("review_binding_invalid")
        candidates.append(candidate)
    ids = [candidate.id for candidate in candidates]
    if ids != sorted(set(ids)) or set(members) != set(ids):
        raise Refused("member_set_mismatch")
    _check_members(candidates, members)
    return data


def verify_revocations(signed: Signed, trust: Trust, now: int) -> dict:
    data = _verified(signed, trust, REVOCATIONS, {"contract", "project", "policy_sha256", "issuer", "key_id", "epoch",
                                                "issued_at", "expires_at", "generations", "candidate_digests"})
    epoch, issued, expires = data["epoch"], data["issued_at"], data["expires_at"]
    if (not all(counter(value) for value in (now, epoch, issued, expires))
            or not issued <= now < expires or expires - issued > MAX_REVOCATIONS_AGE):
        raise Refused("revocations_stale")
    generations, candidates = data["generations"], data["candidate_digests"]
    if (not isinstance(generations, list) or not all(counter(value) for value in generations)
            or not isinstance(candidates, list) or not all(matches(HEX, value) for value in candidates)
            or generations != sorted(set(generations)) or candidates != sorted(set(candidates))):
        raise Refused("revocations_invalid")
    return data
