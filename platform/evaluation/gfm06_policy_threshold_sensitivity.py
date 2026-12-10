"""Replay preregistered policy rules on the fixed GF-M06 synthetic decision records."""

from __future__ import annotations

import argparse
from collections import Counter
import csv
from dataclasses import dataclass
from datetime import date
from hashlib import sha256
from io import StringIO
import json
from pathlib import Path
import platform
import re
import subprocess


HERE = Path(__file__).resolve().parent
PLAN = HERE / "fixtures/gfm06-policy-threshold-sensitivity-v1-plan.json"
FIELDS = ("decisionId", "segment", "decisionDate", "probabilityPpm", "thinFile")
APPROVE, REVIEW, DECLINE = "approveCandidate", "manualReview", "declineCandidate"
CANDIDATES = (APPROVE, REVIEW, DECLINE)


@dataclass(frozen=True)
class Decision:
    id: str
    segment: str
    probability_ppm: int | None
    thin_file: bool

    @property
    def requires_review(self) -> bool:
        return self.probability_ppm is None or self.thin_file


@dataclass(frozen=True)
class Policy:
    id: str
    approval: int
    decline: int


def candidate(decision: Decision, policy: Policy) -> str:
    pd = decision.probability_ppm
    if pd is None or decision.thin_file:
        return REVIEW
    if pd < policy.approval:
        return APPROVE
    if pd >= policy.decline:
        return DECLINE
    return REVIEW


def load_decisions(data: bytes, definition: dict) -> tuple[Decision, ...]:
    if sha256(data).hexdigest() != definition["sha256"]:
        raise ValueError("population digest mismatch")
    rows = csv.DictReader(StringIO(data.decode("utf-8")))
    if tuple(rows.fieldnames or ()) != FIELDS:
        raise ValueError("unexpected decision fields")
    earliest = definition["decisionDateStart"]
    latest = definition["decisionDateEndInclusive"]
    segment_counts = definition["segmentCounts"]
    seen, records = set(), []
    for row in rows:
        if set(row) != set(FIELDS) or any(value is None for value in row.values()):
            raise ValueError("malformed decision row")
        identity, segment, when, raw_pd, thin = (row[field] for field in FIELDS)
        if not re.fullmatch(r"synthetic-[0-9]{3}", identity) or identity in seen:
            raise ValueError("invalid or duplicate decision ID")
        if segment not in segment_counts or thin not in ("true", "false"):
            raise ValueError("invalid segment or thin-file state")
        if date.fromisoformat(when).isoformat() != when or not earliest <= when <= latest:
            raise ValueError("decision date outside registered population")
        if raw_pd and (not re.fullmatch(r"0|[1-9][0-9]{0,6}", raw_pd) or int(raw_pd) > 1_000_000):
            raise ValueError("invalid PD in parts per million")
        records.append(Decision(identity, segment, int(raw_pd) if raw_pd else None, thin == "true"))
        seen.add(identity)
    received = Counter(record.segment for record in records)
    if len(records) > definition["maximumRecords"] or any(received[group] != n for group, n in segment_counts.items()):
        raise ValueError("population membership or count mismatch")
    return tuple(records)


def load_policies(plan: dict) -> tuple[Policy, tuple[Policy, ...]]:
    policies = tuple(Policy(row["id"], row["approveBelowPpm"], row["declineAtOrAbovePpm"]) for row in plan["policies"])
    if any(type(p.approval) is not int or type(p.decline) is not int or not 0 <= p.approval <= p.decline <= 1_000_000 for p in policies):
        raise ValueError("invalid policy thresholds")
    by_id = {policy.id: policy for policy in policies}
    if len(by_id) != len(policies) or plan["baselinePolicyId"] not in by_id:
        raise ValueError("missing baseline or duplicate policy")
    baseline = by_id[plan["baselinePolicyId"]]
    for policy in policies:
        if policy != baseline and (policy.approval == baseline.approval) == (policy.decline == baseline.decline):
            raise ValueError("each comparison must vary one cutoff")
    return baseline, policies


def summarize(pairs: list[tuple[str, str]]) -> dict:
    total = len(pairs)
    before = Counter(previous for previous, _ in pairs)
    after = Counter(current for _, current in pairs)
    return {
        "counts": {state: after[state] for state in CANDIDATES},
        "rates": {state: {"numerator": after[state], "denominator": total} for state in CANDIDATES},
        "deltaFromBaselinePercentagePoints": {
            state: {"numerator": 100 * (after[state] - before[state]), "denominator": total}
            for state in CANDIDATES
        },
        "transitions": {
            "intoManualReview": sum(a != REVIEW and b == REVIEW for a, b in pairs),
            "outOfManualReview": sum(a == REVIEW and b != REVIEW for a, b in pairs),
        },
    }


def expected_transition(record: Decision, baseline: Policy, policy: Policy) -> tuple[str, str] | None:
    """Check the one-cutoff transition window independently of candidate routing."""
    pd = record.probability_ppm
    if pd is None or record.thin_file:
        return None
    if policy.approval < baseline.approval and policy.approval <= pd < baseline.approval:
        return APPROVE, REVIEW
    if policy.approval > baseline.approval and baseline.approval <= pd < policy.approval:
        return REVIEW, APPROVE
    if policy.decline < baseline.decline and policy.decline <= pd < baseline.decline:
        return REVIEW, DECLINE
    if policy.decline > baseline.decline and baseline.decline <= pd < policy.decline:
        return DECLINE, REVIEW
    return None


