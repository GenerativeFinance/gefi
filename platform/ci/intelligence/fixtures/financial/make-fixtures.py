#!/usr/bin/env python3
"""Builds the #1611 financial fixtures from a real financial-conformance output directory.

Source used for the committed cases: `python ci/run.py financial` on main 8f29482d (14 Dec 2026), output
`ci-results/financial-conformance/`. The summary is trimmed to the fields the adapter reads plus the run's identity, and to
three experiments chosen for their outcomes: GF-M17 (passed, exact replay), GF-M64 (experiment failed) and GF-M88
(replay inconclusive). Their admission bundles are copied byte for byte. Each negative case is one stated edit of the
`passed` case. This script does not import the adapter; expected results are hand-written in expected.json.

Usage: make-fixtures.py <financial-conformance-dir> <new-directory>
"""
import json
from pathlib import Path
import shutil
import sys

KEEP = ("GF-M17", "GF-M64", "GF-M88")
OTHER = "2" * 40


def write(path, value):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(value, indent=2) + "\n")


def main(source, out):
    source, out = Path(source), Path(out)
    if out.exists():
        raise SystemExit(f"refusing: {out} exists")
    full = json.loads((source / "summary.json").read_text())
    summary = {key: full[key] for key in ("status", "sourceRevision", "sourceDigest", "environmentDigest", "runtime", "suites")}
    summary["gfmExperiments"] = [{k: e[k] for k in ("id", "experimentId", "status")} for e in full["gfmExperiments"] if e["experimentId"] in KEEP]
    summary["gfmReplays"] = [e for e in full["gfmReplays"] if e["experimentId"] in KEEP]
    summary["gfmAdmissions"] = [e for e in full["gfmAdmissions"] if e["experimentId"] in KEEP]

    def case(name, edit=None, admissions=True):
        directory = out / name
        value = json.loads(json.dumps(summary))
        if edit:
            edit(value)  # edits in place; its return value is ignored
        write(directory / "summary.json", value)
        if admissions:
            for entry in summary["gfmAdmissions"]:
                (directory / entry["file"]).parent.mkdir(parents=True, exist_ok=True)
                shutil.copyfile(source / entry["file"], directory / entry["file"])
        return directory

    case("passed")
    case("stale", lambda s: s.update(sourceRevision=OTHER))
    case("unbound", lambda s: s.pop("environmentDigest"))
    case("suite-skipped", lambda s: s["suites"]["python"].update(passed=s["suites"]["python"]["passed"] - 3, skipped=3))
    tampered = case("admission-tampered")
    raw = bytearray((tampered / "gfm-admissions/GF-M17.json").read_bytes())
    raw[raw.index(b'"GF-M17"') + 1:raw.index(b'"GF-M17"') + 7] = b"GF-M71"
    (tampered / "gfm-admissions/GF-M17.json").write_bytes(bytes(raw))
    (case("admission-missing") / "gfm-admissions/GF-M88.json").unlink()
    case("admission-traversal", lambda s: s["gfmAdmissions"][0].update(file="../GF-M17.json"))
    failed = {"status": "failed", "sourceRevision": summary["sourceRevision"],
              "suites": {"typescript": summary["suites"]["typescript"], "python": None}, "stage": "python-suite",
              "message": "FAIL: test_irr_bounds (test_fund.FundTests.test_irr_bounds)"}
    write(out / "run-failed/summary.json", failed)
    not_run = {"stage": "conformance-start", "message": "financial-conformance.mts exited 1 without summary.json or not-run.json",
               "sourceRevision": summary["sourceRevision"]}
    write(out / "not-run/not-run.json", not_run)
    write(out / "not-run-stale/not-run.json", {**not_run, "sourceRevision": OTHER})
    contradictory = case("contradictory")
    write(contradictory / "not-run.json", not_run)
    (out / "empty").mkdir(parents=True)
    (out / "empty/.keep").write_text("")
    duplicate = case("duplicate-key", admissions=False)
    text = (duplicate / "summary.json").read_text()
    (duplicate / "summary.json").write_text(text.replace('{\n  "status": "passed",', '{\n  "status": "passed",\n  "status": "passed",', 1))


if __name__ == "__main__":
    main(*sys.argv[1:3])
