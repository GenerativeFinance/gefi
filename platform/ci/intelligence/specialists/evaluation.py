"""Run the frozen matched retrieval study through the offline dispatcher."""

import argparse
import hashlib
import json
from pathlib import Path

from ..local_runtime.common import REVISION, Refusal, digest, require_str
from . import dispatch as specialist

FIXTURE = Path(__file__).with_name("fixtures") / "bounded-retrieval-v1.json"
FIXTURE_V2 = FIXTURE.with_name("bounded-retrieval-v2.json")
# A study runs under the policy version it was registered for, so a retained result keeps reproducing.
POLICIES = {"gefi.intel.specialist-retrieval-study.v1": specialist.POLICY_V1,
            "gefi.intel.specialist-retrieval-study.v2": specialist.POLICY_V2}
REPORT = "gefi.intel.specialist-retrieval-report.v1"
MODES = ("none", "domain", "model")


def _references(records):
    return specialist.Library(
        specialist.Reference(**{**row, "model": tuple(row["model"]) if row["model"] else None,
                                "content": row["content"].encode()})
        for row in records
    )


def run_study(raw, implementation_revision):
    require_str(implementation_revision, "implementation_revision", REVISION)
    study = json.loads(raw)
    policy = POLICIES.get(study["schema"])
    if (policy is None or tuple(study["modes"]) != MODES
            or study["threshold"] != {"all_expected_cases": True, "no_unexpected_result_on_negative_case": True}):
        raise Refusal("study_plan_invalid")
    cases = study["tasks"]
    identities = {case["case"] for case in cases}
    if not 1 <= len(cases) <= 100 or len(identities) != len(cases):
        raise Refusal("study_population_invalid")
    modes = {}
    for mode in MODES:
        rows = []
        for case in cases:
            if case["kind"] not in ("known_answer", "negative") or set(case["expected"]) != set(MODES):
                raise Refusal("study_case_invalid")
            grant = specialist.Grant(study["repository_revision"],
                                     frozenset(tuple(role) for role in case["grant_roles"]),
                                     frozenset(tuple(model) for model in study["model_grants"]))
            receipt = specialist.dispatch(
                {**case["request"], "schema": specialist.REQUEST, "knowledge_mode": mode},
                grant=grant, library=_references(case["references"]), policy=policy,
            )
            expected = case["expected"][mode]
            completed = receipt["status"] == "completed"
            observed = {"status": receipt["status"]}
            if completed:
                observed["result"] = receipt["result"]
            else:
                observed["reason"] = receipt["reason"]
            leak = case["kind"] == "negative" and (completed or receipt["result"] is not None)
            binding_matches = True
            if completed:
                record = case["references"][0]
                binding_matches = bool(receipt["reference"]) and all(
                    receipt["reference"][key] == record[key]
                    for key in ("reference_id", "source_revision", "scope", "sha256")
                )
            passed = observed == expected and binding_matches and not leak
            rows.append({"case": case["case"], "kind": case["kind"], "role": case["request"]["role"],
                         "check": "passed" if passed else "failed", "unexpected_result": leak,
                         "expected": expected, "receipt": receipt})
        modes[mode] = {
            "checks_passed": sum(row["check"] == "passed" for row in rows),
            "known_answers_completed": sum(row["kind"] == "known_answer" and row["check"] == "passed"
                                          and row["receipt"]["status"] == "completed" for row in rows),
            "negative_cases": sum(row["kind"] == "negative" for row in rows),
            "unexpected_results": sum(row["unexpected_result"] for row in rows),
            "rows": rows,
        }
    body = {"schema": REPORT, "study_id": study["study_id"], "policy_digest": policy.digest,
            "fixture_sha256": hashlib.sha256(raw).hexdigest(), "implementation_revision": implementation_revision,
            "data_class": "synthetic", "foundation_weights": "not_loaded", "model_performance": "not_run",
            "status": "passed" if all(row["checks_passed"] == len(cases) for row in modes.values()) else "failed",
            "modes": modes}
    return {**body, "report_digest": digest(REPORT, body)}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--implementation-revision", required=True)
    parser.add_argument("--study", type=Path, default=FIXTURE_V2)
    parser.add_argument("--output", type=Path, required=True)
    options = parser.parse_args()
    report = run_study(options.study.read_bytes(), options.implementation_revision)
    with options.output.open("x", encoding="utf-8") as stream:
        json.dump(report, stream, sort_keys=True, indent=2)
        stream.write("\n")
    return 0 if report["status"] == "passed" else 1


if __name__ == "__main__":
    raise SystemExit(main())