def evaluate(plan: dict, records: tuple[Decision, ...]) -> dict:
    baseline, policies = load_policies(plan)
    thresholds = plan["criteria"]
    observed = dict.fromkeys(thresholds, 0)
    floor = plan["measurement"]["minimumGroupCount"]
    segments = plan["population"]["segmentCounts"]
    original = tuple(candidate(record, baseline) for record in records)
    results = []
    decisions = {}
    for policy in policies:
        groups: dict[str, list[tuple[str, str]]] = {name: [] for name in segments}
        paired = []
        for record, previous in zip(records, original, strict=True):
            current = candidate(record, policy)
            pair = (previous, current)
            paired.append(pair)
            groups[record.segment].append(pair)
            observed["forcedReviewViolations"] += record.requires_review and current != REVIEW
            changed = pair if previous != current else None
            observed["unexpectedPolicyTransitionViolations"] += changed != expected_transition(record, baseline, policy)
        overall = summarize(paired)
        observed["populationReconciliationViolations"] += sum(overall["counts"].values()) != len(records)
        observed["populationReconciliationViolations"] += sum(map(len, groups.values())) != len(records)
        group_results = {}
        for name, group_pairs in groups.items():
            count = len(group_pairs)
            status = "available" if count >= floor else "unavailable"
            reason = None if status == "available" else ("insufficient_records" if count else "no_records")
            metrics = summarize(group_pairs) if status == "available" else None
            group_results[name] = {"n": count, "status": status, "reason": reason, "metrics": metrics}
            observed["segmentAvailabilityViolations"] += (metrics is not None) != (segments[name] >= floor)
        decisions[policy.id] = [[record.id, pair[1]] for record, pair in zip(records, paired, strict=True)]
        results.append({"id": policy.id, "approveBelowPpm": policy.approval, "declineAtOrAbovePpm": policy.decline,
                        "overall": overall, "segments": group_results})
    criteria = {}
    for name, spec in thresholds.items():
        if spec["operator"] != "eq":
            raise ValueError("unsupported criterion operator")
        criteria[name] = {"observed": observed[name], "expected": spec["threshold"],
                          "status": "passed" if observed[name] == spec["threshold"] else "failed"}
    return {
        "population": {"n": len(records), "scoreUnavailableN": sum(r.probability_ppm is None for r in records),
                       "thinFileN": sum(r.thin_file for r in records), "forcedReviewN": sum(r.requires_review for r in records)},
        "policies": results, "criteria": criteria,
        "decisionMapSha256": sha256(json.dumps(decisions, sort_keys=True, separators=(",", ":")).encode()).hexdigest(),
        "status": "passed" if all(row["status"] == "passed" for row in criteria.values()) else "failed",
    }


def git(*args: str) -> bytes:
    return subprocess.check_output(["git", *args], cwd=HERE)


def registered_revision(plan: Path, population: Path) -> str:
    revision = git("log", "-1", "--format=%H", "--diff-filter=A", "--", str(plan)).decode().strip()
    if not revision:
        raise ValueError("study plan has no registration commit")
    project = Path(git("rev-parse", "--show-toplevel").decode().strip())
    for path in (plan, population):
        if git("show", f"{revision}:{path.relative_to(project)}") != path.read_bytes():
            raise ValueError("study plan or population differs from registered bytes")
    return revision


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", type=Path, required=True, help="New path for the immutable attempt")
    args = parser.parse_args()
    if args.output.exists() or git("status", "--porcelain"):
        parser.error("use a fresh output path from a clean committed tree")
    plan = json.loads(PLAN.read_bytes())
    population = PLAN.parent / plan["population"]["file"]
    registration = registered_revision(PLAN, population)
    records = load_decisions(population.read_bytes(), plan["population"])
    result = evaluate(plan, records)
    result.update({
        "studyId": plan["studyId"], "version": plan["version"], "attemptId": plan["attemptId"],
        "modelReference": plan["modelReference"], "baselinePolicyId": plan["baselinePolicyId"],
        "registrationRevision": registration, "sourceRevision": git("rev-parse", "HEAD").decode().strip(),
        "protocolSha256": sha256(PLAN.read_bytes()).hexdigest(), "populationSha256": plan["population"]["sha256"],
        "runnerSha256": sha256(Path(__file__).read_bytes()).hexdigest(),
        "environment": {"python": platform.python_version(), "platform": platform.system(), "architecture": platform.machine()},
        "method": plan["measurement"]["metrics"], "dataRights": plan["population"]["rights"],
        "uncertainty": None, "uncertaintyReason": plan["measurement"]["uncertainty"],
        "unmeasured": plan["measurement"]["unmeasured"],
    })
    with args.output.open("x", encoding="utf-8") as handle:
        json.dump(result, handle, sort_keys=True, indent=2)
        handle.write("\n")
    return 0 if result["status"] == "passed" else 1


if __name__ == "__main__":
    raise SystemExit(main())
