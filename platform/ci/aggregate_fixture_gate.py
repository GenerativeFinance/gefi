"""Counted genuine-tier check of the pinned upstream aggregate reference fixture (#78).

Runs `services/secure-aggregation/research/run_fixture.py` against the upstream checkout that
`prepare_native.py` already pinned, and writes a counted result. This is a single-process fixture:
every role runs in one native process on fixed public synthetic inputs. It is not a network,
separated-process or production result, and it adds no claim beyond the fixture's own report.

A missing release binary, a failed native run or any difference from the independent reference
fails the check. Nothing is skipped.
"""
import argparse
import hashlib
import importlib.util
import json
from pathlib import Path
import platform
import subprocess
import sys

RUNNER_ROOT = Path(__file__).resolve().parents[1]
FIXTURE = RUNNER_ROOT / "services/secure-aggregation/research/run_fixture.py"
BINARY = "target/release/fzkml-aggregate-demo"
SCOPE = ("single-process fixture: upstream protected scalar fixture with all roles in one native process; "
         "public synthetic inputs only; no network, separated-process, privacy or production acceptance")


def load_fixture(path=FIXTURE):
    spec = importlib.util.spec_from_file_location("aggregate_research_fixture", path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def counted(status):
    return {"collected": 1, "passed": int(status == "passed"), "failed": int(status != "passed"), "skipped": 0}


def evidence_defects(measurements, fixture, binary_sha256, report_sha256):
    """Name every way the runner's measurements contradict what this gate read or recomputed itself.

    The runner's exit code and reference comparison were the only facts checked, so measurements that claimed a
    failed native exit, other binary or report bytes, different local updates or a wider scope still passed.
    """
    updates, expected = fixture.independent_reference()
    if not measurements:
        return ["measurements_missing"]
    code = measurements.get("nativeExitCode")
    facts = (("expected_reference_mismatch", measurements.get("expected") == expected),
             ("upstream_revision_mismatch", measurements.get("upstreamRevision") == fixture.PIN),
             ("inner_exit_code_not_zero", type(code) is int and code == 0),
             ("binary_sha256_mismatch", measurements.get("binarySha256") == binary_sha256),
             ("report_sha256_mismatch", measurements.get("reportSha256") == report_sha256),
             # json.dumps keeps 10 and 10.0 apart, as the reference comparison does for the report.
             ("independent_updates_mismatch", json.dumps(measurements.get("independentLocalUpdates")) == json.dumps(updates)),
             ("scope_claim_mismatch:transport", measurements.get("transport") == "not exercised"),
             ("scope_claim_mismatch:productionAcceptance", measurements.get("productionAcceptance") == "unavailable"))
    return [name for name, holds in facts if not holds]


def check(upstream, output, fixture_path=FIXTURE, timeout=360):
    """Return (check, evidence). Every path that does not reach an exact reference match is not passed."""
    fixture = load_fixture(fixture_path)
    name = "aggregate-reference-fixture"
    if not (upstream / BINARY).is_file():
        return {"name": name, "status": "blocked", "counts": counted("blocked"),
                "reason": "pinned fzkml-aggregate-demo release binary is missing; build it with --locked first"}, {}
    if output.exists():
        return {"name": name, "status": "failed", "counts": counted("failed"),
                "reason": "fixture output must be fresh; previous attempts are retained"}, {}
    try:
        result = subprocess.run([sys.executable, str(fixture_path), "--upstream", str(upstream), "--output", str(output)],
                                text=True, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, timeout=timeout)
    except subprocess.TimeoutExpired:
        return {"name": name, "status": "failed", "counts": counted("failed"), "reason": "fixture wall deadline exceeded"}, {}
    print(result.stdout, end="", flush=True)
    _, expected = fixture.independent_reference()
    try:
        retained = (output / "stdout.json").read_bytes()
        report = json.loads(retained)
    except (OSError, ValueError):
        retained = report = None
    # Recomputed here from the retained native report, so a mismatch names its values even when the runner stopped.
    mismatches = fixture.reference_mismatches(report, expected) if report is not None else None
    measurements_path = output / "measurements.json"
    measurements = json.loads(measurements_path.read_text()) if measurements_path.is_file() else {}
    if not isinstance(measurements, dict):
        measurements = {}
    # Both digests are taken here from the bytes on disk, not from the runner's account of them.
    defects = evidence_defects(measurements, fixture, hashlib.sha256((upstream / BINARY).read_bytes()).hexdigest(),
                               hashlib.sha256(retained).hexdigest() if retained is not None else None)
    passed = result.returncode == 0 and mismatches == [] and not defects
    entry = {"name": name, "status": "passed" if passed else "failed", "counts": counted("passed" if passed else "failed"),
             "exit_code": result.returncode, "expected": expected, "mismatches": mismatches, "scope": SCOPE}
    if report is None:
        entry["reason"] = "no native report was retained"
    elif result.returncode:
        entry["reason"] = f"fixture_exit_code:{result.returncode}"
    elif mismatches:
        entry["reason"] = "independent_reference_mismatch"
    elif defects:
        entry["reason"] = defects[0]
    if defects:
        entry["rejected"] = defects
    evidence = {key: measurements[key] for key in ("upstreamRevision", "binarySha256", "reportSha256", "nativeExitCode",
                                                    "independentLocalUpdates", "transport", "productionAcceptance")
                if key in measurements}
    return entry, evidence


def main():
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--upstream", type=Path, required=True)
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--report", type=Path, default=RUNNER_ROOT / "ci-results/aggregate-fixture.json")
    args = parser.parse_args()
    try:
        entry, evidence = check(args.upstream.resolve(), args.output.resolve())
    except (OSError, ValueError, KeyError, subprocess.SubprocessError) as error:
        entry, evidence = {"name": "aggregate-reference-fixture", "status": "failed", "counts": counted("failed"),
                           "reason": type(error).__name__}, {}
    report = {"lane": "genuine-aggregate-fixture", "scope": SCOPE,
              "revision": subprocess.check_output(["git", "rev-parse", "HEAD"], cwd=RUNNER_ROOT, text=True).strip(),
              "runnerSourceSha256": hashlib.sha256(Path(__file__).read_bytes()).hexdigest(),
              "fixtureSourceSha256": hashlib.sha256(FIXTURE.read_bytes()).hexdigest(),
              "python": platform.python_version(), "checks": [entry], "evidence": evidence,
              "status": "passed" if entry["status"] == "passed" else "failed"}
    args.report.parent.mkdir(parents=True, exist_ok=True)
    args.report.write_text(json.dumps(report, indent=2) + "\n")
    print(json.dumps({key: report[key] for key in ("revision", "status", "checks")}, indent=2))
    return 0 if report["status"] == "passed" else 1


if __name__ == "__main__":
    raise SystemExit(main())
