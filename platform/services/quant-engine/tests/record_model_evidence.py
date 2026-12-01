"""Developer-only evidence writer for pure numerical fixtures, not a run registry."""

import argparse
import importlib
import json
import math
from pathlib import Path
import subprocess
import sys
import time


def assert_subset(expected, observed, tolerance):
    if isinstance(expected, dict):
        for key, value in expected.items():
            assert_subset(value, observed[key], tolerance)
    elif isinstance(expected, list):
        assert len(expected) == len(observed)
        for a, b in zip(expected, observed):
            assert_subset(a, b, tolerance)
    elif isinstance(expected, float):
        assert math.isfinite(observed) and abs(expected - observed) <= tolerance
    else:
        assert expected == observed, (expected, observed)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("module")
    parser.add_argument("function")
    parser.add_argument("fixtures")
    parser.add_argument("output")
    parser.add_argument("--float-tolerance", type=float, default=0)
    args = parser.parse_args()
    if not args.module.startswith("gefi_quant.") or args.function.startswith("_"):
        raise ValueError("expected a public pure numerical function")
    function = getattr(importlib.import_module(args.module), args.function)
    fixtures = json.loads(Path(args.fixtures).read_text())
    if not fixtures["cases"]:
        raise ValueError("no numerical cases collected")
    rows = []
    for case in fixtures["cases"]:
        started = time.perf_counter()
        observed = function(case["input"])
        elapsed = time.perf_counter() - started
        assert_subset(case["expected"], observed, args.float_tolerance)
        rows.append({**case, "observed": observed, "executionWallSeconds": elapsed})
    output = {
        "scope": "partial_numerical_fixture_evidence",
        "status": "passed",
        "experimentStatus": "not_run",
        "sourceRevision": subprocess.check_output(
            ["git", "rev-parse", "HEAD"], text=True
        ).strip(),
        "pythonVersion": sys.version,
        "floatAbsoluteTolerance": args.float_tolerance,
        "moneyToleranceMinor": "0",
        "cases": rows,
    }
    Path(args.output).write_text(json.dumps(output, indent=2, allow_nan=False) + "\n")


if __name__ == "__main__":
    main()
