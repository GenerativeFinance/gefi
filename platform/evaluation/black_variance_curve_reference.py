"""Replay the independent Black term-variance references and retain actual timings."""
from datetime import date, timedelta
from hashlib import sha256
import platform
import sys

from frozen_owner_study import STUDIES, frozen_report, study_split
from gefi_quant.quote_iv import artifact_digest
from harness import Protocol, Sample
from liquidity_reference import at

PROFILE = "black-variance-curve-2026-12-03"
INPUT_DIGEST = "d8d4b9284a6f1592adfe86d044de7f57e44fe80d42fec3b69c32192a1ecbe1b1"
ARCHIVE_DIGEST = "aa4b24f17dd54b8f44512b6549102511787db20b80b9a1a122d98b4e50440231"
DIFFERENCES_DIGEST = "41a9562ce99d85a33f2dcc1ca66db9b0207e0e3833121a1c06948bc4b72043a4"
UNITS = {
    "accepted": "required diagnostic acceptance flag",
    "candidateCurve": "candidate curve or null",
    "candidateCurve.knots.0.totalVariance": "annualized decimal volatility squared times ACT/365F years",
    "candidateCurve.knots.1.totalVariance": "annualized decimal volatility squared times ACT/365F years",
    "code": "capability status code",
    "computationStatus": "tagged computation outcome",
    "curve": "accepted curve or null",
    "curve.knots.0.totalVariance": "annualized decimal volatility squared times ACT/365F years",
    "curve.knots.1.totalVariance": "annualized decimal volatility squared times ACT/365F years",
    "curve.knots.1.upperBoundActive": "total variance cap flag",
    "errorCode": "controlled input outcome code",
    "exclusions.0.code": "controlled quote exclusion code",
    "field": "controlled input field",
    "holdout.comparedQuotes": "holdout quote count",
    "holdout.status": "holdout coverage status",
    "holdout.weightedPriceRMSE": "unrounded USD per underlying unit or null",
    "parameterSensitivity.0.upTotalVarianceDeltas.0": "exact rational total variance increment",
    "parameterSensitivity.0.upTotalVarianceDeltas.1": "exact rational total variance increment",
    "queryResults.0.annualizedVolatility": "annualized decimal volatility or null",
    "queryResults.0.status": "query availability status",
    "queryResults.0.totalVariance": "annualized decimal volatility squared times ACT/365F years",
    "queryResults.1.annualizedVolatility": "annualized decimal volatility or null",
    "queryResults.1.price": "unrounded USD per underlying unit or null",
    "requiredDiagnostics.absolutePriceResidual": "required price residual gate",
    "requiredDiagnostics.inputMidpointStrikeGrids": "required input strike grid gate",
    "requiredDiagnostics.requiredHoldout": "required holdout coverage gate",
    "solver.converged": "solver convergence flag",
    "solver.merges": "weighted isotonic merge count",
}


def variance_curve_split(cases):
    protocol = Protocol(
        PROFILE, "v1", at("2024-01-01"), at("2024-05-01"), at("2024-12-31"), at("2029-01-01"),
        0, tuple(case["id"] for case in cases), "Synthetic European Black quotes with supplied calibration and holdout roles.",
        "Unrounded prices per underlying unit. No transaction costs.",
        "Point-in-time flat-strike total variance with an explicit maturity range",
        "criterion comparisons", "session03-mpmath-black76-and-independent-weighted-pooling-v1", (0,),
    )
    samples = []
    for case in cases:
        quote = case["input"]["quoteArtifact"]
        valuation = quote["valuationDate"]
        end = (date.fromisoformat(valuation) + timedelta(days=1)).isoformat()
        sources = sorted({row["sourceId"] for row in quote["input"]["quotes"]})
        samples.append(Sample(case["id"], case["id"], at(valuation), at(valuation), at(end), "|".join(sources), (0,), 0))
    return study_split(protocol, samples)


def verify_artifact(observed, field):
    body = {key: value for key, value in observed.items() if key != field}
    if observed[field] != artifact_digest(body):
        raise ValueError(f"variance curve artifact identity mismatch for {field}")


def run_black_variance_curve_reference():
    differences = (STUDIES / f"{PROFILE}-differences.json").read_bytes()
    if sha256(differences).hexdigest() != DIFFERENCES_DIGEST:
        raise ValueError("archived variance curve differences changed")
    report = frozen_report(PROFILE, INPUT_DIGEST, ARCHIVE_DIGEST, UNITS, variance_curve_split, "GF-M89",
                           "gefi_quant.black_variance_curve.black_variance_curve", require_exact_archive=False)
    for row in report["observations"]:
        observed = row["observed"]
        if "measuredRuntimeSeconds" in observed:
            verify_artifact(observed, "executionArtifactSha256")
        for field in ("curve", "candidateCurve"):
            curve = observed.get(field)
            if curve is not None:
                verify_artifact(curve, "artifactSha256")
                if curve["versionId"] != artifact_digest(curve["definition"]):
                    raise ValueError("curve version does not match its mathematical definition")
    return {
        **report,
        "archived_differences_sha256": DIFFERENCES_DIGEST,
        "replay_runtime": {"python": sys.version, "implementation": platform.python_implementation(),
                           "os": platform.platform(), "libc": list(platform.libc_ver())},
    }
