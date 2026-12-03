"""Check the frozen bounded allocation cases at their covariance cutoff."""
from frozen_owner_study import frozen_report
from harness import Protocol
from portfolio_optimiser_reference import allocation_split, at

PROFILE = "risk-parity-scaled-2026-12-03"
INPUT_DIGEST = "a6d5d41e59eee26866aa461d1e7a73a4b60eda6f906d95e72f708bffd0abe03b"
ARCHIVE_DIGEST = "d0f28343bc48acb10c2127c645111154081502586bcab0ecdccc2d283a7eba0f"
UNITS = {
    "candidate.originalRisk.variance": "period return squared",
    "candidate.effectiveRisk.riskShares.0": "dimensionless variance-contribution share",
    "computationStatus": "tagged allocation outcome",
    "candidate.fundingIdentityResidualMinor": "USD rational minor units",
}


def risk_parity_split(cases):
    protocol = Protocol(
        PROFILE, "v1", at("2025-01-01"), at("2025-07-01"), at("2026-01-01"), at("2027-01-01"),
        0, tuple(case["id"] for case in cases), "Frozen synthetic asset order, covariance, and risk budgets.",
        "Declared bounds, turnover and funding identities for synthetic allocations.",
        "Declared simple-return period", "criterion comparisons", "session03-bounded-risk-budget-hand-reference", (0,),
    )
    return allocation_split(protocol, cases)


def run_risk_parity_reference():
    return frozen_report(PROFILE, INPUT_DIGEST, ARCHIVE_DIGEST, UNITS, risk_parity_split, "GF-M70",
                         "gefi_quant.risk_parity.risk_parity")
