"""Replay recorded single-rule faults against the quant-engine tests (#1236 step 6).

Location and format are a proposal (#1236 owner decision 2): default applied, not decided.
Nothing here runs in CI; it is run by hand. For each fault in a <model>.json file it copies
platform/services/quant-engine/gefi_quant to a temporary directory, applies one exact text
replacement (which must match exactly once), runs the tests in a fresh process with that copy
first on PYTHONPATH, and compares the failing test ids with the recorded ones. A control entry
with no change must fail nothing. The repository is never modified.

    python3 platform/ci/financial-faults/replay.py platform/ci/financial-faults/gfm41-capital-budgeting.json
    python3 platform/ci/financial-faults/replay.py <record> --print-ids   # also list every failing id
    python3 platform/ci/financial-faults/replay.py <record>... --recorded --jobs 3

Use Python 3.12, as the hosted quant-engine tests do. `sum()` of floats rounds differently before 3.12, so on 3.11 the
control entries of gfm54-reversal and gfm55-macro-signal fail without any fault.

By default each fault runs the whole quant-engine discovery. With --recorded it runs only the tests
that its record names, which takes under a tenth of a second for most faults. That proves that the
recorded tests still detect the fault; it cannot find an escape that was recorded as detected by
mistake. A control, or a fault recorded as an escape, then runs every test that the record names.
"""
import argparse, json, os, re, shutil, subprocess, sys, tempfile
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

PLATFORM = Path(__file__).resolve().parents[2]
QUANT = PLATFORM / "services/quant-engine"
DISCOVER = ["discover", "-s", ".", "-p", "test_*.py"]


def failing(package: Path, tests: list[str]) -> tuple[set[str], str]:
    env = {**os.environ, "PYTHONPATH": f"{package}{os.pathsep}.", "PYTHONDONTWRITEBYTECODE": "1"}
    p = subprocess.run([sys.executable, "-m", "unittest", *tests],
                       cwd=QUANT / "tests", env=env, capture_output=True, text=True, timeout=1800)
    ids = {m.group(2) for m in re.finditer(r"^(FAIL|ERROR): \S+ \(([^)]+)\)", p.stderr, re.M)}
    summary = " ".join(l for l in p.stderr.splitlines() if re.match(r"^(Ran|OK|FAILED)", l))
    # A fault that breaks setUpClass is reported as an ERROR with "Ran 0 tests": that is a detection, not a failed start.
    if not ids and (p.returncode or not re.search(r"^Ran [1-9]", p.stderr, re.M)):
        raise RuntimeError(f"the tests did not run: {p.stderr[-500:]}")
    return ids, summary


def replay(fault: dict, tests: list[str], print_ids: bool = False) -> tuple[bool, str]:
    """Whether the record holds for this fault, and the line to print."""
    with tempfile.TemporaryDirectory() as tmp:
        package = Path(tmp)
        shutil.copytree(QUANT / "gefi_quant", package / "gefi_quant", ignore=shutil.ignore_patterns("__pycache__"))
        target = package / "gefi_quant" / fault["file"]
        text = target.read_text()
        if fault["old"] != fault["new"]:
            if text.count(fault["old"]) != 1:
                return False, f"{fault['id']}: old text matches {text.count(fault['old'])} times; record is stale"
            target.write_text(text.replace(fault["old"], fault["new"]))
        ids, summary = failing(package, tests)
    expected = set(fault["expectedFailingTests"])
    state = ("detected" if ids else "escaped") if fault["old"] != fault["new"] else ("clean" if not ids else "control_failed")
    missing = sorted(expected - ids)
    line = f"{fault['id']}: {state}; {len(ids)} failing; expected {len(expected)}; missing {missing}; {summary}"
    if print_ids:
        line = json.dumps({fault["id"]: sorted(ids)}) + "\n" + line
    return not (missing or state == "control_failed" or state == "escaped" and not fault.get("acceptedEscape")), line


def main(argv: list[str]) -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("records", nargs="+")
    parser.add_argument("--print-ids", action="store_true")
    parser.add_argument("--recorded", action="store_true")
    parser.add_argument("--jobs", type=int, default=1)
    args = parser.parse_args(argv)
    work = []
    for path in args.records:
        faults = json.loads(Path(path).read_text())["faults"]
        named = sorted({test for fault in faults for test in fault["expectedFailingTests"]})
        if args.recorded and not named:
            parser.error(f"{path} names no test")
        for fault in faults:
            work.append((path, fault, (fault["expectedFailingTests"] or named) if args.recorded else DISCOVER))
    bad = 0
    with ThreadPoolExecutor(args.jobs) as pool:
        for (path, _, _), (held, line) in zip(work, pool.map(lambda w: replay(w[1], w[2], args.print_ids), work)):
            bad += not held
            if not held or len(args.records) == 1:
                print(line if len(args.records) == 1 else f"{Path(path).stem}: {line}", flush=True)
    if len(args.records) > 1:
        print(f"{len(args.records)} records, {len(work)} entries, {bad} do not hold")
    return 1 if bad else 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
