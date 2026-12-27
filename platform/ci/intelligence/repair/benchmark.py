"""Compare a recency baseline with receipt-aware retrieval on fixed synthetic held-out cases."""

import argparse
import json
from pathlib import Path

from intelligence import canonical
from intelligence.repair.history import Target, repair, replay
from intelligence.repair.retrieval import retrieve

PLAN = Path(__file__).with_name("fixtures") / "benchmark-plan.json"
REVISION = "1" * 40
STALE_REVISION = "2" * 40
TARGET = Target("python", "python-ci-tests", "synthetic-check", "platform/ci/synthetic.py", "frozen_check")
OTHER = Target("python", "python-ci-tests", "other-check", TARGET.path, "other_check")


def _locator(revision, target):
    # The held-out benchmark's virtual source index is entirely synthetic.
    return {"commit": revision, "path": target.path, "symbol": target.symbol}


def _lesson(case, candidate, flavor, applicability):
    target = OTHER if applicability == "other_symbol" else TARGET
    revision = STALE_REVISION if applicability == "stale" else REVISION
    patched = canonical.digest([case, candidate])[:40]

    def evidence(commit, outcome):
        return replay(target=target, revision=commit, fixture_sha256="a" * 64, environment_sha256="b" * 64,
                      evidence_sha256=canonical.digest([case, candidate, commit, outcome]), executor="fixture-replay",
                      counts={"collected": 1, "passed": int(outcome == "passed"),
                              "failed": int(outcome == "failed"), "skipped": 0})

    before = evidence(revision, "failed")
    extra = {}
    if flavor == "merged":
        extra["merge"] = {"revision": patched, "pull_request": 1, "record_sha256": "c" * 64}
    elif flavor in {"failed", "verified"}:
        extra.update(after=evidence(patched, "passed" if flavor == "verified" else "failed"), reviewer="fixture-review")
    document = repair(before, candidate_revision=patched, author="fixture-author", **extra)
    return {"receipt": document, "locator": _locator(revision, target)}


def evaluate(plan):
    if plan["schema"] != "gefi.ci-intel.repair-benchmark-plan.v1" or plan["budget_candidates"] != 1:
        raise ValueError("benchmark_plan_invalid")
    results = []
    for case in plan["cases"]:
        candidates = case["candidates"]
        lessons = [_lesson(case["id"], *candidate) for candidate in candidates]
        receipt_ids = {lesson["receipt"]["receipt_sha256"]: candidate[0] for lesson, candidate in zip(lessons, candidates, strict=True)}
        excluded = {lesson["receipt"]["receipt_sha256"] for lesson, candidate in zip(lessons, candidates, strict=True)
                    if candidate[2] == "revoked"}
        result = retrieve(lessons, target=TARGET, revision=REVISION, admitted=set(receipt_ids), revoked=excluded,
                          locate=_locator, limit=plan["budget_candidates"])
        results.append({"id": case["id"], "expected": case["expected"], "baseline": candidates[0][0],
                        "receipt_aware": receipt_ids.get(result["correction"]),
                        "known_failed": [candidate[0] for candidate in candidates if candidate[1] == "failed"]})
    measurements = {}
    for method in ("baseline", "receipt_aware"):
        measurements[method] = {
            "correct": sum(row[method] == row["expected"] for row in results),
            "sample_size": len(results),
            "known_failed_suggestion_count": sum(row[method] in row["known_failed"] for row in results),
            "wrong_suggestion_count": sum(row[method] is not None and row[method] != row["expected"] for row in results),
            "unresolved_repair_count": sum(row["expected"] is not None and row[method] != row["expected"] for row in results),
        }
    return {"schema": "gefi.ci-intel.repair-benchmark-result.v1", "plan_sha256": canonical.digest(plan),
            "scope": plan["scope"], "human_resolution_time": plan["human_resolution_time"],
            "measurements": measurements, "cases": results}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--out", required=True, type=Path)
    args = parser.parse_args()
    result = evaluate(json.loads(PLAN.read_bytes()))
    with args.out.open("x", encoding="utf-8") as output:
        json.dump(result, output, indent=2, sort_keys=True)
        output.write("\n")


if __name__ == "__main__":
    main()
