"""Fixed-budget model qualification harness and benchmark receipts (GEFI-INT-09.04, #1650).

`qualify(...)` runs one pinned suite against one registered model, through one adapter, under one fixed budget:

1. **Preconditions.** The runtime must be compatible with the machine and the model format, and the memory estimate
   must fit. Otherwise the result is `refused` and no task runs.
2. **Contamination.** It is checked before running and while running:
   - an exposure attestation lists the suite digest or a task digest → `contaminated`, and no task runs;
   - a suite canary appears in any output → `contaminated`, and the run stops. This includes an output the budget
     could not pay for: its task stays `budget_exhausted` and unscored, and the leak is still reported;
   - no attestation for this entry → the run continues, but the result can be no better than `inconclusive`.
3. **Fixed order and budget.** Tasks run in `task_id` order with the suite seed. A task whose cost would cross the
   budget makes the result `failed` with `budget_exhausted:<dimension>`; the remaining tasks are `not_run`.
4. **Score.** Exact match after trimming whitespace, in thousandths. `passed` needs at least the suite threshold.

Latency and energy come from the adapter and are recorded with its `measurement` label. The only adapter today is
`MockAdapter`, so every receipt says `simulated`, and the registry refuses to route on it. Energy is `null` with `energy: "unavailable"` unless every task reported it.

The receipt binds the source revision, an `observed_at` time supplied by the caller, the entry digest, the hardware
digest, the runtime spec, the capability receipt, the memory estimate, the suite digest, the budget, the exposure
attestation and every task outcome. With the same inputs it is byte-identical. `verify_receipt` recomputes the digest
and re-derives the score and every status from the recorded reasons, exposure, budget and task outcomes. `registry_qualification(receipt)` gives the
`qualification` value that `Registry.route_decision` (#1648) accepts.
"""
import hashlib
import re

from .common import HEX64, IDENT, REVISION, Refusal, digest, require_int, require_str
from . import budget as budget_mod
from . import hardware as hw
from . import registry
from . import runtime

SUITE_SCHEMA = "gefi.intel-local.qualification-suite.v1"
TASK_DOMAIN = "gefi.intel-local.qualification-task.v1"
CONTENT_DOMAIN = "gefi.intel-local.qualification-task-content.v1"
EXPOSURE_SCHEMA = "gefi.intel-local.exposure-attestation.v1"
RECEIPT_SCHEMA = "gefi.intel-local.benchmark-receipt.v1"
CANARY = re.compile(r"^GEFI-CANARY-[a-f0-9]{16,64}$")
TIMESTAMP = re.compile(r"^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$")
STATUSES = ("passed", "failed", "inconclusive", "contaminated", "refused")


def validate_suite(raw):
    if not isinstance(raw, dict) or raw.get("schema") != SUITE_SCHEMA:
        raise Refusal("suite_malformed:schema")
    extra = sorted(set(raw) - {"schema", "suite_id", "version", "seed", "max_tokens_per_task", "pass_threshold_milli",
                               "canaries", "tasks"})
    if extra:
        raise Refusal(f"suite_malformed:unknown_field:{extra[0]}")
    out = {"schema": SUITE_SCHEMA, "suite_id": require_str(raw.get("suite_id"), "suite_malformed:suite_id", IDENT),
           "version": require_str(raw.get("version"), "suite_malformed:version", IDENT),
           "seed": require_int(raw.get("seed"), "suite_malformed:seed", 0),
           "max_tokens_per_task": require_int(raw.get("max_tokens_per_task"), "suite_malformed:max_tokens_per_task", 1),
           "pass_threshold_milli": require_int(raw.get("pass_threshold_milli"), "suite_malformed:pass_threshold_milli", 1)}
    if out["pass_threshold_milli"] > 1000:
        raise Refusal("suite_malformed:pass_threshold_milli_invalid")
    canaries = raw.get("canaries")
    if not isinstance(canaries, list) or not canaries or not all(isinstance(c, str) and CANARY.fullmatch(c) for c in canaries):
        raise Refusal("suite_malformed:canaries")
    out["canaries"] = sorted(set(canaries))
    tasks = raw.get("tasks")
    if not isinstance(tasks, list) or not tasks:
        raise Refusal("suite_malformed:tasks")
    seen, cleaned = set(), []
    for index, task in enumerate(tasks):
        if not isinstance(task, dict) or set(task) != {"task_id", "prompt", "expected"}:
            raise Refusal(f"suite_malformed:tasks[{index}]")
        task_id = require_str(task["task_id"], f"suite_malformed:tasks[{index}].task_id", IDENT)
        if task_id in seen:
            raise Refusal(f"suite_malformed:duplicate_task:{task_id}")
        seen.add(task_id)
        cleaned.append({"task_id": task_id, "prompt": require_str(task["prompt"], f"suite_malformed:tasks[{index}].prompt"),
                        "expected": require_str(task["expected"], f"suite_malformed:tasks[{index}].expected")})
    out["tasks"] = sorted(cleaned, key=lambda t: t["task_id"])
    return out


