"""Check the three frozen GF-M73 execution reference studies (execution-sim, -policy, -stress, 2026-12-04).

The inputs and archived observations were frozen beside the owner tests in services/quant-engine/tests/reference_studies
and are pinned here by digest; every case is replayed and must reproduce its complete archived observation. The
scenarios are bucket-indexed synthetic markets with no calendar clock, so, as for the Session 06 and 07 bar-indexed
references, every case is evaluated at the study date, 2026-12-04, the information cutoff of the frozen inputs.
Units come from each producer's own UNITS declaration. These are numerical-conformance references on hand-built
markets: they say nothing about execution savings, held-out policy performance (GF-M73-SYN1 failed and stays failed)
or order routing, which none of the producers support.
"""
from frozen_owner_study import frozen_report, study_split
from harness import Protocol, Sample

STUDY_DATE = "2026-12-04"
CUTOFF = STUDY_DATE + "T00:00:00Z"
LABEL_END = STUDY_DATE + "T00:00:01Z"
OUTCOME = {"code": "controlled outcome code", "errorCode": "controlled outcome code", "field": "refused input field path",
           "computationStatus": "tagged computation outcome"}
BPS = "basis points of arrival notional, positive = cost (exact ratio)"

STUDIES = {
    "execution-sim-2026-12-04": {
        "producer": "gefi_quant.execution_sim.simulate_execution",
        "input_digest": "fd41437d9a66b0fb1311bd95042153496a905cd7355a9c07c2769a768149165f",
        "archive_digest": "61c0f608172c6e4265221771f5dd1257bbdf8bcb72d7f89c155d43f004b62b37",
        "universe": "Frozen synthetic bucketed mid prices and market volumes with supplied slice schedules.",
        "costs": "Declared temporary and permanent impact coefficients; no fees, spread or latency.",
        "horizon": "Declared bucket horizon; slices beyond it are not executed",
        "baseline": "gfm73-execution-sim-hand-reference",
        "units": {
            **OUTCOME,
            "averageFillPriceMinor": "minor currency units per share (exact ratio)",
            "buckets.0.executedShares": "shares (integer)",
            "buckets.0.fillPriceMinor": "minor currency units per share (exact ratio)",
            "buckets.1.fillPriceMinor": "minor currency units per share (exact ratio)",
            "buckets.1.impactedMidMinor": "minor currency units per share (exact ratio)",
            "buckets.1.state": "tagged bucket state",
            "cashMinor": "minor currency units, + received, - paid (exact ratio)",
            "executionShortfallBps": "basis points of filled arrival notional (exact ratio)",
            "executionStatus": "tagged completion status",
            "finalImpactedMidMinor": "minor currency units per share (exact ratio)",
            "missingLiquidityBuckets": "bucket indices",
            "opportunityCostMinor": "minor currency units, positive = cost (exact ratio)",
            "totalShortfallBps": BPS,
            "unfilledShares": "shares (integer)",
            "violations.over_participation_cap": "count of clipped slices",
        },
    },
    "execution-policy-2026-12-04": {
        "producer": "gefi_quant.execution_policy.train_and_evaluate_policy",
        "input_digest": "098509b7fb1ae01e8341597f9e3916984d1f7eba0c283013cc630bc0e7c087f6",
        "archive_digest": "9c642c19f1a998881eabe91cedf83c957c772a7dcc2caef43a3747d87e7f7c5d",
        "universe": "Frozen synthetic training and held-out bucketed markets with linear and square-root impact families.",
        "costs": "Declared impact families and participation cap; no fees, spread or latency.",
        "horizon": "Declared bucket horizon; the final bucket forces the remainder up to the cap",
        "baseline": "gfm73-execution-policy-hand-reference",
        "units": {
            **OUTCOME,
            "heldOut.byFamily.linear.learnedMinusBaseline.twap.meanTotalShortfallBps": BPS,
            "heldOut.byFamily.square_root.trainedOnFamily": "training-family flag",
            "heldOut.results.0.learnedSchedule": "shares per bucket (integers)",
            "heldOut.results.0.schedules.learned.executionStatus": "tagged completion status",
            "heldOut.results.0.schedules.learned.totalShortfallBps": BPS,
            "heldOut.results.0.schedules.learned.unfilledShares": "shares (integer)",
            "heldOut.results.0.schedules.twap.totalShortfallBps": BPS,
            "heldOut.summary.schedules.learned.completionRate": "filled shares / order quantity (exact ratio)",
            "scenarioAccess.evaluation": "count of scenario accesses",
            "scenarioAccess.training": "count of scenario accesses",
            "training.curve.0.meanEpisodeReturnBps": "basis points of arrival notional, negative shortfall (exact ratio)",
            "training.curve.1.meanEpisodeReturnBps": "basis points of arrival notional, negative shortfall (exact ratio)",
            "training.qTable.3.actionValues": "expected remaining return in bps (IEEE-754 double)",
            "training.qTable.3.visits": "count of state visits",
        },
    },
    "execution-stress-2026-12-04": {
        "producer": "gefi_quant.execution_stress.evaluate_execution_stress",
        "input_digest": "60bd8111862c54f2f7e34b4a8d69638f3156740c02ee7ceb8122882021a6593a",
        "archive_digest": "5ed65ec02eec871359ff22db506bc04ad8fd0f610badef9feac562d25ee50f2a",
        "universe": "Frozen synthetic bucketed markets with declared price shocks, volume multipliers and missing liquidity.",
        "costs": "Declared impact, participation cap and completion penalty per unfilled share; no fees, spread or latency.",
        "horizon": "Declared bucket horizon per stress case",
        "baseline": "gfm73-execution-stress-hand-reference",
        "units": {
            **OUTCOME,
            "experimentStatus": "tagged experiment status",
            "baselineSchedules.vwap": "shares per bucket (integers)",
            "learnedPolicyProvenance.modelVersion": "producer version identity",
            "policies.arrival_front_loaded.runs.1.totalShortfallBps": BPS,
            "policies.arrival_front_loaded.runs.2.completionPenaltyMinor": "minor currency units (exact ratio)",
            "policies.arrival_front_loaded.runs.2.penalisedShortfallBps": BPS,
            "policies.learned.runs.0.proposedSchedule": "shares per bucket (integers)",
            "policies.learned.runs.1.totalShortfallBps": BPS,
            "policies.twap.runs.0.filledShares": "shares (integer)",
            "policies.twap.runs.0.totalShortfallBps": BPS,
            "policies.twap.runs.1.penalisedShortfallBps": BPS,
            "policies.twap.runs.1.totalShortfallBps": BPS,
            "policies.twap.runs.2.penalisedShortfallBps": BPS,
            "policies.twap.summary.completionRate": "filled shares / order quantity (exact ratio)",
            "policies.twap.summary.tail.penalisedShortfallBps.conditionalValueAtRiskBps": BPS,
            "policies.twap.summary.tail.totalShortfallBps.conditionalValueAtRiskBps": BPS,
            "policies.twap.summary.tail.totalShortfallBps.valueAtRiskBps": BPS,
            "policies.vwap.runs.1.totalShortfallBps": BPS,
            "policies.vwap.summary.tail.penalisedShortfallBps.conditionalValueAtRiskBps": BPS,
            "policies.wait.runs.1.penalisedShortfallBps": BPS,
            "policies.wait.summary.tail.penalisedShortfallBps.tailResolution": "tagged tail resolution",
            "policyMinusBaseline.learned.twap.meanTotalShortfallBps": BPS,
            "policyMinusBaseline.wait.twap.completionRate": "difference of filled fractions (exact ratio)",
            "policyMinusBaseline.wait.twap.cvarPenalisedShortfallBps": BPS,
            "policyMinusBaseline.wait.twap.meanPenalisedShortfallBps": BPS,
            "scenarios.0.capacityShares": "shares (integer)",
            "scenarios.0.scenarioStatus": "tagged scenario status",
            "scenarios.1.marketVolumes": "shares per bucket (integers or null)",
            "scenarios.1.midPricesMinor": "minor currency units per share per bucket",
            "scenarios.1.scenarioStatus": "tagged scenario status",
            "scenarios.2.scenarioStatus": "tagged scenario status",
        },
    },
}


def _split(profile, study):
    def make(cases):
        protocol = Protocol(
            profile, "v1", "2025-01-01T00:00:00Z", "2025-07-01T00:00:00Z", "2026-01-01T00:00:00Z", "2027-01-01T00:00:00Z",
            0, tuple(case["id"] for case in cases), study["universe"], study["costs"], study["horizon"],
            "criterion comparisons", study["baseline"], (0,),
        )
        samples = [Sample(case["id"], case["id"], CUTOFF, CUTOFF, LABEL_END, f"{profile}-frozen", (0,), 0) for case in cases]
        return study_split(protocol, samples)
    return make


def run_gfm73_execution_reference(profile):
    study = STUDIES[profile]
    return frozen_report(profile, study["input_digest"], study["archive_digest"], study["units"], _split(profile, study),
                         "GF-M73", study["producer"])


def run_gfm73_execution_references():
    return [run_gfm73_execution_reference(profile) for profile in STUDIES]
