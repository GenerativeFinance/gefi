"""Optional CI adapter for the existing, frozen public GF-M66 benchmark.

This is job evidence, not a model registry or shared result-admission service.
Ordinary PR tests never invoke performance sampling. No speed/RSS pass threshold.
"""
from __future__ import annotations

import hashlib
import json
import os
from pathlib import Path
import sys
import uuid


PROFILES = {
    "gfm66-exact-clock-benchmark-v1": {
        "script": "evaluation/hft_exact_clock_benchmark.py",
        "scriptSha256": "18125d8875ccc99ece7b6d11ff7a04aa48f6aa604e4d12f942fa2785321704af",
        "protocol": "evaluation/protocols/gfm66-exact-clock-benchmark-v1.json",
        "protocolSha256": "ec83ce34f4b96d808c16a8827cb3fbf78e771ee8b7fa00c6f1b0432fc705c322",
        "producer": "l2-replay-exact-clock-1.0.0",
        "clockMode": "canonical_decimal_strings_ns",
    },
}


def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def run_profile(name, enabled, *, root, results, execute, identity):
    if name not in PROFILES:
        raise ValueError(f"unknown benchmark profile: {name}")
    profile = PROFILES[name]
    directory = results / "benchmarks" / name / uuid.uuid4().hex
    directory.mkdir(parents=True, exist_ok=False)
    artifact = directory / "report.json"
    receipt = {
        "lane": "benchmark", "profile": name, "profileBinding": profile, **identity(),
        "invocationId": directory.name,
        "workflow": {key: os.environ.get(variable) for key, variable in
                     (("repository", "GITHUB_REPOSITORY"), ("ref", "GITHUB_REF"), ("sha", "GITHUB_SHA"),
                      ("runId", "GITHUB_RUN_ID"), ("runAttempt", "GITHUB_RUN_ATTEMPT"))},
        "enabled": enabled, "status": "not_run", "executionStatus": "skipped",
        "measurementStatus": "unmeasured", "empiricalStatus": "not_run",
        "reason": "Benchmark not explicitly enabled; no measurement process was invoked.",
        "performance": None, "artifact": None, "exit_code": None, "verification_exit_code": None,
        "thresholds": None,
        "limitations": ["Public synthetic whole-adapter host diagnostics only; no venue latency or predictive claim.",
                        "No throughput/RSS threshold or ordinary PR dependency; different environment classes are not pooled.",
                        "Native benchmark evidence is not authorized durable model/result admission."],
    }
    code = 0
    try:
        for field in ("script", "protocol"):
            if digest(root / profile[field]) != profile[field + "Sha256"]:
                raise ValueError(f"benchmark {field} bytes do not match the pinned profile")
        protocol = json.loads((root / profile["protocol"]).read_bytes())
        receipt["workload"] = {"inputEvents": protocol["criteria"]["messageCount"],
                               "samples": len(protocol["population"]["sampleBlocks"]) * len(protocol["population"]["sampleOffsetsNs"]),
                               "observationDelays": len(protocol["population"]["observationDelaysNs"]),
                               "sampleDelayRows": protocol["criteria"]["sampleDelayRows"]}
        receipt["bounds"] = {"runWallSeconds": protocol["computeBounds"]["totalWallSeconds"],
                             "verificationWallSeconds": protocol["computeBounds"]["totalWallSeconds"],
                             "childWallSeconds": protocol["computeBounds"]["childWallSeconds"]}
        if enabled:
            receipt.update(status="failed", executionStatus="failed", reason="Benchmark process did not retain verified evidence.")
            command = [sys.executable, profile["script"]]
            code, _ = execute([*command, "--out", str(artifact)], cwd=root, timeout=receipt["bounds"]["runWallSeconds"])
            receipt["exit_code"] = code
            if artifact.is_file():
                receipt["artifact"] = {"path": str(artifact.relative_to(results)), "sha256": digest(artifact),
                                       "bytes": artifact.stat().st_size}
            if code != 0:
                raise ValueError(f"benchmark command exited {code}; no performance accepted")
            if receipt["artifact"] is None:
                raise ValueError("benchmark exited zero without a retained artifact")
            verification, _ = execute([*command, "--verify", str(artifact)], cwd=root,
                                      timeout=receipt["bounds"]["verificationWallSeconds"])
            receipt["verification_exit_code"] = verification
            if verification != 0:
                raise ValueError("retained benchmark verification failed")
            # The pinned verifier checks the entire replay, criteria, timing
            # arithmetic, all subprocess output digests, and positive RSS/time.
            report = json.loads(artifact.read_bytes())
            if report["protocolSha256"] != profile["protocolSha256"] or report["status"] != "passed":
                raise ValueError("benchmark result does not match the selected profile")
            if digest(artifact) != receipt["artifact"]["sha256"]:
                raise ValueError("benchmark artifact changed during verification")
            receipt.update(status="passed", executionStatus="completed", measurementStatus="measured",
                           reason="Pinned synthetic replay and retained measurement arithmetic verified; no speed/RSS threshold applied.",
                           performance=report["performance"], criterionOutcomes=report["criterionOutcomes"])
    except (OSError, ValueError, KeyError, TypeError) as error:
        code = code or 1
        receipt.update(status="failed", executionStatus="failed", reason=str(error))
    (directory / "summary.json").write_text(json.dumps(receipt, indent=2) + "\n")
    results.mkdir(parents=True, exist_ok=True)
    (results / "benchmark.json").write_text(json.dumps(receipt, indent=2) + "\n")
    # Every invocation has a new immutable directory; the top-level file is only
    # the latest job index, and never replaces #815's historical benchmark.
    if os.environ.get("GITHUB_STEP_SUMMARY"):
        with Path(os.environ["GITHUB_STEP_SUMMARY"]).open("a") as target:
            target.write(f"### HFT benchmark · {name}\n\nExecution: **{receipt['executionStatus']}**. "
                         f"Measurements: **{receipt['measurementStatus']}**.\n\n{receipt['reason']}\n\n"
                         "Empirical GF-M66: **not_run**. Host timings are not venue latency or a PR speed requirement.\n")
    print(json.dumps(receipt, indent=2))
    return code
