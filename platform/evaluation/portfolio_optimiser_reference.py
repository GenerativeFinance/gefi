"""Validate the Session 03 GF-M02 reference profile with the shared protocol."""
from harness import Protocol, Sample
from frozen_owner_study import STUDIES, frozen_report, study_split

PROFILE = "portfolio-2026-12-03"
INPUT_DIGEST = "8b1cb4b96d90d23da52422d462c4a215e140dfe65a5e95dcf747d524aac5a2ab"
ARCHIVE_DIGEST = "d8e790cf061c73cd5742235358548a5a1706eb8179adc922cc696f3722dd0574"
UNITS = {
    "weights.0.weight": "dimensionless rational",
    "variance": "period return squared",
    "objective": "declared objective value",
    "volatility": "period decimal return",
    "computationStatus": "tagged availability",
    "weights": "weights availability",
    "code": "controlled outcome code",
}


def at(day):
    return day + "T00:00:00Z"


def portfolio_split(cases):
    ids = tuple(case["id"] for case in cases)
    protocol = Protocol(
        PROFILE, "v1", at("2025-01-01"), at("2025-07-01"), at("2026-01-01"), at("2027-01-01"),
        0, ids, "Exact fixture asset order and dated covariance; no market universe data.",
        "Synthetic optimisation reference. Turnover constrains weights and no execution costs are estimated.",
        "Declared simple-return period", "criterion comparisons", "session03-constrained-portfolio-hand-reference", (0,),
    )
    return allocation_split(protocol, cases)


def allocation_split(protocol, cases):
    samples = []
    for case in cases:
        market = case["input"]["market"]
        samples.append(Sample(case["id"], case["id"], at(market["asOfDate"]),
                              at(market["covarianceAsOfDate"]), at(market["period"]["endExclusive"]),
                              market["covarianceSourceId"], (0,), 0))
    return study_split(protocol, samples)


def run_portfolio_reference():
    return frozen_report(PROFILE, INPUT_DIGEST, ARCHIVE_DIGEST, UNITS, portfolio_split, "GF-M02",
                         "gefi_quant.portfolio_optimiser.portfolio_optimiser")
