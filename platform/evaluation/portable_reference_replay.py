"""Opt-in float portability check for two frozen reference profiles."""

import argparse
from copy import deepcopy
from hashlib import sha256
import json
from math import isfinite, ulp
from pathlib import Path
import platform
import subprocess
import sys

from frozen_owner_study import STUDIES, execute

ROOT = Path(__file__).resolve().parents[2]
POLICY_VERSION = "portable-floating-replay-v1"
PROFILES = {
    "fund-pme-2026-12-04": {
        "inputs": "e9df56db88e6bbdb7d97843b8c00ab2c4f348b58ce86d5b12a3cf9973eb3d292",
        "observed": "bfbcf1956356540bc2863edcbab947f22df5b29e02ff443ded190ed77112cf4c",
        "paths": {
            ("flat-index-equals-tvpi", ("net", "directAlpha", "directAlphaContinuous")): "log1p",
        },
    },
    "stat-arb-deterministic-2026-12-04": {
        "inputs": "4977215e8c1529c065bc836cde7a1c2e9327bd260d1be718020f9cd0eb5d8c15",
        "observed": "87f9027c27d4c77dc665a5942da63b7665f46cedbb838a537a6ec3bcad246473",
        "paths": {
            ("delisting_forced_exit_all_names", ("folds", 0, "fits", "a2", "pValueMeanReversion")): "normal_cdf",
            ("delisting_forced_exit_all_names", ("folds", 0, "fits", "a4", "pValueMeanReversion")): "normal_cdf",
        },
    },
}


def json_value(value):
    return json.dumps(value, sort_keys=True, separators=(",", ":"), allow_nan=False)


def path_parent(observation, path):
    parent = observation
    for segment in path[:-1]:
        parent = parent[segment]
    return parent


def compare_observations(profile, archived, fresh):
    """Apply declared bounds to finite floats, then require all other JSON values to match."""
    if [row["id"] for row in fresh] != [row["id"] for row in archived]:
        raise ValueError("portable replay population differs")
    if len({row["id"] for row in archived}) != len(archived):
        raise ValueError("portable replay population contains duplicates")
    exact = json_value(archived) == json_value(fresh)
    normalized = deepcopy(fresh)
    rows = {row["id"]: row["observed"] for row in normalized}
    original = {row["id"]: row["observed"] for row in archived}
    comparisons = []
    for (case, path), operation in PROFILES[profile]["paths"].items():
        archived_value = path_parent(original[case], path)[path[-1]]
        parent = path_parent(rows[case], path)
        observed = parent[path[-1]]
        if any(type(value) is not float or not isfinite(value) for value in (archived_value, observed)):
            raise ValueError("portable replay requires finite binary64 values")
        # log1p returns a rounded rate. The CDF adds 1 to erf before halving,
        # so use the absolute precision of the intermediate unit-scale value.
        if operation == "normal_cdf" and not all(0 <= value <= 1 for value in (archived_value, observed)):
            raise ValueError("portable replay probability outside [0, 1]")
        tolerance = 4 * ulp(archived_value if operation == "log1p" else 1.0)
        delta = observed - archived_value
        dotted = ".".join(map(str, path))
        if abs(delta) > tolerance:
            raise ValueError(f"portable replay tolerance exceeded for {case}/{dotted}")
        comparisons.append({"caseId": case, "path": dotted, "operation": operation, "archived": archived_value,
                            "observed": observed, "observedMinusArchived": delta, "absoluteTolerance": tolerance})
        parent[path[-1]] = archived_value
    if json_value(archived) != json_value(normalized):
        raise ValueError("portable replay changed an observation outside the declared paths")
    return exact, comparisons


def run_profile(profile):
    policy = PROFILES[profile]
    inputs, archive = ((STUDIES / f"{profile}-{name}.json").read_bytes() for name in ("inputs", "observed"))
    if sha256(inputs).hexdigest() != policy["inputs"] or sha256(archive).hexdigest() != policy["observed"]:
        raise ValueError("portable replay archive or input identity changed")
    retained = json.loads(archive)
    if retained["status"] != "passed" or retained["inputSha256"] != policy["inputs"]:
        raise ValueError("portable replay archive was not a passing run on its inputs")
    fresh = execute(json.loads(inputs))
    exact, comparisons = compare_observations(profile, retained["cases"], fresh)
    return {"profile": profile, "inputSha256": policy["inputs"], "archivedObservationsSha256": policy["observed"],
            "archivedSourceRevision": retained["sourceRevision"], "exactArchiveMatched": exact,
            "comparisons": comparisons, "observations": fresh}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", required=True, type=Path)
    args = parser.parse_args()

    def git(*argv):
        return subprocess.check_output(["git", *argv], cwd=ROOT, text=True).strip()

    source = git("rev-parse", "HEAD")
    if git("status", "--porcelain"):
        raise ValueError("portable replay requires a clean source checkout")
    results = [run_profile(profile) for profile in PROFILES]
    if git("status", "--porcelain") or git("rev-parse", "HEAD") != source:
        raise ValueError("source changed during portable replay")
    with args.output.open("x") as stream:
        json.dump({"policyVersion": POLICY_VERSION, "scope": "public_synthetic_portable_fixture_replay",
                   "status": "passed", "sourceRevision": source,
                   "runtime": {"python": sys.version, "os": platform.platform(), "libc": list(platform.libc_ver())},
                   "results": results}, stream, indent=2, allow_nan=False)
        stream.write("\n")


if __name__ == "__main__":
    main()
