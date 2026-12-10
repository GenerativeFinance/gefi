"""Authored interval reader controls and read-only #729 field audit.

No ECB access, generator import, forecast fitting, quantiles or holdout scoring.
"""
from __future__ import annotations
from datetime import datetime, timezone
from fractions import Fraction
from hashlib import sha256
import json
from pathlib import Path
import platform
import sys

ROOT = Path(__file__).resolve().parents[1]
FIXTURE = ROOT / "evaluation/fixtures/gfm04-interval-reader-v1.json"
PINS = {
    "protocols/gfm04-joint-scenarios-v1.json": "0b16194e6641bb53c4611f38acb48a443b860384527aaae51bfbe48bdce40b64",
    "results/gfm04-joint-scenarios/development-attempt-1.json": "4c497cb19117589b9e1395c1140b5a42f80f7aa45345a7aa5467e874eb3ca20e",
    "results/gfm04-joint-scenarios/final-attempt-1.json": "211affd618ff9f7e98d2990ed65993c54d21dda599909680c0ca3fb638b90d19",
}


def suffix(cell):
    return f'tenor{cell["tenorMonths"]}m-horizon{cell["horizonMonths"]}m'


def metrics_for(spec):
    """Fixture arithmetic only, with independently committed expectations."""
    result = [{"id": "reader-control", "value": 0, "unit": "serialization_errors", "denominator": None, "interval": None}]
    seen = set()
    for c in spec["cells"]:
        key = (c["tenorMonths"], c["horizonMonths"])
        if key in seen:
            raise ValueError("duplicate_tenor_horizon")
        seen.add(key)
        values = [row["actual"] for row in c["observations"] if row["actual"] is not None]
        if any((row["actual"] is None) != (row["missingReason"] is not None) for row in c["observations"]):
            raise ValueError("missing_reason_identity")
        low, high = Fraction(str(c["lower"])), Fraction(str(c["upper"]))
        if not low <= Fraction(str(c["point"])) <= high:
            raise ValueError("band_order")
        covered = sum(low <= Fraction(str(v)) <= high for v in values)
        n, missing = len(values), len(c["observations"])-len(values)
        coverage = float(Fraction(covered, n)) if n else None
        if {"covered": covered, "sampleSize": n, "missing": missing, "coverage": coverage} != c["expected"]:
            raise ValueError("independent_fixture_reference_mismatch")
        name = suffix(c)
        def row(kind, value, unit, denominator=None, interval=None):
            return {"id": f"{kind}-{name}", "value": value, "unit": unit, "denominator": denominator, "interval": interval}
        result.extend([
            row("predictive-band80", c["point"], c["unit"], None, [c["lower"], c["upper"]]),
            row("observed-coverage80", coverage, "proportion", n or None),
            row("sample-size", n, "observations"),
            row("missing-targets", missing, "observations"),
            row("covered-targets", covered, "observations"),
            row("nominal-coverage", c["nominalCoverage"], "proportion"),
        ])
    expected = {(t, h) for t in spec["tenorsMonths"] for h in spec["horizonsMonths"]}
    if seen != expected:
        raise ValueError("tenor_horizon_grid")
    return result


def audit_accepted():
    for path, digest in PINS.items():
        if sha256((ROOT / "evaluation" / path).read_bytes()).hexdigest() != digest:
            raise ValueError(f"accepted_artifact_changed:{path}")
    plan = json.loads((ROOT / "evaluation/protocols/gfm04-joint-scenarios-v1.json").read_bytes())
    report = json.loads((ROOT / "evaluation/results/gfm04-joint-scenarios/final-attempt-1.json").read_bytes())
    cells = []
    for tenor in plan["scoredTenors"]:
        i = plan["scoredTenors"].index(tenor)
        # Count existing scored records, never recompute a forecast or its coverage.
        present = sum(row["scores"]["conditionalJoint"]["tenors"][i].get("coverage80") is not None for row in report["observations"])
        cells.append({"tenorMonths": tenor, "horizonMonths": plan["horizonMonths"],
            "recordedSummary": report["summary"]["conditionalJoint"]["tenors"][str(tenor)],
            "sampleSizeDerivedFromRetainedScoreRows": present,
            "missingDerivedFromRetainedScoreRows": len(report["observations"])-present,
            "explicitSampleSizeField": None,
            "predictiveBandEndpoints": "not_explicitly_recorded_raw_draws_retained",
            "coverageUncertaintyInterval": None})
        cells.append({"tenorMonths": tenor, "horizonMonths": 3, "recordedSummary": None,
            "sampleSizeDerivedFromRetainedScoreRows": None, "missingDerivedFromRetainedScoreRows": None,
            "reason": "horizon_not_evaluated_do_not_infer_zero_or_reuse_horizon1"})
    return {"source": {"pr729Head": "09d5cb3d13d9a3b3b11c655f287e11a50a9e0646",
                       "pr829Head": "d4d7ff95b24ff951fdaa8abba95aae1106f0eca4", "pinnedArtifacts": PINS},
            "retainedStatus": report["status"], "admission": "not_admitted", "empiricalStatus": "not_run",
            "sharedContractMetricIds": [m["id"] for m in report["contract"]["metrics"]],
            "cells": cells, "newForecastScores": 0,
            "missingFields": [
                "A second evaluated horizon and its frozen origin/target population",
                "Shared per-tenor/per-horizon coverage, scored denominator, missing/abstention counts and reasons",
                "Explicit origin/tenor/horizon predictive lower/upper endpoints, nominal level and rate unit (raw draws alone are not explicit bands)",
                "Coverage-estimate uncertainty intervals, if required; predictive bands are not coverage confidence intervals",
                "Authorized shared result/manifest/attempt/receipt binding, source snapshot/current rights and execution times",
            ]}


def build():
    started = datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")
    spec = json.loads(FIXTURE.read_bytes())
    metrics, accepted = metrics_for(spec), audit_accepted()
    return {"scope": spec["scope"], "fixtureSha256": sha256(FIXTURE.read_bytes()).hexdigest(),
            "startedAt": started, "completedAt": datetime.now(timezone.utc).isoformat().replace("+00:00", "Z"),
            "python": sys.version, "platform": platform.platform(), "fixture": spec,
            "metrics": metrics, "acceptedAudit": accepted}


if __name__ == "__main__":
    print(json.dumps(build(), indent=2, sort_keys=True, allow_nan=False))
