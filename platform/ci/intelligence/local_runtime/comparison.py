"""Matched comparison of existing INT-09 receipts for a predeclared mock study."""

from . import budget, qualification, runtime
from .common import HEX64, REVISION, Refusal, digest, require_str

PLAN_SCHEMA = "gefi.intel-local.matched-plan.v1"
RECEIPT_SCHEMA = "gefi.intel-local.matched-receipt.v1"
ARMS = ("shared_base", "shared_retrieval", "shared_adapter", "specialist")
COMPLETE = {"correct", "incorrect"}


def validate_plan(raw, suite):
    keys = {"schema", "source_revision", "suite_digest", "runtime", "hardware_digest",
            "profile_digest", "budget_limits", "tool_task_ids", "arms"}
    if not isinstance(raw, dict) or set(raw) != keys or raw["schema"] != PLAN_SCHEMA:
        raise Refusal("matched_plan_malformed")
    require_str(raw["source_revision"], "matched_source_revision", REVISION)
    require_str(raw["hardware_digest"], "matched_hardware_digest", HEX64)
    require_str(raw["profile_digest"], "matched_profile_digest", HEX64)
    runtime.validate_spec(raw["runtime"])
    allowance = budget.InferenceBudget(raw["budget_limits"])
    if not {"calls", "tokens", "simulated_us"}.issubset(allowance.limits):
        raise Refusal("matched_budget_missing_dimension")
    if raw["suite_digest"] != qualification.suite_digest(suite):
        raise Refusal("matched_suite_mismatch")
    tools = raw["tool_task_ids"]
    all_ids = {task["task_id"] for task in suite["tasks"]}
    if (not isinstance(tools, list) or not tools or any(not isinstance(i, str) for i in tools)
            or sorted(set(tools)) != tools or not set(tools) < all_ids):
        raise Refusal("matched_tool_population_invalid")
    arms = raw["arms"]
    if not isinstance(arms, dict) or set(arms) != set(ARMS):
        raise Refusal("matched_arms_mismatch")
    for arm in arms.values():
        if not isinstance(arm, dict) or set(arm) != {"entry", "weights", "library", "adapter", "memory_estimate"}:
            raise Refusal("matched_arm_malformed")
        for key, value in arm.items():
            if key in ("entry", "weights", "memory_estimate") or value is not None:
                require_str(value, f"matched_arm_{key}", HEX64)
    base, retrieval, adapter, specialist = (arms[k] for k in ARMS)
    if (not base["weights"] == retrieval["weights"] == adapter["weights"]
            or not base["entry"] == retrieval["entry"] == adapter["entry"]
            or not base["memory_estimate"] == retrieval["memory_estimate"] == adapter["memory_estimate"]
            or specialist["weights"] == base["weights"] or specialist["entry"] == base["entry"]):
        raise Refusal("matched_weight_assignment_invalid")
    if (base["library"] is not None or not retrieval["library"]
            or not retrieval["library"] == adapter["library"] == specialist["library"]
            or not adapter["adapter"] or any(v["adapter"] is not None for v in (base, retrieval, specialist))):
        raise Refusal("matched_conditioning_assignment_invalid")
    return raw


