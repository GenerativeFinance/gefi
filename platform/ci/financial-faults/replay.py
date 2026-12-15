"""Replay recorded single-rule faults against the quant-engine tests (#1236 step 6).

Location and format are a proposal (#1236 owner decision 2): default applied, not decided.
Nothing here runs in CI; it is run by hand. For each fault in a <model>.json file it copies
platform/services/quant-engine/gefi_quant to a temporary directory, applies one exact text
replacement (which must match exactly once), runs the whole quant-engine discovery in a fresh
process with that copy first on PYTHONPATH, and compares the failing test ids with the recorded
ones. A control entry with no change must fail nothing. The repository is never modified.

    python3 platform/ci/financial-faults/replay.py platform/ci/financial-faults/gfm41-capital-budgeting.json
    python3 platform/ci/financial-faults/replay.py <record> --print-ids   # also list every failing id
"""
import json, os, re, shutil, subprocess, sys, tempfile
from pathlib import Path

PLATFORM = Path(__file__).resolve().parents[2]
QUANT = PLATFORM / "services/quant-engine"


def failing(package: Path) -> tuple[set[str], str]:
    env = {**os.environ, "PYTHONPATH": f"{package}{os.pathsep}.", "PYTHONDONTWRITEBYTECODE": "1"}
    p = subprocess.run([sys.executable, "-m", "unittest", "discover", "-s", ".", "-p", "test_*.py"],
                       cwd=QUANT / "tests", env=env, capture_output=True, text=True, timeout=1800)
    ids = {m.group(2) for m in re.finditer(r"^(FAIL|ERROR): \S+ \(([^)]+)\)", p.stderr, re.M)}
    summary = " ".join(l for l in p.stderr.splitlines() if re.match(r"^(Ran|OK|FAILED)", l))
    return ids, summary


def main(path: str, print_ids: bool = False) -> int:
    record = json.loads(Path(path).read_text())
    bad = 0
    for fault in record["faults"]:
        with tempfile.TemporaryDirectory() as tmp:
            package = Path(tmp)
            shutil.copytree(QUANT / "gefi_quant", package / "gefi_quant")
            target = package / "gefi_quant" / fault["file"]
            text = target.read_text()
            if fault["old"] != fault["new"]:
                if text.count(fault["old"]) != 1:
                    print(f"{fault['id']}: old text matches {text.count(fault['old'])} times; record is stale"); bad += 1; continue
                target.write_text(text.replace(fault["old"], fault["new"]))
            ids, summary = failing(package)
        expected = set(fault["expectedFailingTests"])
        state = ("detected" if ids else "escaped") if fault["old"] != fault["new"] else ("clean" if not ids else "control_failed")
        missing = sorted(expected - ids)
        if print_ids: print(json.dumps({fault["id"]: sorted(ids)}))
        print(f"{fault['id']}: {state}; {len(ids)} failing; expected {len(expected)}; missing {missing}; {summary}")
        if missing or state in ("escaped", "control_failed") and not fault.get("acceptedEscape"):
            bad += 1
    return 1 if bad else 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1], "--print-ids" in sys.argv[2:]))
