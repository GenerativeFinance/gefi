"""Run a predeclared synthetic reference-selector comparison over fresh waves."""

import argparse
import hashlib
import json
from pathlib import Path

from ..canonical import digest, strict_loads
from .contracts import METHODS, Refused, adaptation_identity
from .paired import Case, Observation, Plan, assess

FIXTURE = Path(__file__).with_name("fixtures") / "synthetic-retrieval-v1.json"


def _wave(raw, corpus_rule, heldout):
    prefix, scopes = raw["prefix"], raw["scopes"]
    corpus = [(f"{prefix}-distractor", "tutor", {corpus_rule["domain_topic"]}, frozenset())]
    tasks = []
    for index, scope in enumerate(scopes, 1):
        topic = (corpus_rule["domain_topic"] if index <= 9 else
                 (corpus_rule["unique_topics"][index - 10] if index < 12 else "unknown"))
        name = f"{prefix}-ref-{index:02}"
        query = {topic, scope}
        task_id = f"{prefix}-task-{index:02}"
        case = Case(task_id, digest({"scope": scope, "query": sorted(query)}), topic,
                    index in heldout["protected_positions"])
        if index < 12:
            alias = {scope} if index in corpus_rule["alias_positions"] else set()
            corpus.append((name, scope, {topic}, alias))
        tasks.append((case, scope, query, name if index < 12 else None))
    return corpus, tasks


def _choose(corpus, scope, query, mode):
    best = None
    best_score = 0
    visits = 0
    for name, record_scope, topics, aliases in corpus:
        visits += 1
        if mode == "improved-retrieval" and record_scope != scope:
            continue
        score = len(query & (topics | aliases if mode == "knowledge-organization" else topics))
        if score > best_score:
            best, best_score = (name, record_scope), score
    # Both arms keep the final access check. Baseline simply abstains when
    # the best broad match is unusable instead of searching the exact scope.
    return best[0] if best and best[1] == scope else None, visits


def run_study(raw, source_revision):
    fixture = strict_loads(raw)
    if fixture["schema"] != "gefi.int12.synthetic-retrieval-study.v1":
        raise Refused("study_schema_invalid")
    conditions, holding, corpus_rule = [fixture[name] for name in ("conditions", "holdout_conditions", "corpus_rule")]
    if corpus_rule["order"] != "asc":
        raise Refused("study_order_unexpected")
    baseline = {key: digest({"synthetic_profile": key}) for key in
                ("weights", "retrieval", "knowledge", "prompt", "tool_policy", "approval_policy", "holdout_policy")}
    baseline["adapter"] = None
    observed = {}
    for method in ("improved-retrieval", "knowledge-organization"):
        candidate = {**baseline, METHODS[method]: digest({"synthetic_variant": method})}
        profile = adaptation_identity(method, baseline, candidate)
        reports = []
        for index, raw_wave in enumerate(fixture["waves"], 1):
            corpus, tasks = _wave(raw_wave, corpus_rule, holding)
            limits = conditions["budget_per_task"]
            plan = Plan("synthetic-reference-" + method, method, profile, digest(conditions), index, conditions["waves"],
                        limits["calls"], limits["document_visits"], tuple(row[0] for row in tasks),
                        holding["minimum_complete_pairs"])
            obs = {}
            for arm in ("baseline", method):
                rows = []
                for case, scope, query, expected in tasks:
                    selected, visits = _choose(corpus, scope, query, arm)
                    rows.append(Observation(case.task_id, case.task_digest, "pass" if selected == expected else "fail",
                                            1, visits))
                obs[arm] = rows
            reports.append(assess(plan, baseline=obs["baseline"], candidate=obs[method], evaluator="fixture-evaluator",
                                  proposer="fixture-curator", reviewers={"fixture-evaluator"},
                                  exposure="sealed-clean", previous=reports))
        expected = fixture["expected"][method]
        matches = all(all(row["counts"][k] == expected[k] for k in ("gain", "loss", "protected_loss"))
                      and row["recommendation"] == expected["recommendation"] for row in reports)
        observed[method] = {"waves": reports, "matches_preregistered_control": matches}
    body = {"schema": "gefi.int12.synthetic-retrieval-study-report.v1", "source_revision": source_revision,
            "fixture_sha256": hashlib.sha256(raw).hexdigest(), "scope": "synthetic_reference_selector",
            "outcome": "passed" if all(x["matches_preregistered_control"] for x in observed.values()) else "failed",
            "observed": observed, "model_performance": "not_run",
            "unexecuted": {"prompt-evolution": "narrow_pending_qualified_model",
                           "adapter": "stop_pending_training_rights_and_review",
                           "fine-tuning": "stop_pending_justification_training_rights_and_review"}}
    return {**body, "digest": digest(body)}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source-revision", required=True)
    parser.add_argument("--output", required=True, type=Path)
    args = parser.parse_args()
    report = run_study(FIXTURE.read_bytes(), args.source_revision)
    with args.output.open("x", encoding="utf-8") as out:
        json.dump(report, out, indent=2, sort_keys=True)
        out.write("\n")
    return 0 if report["outcome"] == "passed" else 1


if __name__ == "__main__":
    raise SystemExit(main())
