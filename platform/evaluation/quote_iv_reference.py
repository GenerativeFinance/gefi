"""Replay the independent Black-76 checks with the current numerical runtime."""
from datetime import date, timedelta
from hashlib import sha256
import platform
import sys

from frozen_owner_study import STUDIES, frozen_report, study_split
from gefi_quant.quote_iv import artifact_digest
from harness import Protocol, Sample
from liquidity_reference import at

PROFILE = "quote-iv-2026-12-03"
INPUT_DIGEST = "ad14f9bcd9fde6477e1907205c2e710dd70f3ab50ed6195663a199def160af7b"
ARCHIVE_DIGEST = "15a583fdd9ce7ad6a779e55d844e7cb373756f912b03a923f44edd989d3a54e6"
DIFFERENCES_DIGEST = "d1de974a371bea1553da97ed235942247b8710c9f7fa8e5d997446473e5f37ca"
UNITS = {
    "acceptedCount": "quote count",
    "code": "capability status code",
    "computationStatus": "tagged computation outcome",
    "parityChecks.0.matched": "spread parity flag",
    "parityChecks.0.midpointResidual": "unrounded USD per underlying unit",
    "quotes.0.acceptedForCalibration": "calibration eligibility flag",
    "quotes.0.candidateImpliedVolatility": "annualized decimal volatility or null",
    "quotes.0.code": "controlled quote exclusion code",
    "quotes.0.illConditioned": "conditioning flag",
    "quotes.0.impliedVolatility": "annualized decimal volatility or null",
    "quotes.0.reconstructedPrice": "unrounded USD per underlying unit",
    "quotes.0.solver.converged": "solver convergence flag",
    "quotes.0.status": "tagged quote outcome",
    "quotes.0.vegaPerAnnualizedVolatility": "unrounded USD per underlying unit per unit of annualized decimal volatility",
    "quotes.0.yearFractionExact": "exact ACT/365F fraction",
}


def quote_split(cases):
    protocol = Protocol(
        PROFILE, "v1", at("2024-01-01"), at("2024-05-01"), at("2024-12-31"), at("2029-01-01"),
        0, tuple(case["id"] for case in cases), "Synthetic European forward quotes with explicit discount factors.",
        "Unrounded prices per underlying unit, supplied spreads, no transaction costs.",
        "Point-in-time quote inversion with supplied ACT/365F maturity", "criterion comparisons",
        "session03-independent-mpmath-black76-80-digit-v1", (0,),
    )
    samples = []
    for case in cases:
        inputs = case["input"]
        valuation = inputs["valuationDate"]
        end = (date.fromisoformat(valuation) + timedelta(days=1)).isoformat()
        sources = sorted({quote["sourceId"] for quote in inputs["quotes"]})
        samples.append(Sample(case["id"], case["id"], at(valuation), at(valuation), at(end), "|".join(sources), (0,), 0))
    return study_split(protocol, samples)


def run_quote_iv_reference():
    differences = (STUDIES / f"{PROFILE}-differences.json").read_bytes()
    if sha256(differences).hexdigest() != DIFFERENCES_DIGEST:
        raise ValueError("archived quote differences changed")
    report = frozen_report(PROFILE, INPUT_DIGEST, ARCHIVE_DIGEST, UNITS, quote_split, "GF-M89",
                           "gefi_quant.quote_iv.quote_iv", require_exact_archive=False)
    for row in report["observations"]:
        observed = row["observed"]
        if observed.get("artifactType") == "validated_european_forward_quote_iv":
            payload = {key: value for key, value in observed.items() if key != "artifactSha256"}
            if observed.get("artifactSha256") != artifact_digest(payload):
                raise ValueError(f"quote artifact digest changed for {row['id']}")
    return {
        **report,
        "archived_differences_sha256": DIFFERENCES_DIGEST,
        "replay_runtime": {"python": sys.version, "implementation": platform.python_implementation(),
                           "os": platform.platform(), "libc": list(platform.libc_ver())},
    }
