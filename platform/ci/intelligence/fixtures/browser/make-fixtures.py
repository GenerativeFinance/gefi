#!/usr/bin/env python3
"""Builds the #1611 browser fixtures: run-journeys.mjs summaries in the exact shape that script writes.

The `recorded` case restates the run recorded in platform/ci/browser/README.md (14 Dec 2026, main 7ea8ec55,
synthetic mode): runway-workspace excluded, workspace-access and cash-export-scope failed, comparison-outcome and
a11y-structure passed, no leak. No web build is needed to read it. The other cases are one stated edit each. This
script does not import the adapter; expected results are hand-written in expected.json.

Usage: make-fixtures.py <new-directory>
"""
import json
from pathlib import Path
import sys

SHA = "7ea8ec55" + "0" * 32
URL = "http://127.0.0.1:41000"


def journey(name, state, assertions, detail, forced=False):
    return {"journey": name, "state": state, "detail": detail, "assertions": assertions, "ms": 0 if state == "excluded" else 9000,
            "url": URL, "revision": SHA, "evidence": f"journeys/{name}", "forced": forced}


def summary(journeys, leaks=(), mode="synthetic", revision=SHA):
    journeys = [{**j, "revision": revision} for j in journeys]  # the runner writes one revision everywhere
    failed = [j for j in journeys if j["state"] == "failed"]
    return {"mode": mode, "url": URL, "revision": revision, "journeys": journeys, "leaks": list(leaks),
            "passed": not failed and not leaks and any(j["state"] == "passed" for j in journeys)}


EXCLUDED = journey("runway-workspace", "excluded", 0, "needs TEST_RUNWAY_EVIDENCE: a prepared fixture this runner does not create")
ACCESS_FAIL = journey("workspace-access", "failed", 42, "AssertionError [ERR_ASSERTION]: false !== true (workspace-access-browser-check.mjs:315)")
EXPORT_FAIL = journey("cash-export-scope", "failed", 13, "AssertionError [ERR_ASSERTION]: The expression evaluated to a falsy value (cash-export-scope-browser-check.mjs:135)")
COMPARISON = journey("comparison-outcome", "passed", 30, "30 assertions")
A11Y = journey("a11y-structure", "passed", 2, "2 assertions")
PASS = {"runway-workspace": journey("runway-workspace", "passed", 18, "18 assertions"),
        "workspace-access": journey("workspace-access", "passed", 42, "42 assertions"),
        "cash-export-scope": journey("cash-export-scope", "passed", 13, "13 assertions"),
        "comparison-outcome": COMPARISON, "a11y-structure": A11Y}


def cases():
    yield "recorded", summary([EXCLUDED, ACCESS_FAIL, EXPORT_FAIL, COMPARISON, A11Y])
    yield "all-passed", summary(PASS.values())
    yield "excluded-only-gap", summary([EXCLUDED, *list(PASS.values())[1:]])
    yield "leak", summary(PASS.values(), leaks=[{"file": "workspace-access/trace.json", "kind": "private env value"}])
    forced = journey("comparison-outcome", "failed", 1, "deliberate-failure control: assertion #1 (assert.match) forced to fail", forced=True)
    yield "forced-control", summary([*[PASS[n] for n in ("runway-workspace", "workspace-access", "cash-export-scope")], forced, A11Y])
    yield "forced-not-failed", summary([*[PASS[n] for n in ("runway-workspace", "workspace-access", "cash-export-scope")],
                                        {**COMPARISON, "forced": True}, A11Y])
    yield "revision-local", summary(PASS.values(), revision="local")
    yield "stale", summary(PASS.values(), revision="2" * 40)
    yield "passed-without-assertions", summary([*list(PASS.values())[:4], {**A11Y, "assertions": 0}])
    yield "unknown-journey", summary([*PASS.values(), journey("admin-casework", "passed", 5, "5 assertions")])
    flag = summary([EXCLUDED, ACCESS_FAIL, *list(PASS.values())[2:]])
    yield "flag-contradicts", {**flag, "passed": True}
    yield "journey-absent", summary(list(PASS.values())[1:])
    yield "api-down", summary(PASS.values(), mode="api-down")


def main(out):
    out = Path(out)
    if out.exists():
        raise SystemExit(f"refusing: {out} exists")
    for name, value in cases():
        (out / name).mkdir(parents=True)
        (out / name / "summary.json").write_text(json.dumps(value, indent=2))
    (out / "missing").mkdir()
    (out / "missing" / ".keep").write_text("")
    (out / "malformed").mkdir()
    (out / "malformed" / "summary.json").write_text('{"mode": "synthetic", "journeys": [')


if __name__ == "__main__":
    main(sys.argv[1])
