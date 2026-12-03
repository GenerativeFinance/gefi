"""Validate Session 03's dated liquidity stress reference and cutoff."""
from harness import Protocol, Sample
from frozen_owner_study import frozen_report, study_split

PROFILE = "liquidity-2026-12-03"
INPUT_DIGEST = "b2daa9f46f41f34eb7f7e4a2d3dab6b31a85b7ff7dcea76535454d7c3f10805e"
ARCHIVE_DIGEST = "86f9d947b23ba12e96813f2257fc8e985929193a7ff4339d597173f1d43e6b92"
UNITS = {
    "closingFreeMinor": "USD minor units",
    "closingRestrictedMinor": "USD minor units",
    "periods.1.free.closingMinor": "USD minor units",
    "firstUnmetObligation.gapMinor": "USD minor units",
    "collateral.0.state": "collateral availability tag",
    "errorCode": "controlled outcome code",
}


def at(day):
    return day + "T00:00:00Z"


def liquidity_split(cases):
    cutoff = Protocol(
        PROFILE, "v1", at("2023-01-01"), at("2023-07-01"), at("2024-01-01"), at("2025-01-01"),
        0, tuple(case["id"] for case in cases), "Public synthetic contractual flows and collateral in the frozen cases.",
        "Scenario haircut, cash flow shock and delay are explicit. No trading cost or regulatory liquidity model.",
        "Declared calendar settlement horizon and first unmet obligation", "criterion comparisons",
        "session03-independent-liquidity-ladder-hand-reference", (0,),
    )
    samples = [
        Sample(case["id"], case["id"], at(case["input"]["asOfDate"]),
               at(case["input"]["scenario"]["effectiveDate"]), at(case["input"]["horizonEndExclusive"]),
               case["input"]["scenario"]["sourceId"], (0,), 0)
        for case in cases
    ]
    return study_split(cutoff, samples)


def run_liquidity_reference():
    return frozen_report(PROFILE, INPUT_DIGEST, ARCHIVE_DIGEST, UNITS, liquidity_split, "GF-M07",
                         "gefi_quant.liquidity_stress.liquidity_stress")
