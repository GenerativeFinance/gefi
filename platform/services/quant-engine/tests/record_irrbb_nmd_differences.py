"""Archive exact per-check differences and reference implementation identities.

Requires the normal reference recorder to have completed first. Reads producer
answers only here, after the independent input/expected specification is frozen.
Never overwrites an existing receipt. Numeric tolerance is identically zero.
"""
from fractions import Fraction as F
import hashlib
import json
from pathlib import Path
import platform
import re
import subprocess
import sys

from irrbb_nmd_reference import FORMULAS, PROFILE

ROOT = Path(__file__).parents[1]
PREFIX = "platform/services/quant-engine/"


def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def compare(expected, observed, path):
    if isinstance(expected, dict) and set(expected) == {"numerator", "denominator"}:
        e, o = (F(int(x["numerator"]), int(x["denominator"])) for x in (expected, observed))
    elif type(expected) is int or isinstance(expected, str) and re.fullmatch(r"-?[0-9]+", expected):
        e, o = F(expected), F(observed)
    elif isinstance(expected, dict):
        assert set(expected) == set(observed), path
        return [row for key, value in expected.items() for row in compare(value, observed[key], f"{path}.{key}")]
    elif isinstance(expected, list):
        assert len(expected) == len(observed), path
        return [row for i, value in enumerate(expected) for row in compare(value, observed[i], f"{path}.{i}")]
    else:
        assert expected == observed, path
        return [{"path": path, "expected": expected, "observed": observed, "exactMatch": True}]
    assert expected == observed and e == o, path
    return [{"path": path, "expected": expected, "observed": observed,
             "difference": {"numerator": str((o-e).numerator), "denominator": str((o-e).denominator)},
             "absoluteTolerance": "0", "exactMatch": True}]


def main():
    folder = ROOT / "tests/reference_studies"
    inputs = folder / (PROFILE + "-inputs.json")
    observed = folder / (PROFILE + "-observed.json")
    archive = json.loads(observed.read_text())
    assert archive["status"] == "passed" and archive["inputSha256"] == digest(inputs)
    repository = subprocess.check_output(["git", "rev-parse", "--show-toplevel"], text=True).strip()
    tree = subprocess.check_output(["git", "ls-tree", "-r", archive["sourceRevision"], "--", PREFIX.rstrip("/")], cwd=repository)
    assert tree and hashlib.sha256(tree).hexdigest() == archive["sourceTreeSha256"], "missing or incorrect source-tree binding"
    differences = []
    for case in archive["cases"]:
        rows = []
        for check in case["checks"]:
            actual = case["observed"]
            for part in check["path"].split("."):
                actual = actual[int(part)] if isinstance(actual, list) else actual[part]
            rows.extend(compare(check["expected"], actual, check["path"]))
        differences.append({"caseId": case["id"], "checks": rows})
    paths = [inputs, observed, Path(__file__), ROOT / "tests/irrbb_nmd_reference.py",
             ROOT / "tests/test_irrbb_nmd_stress.py", ROOT / "tests/reference_study.py",
             ROOT / "tests/record_reference_study.py", ROOT / "gefi_quant/irrbb.py"]
    receipt = {"profile": PROFILE, "scope": "supplemental_NMD_numerical_reference_only", "status": "passed",
               "sourceRevision": archive["sourceRevision"], "baseRevision": "44e1c90a41e55bf68e12483af470c748ded6931d",
               "engine": {"implementation": "Python standard-library fractions.Fraction; built-in exact half-even round",
                          "python": sys.version, "os": platform.platform(), "spreadsheetEngine": "not_used",
                          "excelExecution": "not_run", "libreOfficeExecution": "not_run"},
               "formulaSha256": hashlib.sha256(FORMULAS.encode()).hexdigest(),
               "workingDirectory": "repository_root", "pythonPath": PREFIX.rstrip("/"),
               "commands": [[sys.executable, PREFIX + "tests/irrbb_nmd_reference.py"],
                            [sys.executable, PREFIX + "tests/record_reference_study.py", PROFILE, "--pattern", "test_irrbb_nmd_stress.py"], archive["command"],
                            [sys.executable, PREFIX + "tests/record_irrbb_nmd_differences.py"]],
               "artifacts": [{"path": str(p.relative_to(ROOT)), "sha256": digest(p)} for p in paths],
               "caseCount": len(differences), "numericComparisons": sum("difference" in r for c in differences for r in c["checks"]),
               "structuralComparisons": sum("difference" not in r for c in differences for r in c["checks"]),
               "maximumAbsoluteDifference": "0", "absoluteTolerance": "0", "cases": differences}
    # Bind the declared source to every code/input file, not the later receipt commit.
    for p in paths:
        if p == observed:
            continue
        committed = subprocess.check_output(["git", "show", archive["sourceRevision"] + ":" + PREFIX + str(p.relative_to(ROOT))])
        assert hashlib.sha256(committed).hexdigest() == digest(p), str(p)
    target = folder / (PROFILE + "-differences.json")
    with target.open("x") as output:
        output.write(json.dumps(receipt, indent=2, allow_nan=False) + "\n")
    print(json.dumps({k: receipt[k] for k in ("profile", "caseCount", "numericComparisons", "structuralComparisons", "maximumAbsoluteDifference")}))


if __name__ == "__main__":
    main()
