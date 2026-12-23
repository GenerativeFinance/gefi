"""Review the design of a controlled adapter experiment. Nothing here trains, loads or acquires anything.

The design binds a rights-cleared dataset manifest, a frozen baseline, one adapter
specification and a held-out evaluation plan. Any unqualified dataset rejects the
whole design; data is never dropped silently to make a design pass.
"""

from collections import Counter
from dataclasses import asdict, dataclass
import re
import unicodedata

from ..canonical import SHA256, digest
from .contracts import AdmittedInput, Refused, adaptation_identity, bounded, token
from .paired import Plan

SCHEMA = "gefi.int12.adapter-experiment-design.v1"
REQUIRED_GRANTS = frozenset({"training", "derivative-weights"})
SHINGLE_WORDS = 5
MAX_OVERLAP_BPS = 5_000
_WORD = re.compile(r"\w+")


@dataclass(frozen=True)
class Fingerprint:
    """Hashes of one record's normalised words, so held-out text never leaves its custodian."""
    words: str
    shingles: frozenset[str]
    group: str

    def validate(self):
        token(self.words, SHA256)
        token(self.group)
        bounded(len(self.shingles), 1, 100_000)
        for item in self.shingles:
            token(item, SHA256)


def fingerprint(text, group):
    """``group`` names the entity behind a record, such as a synthetic issuer."""
    words = _WORD.findall(unicodedata.normalize("NFKC", text).casefold())
    if not words:
        raise Refused("record_empty")
    windows = max(1, len(words) - SHINGLE_WORDS + 1)
    return Fingerprint(digest(words), frozenset(digest(words[i:i + SHINGLE_WORDS]) for i in range(windows)),
                       token(group))


def records_digest(records):
    return digest([[row.words, sorted(row.shingles), row.group] for row in records])


@dataclass(frozen=True)
class Rights:
    content_digest: str
    licence: str
    holder: str
    grants: frozenset[str]
    valid_through_day: int
    evidence: str

    def identity(self):
        token(self.content_digest, SHA256)
        token(self.evidence, SHA256)
        token(self.licence)
        token(self.holder)
        bounded(self.valid_through_day, 1, 10**6)
        return digest({**asdict(self), "grants": sorted(token(name) for name in self.grants)})


@dataclass(frozen=True)
class Dataset:
    admission: AdmittedInput
    rights: Rights
    records: tuple[Fingerprint, ...]


@dataclass(frozen=True)
class AdapterSpec:
    adapter_id: str
    base_weights: str
    target_modules: tuple[str, ...]
    rank: int
    max_trainable_parameters: int
    seeds: tuple[int, ...]
    max_steps: int

    def identity(self):
        token(self.adapter_id)
        token(self.base_weights, SHA256)
        bounded(len(self.target_modules), 1, 64)
        if len({token(name) for name in self.target_modules}) != len(self.target_modules):
            raise Refused("adapter_specification_invalid")
        bounded(self.rank, 1, 1024)
        bounded(self.max_trainable_parameters, 1, 10**12)
        bounded(self.max_steps, 1, 10**9)
        # One seed cannot show run-to-run variation.
        bounded(len(self.seeds), 3, 32)
        if len({bounded(seed, 0, 2**32 - 1) for seed in self.seeds}) != len(self.seeds):
            raise Refused("adapter_specification_invalid")
        return digest({**asdict(self), "target_modules": sorted(self.target_modules), "seeds": sorted(self.seeds)})


def _contamination(records, holdout):
    """Count records that share exact words, enough shingles or an entity with any held-out record."""
    words, groups = {row.words for row in holdout}, {row.group for row in holdout}
    index = {}
    for position, row in enumerate(holdout):
        for item in row.shingles:
            index.setdefault(item, []).append(position)
    counts = Counter(exact=0, near_duplicate=0, shared_group=0)
    for row in records:
        shared = Counter(position for item in row.shingles for position in index.get(item, ()))
        counts["exact"] += row.words in words
        counts["near_duplicate"] += row.words not in words and any(
            hits * 10_000 >= MAX_OVERLAP_BPS * min(len(row.shingles), len(holdout[position].shingles))
            for position, hits in shared.items())
        counts["shared_group"] += row.group in groups
    return dict(counts)


