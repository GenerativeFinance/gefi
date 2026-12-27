"""Execute the fixed, local discovery-collision regression for merged PR #1701."""

import argparse
from collections import Counter
import io
import json
import os
from pathlib import Path
import platform
import subprocess
import sys
import tarfile
import tempfile

from intelligence import assertions, canonical
from intelligence.repair.history import Target, replay, repair

PLAN = Path(__file__).with_name("fixtures") / "oracle-collision-plan.json"
PATHS = (
    "platform/ci/tests/test_oracle_federation.py",
    "platform/ci/tests/test_oracle_report_reproducibility.py",
    "platform/ci/financial-oracle/federation",
    "platform/ci/financial-oracle/reports",
    "platform/packages/schemas/src/domain/common.ts",
    "platform/packages/schemas/src/domain/manifests.ts",
)
TARGET = Target("python", "python-ci-tests", "oracle-fixture-builder-collision",
                "platform/ci/tests/test_oracle_report_reproducibility.py",
                "FixtureSet.test_committed_fixtures_are_reproduced_byte_for_byte")
MAX_ARCHIVE_BYTES = 2 * 1024 * 1024
MAX_OUTPUT_BYTES = 128 * 1024


def _git(repo, *args):
    return subprocess.run(["git", "-C", str(repo), *args], capture_output=True,
                          check=True, timeout=10).stdout


def _execute(repo, revision, plan):
    archive = _git(repo, "archive", revision, *PATHS)
    if len(archive) > MAX_ARCHIVE_BYTES:
        raise ValueError("replay_archive_too_large")
    observations = []
    with tempfile.TemporaryDirectory(prefix="gefi-oracle-replay-") as directory:
        root = Path(directory)
        with tarfile.open(fileobj=io.BytesIO(archive), mode="r:") as source:
            source.extractall(root, filter="data")
        for order in plan["order"]:
            tests = plan["tests"] if order == "listed" else list(reversed(plan["tests"]))
            result = subprocess.run(
                [sys.executable, "-m", "unittest", "-v", *tests],
                cwd=root / "platform" / "ci",
                env={"PATH": os.defpath, "PYTHONDONTWRITEBYTECODE": "1", "PYTHONIOENCODING": "utf-8"},
                stdin=subprocess.DEVNULL,
                capture_output=True,
                timeout=plan["timeout_seconds"],
                check=False,
            )
            if len(result.stdout) + len(result.stderr) > MAX_OUTPUT_BYTES or result.returncode not in (0, 1):
                raise ValueError("replay_command_unavailable")
            try:
                root_relative = {"relative": "platform/ci", "absolute": str(root / "platform" / "ci")}
                cases = assertions.from_unittest(result.stderr.decode("utf-8"), root_relative)
            except (ValueError, UnicodeError) as error:
                raise ValueError("replay_test_output_invalid") from error
            observed = {
                ".".join((*Path(path).relative_to("platform/ci").with_suffix("").parts, *name)): outcome
                for path, name, outcome in cases
            }
            if set(observed) != set(tests) or len(cases) != len(tests):
                raise ValueError("replay_population_mismatch")
            expected_status = 1 if "failed" in observed.values() else 0
            if result.returncode != expected_status:
                raise ValueError("replay_exit_mismatch")
            observations.append({"order": order, "exit_code": result.returncode,
                                 "outcomes": [{"test": test, "outcome": observed[test]} for test in tests]})
    return observations


def _receipt(revision, observations, fixture, environment, actor):
    outcomes = Counter(row["outcome"] for trial in observations for row in trial["outcomes"])
    counts = {"collected": sum(outcomes.values()), **{key: outcomes[key] for key in ("passed", "failed", "skipped")}}
    return replay(target=TARGET, revision=revision, fixture_sha256=fixture, environment_sha256=environment,
                  evidence_sha256=canonical.digest(observations), executor=actor, counts=counts)


def run(repo, actor):
    plan = json.loads(PLAN.read_bytes())
    if plan["schema"] != "gefi.ci-intel.oracle-collision-replay.v1":
        raise ValueError("replay_plan_invalid")
    merge = _git(repo, "rev-list", "--parents", "-n", "1", plan["merge"]).decode().split()
    if len(merge) != 3 or merge[0] != plan["merge"] or merge[2] != plan["proposal"]:
        raise ValueError("merge_proposal_unverified")
    fixture = canonical.digest(plan)
    environment = {"implementation": sys.implementation.name, "python": platform.python_version(),
                   "os": platform.system(), "machine": platform.machine()}
    before = _execute(repo, plan["before"], plan)
    after = _execute(repo, plan["merge"], plan)
    for stage, observations in (("before", before), ("merge", after)):
        states = ["failed" if row["exit_code"] else "passed" for row in observations]
        if states != plan["expected"][stage]:
            raise ValueError("preregistered_replay_outcome_mismatch")
    old = _receipt(plan["before"], before, fixture, canonical.digest(environment), actor)
    fixed = _receipt(plan["merge"], after, fixture, canonical.digest(environment), actor)
    negative = {"approach": plan["negative_approach"], "revision": plan["before"],
                "state": "unsuccessful_repair", "trial": before[1]}
    record = {"pull_request": plan["pull_request"], "revision": plan["merge"], "record_sha256": canonical.digest(merge)}
    cause = {"category": "module_resolution", "evidence_sha256": canonical.digest({"before": before, "after": after})}
    return {"schema": "gefi.ci-intel.oracle-collision-result.v1", "fixture_sha256": fixture, "environment": environment,
            "before": before, "after": after, "negative_approach": negative,
            "repair": repair(old, candidate_revision=plan["proposal"], author="cursor-agent", after=fixed,
                             merge=record, cause=cause, reviewer=actor)}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--repo", required=True, type=Path)
    parser.add_argument("--reviewer", required=True)
    parser.add_argument("--out", required=True, type=Path)
    args = parser.parse_args()
    try:
        result = run(args.repo, args.reviewer)
        with args.out.open("x", encoding="utf-8") as output:
            json.dump(result, output, indent=2, sort_keys=True)
            output.write("\n")
    except (OSError, subprocess.SubprocessError, tarfile.TarError, ValueError) as error:
        print(f"replay_failed:{type(error).__name__}", file=sys.stderr)
        return 2
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
