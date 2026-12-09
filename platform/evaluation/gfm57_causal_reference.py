"""Check the frozen GF-M57 stat-arb-causal-2026-12-09 owner reference against its plan.

The inputs (services/quant-engine/tests/reference_studies/stat-arb-causal-2026-12-09-inputs.json) were committed before
any observation of their cases was recorded: two retained causal inputs of stat-arb-causal-2026-12-07, unchanged, and
five declared edits of them, each with checks derived by hand from the declared training-prefix formation rule. The
lane measures what the legacy stat-arb-1.0.0 reference cannot: a delisting inside the test window leaves both
formation universes unchanged, while one inside training removes the name from the outer universe only.

The inputs are bar-indexed synthetic prices with no calendar clock, so, as for the Session 07 references, every case is
evaluated at the study date. Fits and P&L use libm floats, so the lane re-executes every declared check rather than
requiring byte-identical observations (as the legacy stat-arb-deterministic-2026-12-04 study does). This is a
numerical-conformance reference on synthetic prices: no cointegration, crowding, borrow or market-utility claim, and
the full GF-M57 experiment stays not_run.
"""
from frozen_owner_study import frozen_report, study_split
from harness import Protocol, Sample

PROFILE = "stat-arb-causal-2026-12-09"
STUDY_DATE = "2026-12-09"
CUTOFF = STUDY_DATE + "T00:00:00Z"
LABEL_END = STUDY_DATE + "T00:00:01Z"
NAMES = "asset identifiers (sorted)"
RANGE = "bar index range [start, end)"
STUDY = {
    "producer": "gefi_quant.stat_arb_causal.stat_arb_causal",
    "input_digest": "3b68a1c25e9be59be98d8ec2a393c47db19cf5388ba65cb71b3131e30304ce40",
    "archive_digest": "1abc08d42bd1d8c604b7d0da977300fb88f7e0e9e59dc5517e771886fa65a036",
    "universe": "Frozen six-name synthetic price panel (240 bars), with declared delistings inside the test and training windows.",
    "costs": "Declared cost per turnover and borrow per bar; no funding; fills one bar after the signal.",
    "horizon": "One walk-forward fold: train [5,120) with 30 inner validation bars, test [120,180)",
    "baseline": "gfm57-causal-formation-hand-reference",
    "units": {
        "code": "controlled outcome code", "errorCode": "controlled outcome code", "field": "refused input field path",
        "computationStatus": "tagged computation outcome", "modelVersion": "producer version identity",
        "separation.universeAndFits": "tagged separation rule", "separation.thresholdSelection": "tagged separation rule",
        "folds.0.train": RANGE, "folds.0.test": RANGE, "folds.0.innerTrain": RANGE, "folds.0.innerValidation": RANGE,
        "folds.0.innerFormationNames": NAMES, "folds.0.outerFormationNames": NAMES,
        "folds.0.multipleTestingSensitivity.none.candidateCount": "count of names",
    },
}


def _split(cases):
    protocol = Protocol(
        PROFILE, "v1", "2025-01-01T00:00:00Z", "2025-07-01T00:00:00Z", "2026-01-01T00:00:00Z", "2027-01-01T00:00:00Z",
        0, tuple(case["id"] for case in cases), STUDY["universe"], STUDY["costs"], STUDY["horizon"],
        "criterion comparisons", STUDY["baseline"], (0,),
    )
    samples = [Sample(case["id"], case["id"], CUTOFF, CUTOFF, LABEL_END, f"{PROFILE}-frozen", (0,), 0) for case in cases]
    return study_split(protocol, samples)


def run_gfm57_causal_reference():
    return frozen_report(PROFILE, STUDY["input_digest"], STUDY["archive_digest"], STUDY["units"], _split,
                         "GF-M57", STUDY["producer"], require_exact_archive=False)