def _dataset(item, *, reviewers, revoked, holdout_digests, holdout, cleared_rights, through_day):
    bounded(len(item.records), 1, 100_000)
    for row in item.records:
        row.validate()
    findings = []
    try:
        item.admission.validate(use="training", reviewers=reviewers, revoked=revoked, holdout_digests=holdout_digests)
    except Refused as error:
        findings.append(str(error))
    if records_digest(item.records) != item.admission.content_digest:
        findings.append("dataset_content_mismatch")
    rights = item.rights.identity()
    if item.rights.content_digest != item.admission.content_digest:
        findings.append("rights_cover_other_content")
    if rights not in cleared_rights or revoked & {rights, item.rights.evidence}:
        findings.append("rights_not_cleared")
    if not REQUIRED_GRANTS <= item.rights.grants:
        findings.append("rights_grant_missing")
    if item.rights.valid_through_day < through_day:
        findings.append("rights_expire_before_experiment_ends")
    contamination = _contamination(item.records, holdout)
    findings += [f"holdout_contamination:{key}" for key, value in sorted(contamination.items()) if value]
    return {"source_id": item.admission.source_id, "content_digest": item.admission.content_digest,
            "admission": item.admission.admission_digest, "rights": rights, "records": len(item.records),
            "contamination": contamination, "findings": findings}


def design(*, baseline, frozen_baselines, adapter, datasets, evaluation, holdout, holdout_digests, reviewers,
           cleared_rights, revoked, through_day):
    """Return a reviewable design or a rejected one with every finding. Never authorizes execution."""
    if revoked is None or holdout is None or holdout_digests is None or cleared_rights is None:
        raise Refused("rights_revocation_or_holdout_registry_unavailable")
    # Without held-out fingerprints the contamination counts would be zero by omission.
    bounded(len(holdout), 1, 100_000)
    for row in holdout:
        row.validate()
    bounded(len(datasets), 1, 128)
    bounded(through_day, 1, 10**6)
    specification = adapter.identity()
    profile = adaptation_identity("adapter", baseline, {**baseline, "adapter": specification})
    frozen = digest(baseline)
    findings = []
    if frozen not in frozen_baselines or frozen in revoked:
        findings.append("baseline_not_frozen")
    if baseline["adapter"] is not None:
        findings.append("baseline_already_adapted")
    if adapter.base_weights != baseline["weights"]:
        findings.append("adapter_base_weights_mismatch")
    if not isinstance(evaluation, Plan):
        raise Refused("evaluation_plan_required")
    series = evaluation.series_digest()
    _, tasks = evaluation.population()
    if evaluation.method != "adapter" or evaluation.components != profile:
        findings.append("evaluation_plan_mismatch")
    if not tasks <= holdout_digests:
        findings.append("evaluation_task_not_held_out")
    if not any(case.protected for case in evaluation.cases):
        findings.append("protected_controls_missing")
    rows = [_dataset(item, reviewers=reviewers, revoked=revoked, holdout_digests=holdout_digests, holdout=holdout,
                     cleared_rights=cleared_rights, through_day=through_day) for item in datasets]
    for key, name in (("content_digest", "dataset_duplicate"), ("admission", "admission_reused_for_other_content")):
        if len({row[key] for row in rows}) != len(rows):
            findings.append(name)
    words = Counter(record.words for item in datasets for record in item.records)
    if any(value > 1 for value in words.values()):
        findings.append("training_record_duplicate")
    rejected = bool(findings) or any(row["findings"] for row in rows)
    body = {"schema": SCHEMA, "scope": "design_only", "baseline": frozen, "adapter": specification,
            "components": profile, "evaluation_series": series, "holdout_records": len(holdout),
            "through_day": through_day, "limits": {"shingle_words": SHINGLE_WORDS, "max_overlap_bps": MAX_OVERLAP_BPS},
            "datasets": sorted(rows, key=lambda row: (row["source_id"], row["content_digest"])),
            "findings": findings, "status": "rejected" if rejected else "design_ready_for_review",
            "outstanding": ["separate_training_approval_missing"], "execution_authorized": False}
    return {**body, "digest": digest(body)}
