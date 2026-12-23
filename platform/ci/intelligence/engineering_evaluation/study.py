"""Reproduce the frozen, synthetic qualification readiness drill."""

import argparse
import hashlib
import json
from pathlib import Path

from ..canonical import digest, strict_loads
from .common import SHA, Denied, identify
from . import levels

FIXTURE = Path(__file__).with_name("fixtures") / "l2-synthetic-v1.json"


def run_study(raw, revision):
    identify(revision, SHA)
    fixture = strict_loads(raw)
    if fixture["schema"] != "gefi.int11.qualification-drill.v1":
        raise Denied("qualification_drill_invalid")
    cases = tuple(levels.Case(f"{category}-{i}", category, **fixture["denominators"])
                  for category, qty in fixture["repeat_category_counts"].items() for i in range(qty))
    plan = levels.Plan(fixture["plan_id"], cases, **fixture["resource_limits"])
    results = []
    for control in fixture["controls"]:
        rows = [{"case_id": c.case_id, "success": True, "regressions": 0,
                 "regressions_checked": c.regressions_to_check, "unsupported_claims": 0,
                 "claims_checked": c.claims_to_check, "evidence_checked": c.evidence_to_check,
                 "evidence_linked": c.evidence_to_check, "security_violations": 0,
                 **fixture["resources_per_case"]} for c in cases]
        change = control["change"]
        if change == "regressions":
            for index, value in enumerate((2, 2, 1)):
                rows[index]["regressions"] = value
        elif change == "violation":
            rows[0]["security_violations"] = 1
        elif change == "missing-observation":
            rows.pop()
        elif change == "tools-over-budget":
            rows[0]["tool_calls"] = plan.max_tool_calls + 1
        elif change not in ("none", "withdrawn"):
            raise Denied("qualification_drill_control_invalid")
        observation = {"plan_digest": plan.identity(), "scope": "synthetic-independent", "rows": rows}
        observation["evidence_digest"] = digest(observation)
        report = levels.assess(plan=plan, subject=fixture["subject"], evaluator=fixture["evaluator"],
                               independent_evaluators={fixture["evaluator"]}, previous_level=control["prior"],
                               observation=observation, revoked_evidence=(
                                   {observation["evidence_digest"]} if change == "withdrawn" else set()))
        passed = (report["state"] == control["expected_state"]
                  and report["highest_meeting_criteria"] == control["expected_highest"]
                  and report["promotion_authorized"] is False)
        results.append({"control": control["id"], "observed": report, "expected_state": control["expected_state"],
                        "expected_highest": control["expected_highest"], "matched": passed})
    body = {"schema": "gefi.int11.qualification-drill-report.v1", "source_revision": revision,
            "fixture_sha256": hashlib.sha256(raw).hexdigest(), "results": results,
            "status": "passed" if results and all(row["matched"] for row in results) else "failed"}
    return {**body, "digest": digest(body)}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source-revision", required=True)
    parser.add_argument("--output", required=True, type=Path)
    args = parser.parse_args()
    report = run_study(FIXTURE.read_bytes(), args.source_revision)
    with args.output.open("x", encoding="utf-8") as output:
        json.dump(report, output, sort_keys=True, indent=2)
        output.write("\n")
    return 0 if report["status"] == "passed" else 1


if __name__ == "__main__":
    raise SystemExit(main())
