"""Test driver: one pass of client.py for packages/db/tests/calculation-jobs.test.ts. Synthetic data only.

With TEST_CALCULATION_IMAGE it uses the real container engine. Without it the same worker program runs as a plain
process, so everything except the container's own limits is exercised. It must never run a real job.
"""
import json
import os
from pathlib import Path
import sys

HERE = Path(__file__).resolve().parent
sys.path[:0] = [str(HERE), str(HERE.parents[1] / "ci/tests")]
import test_calculation_supervisor as base  # noqa: E402

runner = sys.modules["supervisor"] = base.runner  # One copy, so the client and the test engine raise the same exceptions.
import client  # noqa: E402

MIB = 2**20
PROFILE = {"cpus": 1, "cpuSeconds": 60, "memoryBytes": 256 * MIB, "workspaceBytes": 16 * MIB, "wallSeconds": 600, "outputBytes": 4 * MIB,
           "processes": 32, "inputBytes": 4 * MIB, "grantSeconds": 300, "totalCpus": 2, "totalMemoryBytes": 512 * MIB}

url, project, state, mode = sys.argv[1:]
if os.environ.get("TEST_CALCULATION_IMAGE"):
    engine = runner.Docker()
elif mode == "endless":
    engine = base.Engine([sys.executable, "-c", "import time; time.sleep(120)"])
else:
    engine = base.Engine()
supervisor = runner.Supervisor(state, "staging", PROFILE, engine=engine)
api = client.Api(url, project, os.environ["GEFI_WORKER_TOKEN"], os.environ["GEFI_SUPERVISOR_TOKEN"])
since = Path(state) / "since"
if not since.exists():  # The tests do not wait until a new directory is old enough to claim jobs.
    since.write_text(repr(__import__("time").time() - (0 if mode == "new" else 2 * client.CLOCK_MARGIN)))
worker = client.Worker(supervisor, api, workspace_bytes=8 * MIB)
if mode == "die":  # The host stops in the middle of the calculation.
    start = engine.start

    def die(container):
        start(container)
        os._exit(9)
    engine.start = die
print(json.dumps({"recovered": worker.start(), "runs": worker.run_pending()}))
