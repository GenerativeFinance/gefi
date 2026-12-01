"""Execute public accountant reference fixtures and return existing v1 Evidence."""
import argparse
from dataclasses import asdict
import hashlib
import importlib.metadata
import json
from pathlib import Path
import platform
import re
import sys
import subprocess
import time
import tracemalloc

from . import ACCOUNTANT, CapabilityUnavailable, Exposure, GaussianPolicy, account, require_production_release
from .reference import analytic_gaussian_epsilon, basic_rdp_epsilon, clip_public_fixture, rdp_curve

# Reuse the accepted wire validator; this command publishes no new service DTO.
sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "contracts"))
from gefi_contracts import VERSION, validate  # noqa: E402


def run_reference(source_revision):
    if re.fullmatch(r"[0-9a-f]{40}", source_revision) is None:
        raise ValueError("source revision must be a full lowercase Git SHA")
    cases = []
    for multipliers in ([], [1.0], [2.0], [3.0], [1.0, 2.0], [2.0] * 10):
        exposures = [Exposure(f"release-{i}", "synthetic-public", f"model-{i % 2}", hashlib.sha256(f"public-fixture-{i}".encode()).hexdigest(), GaussianPolicy(1, sigma, 2, 3)) for i, sigma in enumerate(multipliers)]
        result = account("synthetic-public", exposures, 1e-5)
        oracle = rdp_curve(multipliers)
        analytic = analytic_gaussian_epsilon(multipliers, 1e-5)
        basic = basic_rdp_epsilon(multipliers, 1e-5)
        if any(abs(a - b) > 1e-10 * max(1, abs(b)) for a, b in zip(result.rdp, oracle)) or not analytic - 1e-10 <= result.epsilon <= basic + 1e-10:
            raise RuntimeError("independent reference comparison failed")
        # Warm accounting-only measurements: exclude imports and oracle evaluation.
        timings = []
        tracemalloc.start()
        for _ in range(3):
            start = time.perf_counter_ns()
            account("synthetic-public", exposures, 1e-5)
            timings.append((time.perf_counter_ns() - start) / 1e6)
        _, peak = tracemalloc.get_traced_memory()
        tracemalloc.stop()
        cases.append({"noiseMultipliers": multipliers, "result": asdict(result), "independentRdp": oracle, "analyticGaussianEpsilonLowerBound": analytic, "basicRdpEpsilonUpperBound": basic, "warmAccountingMilliseconds": timings, "pythonTracedPeakBytes": peak})
    try:
        require_production_release()
    except CapabilityUnavailable as exc:
        production = {"status": "blocked", "reason": str(exc)}
    else:
        raise RuntimeError("production capability unexpectedly available")
    evidence = validate("Evidence", {"schemaVersion": VERSION, "runId": "accountant-64-public-reference", "status": "passed", "sourceRevision": source_revision, "reason": "Public accountant reference cases passed; production release is blocked pending an enforced sampler and protected participant boundary; the owner must separately enforce complete durable disclosure history. No private training, noise generation or proof was executed."})
    dependencies = {name: importlib.metadata.version(name) for name in ("dp-accounting", "absl-py", "attrs", "dm-tree", "mpmath", "numpy", "scipy", "wrapt", "jsonschema", "jsonschema-specifications", "referencing", "rpds-py", "typing-extensions")}
    report = {"testedSourceRevision": source_revision, "accountant": ACCOUNTANT, "runtime": {"python": platform.python_version(), "platform": platform.platform(), "machine": platform.machine()}, "dependencies": dependencies, "scope": "Conditional ideal Gaussian accounting; public synthetic fixtures only", "productionRelease": production, "cases": cases, "publicClippingFixture": {"input": [3, 4], "clipNorm": 1, "output": clip_public_fixture([3, 4], GaussianPolicy(1, 2, 2, 3))}, "measurementLimits": "Three warm calls per named fixture; Python traced allocations only, not total RSS, transport, native memory or model/proof performance. Host load is uncontrolled."}
    return evidence, report


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source-revision", required=True)
    parser.add_argument("--out", type=Path, required=True)
    args = parser.parse_args()
    repository = Path(__file__).resolve().parents[4]
    head = subprocess.check_output(["git", "rev-parse", "HEAD"], cwd=repository, text=True).strip()
    if args.source_revision != head:
        raise ValueError("source revision does not match the checked-out HEAD")
    changes = subprocess.check_output(["git", "status", "--porcelain", "--untracked-files=all", "--", "platform/services/privacy-accountant"], cwd=repository, text=True)
    if any("/evidence/" not in line for line in changes.splitlines()):
        raise ValueError("commit accountant source, tests and requirements before recording evidence")
    evidence, report = run_reference(args.source_revision)
    args.out.mkdir(parents=True, exist_ok=True)
    for name, value in (("validation-evidence.json", evidence), ("reference-results.json", report)):
        (args.out / name).write_text(json.dumps(value, indent=2, allow_nan=False) + "\n")
    print(json.dumps(evidence, allow_nan=False))


if __name__ == "__main__":
    main()