def _check_arm(plan, identity, name, receipt, tasks):
    if qualification.verify_receipt(receipt):
        raise Refusal(f"matched_receipt_invalid:{name}")
    try:
        if (receipt["source_revision"] != plan["source_revision"]
                or receipt["suite"]["suite_digest"] != plan["suite_digest"]
                or receipt["runtime"] != plan["runtime"] or receipt["hardware_digest"] != plan["hardware_digest"]
                or receipt["budget"]["limits"] != plan["budget_limits"]
                or receipt["entry"]["entry_digest"] != plan["arms"][name]["entry"]
                or receipt["memory_estimate_digest"] != plan["arms"][name]["memory_estimate"]):
            raise Refusal(f"matched_receipt_scope_mismatch:{name}")
        raw_tasks = receipt["tasks"]
        if [(t["task_id"], t["task_digest"]) for t in raw_tasks] != tasks:
            raise Refusal(f"matched_task_population_mismatch:{name}")
        adapter = receipt["adapter"]
        # Refused or pre-contaminated receipts can carry no adapter and must
        # have no scored output. Such a study stays incomplete.
        if adapter is None:
            if any(t["outcome"] != "not_run" for t in raw_tasks):
                raise Refusal(f"matched_unattributed_execution:{name}")
        elif (adapter.get("adapter") != "mock" or adapter.get("inference") != "none"
              or receipt["metrics"]["measurement"] != "simulated"
              or adapter.get("comparison") != {"plan_digest": identity, "arm": name,
                                                "artifacts": plan["arms"][name]}):
            raise Refusal(f"matched_adapter_scope_mismatch:{name}")
        spent = {"calls": 0, "tokens": 0, "simulated_us": 0, "energy_mj": 0}
        for task in raw_tasks:
            if task["outcome"] not in COMPLETE | {"contaminated", "not_run", "budget_exhausted"}:
                raise Refusal(f"matched_task_outcome_invalid:{name}")
            if task["outcome"] in COMPLETE | {"contaminated"}:
                spent["calls"] += 1
                for key, field in (("tokens", "prompt_tokens"), ("tokens", "completion_tokens"),
                                   ("simulated_us", "latency_us"), ("energy_mj", "energy_mj")):
                    value = task[field]
                    if key == "energy_mj" and value is None and key not in plan["budget_limits"]:
                        continue
                    if type(value) is not int or value < 0:
                        raise Refusal(f"matched_task_budget_invalid:{name}")
                    spent[key] += value
        if (receipt["budget"]["spent"] != {k: spent[k] for k in plan["budget_limits"]}
                or any(spent[k] > limit for k, limit in plan["budget_limits"].items())):
            raise Refusal(f"matched_budget_accounting_mismatch:{name}")
        return raw_tasks, adapter is not None
    except (KeyError, TypeError, AttributeError):
        raise Refusal(f"matched_receipt_malformed:{name}") from None


def compare(suite, raw_plan, receipts):
    """Preserve matched arm outcomes and compute simulated metrics without ranking models."""
    suite = qualification.validate_suite(suite)
    plan = validate_plan(raw_plan, suite)
    if not isinstance(receipts, dict) or set(receipts) != set(ARMS):
        raise Refusal("matched_receipt_arms_mismatch")
    identity = digest(PLAN_SCHEMA, plan)
    tasks = [(task["task_id"], qualification.task_digest(task)) for task in suite["tasks"]]
    tool_ids = set(plan["tool_task_ids"])
    rows, outcomes = {}, {}
    fully_matched = True
    for name in ARMS:
        receipt = receipts[name]
        records, attributed = _check_arm(plan, identity, name, receipt, tasks)
        scores = [row["outcome"] == "correct" for row in records]
        fully_matched &= (attributed and receipt["status"] in ("passed", "failed")
                          and receipt["exposure"]["state"] == "attested_clean"
                          and all(row["outcome"] in COMPLETE for row in records))
        outcomes[name] = scores
        scored = [row for row in records if row["outcome"] in COMPLETE]
        duration = sum(r["latency_us"] for r in scored)
        generated = sum(r["completion_tokens"] for r in scored)
        prompt = sum(r["prompt_tokens"] for r in scored)
        rows[name] = {
            "receipt_digest": receipt["receipt_digest"], "outcome": receipt["status"],
            "scored": len(scored), "correct": sum(scores), "total_tasks": len(tasks),
            "tool_correct": sum(score for score, (task_id, _) in zip(scores, tasks) if task_id in tool_ids),
            "tool_tasks": len(tool_ids), "prompt_word_tokens": prompt, "generated_word_tokens": generated,
            "simulated_latency_us": duration if scored else None,
            "simulated_output_tokens_per_second_milli": generated * 10**9 // duration if duration else None,
            "energy_measurement": "unavailable",
        }
    pairs = {}
    if fully_matched:
        for left, right in (("shared_base", "shared_retrieval"), ("shared_retrieval", "shared_adapter"),
                            ("shared_retrieval", "specialist")):
            baseline, treatment = outcomes[left], outcomes[right]
            pairs[f"{left}__{right}"] = {
                "gain": sum(not b and t for b, t in zip(baseline, treatment)),
                "loss": sum(b and not t for b, t in zip(baseline, treatment)),
                "unchanged": sum(b == t for b, t in zip(baseline, treatment)),
            }

    body = {"schema": RECEIPT_SCHEMA, "plan_digest": identity, "source_revision": plan["source_revision"],
            "status": "simulated" if fully_matched else "incomplete", "measurement": "simulated",
            "real_model_ranking": "not_run", "execution_authority": "not_granted",
            "arms": rows, "paired_task_changes": pairs}
    return {**body, "receipt_digest": digest(RECEIPT_SCHEMA, body)}
