"""Consolidate admitted lessons into experience records and recheck issued curricula.

Lessons that carry the same content under different source ids become one record
with every reproduction kept. Refused lessons keep a stable reason. An issued
curriculum is rechecked against current revocations before each use.
"""

from collections import Counter, defaultdict

from ..canonical import SHA256, digest
from .contracts import Refused, bounded, token
from .paired import SCHEMA as REPORT

EXPERIENCE = "gefi.int12.experience.v1"
SELECTION = "gefi.int12.practice-selection.v1"
_KINDS = ("benign-engineering-repair", "approved-financial-reference")
_MAX_LESSONS = 4096


def _sealed(body, schema, reason):
    if (not isinstance(body, dict) or body.get("schema") != schema
            or body.get("digest") != digest({k: v for k, v in body.items() if k != "digest"})):
        raise Refused(reason)


def _refusal(lesson, *, reproduced, reviewers, revoked, holdout):
    proof = token(lesson.independently_reproduced_receipt, SHA256)
    if proof in revoked:
        return "reproduction_revoked"
    if proof not in reproduced:
        return "reproduction_missing"
    if lesson.kind not in _KINDS:
        return "lesson_kind_not_allowed"
    if lesson.practice.split != "practice":
        return "practice_split_required"
    try:
        lesson.practice.validate(use="practice", reviewers=reviewers, revoked=revoked, holdout_digests=holdout)
    except Refused as error:
        return str(error)
    return None


def consolidate(lessons, *, reproduced_receipts, reviewers, revoked, holdout):
    """Merge lessons by skill and content. One admission or receipt is counted once per record."""
    if revoked is None or holdout is None:
        raise Refused("revocation_or_holdout_registry_unavailable")
    bounded(len(lessons), 0, _MAX_LESSONS)
    merged, excluded = defaultdict(set), Counter()
    for lesson in lessons:
        reason = _refusal(lesson, reproduced=reproduced_receipts, reviewers=reviewers, revoked=revoked,
                          holdout=holdout)
        if reason:
            excluded[reason] += 1
            continue
        item = lesson.practice
        merged[token(lesson.skill), item.content_digest].add(
            (item.source_id, item.version_digest, item.admission_digest, lesson.independently_reproduced_receipt,
             lesson.kind))
    records = []
    for (skill, content), sources in sorted(merged.items()):
        record = {"skill": skill, "content_digest": content,
                  "independent_reproductions": len({row[3] for row in sources}),
                  "sources": [dict(zip(("source_id", "version_digest", "admission_digest", "reproduction_receipt",
                                        "kind"), row)) for row in sorted(sources)]}
        records.append({**record, "record_digest": digest(record)})
    body = {"schema": EXPERIENCE, "scope": "synthetic_reference", "records": records,
            "excluded": dict(sorted(excluded.items())), "training_authorized": False}
    return {**body, "digest": digest(body)}


def _gap_evidence(curriculum, gap_reports):
    """The series and task digests behind a curriculum, which leaves them out itself."""
    reports = {}
    for report in gap_reports:
        _sealed(report, REPORT, "gap_report_integrity_failed")
        reports[report["digest"]] = report
    if set(reports) != set(curriculum["gap_reports"]):
        raise Refused("curriculum_gap_reports_mismatch")
    return {item for report in reports.values()
            for item in (report["series_digest"], *(row["task_digest"] for row in report["population"]))}


def select(curriculum, experience, *, gap_reports, per_skill, revoked, holdout):
    """Choose practice for each repeated gap, weakest skills first, from records that are still clean.

    `gap_reports` are the evaluation reports the curriculum was built from. They stay with the evaluator.
    """
    if revoked is None or holdout is None:
        raise Refused("revocation_or_holdout_registry_unavailable")
    bounded(per_skill, 1, 64)
    _sealed(curriculum, "gefi.int12.curriculum.v1", "curriculum_integrity_failed")
    _sealed(experience, EXPERIENCE, "experience_integrity_failed")
    if {curriculum["digest"], experience["digest"], *curriculum["gap_reports"],
            *_gap_evidence(curriculum, gap_reports)} & revoked:
        raise Refused("curriculum_evidence_revoked")
    available = defaultdict(list)
    for record in experience["records"]:
        if record["content_digest"] in revoked or record["content_digest"] in holdout or record["record_digest"] in revoked:
            continue
        # A record survives on its remaining sources when only one of them is revoked.
        clean = [row for row in record["sources"] if not revoked & {row["version_digest"], row["admission_digest"],
                                                                    row["reproduction_receipt"]}]
        if clean:
            available[record["skill"]].append((-len({row["reproduction_receipt"] for row in clean}),
                                               record["content_digest"], record["record_digest"], clean[0]))
    gaps = sorted(curriculum["skills"], key=lambda row: (-row["independent_failure_populations"], row["skill"]))
    chosen = []
    for gap in gaps:
        rows = sorted(available[gap["skill"]], key=lambda row: row[:3])[:per_skill]
        chosen.append({"skill": gap["skill"], "independent_failure_populations": gap["independent_failure_populations"],
                       "state": "practice_ready" if rows else "admitted_practice_missing",
                       "practice": [{"record_digest": record, "source_id": source["source_id"],
                                     "version_digest": source["version_digest"], "independent_reproductions": -count}
                                    for count, _, record, source in rows]})
    body = {"schema": SELECTION, "scope": "synthetic_reference", "curriculum": curriculum["digest"],
            "experience": experience["digest"], "per_skill": per_skill, "skills": chosen, "training_authorized": False}
    return {**body, "digest": digest(body)}


def recheck(selection, curriculum, experience, *, gap_reports, revoked, holdout):
    """Compare an issued selection with what current revocations and holdouts allow."""
    _sealed(selection, SELECTION, "selection_integrity_failed")
    current = select(curriculum, experience, gap_reports=gap_reports, per_skill=selection["per_skill"],
                     revoked=revoked, holdout=holdout)
    if (selection["curriculum"], selection["experience"]) != (current["curriculum"], current["experience"]):
        raise Refused("selection_evidence_mismatch")
    stale = selection["digest"] in revoked or selection != current
    return {"state": "stale" if stale else "current", "selection": selection["digest"],
            "replacement": current if selection != current else None}
