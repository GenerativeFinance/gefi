"""Turn repair lessons served by INT-07 into curriculum lessons, and keep them withdrawn with their evidence.

A lesson becomes practice only when it is an uncontested, independently reproduced correction and the
curriculum authority has admitted that exact repair receipt. Curricula know a lesson by its receipt
digest, so `withdrawals` translates a revoked or contested piece of repair evidence into that digest.
"""

from collections import Counter
from dataclasses import dataclass

from ..repair.history import OBSERVATION, REPAIR, failing_revisions, verify_observation, verify_repair
from .contracts import AdmittedInput, Refused, token
from .curriculum import Lesson

KIND = "benign-engineering-repair"
CORRECTION = "independently_reproduced_correction"


@dataclass(frozen=True)
class Admission:
    """The curriculum authority's decision on one repair receipt. `practice.content_digest` is that receipt."""

    skill: str
    practice: AdmittedInput


def _verified(receipt):
    try:
        return verify_observation(receipt) if receipt.get("schema") == OBSERVATION else verify_repair(receipt)
    except (AttributeError, KeyError, TypeError, ValueError) as error:
        raise Refused("repair_receipt_invalid") from error


def _evidence(body):
    """Every digest the receipt rests on, apart from its own."""
    if "attribution" in body:
        return {body["manifest_sha256"], body["report_sha256"]} - {None}
    found = {(body["merge"] or {}).get("record_sha256"), (body["cause"] or {}).get("evidence_sha256")}
    for run in (body["before"], body["after"]):
        if run is not None:
            found |= {run["receipt_sha256"], run["evidence_sha256"], run["fixture_sha256"], run["environment_sha256"]}
    return found - {None}


def practice_lessons(served, *, admissions, holdout):
    """Convert `repair.retrieval.retrieve` results into lessons, and count every item that is left out."""
    if admissions is None or holdout is None:
        raise Refused("admission_or_holdout_registry_unavailable")
    lessons, excluded = {}, Counter()
    for result in served:
        if result["state"] != "available":
            raise Refused("repair_lessons_unavailable")
        for item in result["items"]:
            receipt = item["receipt"]
            if receipt.get("schema") != REPAIR:
                excluded["observation_only"] += 1
                continue
            body, identity = _verified(receipt), receipt["receipt_sha256"]
            admission = admissions.get(identity)
            if body["state"] != CORRECTION:
                reason = body["state"]
            elif identity in result["contested"]:
                reason = "contested_correction"
            elif admission is None:
                reason = "curriculum_admission_missing"
            elif admission.practice.content_digest != identity:
                reason = "admission_for_other_content"
            elif admission.practice.reviewer.casefold() == body["author"].casefold():
                reason = "admitted_by_repair_author"
            elif not _evidence(body).isdisjoint(holdout):
                reason = "heldout_evidence"
            else:
                lessons[identity] = Lesson(token(admission.skill), admission.practice, body["after"]["receipt_sha256"], KIND)
                continue
            excluded[reason] += 1
    return {"lessons": [lessons[key] for key in sorted(lessons)],
            "reproduced_receipts": {lesson.independently_reproduced_receipt for lesson in lessons.values()},
            "excluded": dict(sorted(excluded.items()))}


def withdrawals(receipts, *, admitted, revoked, holdout):
    """Return `revoked` plus the digest of each repair receipt that no longer supports practice.

    `receipts` is the whole repair catalog, including failed attempts and observed failures. A failure at
    the fix revision withdraws the correction, also when it is the starting point of a follow-up repair.
    Pass the result as `revoked` to `build_curriculum`, `consolidate`, `select` and `recheck`.
    """
    if admitted is None or revoked is None or holdout is None:
        raise Refused("repair_catalog_authority_unavailable")
    withdrawn, corrections, failed = set(), {}, set()
    for receipt in receipts:
        body, identity = _verified(receipt), receipt["receipt_sha256"]
        rests_on = _evidence(body)
        if identity in revoked or identity not in admitted or not rests_on.isdisjoint(revoked):
            withdrawn.add(identity)
            continue
        target = tuple(sorted(body["target"].items()))
        failed |= {(target, revision) for revision in failing_revisions(body)}
        if body["state"] == CORRECTION:
            corrections[identity] = (target, body["after"]["revision"])
        if not rests_on.isdisjoint(holdout):
            withdrawn.add(identity)
    return set(revoked) | withdrawn | {identity for identity, attempt in corrections.items() if attempt in failed}
