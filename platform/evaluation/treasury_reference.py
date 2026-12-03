"""Check the frozen LP treasury cases using their declared cash forecast dates."""
from frozen_owner_study import frozen_report, study_split
from harness import Protocol, Sample
from liquidity_reference import at

PROFILE = "treasury-2026-12-03"
INPUT_DIGEST = "73d81992a3c160c95f8974b4fa9ba78e3b0367952b7f6c8c1a067e727a0b7554"
ARCHIVE_DIGEST = "5aef585ffb6237441683696c2e710cda01db4397e5b310c2f680c5efb586f9e0"
UNITS = {
    "acceptedProposalIds": "ordered feasible proposal IDs",
    "proposalDecisions.0.accepted": "proposal feasibility flag",
    "proposalDecisions.1.accepted": "proposal feasibility flag",
    "proposalDecisions.0.reasons.0.code": "proposal rejection code",
    "proposalDecisions.0.reasons.0.codes": "scenario constraint codes",
    "scenarios.0.closingAssetsMinor": "USD minor units",
    "scenarios.0.periods.0.accounts.cash.reservedMinor": "USD minor units",
    "scenarios.0.periods.1.accounts.cash.freeMinor": "USD minor units",
    "scenarios.0.periods.1.accounts.cash.reservedMinor": "USD minor units",
    "scenarios.0.periods.1.counterpartyExposureMinor.bank": "USD minor units",
    "scenarios.0.commitments.0.paidMinor": "USD minor units",
    "scenarios.0.commitments.0.payableMinor": "USD minor units",
    "scenarios.0.commitments.0.remainingUncalledMinor": "USD minor units",
    "scenarios.0.forecastCoverage.reservedForUnforecastCallsMinor": "USD minor units",
    "scenarios.0.maximumCallFundingGapMinor": "USD minor units",
    "scenarios.0.firstUnmetObligation.gapMinor": "USD minor units",
    "scenarios.0.firstUnmetObligation": "missed obligation or null",
    "scenarios.0.feasible": "scenario feasibility flag",
    "weightedScenarioShortfallShare": "supplied-scenario rational weight share",
    "errorCode": "controlled outcome code",
    "field": "input rejection field",
    "computationStatus": "tagged treasury outcome",
    "code": "capability status code",
}


def treasury_split(cases):
    protocol = Protocol(
        PROFILE, "v1", at("2027-01-01"), at("2027-07-01"), at("2028-01-01"), at("2029-01-01"),
        0, tuple(case["id"] for case in cases), "Synthetic contractual calls, distributions and fixed maturities.",
        "Supplied payoffs and scenario shocks with event-level half-even posting.",
        "Declared end-exclusive cash forecast", "criterion comparisons", "session03-independent-treasury-hand-reference", (0,),
    )
    samples = []
    for case in cases:
        inputs = case["input"]
        scenarios = inputs["scenarios"]
        samples.append(Sample(
            case["id"], case["id"], at(inputs["asOfDate"]),
            at(max(scenario["effectiveDate"] for scenario in scenarios)), at(inputs["horizonEndExclusive"]),
            "|".join(scenario["sourceId"] for scenario in scenarios), (0,), 0,
        ))
    return study_split(protocol, samples)


def run_treasury_reference():
    return frozen_report(PROFILE, INPUT_DIGEST, ARCHIVE_DIGEST, UNITS, treasury_split, "GF-M90",
                         "gefi_quant.lp_treasury.lp_treasury")
