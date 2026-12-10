"""GF-M02 numerical output/serialization controls; no empirical study execution."""
from __future__ import annotations
import copy
import hashlib
import json
import platform
import sys
from datetime import datetime, timezone
from fractions import Fraction as F
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "services/quant-engine"))
from gefi_quant.portfolio_optimiser import portfolio_optimiser  # noqa: E402

FIXTURE = ROOT / "evaluation/fixtures/gfm02-result-readback-v1.json"
DECLARATION = ROOT / "services/quant-engine/declarations/portfolio-optimiser-1.0.0.json"
ORIGINAL = {
    "protocols/gfm02-min-variance-v1.json": "87da55dc5e33f811ccc4c29d3f7459e3d7c81ad276127b54879a061aefd61e7a",
    "results/gfm02-min-variance/development-attempt-1.json": "d7dec39116d5dcaba1eefc88454e772c6a4b2efd1809fd3ae71cb54e188c4bfb",
    "results/gfm02-min-variance/final-attempt-1.json": "ad9d5bed23ae15146e6d496f834b9d98b4d05ce56dc37b8d93b0ac239202f9e0",
}


def build(validate_schema=True):
    if not __debug__:
        raise ValueError("assertions_required")
    started = datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")
    spec = json.loads(FIXTURE.read_bytes())
    declaration = json.loads(DECLARATION.read_bytes())
    for path, expected in ORIGINAL.items():
        assert hashlib.sha256((ROOT / "evaluation" / path).read_bytes()).hexdigest() == expected
    final = json.loads((ROOT / "evaluation/results/gfm02-min-variance/final-attempt-1.json").read_bytes())
    for binding in [declaration["producer"], *declaration["producer"]["dependencies"]]:
        assert hashlib.sha256((ROOT / binding["path"]).read_bytes()).hexdigest() == binding["sha256"]
    evidence = declaration["evidence"]
    for path, digest in ((evidence["referenceInput"], evidence["referenceInputSha256"]),
                         (evidence["referenceObservations"], evidence["referenceObservationsSha256"])):
        assert hashlib.sha256((ROOT / path).read_bytes()).hexdigest() == digest
    if validate_schema:
        from jsonschema import Draft202012Validator, FormatChecker
        inputs = Draft202012Validator(declaration["inputSchema"], format_checker=FormatChecker())
        outputs = Draft202012Validator(declaration["outputSchema"], format_checker=FormatChecker())
    rows = []
    for case in spec["cases"]:
        supplied = copy.deepcopy(case["input"])
        before = copy.deepcopy(supplied)
        if validate_schema:
            inputs.validate(supplied)
        observed = json.loads(json.dumps(portfolio_optimiser(supplied), allow_nan=False))
        if validate_schema:
            outputs.validate(observed)
        assert supplied == before
        expected = case["expected"]
        assert observed["computationStatus"] == expected["state"]
        rational = lambda r: F(int(r["numerator"]), int(r["denominator"]))
        if expected["weights"] is None:
            assert observed["weights"] is observed["objective"] is observed["constraintReport"] is None
            assert sum(map(F, supplied["limits"]["upper"])) < 1
        else:
            assert [rational(w["weight"]) for w in observed["weights"]] == list(map(F, expected["weights"]))
            assert [rational(w["exposureMinor"]) for w in observed["weights"]] == list(map(F, expected["exposures"]))
            assert rational(observed["objective"]) == F(expected["objective"])
            assert rational(observed["variance"]) == F(expected["variance"])
            assert rational(observed["budgetResidual"]) == 0
            if "determinant" in expected:
                a, b = supplied["market"]["covariance"]
                assert F(a[0])*F(b[1])-F(a[1])*F(b[0]) == F(expected["determinant"])
        rows.append({**case, "output": observed})
    # Re-execute only the old numerical reference cases, never #679's population.
    # Leave the archived unsupported-assurance record untouched and unexecuted.
    frozen = []
    archive = json.loads((ROOT / evidence["referenceObservations"]).read_bytes())
    for case in archive["cases"]:
        if case["observed"]["computationStatus"] not in ("optimal", "infeasible"):
            continue
        actual = portfolio_optimiser(copy.deepcopy(case["input"]))
        assert actual == case["observed"]
        if validate_schema:
            outputs.validate(actual)
        frozen.append({"id": f'frozen-{case["id"]}', "input": case["input"], "output": actual,
                       "expected": {"state": actual["computationStatus"]}})
    return {"scope": spec["scope"], "schemaValidation": "passed" if validate_schema else "not_run_export_only", "startedAt": started,
            "completedAt": datetime.now(timezone.utc).isoformat().replace("+00:00", "Z"),
            "python": sys.version, "platform": platform.platform(),
            "fixtureSha256": hashlib.sha256(FIXTURE.read_bytes()).hexdigest(),
            "declarationSha256": hashlib.sha256(DECLARATION.read_bytes()).hexdigest(),
            "producer": declaration["producer"], "cases": rows, "frozenCases": frozen,
            "preservedOriginal": {"digests": ORIGINAL, "status": final["contract"]["states"]["computation"],
                                  "primary": final["metrics"]["variance-reduction"], "newHoldoutScores": 0}}


if __name__ == "__main__":
    import argparse
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--export-only", action="store_true", help="stdlib producer export for TypeScript's separately validated contract tests")
    args = parser.parse_args()
    print(json.dumps(build(validate_schema=not args.export_only), indent=2, sort_keys=True, allow_nan=False))