def suite_digest(suite):
    return digest(SUITE_SCHEMA, validate_suite(suite))


def task_digest(task):
    return digest(TASK_DOMAIN, {key: task[key] for key in ("task_id", "prompt", "expected")})


def content_digest(task):
    """A task without its id, so that renaming an exposed task does not make it look new."""
    return digest(CONTENT_DOMAIN, {key: task[key] for key in ("prompt", "expected")})


def _exposure(raw, entry_digest, suite):
    """Return (state, attestation_digest, reasons). Missing or foreign attestations never count as clean."""
    if raw is None:
        return "unattested", None, ["exposure_unattested"]
    if not isinstance(raw, dict) or raw.get("schema") != EXPOSURE_SCHEMA:
        raise Refusal("exposure_attestation_malformed:schema")
    require_str(raw.get("attested_by"), "exposure_attestation_malformed:attested_by")
    exposed = raw.get("exposed_digests")
    if not isinstance(exposed, list) or not all(isinstance(d, str) and HEX64.fullmatch(d) for d in exposed):
        raise Refusal("exposure_attestation_malformed:exposed_digests")
    attestation = digest(EXPOSURE_SCHEMA, raw)
    if raw.get("entry_digest") != entry_digest:
        return "unattested", attestation, ["exposure_attestation_not_for_this_entry"]
    hits = []
    if suite_digest(suite) in exposed:
        hits.append("suite_exposed")
    hits += [f"task_exposed:{t['task_id']}" for t in suite["tasks"] if task_digest(t) in exposed or content_digest(t) in exposed]
    return ("contaminated" if hits else "attested_clean"), attestation, hits


def _status(*, refused, contaminated, exhausted, unattested, correct_milli, threshold):
    if refused:
        return "refused"
    if contaminated:
        return "contaminated"
    if exhausted or correct_milli < threshold:
        return "failed"
    return "inconclusive" if unattested else "passed"


def qualify(*, suite, entry, hardware, runtime_spec, profile, adapter, budget_limits, exposure, source_revision, observed_at):
    suite = validate_suite(suite)
    model = registry.validate_entry(entry)
    snapshot = hw.validate_snapshot(hardware)
    spec = runtime.validate_spec(runtime_spec)
    require_str(source_revision, "source_revision", REVISION)
    require_str(observed_at, "observed_at", TIMESTAMP)
    allowance = budget_mod.InferenceBudget(budget_limits)
    this_entry = registry.entry_digest(model)

    reasons = []
    capability = runtime.capability_receipt(spec, snapshot, model["format"], source_revision)
    if capability["status"] != "compatible":
        reasons.append("runtime_incompatible:" + ",".join(capability["reasons"]))
    memory = budget_mod.estimate(model, snapshot, profile)
    if memory["status"] != "fits":
        reasons.append("insufficient_memory")
    refused = bool(reasons)
    exposure_state, attestation, exposure_reasons = _exposure(exposure, this_entry, suite)
    reasons += exposure_reasons
    contaminated = exposure_state == "contaminated"

    results, exhausted, measurement, energy_values = [], None, None, []
    runnable = not refused and not contaminated
    if runnable:
        if adapter.describe().get("runtime") != spec:
            raise Refusal("adapter_runtime_mismatch")
        adapter.load({"weight_digest": registry.weight_digest(model), "format": model["format"]})
        measurement = adapter.describe().get("measurement")
    for task in suite["tasks"]:
        record = {"task_id": task["task_id"], "task_digest": task_digest(task)}
        if not runnable or exhausted or contaminated:
            results.append({**record, "outcome": "not_run"})
            continue
        output = adapter.generate({"prompt": task["prompt"], "max_tokens": suite["max_tokens_per_task"], "seed": suite["seed"]})
        text = output["text"]
        leaked = any(canary in text for canary in suite["canaries"])
        try:
            allowance.charge(tokens=output["prompt_tokens"] + output["completion_tokens"],
                             simulated_us=output["latency_us"], energy_mj=output.get("energy_mj"))
        except Refusal as refusal:
            exhausted = refusal.reason
            reasons.append(refusal.reason)
            results.append({**record, "outcome": "budget_exhausted"})
            if leaked:
                contaminated = True
                reasons.append(f"canary_emitted:{task['task_id']}")
            continue
        record.update(output_sha256=hashlib.sha256(text.encode()).hexdigest(), prompt_tokens=output["prompt_tokens"],
                      completion_tokens=output["completion_tokens"], latency_us=output["latency_us"],
                      energy_mj=output.get("energy_mj"))
        energy_values.append(output.get("energy_mj"))
        if leaked:
            contaminated = True
            reasons.append(f"canary_emitted:{task['task_id']}")
            results.append({**record, "outcome": "contaminated"})
            continue
        results.append({**record, "outcome": "correct" if text.strip() == task["expected"].strip() else "incorrect"})

    correct = sum(1 for r in results if r["outcome"] == "correct")
    correct_milli = correct * 1000 // len(results)
    status = _status(refused=refused, contaminated=contaminated, exhausted=exhausted,
                     unattested=exposure_state == "unattested", correct_milli=correct_milli,
                     threshold=suite["pass_threshold_milli"])
    ran = [r for r in results if "latency_us" in r]
    energy_known = bool(ran) and all(value is not None for value in energy_values)
    body = {
        "schema": RECEIPT_SCHEMA, "status": status, "reasons": reasons,
        "source_revision": source_revision, "observed_at": observed_at,
        "entry": {"model_id": model["model_id"], "revision": model["revision"], "entry_digest": this_entry},
        "hardware_digest": hw.snapshot_digest(snapshot), "runtime": spec,
        "adapter": adapter.describe() if runnable else None,
        "capability_receipt_digest": capability["receipt_digest"], "memory_estimate_digest": memory["estimate_digest"],
        "suite": {"suite_id": suite["suite_id"], "version": suite["version"], "suite_digest": digest(SUITE_SCHEMA, suite),
                  "seed": suite["seed"], "pass_threshold_milli": suite["pass_threshold_milli"], "task_count": len(results)},
        "exposure": {"state": exposure_state, "attestation_digest": attestation},
        "budget": allowance.record(),
        "tasks": results,
        "score": {"correct": correct, "correct_milli": correct_milli},
        "metrics": {"measurement": measurement, "tokens": sum(r["prompt_tokens"] + r["completion_tokens"] for r in ran),
                    "latency_us_total": sum(r["latency_us"] for r in ran),
                    "latency_us_max": max((r["latency_us"] for r in ran), default=0),
                    "energy": "reported" if energy_known else "unavailable",
                    "energy_mj_total": sum(energy_values) if energy_known else None},
    }
    return {**body, "receipt_digest": digest(RECEIPT_SCHEMA, body)}


