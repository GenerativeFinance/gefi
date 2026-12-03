"""Record frozen analytic/boundary reference metrics, not a GF-M20 run."""

import json, math, subprocess, sys, time
from pathlib import Path
from gefi_quant.real_options import real_options

root = Path(__file__).parents[1]
protocol = json.loads((root / "real-options-reference-protocol.json").read_text())
case = json.loads(Path(__file__).with_name("real-options-fixtures.json").read_text())[
    "cases"
][0]["input"]
case.update(
    assetValueMinor="100",
    annualRiskFreeRatePpm=50000,
    annualVolatilityPpm=200000,
    exercisePolicy="terminal_only",
)
normal = lambda z: (1 + math.erf(z / math.sqrt(2))) / 2
oracle = 100 * normal(0.35) - 100 * math.exp(-0.05) * normal(0.15)
rows = []
previous = math.inf
for steps, limit in protocol["analyticCall"]["stepAbsoluteErrorLimitsMinor"].items():
    case["steps"] = int(steps)
    started = time.perf_counter()
    result = real_options(case)
    elapsed = time.perf_counter() - started
    error = abs(result["optionValueMinor"] - oracle)
    assert error < limit and error < previous
    previous = error
    rows.append(
        {
            "steps": int(steps),
            "expectedClosedFormMinor": oracle,
            "observedOptionMinor": result["optionValueMinor"],
            "absoluteErrorMinor": error,
            "frozenErrorLimitMinor": limit,
            "executionWallSeconds": elapsed,
        }
    )
case.update(
    action="abandon",
    exerciseCostMinor="0",
    salvageMinor="100",
    exercisePolicy="every_lattice_step",
)
boundaries = []
for steps in protocol["abandonBoundary"]["steps"]:
    case["steps"] = steps
    result = real_options(case)
    boundary = result["decisionBoundary"][1]["maximumExerciseStateMinor"]
    boundaries.append(
        {
            "steps": steps,
            "midpointMaximumExerciseStateMinor": boundary,
            "optionValueMinor": result["optionValueMinor"],
            "restrictedPolicyMinor": result["restrictedPolicyValueMinor"],
        }
    )
width = max(x["midpointMaximumExerciseStateMinor"] for x in boundaries) - min(
    x["midpointMaximumExerciseStateMinor"] for x in boundaries
)
assert (
    width
    < protocol["abandonBoundary"]["maximumPairwiseExerciseBoundaryDifferenceMinor"]
)
output = {
    "scope": "partial_synthetic_numerical_reference",
    "experimentStatus": "not_run",
    "status": "passed",
    "sourceRevision": subprocess.check_output(
        ["git", "rev-parse", "HEAD"], text=True
    ).strip(),
    "pythonVersion": sys.version,
    "protocol": protocol,
    "analyticConvergence": rows,
    "boundaryRefinement": boundaries,
    "observedBoundaryWidthMinor": width,
    "rng": "none_deterministic_lattice",
    "limitations": [
        "not calibrated project volatility",
        "risk-neutral spanning assumption unvalidated",
        "not predictive or investment utility evidence",
        "full-workload proof unsupported",
    ],
}
Path(__file__).with_name("real-options-reference-observed.json").write_text(
    json.dumps(output, indent=2, allow_nan=False) + "\n"
)
print(json.dumps({"analyticConvergence": rows, "boundaryWidthMinor": width}))
