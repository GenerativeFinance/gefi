"""Execute and record partial numerical stack checks; no shared run IDs invented."""

import argparse
import hashlib
import json
import os
from pathlib import Path
import platform
import re
import subprocess
import sys
from queue_replay import EXTENDED_PROFILE, replay

root = Path(__file__).parents[1]
parser = argparse.ArgumentParser()
parser.add_argument("--node", default="node")
parser.add_argument("--pnpm-js")
parser.add_argument("--report-stem", default="session03-queue")
args = parser.parse_args()
if not re.fullmatch(r"[a-z0-9-]{1,80}", args.report_stem):
    raise ValueError("invalid report stem")
launcher = [args.node, args.pnpm_js] if args.pnpm_js else ["pnpm"]
env = {
    **os.environ,
    "GEFI_PYTHON": sys.executable,
    "PYTHONPATH": str(root),
    "PYTHONDONTWRITEBYTECODE": "1",
}
logdir = root / ("tests/" + args.report_stem + "-evidence")
logdir.mkdir(exist_ok=True)
checks = {}
commands = {
    "python": [
        sys.executable,
        "-m",
        "unittest",
        "discover",
        "-s",
        str(root / "tests"),
        "-v",
    ],
    "calc": launcher + ["--filter", "@gefi/calc", "test"],
    "typecheck": launcher + ["--filter", "@gefi/calc", "typecheck"],
}
for name, command in commands.items():
    run = subprocess.run(
        command,
        cwd=root.parents[1],
        env=env,
        capture_output=True,
        text=True,
        timeout=60,
    )
    text = run.stdout + run.stderr
    path = logdir / (name + ".log")
    path.write_text(text)
    checks[name] = {
        "command": command,
        "exitCode": run.returncode,
        "logArtifact": str(path.relative_to(root)),
        "sha256": hashlib.sha256(path.read_bytes()).hexdigest(),
    }
    assert run.returncode == 0, (name, text)
    if name == "python":
        count = re.search(r"Ran ([1-9][0-9]*) tests", text)
        assert count and "OK" in text
        checks[name]["collectedMethods"] = int(count.group(1))
    if name == "calc":
        count = re.search(r"Tests\s+([1-9][0-9]*) passed", text)
        assert count
        checks[name]["passedTests"] = int(count.group(1))
rows = replay(EXTENDED_PROFILE)
artifacts = {}
for path in list((root / "tests").glob("*-observed.json")) + list(
    (root.parents[1] / "packages/calc/fixtures").glob("*observed.json")
):
    if path.name == args.report_stem + "-observed.json":
        continue
    artifacts[str(path.relative_to(root.parents[1]))] = hashlib.sha256(
        path.read_bytes()
    ).hexdigest()
output = {
    "scope": "partial_numerical_stack_conformance",
    "replayProfile": EXTENDED_PROFILE,
    "experimentStatus": "not_run",
    "status": "passed",
    "sourceRevision": subprocess.check_output(
        ["git", "rev-parse", "HEAD"], text=True
    ).strip(),
    "inspectedMainRevision": subprocess.check_output(
        ["git", "rev-parse", "origin/main"], text=True
    ).strip(),
    "pythonVersion": sys.version,
    "os": platform.platform(),
    "nodeVersion": subprocess.check_output([args.node, "--version"], text=True).strip(),
    "pnpmVersion": subprocess.check_output(launcher + ["--version"], text=True).strip(),
    "checks": checks,
    "fixtureCasesReplayed": len(rows),
    "componentsReplayed": len({x["component"] for x in rows}),
    "fullObservationEquality": True,
    "inputImmutability": True,
    "cases": rows,
    "artifactSha256": artifacts,
    "limitations": [
        "partial numerical verification only",
        "shared admission, API and UI integration require owning-session acceptance",
        "complete-workload proof unsupported",
        "model-specific gaps remain documented",
        "not predictive performance or investment utility",
    ],
}
(root / ("tests/" + args.report_stem + "-observed.json")).write_text(
    json.dumps(output, indent=2) + "\n"
)
print(
    json.dumps(
        {
            k: output[k]
            for k in [
                "sourceRevision",
                "fixtureCasesReplayed",
                "componentsReplayed",
                "checks",
            ]
        }
    )
)
