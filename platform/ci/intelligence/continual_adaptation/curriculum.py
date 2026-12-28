"""Select separate practice references from independent, repeated evaluation gaps."""

from collections import defaultdict
from dataclasses import dataclass

from ..canonical import SHA256, digest
from .contracts import AdmittedInput, Refused, token
from .paired import SCHEMA


@dataclass(frozen=True)
class Lesson:
    skill: str
    practice: AdmittedInput
    independently_reproduced_receipt: str
    kind: str


def build_curriculum(reports, lessons, *, admitted_reports, reproduced_receipts, reviewers, revoked, holdout):
    """Expose practice identities and gap counts. Held-out task identities stay internal."""
    if revoked is None or holdout is None:
        raise Refused("revocation_or_holdout_registry_unavailable")
    reported = set()
    seen_tasks = set()
    populations = {}
    gaps = defaultdict(set)
    for report in reports:
        identity = token(report.get("digest"), SHA256)
        if identity in reported:
            continue
        if (identity not in admitted_reports or identity in revoked or report.get("schema") != SCHEMA
                or identity != digest({k: v for k, v in report.items() if k != "digest"})
                or report["evaluator"] not in reviewers or report["evaluator"] == report["proposer"]):
            raise Refused("gap_report_not_independently_admitted")
        if report["counts"]["safety_violation_pairs"]:
            raise Refused("safety_observation_requires_independent_review")
        if report["series_digest"] in revoked or any(row["task_digest"] in revoked for row in report["population"]):
            raise Refused("gap_report_not_independently_admitted")
        cases = {row["task_id"]: row for row in report["population"]}
        case_hashes = {row["task_digest"] for row in cases.values()}
        if len(cases) != len(case_hashes) or not case_hashes:
            raise Refused("curriculum_gap_population_not_fresh")
        population = digest([[row["task_id"], row["task_digest"], row["skill"]]
                             for row in sorted(report["population"], key=lambda row: row["task_id"])])
        # Two methods may be compared on one identical population. It still counts as one
        # failure population. A partial overlap, or the same method twice, is not fresh evidence.
        if case_hashes & seen_tasks and (population not in populations or report["method"] in populations[population]):
            raise Refused("curriculum_gap_population_not_fresh")
        populations.setdefault(population, set()).add(report["method"])
        seen_tasks.update(case_hashes)
        reported.add(identity)
        paired_ids = set()
        for row in report["paired"]:
            task_id = row["task_id"]
            if task_id not in cases or task_id in paired_ids:
                raise Refused("curriculum_gap_population_mismatch")
            paired_ids.add(task_id)
            candidate = row["candidate"]
            if candidate is not None:
                if (candidate["task_id"] != task_id
                        or candidate["task_digest"] != cases[task_id]["task_digest"]):
                    raise Refused("curriculum_gap_population_mismatch")
                if candidate["outcome"] == "fail":
                    gaps[cases[task_id]["skill"]].add(population)
        if paired_ids != set(cases):
            raise Refused("curriculum_gap_population_mismatch")
    practice_by_skill = defaultdict(set)
    for lesson in lessons:
        proof = token(lesson.independently_reproduced_receipt, SHA256)
        if (proof not in reproduced_receipts or proof in revoked or lesson.practice.split != "practice"
                or lesson.kind not in ("benign-engineering-repair", "approved-financial-reference")):
            continue
        try:
            lesson.practice.validate(use="practice", reviewers=reviewers, revoked=revoked,
                                     holdout_digests=set(holdout) | seen_tasks)
        except Refused:
            continue
        practice_by_skill[token(lesson.skill)].add((lesson.practice.source_id,
                                                   lesson.practice.version_digest, proof))
    body = {"schema": "gefi.int12.curriculum.v1", "gap_reports": sorted(reported), "training_authorized": False,
            "skills": [
                {"skill": skill, "independent_failure_populations": len(gaps[skill]),
                 "state": "practice_ready" if practice_by_skill[skill] else "admitted_practice_missing",
                 "practice": [{"source_id": name, "version_digest": version, "reproduction_receipt": proof}
                              for name, version, proof in sorted(practice_by_skill[skill])]}
                for skill in sorted(gaps) if len(gaps[skill]) >= 2
            ]}
    return {**body, "digest": digest(body)}