def _derived_status(receipt):
    """The only status the rest of the receipt supports, or None when its parts contradict each other."""
    reasons, outcomes = receipt["reasons"], [task["outcome"] for task in receipt["tasks"]]
    adapter, measurement = receipt["adapter"], receipt["metrics"]["measurement"]
    refused = any(r == "insufficient_memory" or r.startswith("runtime_incompatible:") for r in reasons)
    exposed = receipt["exposure"]["state"] == "contaminated"
    leaked = "contaminated" in outcomes or any(r.startswith("canary_emitted:") for r in reasons)
    exhausted = receipt["budget"]["exhausted"] is not None or "budget_exhausted" in outcomes
    ran = any(outcome != "not_run" for outcome in outcomes)
    if (len(outcomes) != receipt["suite"]["task_count"]
            or set(outcomes) - {"correct", "incorrect", "contaminated", "budget_exhausted", "not_run"}
            or (adapter is None) != (refused or exposed)
            or measurement != (adapter["measurement"] if adapter else None)
            or (adapter is None and ran) or (adapter is not None and not ran)
            or ("not_run" in outcomes and not (refused or exposed or leaked or exhausted))):
        return None
    return _status(refused=refused, contaminated=exposed or leaked, exhausted=exhausted,
                   unattested=receipt["exposure"]["state"] != "attested_clean",
                   correct_milli=receipt["score"]["correct_milli"], threshold=receipt["suite"]["pass_threshold_milli"])


def verify_receipt(receipt):
    """Return a list of problems; empty means the digest and the derived score and status agree."""
    if not isinstance(receipt, dict) or receipt.get("schema") != RECEIPT_SCHEMA:
        return ["receipt_malformed:schema"]
    body = {k: v for k, v in receipt.items() if k != "receipt_digest"}
    try:
        problems = [] if digest(RECEIPT_SCHEMA, body) == receipt.get("receipt_digest") else ["receipt_digest_mismatch"]
        tasks = receipt["tasks"]
        correct = sum(1 for t in tasks if t["outcome"] == "correct")
        if receipt["score"] != {"correct": correct, "correct_milli": correct * 1000 // len(tasks)}:
            problems.append("score_inconsistent")
        if receipt["status"] not in STATUSES:
            problems.append("status_unknown")
        elif receipt["status"] != _derived_status(receipt):
            problems.append("status_inconsistent")
    except (AttributeError, KeyError, TypeError, ZeroDivisionError):
        return ["receipt_malformed"]
    return problems


def registry_qualification(receipt):
    problems = verify_receipt(receipt)
    if problems:
        raise Refusal("receipt_invalid:" + ",".join(problems))
    return {"status": receipt["status"], "entry_digest": receipt["entry"]["entry_digest"],
            "measurement": receipt["metrics"]["measurement"]}
