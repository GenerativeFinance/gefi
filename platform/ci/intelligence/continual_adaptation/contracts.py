"""Identities and admitted-input metadata shared by the offline reference."""

from dataclasses import dataclass
import re

from ..canonical import SHA256, digest

ID = re.compile(r"[a-z0-9][a-z0-9_.-]{0,95}")
METHODS = {
    "improved-retrieval": "retrieval",
    "knowledge-organization": "knowledge",
    "prompt-evolution": "prompt",
    "adapter": "adapter",
    "fine-tuning": "weights",
}
_COMPONENTS = {"weights", "retrieval", "knowledge", "prompt", "adapter",
               "tool_policy", "approval_policy", "holdout_policy"}


class Refused(ValueError):
    """A stable fail-closed reason for an offline decision."""


def token(value, pattern=ID):
    if not isinstance(value, str) or not pattern.fullmatch(value):
        raise Refused("identity_invalid")
    return value


def bounded(value, low, high):
    if type(value) is not int or not low <= value <= high:
        raise Refused("count_invalid")
    return value


def adaptation_identity(method, baseline, candidate):
    if method not in METHODS or set(baseline) != _COMPONENTS or set(candidate) != _COMPONENTS:
        raise Refused("component_manifest_invalid")
    for profile in (baseline, candidate):
        for key, value in profile.items():
            if key != "adapter" or value is not None:
                token(value, SHA256)
    difference = {key for key in _COMPONENTS if baseline[key] != candidate[key]}
    if difference != {METHODS[method]}:
        raise Refused("change_outside_declared_method")
    return digest({"schema": "gefi.int12.adaptation-components.v1", "method": method,
                   "baseline": baseline, "candidate": candidate})


@dataclass(frozen=True)
class AdmittedInput:
    source_id: str
    version_digest: str
    content_digest: str
    collector: str
    reviewer: str
    permitted_uses: frozenset[str]
    split: str
    admission_digest: str

    def validate(self, *, use, reviewers, revoked, holdout_digests):
        token(self.source_id)
        token(self.version_digest, SHA256)
        token(self.content_digest, SHA256)
        token(self.admission_digest, SHA256)
        token(self.collector)
        token(self.reviewer)
        if (self.reviewer == self.collector or self.reviewer not in reviewers
                or self.admission_digest in revoked or self.version_digest in revoked
                or self.content_digest in revoked):
            raise Refused("independent_admission_unavailable")
        if self.split not in ("practice", "training") or self.content_digest in holdout_digests:
            raise Refused("heldout_input_prohibited")
        if use not in self.permitted_uses:
            raise Refused("adaptation_use_not_permitted")
        if use == "training" and self.split != "training":
            raise Refused("training_split_not_approved")


def review_design(method, components, inputs, *, reviewers, revoked, holdout_digests, training_review=None,
                  registered_training_reviews=frozenset()):
    """Validate a proposal's declared input rights. Execution authority is external.

    A training review counts only when the review authority has registered it.
    """
    if revoked is None or holdout_digests is None:
        raise Refused("revocation_or_holdout_registry_unavailable")
    token(components, SHA256)
    if method not in METHODS or not 1 <= len(inputs) <= 128:
        raise Refused("adaptation_design_invalid")
    training = method in ("adapter", "fine-tuning")
    use = "training" if training else "adaptation"
    seen, admissions = set(), set()
    for item in inputs:
        if item.content_digest in seen:
            raise Refused("adaptation_input_duplicate")
        item.validate(use=use, reviewers=reviewers, revoked=revoked, holdout_digests=holdout_digests)
        if item.admission_digest in admissions:
            raise Refused("admission_reused_for_other_content")
        admissions.add(item.admission_digest)
        seen.add(item.content_digest)
    if training and training_review is not None:
        token(training_review, SHA256)
    reasons = []
    if training and training_review is None:
        reasons = ["separate_training_approval_missing"]
    elif training and (training_review not in registered_training_reviews or training_review in revoked):
        reasons = ["training_review_not_registered"]
    body = {"schema": "gefi.int12.adaptation-design.v1", "method": method, "components": components,
            "input_content": sorted(seen), "admissions": sorted({item.admission_digest for item in inputs}),
            "source_versions": sorted({item.version_digest for item in inputs}),
            "training_review": training_review, "status": "blocked" if reasons else "design_ready_for_review",
            "reason": reasons, "execution_authorized": False}
    return {**body, "digest": digest(body)}
