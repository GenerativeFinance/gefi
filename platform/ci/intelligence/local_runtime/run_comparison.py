"""Run the pinned synthetic matched study without installed models or tools."""

import argparse
import hashlib
import json
from pathlib import Path
import platform
import resource
import sys
import time

from . import budget, comparison, hardware, qualification, registry, runtime
from .common import Refusal, digest

FIXTURES = Path(__file__).with_name("fixtures")
CASE = FIXTURES / "suites/synthetic-financial-comparison.json"
RUNTIME = {"schema": runtime.SCHEMA, "kind": "llama_cpp", "version": "comparison-mock-1",
           "backend": "cpu", "offline": True}
PROFILE = {"schema": budget.PROFILE_SCHEMA, "source": "assumed", "pool": "system", "context_tokens": 96,
           "concurrency": 1, "kv_bytes_per_element": 2, "runtime_fixed_bytes": 0,
           "per_sequence_scratch_bytes": 0, "os_reserve_bytes": 0}
MOCK_US_PER_WORD = 1000


def _read(path):
    return json.loads(path.read_text())


class FixtureAdapter(runtime.MockAdapter):
    def __init__(self, snapshot, responses, conditioning, attribution):
        super().__init__(RUNTIME, snapshot, us_per_token=MOCK_US_PER_WORD, responses=responses,
                         max_context_tokens=PROFILE["context_tokens"])
        self.conditioning = conditioning
        self.attribution = attribution

    def describe(self):
        return {**super().describe(), "comparison": self.attribution}

    def generate(self, request):
        return super().generate({**request, "prompt": self.conditioning + request["prompt"]})


def execute(source_revision, observed_at):
    fixture = _read(CASE)
    suite = qualification.validate_suite(fixture["suite"])
    snapshot = hardware.validate_snapshot(_read(FIXTURES / "hardware/linux-cpu-16g.json"))
    shared = registry.validate_entry(_read(FIXTURES / "models/synthetic-dense-8b-q4.json"))
    specialist = registry.validate_entry({
        **shared, "model_id": "synthetic-specialist-8b-q4", "revision": "c" * 40,
        "weights": [{**w, "sha256": digest("specialist-mock-weight-id", w)} for w in shared["weights"]],
    })
    library = digest("financial-comparison-library/v1", fixture["library"])
    adapter_fixture = digest("financial-comparison-adapter/v1", fixture["adapter_fixture"])
    plan = {"schema": comparison.PLAN_SCHEMA, "source_revision": source_revision,
            "suite_digest": qualification.suite_digest(suite), "runtime": RUNTIME,
            "hardware_digest": hardware.snapshot_digest(snapshot),
            "profile_digest": digest(budget.PROFILE_SCHEMA, PROFILE),
            "budget_limits": fixture["budget_limits"], "tool_task_ids": fixture["tool_task_ids"],
            "arms": {}}
    for name in comparison.ARMS:
        model = specialist if name == "specialist" else shared
        plan["arms"][name] = {
            "entry": registry.entry_digest(model), "weights": registry.weight_digest(model),
            "memory_estimate": budget.estimate(model, snapshot, PROFILE)["estimate_digest"],
            "library": None if name == "shared_base" else library,
            "adapter": adapter_fixture if name == "shared_adapter" else None,
        }
    comparison.validate_plan(plan, suite)
    plan_digest = digest(comparison.PLAN_SCHEMA, plan)
    receipts = {}
    for name in comparison.ARMS:
        model = specialist if name == "specialist" else shared
        conditioning = "" if name == "shared_base" else " ".join(fixture["library"]) + "\n"
        if name == "shared_adapter":
            conditioning += fixture["adapter_fixture"] + "\n"
        # Bound the complete, predetermined workload before any mock call.
        request_limits = [len((conditioning + t["prompt"]).split()) + suite["max_tokens_per_task"]
                          for t in suite["tasks"]]
        if max(request_limits) > PROFILE["context_tokens"]:
            raise Refusal("matched_fixture_exceeds_context")
        limits = budget.InferenceBudget(plan["budget_limits"])
        for tokens in request_limits:
            limits.charge(tokens=tokens, simulated_us=tokens * MOCK_US_PER_WORD)
        script = fixture["scripted_errors"][name]
        answers = {hashlib.sha256((conditioning + t["prompt"]).encode()).hexdigest():
                   script.get(t["task_id"], t["expected"]) for t in suite["tasks"]}
        adapter = FixtureAdapter(snapshot, answers, conditioning,
                                 {"plan_digest": plan_digest, "arm": name, "artifacts": plan["arms"][name]})
        exposure = {"schema": qualification.EXPOSURE_SCHEMA, "entry_digest": registry.entry_digest(model),
                    "attested_by": "synthetic-fixture-declaration", "exposed_digests": []}
        receipts[name] = qualification.qualify(
            suite=suite, entry=model, hardware=snapshot, runtime_spec=RUNTIME, profile=PROFILE,
            adapter=adapter, budget_limits=plan["budget_limits"], exposure=exposure,
            source_revision=source_revision, observed_at=observed_at)
    return {"fixture_sha256": hashlib.sha256(CASE.read_bytes()).hexdigest(), "plan": plan,
            "receipts": receipts, "comparison": comparison.compare(suite, plan, receipts)}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source-revision", required=True)
    parser.add_argument("--observed-at", required=True)
    parser.add_argument("--output", type=Path, required=True)
    args = parser.parse_args()
    started_wall, started_cpu = time.perf_counter_ns(), time.process_time_ns()
    report = execute(args.source_revision, args.observed_at)
    usage = resource.getrusage(resource.RUSAGE_SELF)
    report["harness_observation"] = {
        "scope": "python_mock_harness_only", "python": platform.python_version(),
        "os": platform.system(), "arch": platform.machine(),
        "wall_ns": time.perf_counter_ns() - started_wall, "cpu_ns": time.process_time_ns() - started_cpu,
        "process_peak_rss_bytes": usage.ru_maxrss * (1 if sys.platform == "darwin" else 1024),
        "energy_mj": None,
    }
    with args.output.open("x", encoding="utf-8") as output:
        json.dump(report, output, indent=2, sort_keys=True)
        output.write("\n")


if __name__ == "__main__":
    main()
