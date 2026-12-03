"""Check annual reserving references against their declared valuation cutoff."""
from datetime import date, timedelta

from frozen_owner_study import frozen_report, study_split
from harness import Protocol, Sample
from portfolio_optimiser_reference import at

PROFILE = "reserving-gap-2026-12-03"
INPUT_DIGEST = "e6c226c50718e8b006e3599b7afc026056356b95b81ebf61d1f577142c215c58"
ARCHIVE_DIGEST = "11411cfe3a5ab186798568b30f542e21d4f9407326b52d24f2e40b86ce21aa59"
UNITS = {
    "cohorts.2.ultimateMinor": "USD posted minor units or null",
    "cohorts.1.ultimateMinor": "USD posted minor units or null",
    "cohorts.0.ultimateMinor": "USD posted minor units or null",
    "cohorts.1.rawUltimateMinor": "USD rational minor units or null",
    "cohorts.0.cumulativeMinor": "USD cumulative minor units or null",
    "cohorts.0.incrementalMinor": "USD signed incremental minor units or null",
    "totals.outstandingMinor": "USD outstanding minor units or null",
    "totals.ibnrMinor": "USD IBNR minor units or null",
    "factors.0.selectedFactor": "dimensionless rational development factor",
    "factors.0.status": "tagged development factor availability",
    "factors.1.status": "tagged development factor availability",
    "cohorts.0.status": "tagged cohort availability",
    "computationStatus": "tagged reserving outcome",
}


def reserving_split(cases):
    protocol = Protocol(
        PROFILE, "v1", at("2024-01-01"), at("2024-07-01"), at("2025-01-01"), at("2026-01-01"),
        0, tuple(case["id"] for case in cases), "Frozen synthetic annual accident and development cohorts.",
        "Declared paid or incurred basis, tail, prior estimates and recoveries.",
        "As-of annual reserving reference", "criterion comparisons", "session03-annual-reserving-hand-reference", (0,),
    )
    samples = []
    for case in cases:
        snapshot = case["input"]
        valuation_date = snapshot["valuationDate"]
        # The synthetic snapshot is evaluated at the cutoff using a one-day observation window.
        end = (date.fromisoformat(valuation_date) + timedelta(days=1)).isoformat()
        samples.append(Sample(case["id"], case["id"], at(valuation_date), at(valuation_date),
                              at(end), f'{snapshot["basis"]}-{valuation_date}', (0,), 0))
    return study_split(protocol, samples)


def run_reserving_reference():
    return frozen_report(PROFILE, INPUT_DIGEST, ARCHIVE_DIGEST, UNITS, reserving_split, "GF-M92",
                         "gefi_quant.reserving.reserving")
