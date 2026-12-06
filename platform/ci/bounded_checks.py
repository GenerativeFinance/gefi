"""Run a bounded Linux/PostgreSQL check and require that it ran exactly its expected cases.

    python ci/bounded_checks.py native-observations [--report ci-results/bounded-native-observations.json]
    python ci/bounded_checks.py transport-coordinator

The scripts already exit non-zero on a failure. A zero exit is not enough: a cargo filter that matches nothing, a
test target compiled out on another OS, or a vitest suite whose `describe.skipIf` fired all exit 0 having run
nothing. This wrapper reads what each part actually ran (cargo's per-target `test result` lines, unittest's `Ran N`
line and the vitest JSON report) and passes only if every part ran its declared number of cases, all passed and
none were skipped or ignored. A part that ran nothing is reported as `not_run`, distinct from `failed`; either
fails the check.
"""
from __future__ import annotations

import argparse
import json
import os
import re
import subprocess
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]

# Expected cases per part. A change to a suite's size changes this table in the same commit.
CHECKS = {
    "native-observations": {
        "script": "scripts/test-native-observations.sh",
        "parts": {
            "rust-observation-ring": {"kind": "cargo", "target": "unittests src/lib.rs", "expected": 1},
            "rust-actual-native-supervisor": {"kind": "cargo", "target": "tests/linux_observation_sequence.rs", "expected": 1},
            "python-normalizer": {"kind": "unittest", "index": 0, "expected": 10},
            # Real-record attribution, and late evidence after lease expiry and worker stop (c838b49e).
            "postgres-native-observations": {"kind": "vitest", "suite": "tests/native-observation-ingestion.integration.ts",
                                             "expected": 2},
        },
    },
    "transport-coordinator": {
        "script": "scripts/test-transport-coordinator.sh",
        "parts": {
            "python-transport-methods": {"kind": "unittest", "index": 0, "expected": 15},
            "postgres-transport-coordinator": {"kind": "vitest", "suite": "tests/transport-coordinator.integration.ts",
                                               "expected": 9},
        },
    },
}

# CI forces colour (CARGO_TERM_COLOR=always): escapes surround cargo's status words.
ANSI = re.compile(r"\x1b\[[0-9;]*[A-Za-z]")
CARGO_RUNNING = re.compile(r"^\s*Running (.+?) \(")
CARGO_RESULT = re.compile(r"^test result: (\w+)\. (\d+) passed; (\d+) failed; (\d+) ignored")
UNITTEST_RAN = re.compile(r"^Ran (\d+) tests? in ")
UNITTEST_END = re.compile(r"^(OK|FAILED)(?: \((.*)\))?$")


def cargo_counts(output: str) -> dict[str, dict]:
    found, target = {}, None
    for line in ANSI.sub("", output).splitlines():
        if m := CARGO_RUNNING.match(line):
            target = m.group(1)
        elif (m := CARGO_RESULT.match(line)) and target:
            passed, failed, ignored = map(int, m.group(2, 3, 4))
            found[target] = {"collected": passed + failed + ignored, "passed": passed, "failed": failed, "skipped": ignored}
            target = None
    return found


def unittest_counts(output: str) -> list[dict]:
    runs, ran = [], None
    for line in ANSI.sub("", output).splitlines():
        if m := UNITTEST_RAN.match(line):
            ran = int(m.group(1))
        elif ran is not None and (m := UNITTEST_END.match(line)):
            detail = dict(item.split("=") for item in (m.group(2) or "").split(", ") if "=" in item)
            failed = int(detail.get("failures", 0)) + int(detail.get("errors", 0))
            skipped = int(detail.get("skipped", 0)) + int(detail.get("expected failures", 0))
            runs.append({"collected": ran, "passed": ran - failed - skipped, "failed": failed, "skipped": skipped})
            ran = None
    return runs


def vitest_counts(path: Path, suite: str) -> dict | None:
    try:
        raw = json.loads(path.read_text())
    except (OSError, ValueError):
        return None
    reports = [r for r in raw.get("testResults", []) if r.get("name", "").endswith("/" + suite)]
    if len(reports) != 1:
        return None
    statuses = [a.get("status") for a in reports[0].get("assertionResults", [])]
    return {"collected": len(statuses), "passed": statuses.count("passed"), "failed": statuses.count("failed"),
            "skipped": len(statuses) - statuses.count("passed") - statuses.count("failed")}


def judge(counts: dict | None, expected: int) -> str:
    if not counts or counts["collected"] == 0 or counts["passed"] == 0 and counts["failed"] == 0:
        return "not_run"
    if counts["failed"]:
        return "failed"
    if counts["skipped"] or counts["passed"] != expected or counts["collected"] != expected:
        return "incomplete"
    return "passed"


def run(name: str, report: Path) -> int:
    check = CHECKS[name]
    with tempfile.TemporaryDirectory(prefix="gefi-bounded-") as directory:
        env = {**os.environ, "GEFI_POSTGRES_REPORT_DIR": directory}
        process = subprocess.run(["bash", check["script"]], cwd=ROOT, env=env, text=True,
                                 stdout=subprocess.PIPE, stderr=subprocess.STDOUT)
        print(process.stdout, end="", flush=True)
        cargo, unittest = cargo_counts(process.stdout), unittest_counts(process.stdout)
        parts = {}
        for part, spec in check["parts"].items():
            if spec["kind"] == "cargo":
                counts = next((c for target, c in cargo.items() if target.startswith(spec["target"])), None)
            elif spec["kind"] == "unittest":
                counts = unittest[spec["index"]] if len(unittest) > spec["index"] else None
            else:
                found = [vitest_counts(path, spec["suite"]) for path in sorted(Path(directory).glob("*.json"))]
                counts = next((c for c in found if c is not None), None)
            parts[part] = {"status": judge(counts, spec["expected"]), "expected": spec["expected"], "counts": counts}
    status = "passed" if process.returncode == 0 and all(p["status"] == "passed" for p in parts.values()) else "failed"
    result = {"check": name, "script": check["script"], "status": status, "exit_code": process.returncode, "parts": parts}
    report.parent.mkdir(parents=True, exist_ok=True)
    report.write_text(json.dumps(result, indent=2) + "\n")
    print(json.dumps(result, indent=2))
    return 0 if status == "passed" else 1


def summary(directory: Path) -> str:
    """Markdown lines for a job summary; a check without a report did not run at this revision."""
    lines = ["### Bounded Linux/PostgreSQL checks"]
    for name in sorted(CHECKS):
        path = directory / f"{name}.json"
        if not path.is_file():
            present = (ROOT / CHECKS[name]["script"]).is_file()
            lines.append(f"- {name}: **{'failed' if present else 'not run'}** (" + ("no report was written"
                         if present else f"`{CHECKS[name]['script']}` is not present at this revision") + ")")
            continue
        report = json.loads(path.read_text())
        parts = ", ".join(f"{part} {value['status']} {(value['counts'] or {}).get('passed', 0)}/{value['expected']}"
                          for part, value in report["parts"].items())
        lines.append(f"- {name}: **{report['status']}** ({parts})")
    return "\n".join(lines)


def main() -> int:
    if sys.argv[1:2] == ["summary"]:
        print(summary(Path(sys.argv[2])))
        return 0
    parser = argparse.ArgumentParser()
    parser.add_argument("check", choices=sorted(CHECKS))
    parser.add_argument("--report", type=Path)
    args = parser.parse_args()
    return run(args.check, args.report or ROOT / "ci-results" / f"bounded-{args.check}.json")


if __name__ == "__main__":
    sys.exit(main())
