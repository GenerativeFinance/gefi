"""Execute only the precommitted GF-M67 policy fixture; never the walk-forward scorer."""
from copy import deepcopy
from hashlib import sha256
import argparse
import json
import math
from pathlib import Path
import platform
import subprocess

from gefi_quant.multifactor_ranking import multifactor_ranking

HERE = Path(__file__).resolve().parent
FIXTURE = HERE / "fixtures/gfm67-contribution-policy.json"
PRODUCER = HERE.parent / "services/quant-engine/gefi_quant/multifactor_ranking.py"


def path_value(document, path):
    for key in path.split("."):
        document = document[int(key)] if isinstance(document, list) else document[key]
    return document


def validate(expected, output, tolerance):
    checks = []
    for path, value in expected.items():
        actual = path_value(output, path)
        match = (math.isclose(actual, value, rel_tol=0, abs_tol=tolerance)
                 if type(value) is float else actual == value)
        checks.append({"path": path, "expected": value, "observed": actual, "matches": match})
    return checks


def execute_fixture():
    fixture = json.loads(FIXTURE.read_text())
    cases = []
    for variant in fixture["variants"]:
        request = deepcopy(fixture["baseInput"])
        request["policy"]["missingPolicy"] = variant["missingPolicy"]
        before = deepcopy(request)
        output = multifactor_ranking(request)
        checks = validate(variant["expected"], output, fixture["absoluteTolerance"])
        if not all(c["matches"] for c in checks) or request != before:
            raise AssertionError("Independent factor policy reference mismatch")
        cases.append({"id": variant["id"], "input": request, "observed": output,
                      "checks": checks, "inputUnchanged": request == before})
    return {"schemaVersion": "gefi.gfm67-policy-observed.v1",
            "scope": fixture["scope"], "status": "passed", "experimentStatus": "not_run",
            "fixtureSha256": sha256(FIXTURE.read_bytes()).hexdigest(),
            "producerSha256": sha256(PRODUCER.read_bytes()).hexdigest(),
            "reference": fixture["reference"], "absoluteTolerance": fixture["absoluteTolerance"],
            "cases": cases, "matchedChecks": sum(len(c["checks"]) for c in cases)}


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--out", type=Path, required=True)
    args = parser.parse_args()
    report = execute_fixture()
    report.update(sourceRevision=subprocess.check_output(["git", "rev-parse", "HEAD"], cwd=HERE, text=True).strip(),
                  sourceTreeDirty=bool(subprocess.check_output(["git", "status", "--porcelain"], cwd=HERE, text=True)),
                  runnerSha256=sha256(Path(__file__).read_bytes()).hexdigest(),
                  python=platform.python_version(), environment=platform.platform())
    args.out.parent.mkdir(parents=True, exist_ok=True)
    with args.out.open("x") as target:
        json.dump(report, target, indent=2, sort_keys=True, allow_nan=False)
        target.write("\n")


if __name__ == "__main__":
    main()
