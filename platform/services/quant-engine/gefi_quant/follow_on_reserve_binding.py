"""Bind a preferred follow-on analysis to the ledger's opening reserve."""

from hashlib import sha256
import json

from .cash import NumericalError
from .follow_on_portfolio import portfolio_follow_on
from .follow_on_preferred import MODEL, preferred_follow_on, record_reserve_decision
from .reference_common import blocked, fields, metadata, nonnegative

VERSION = "follow-on-preferred-1.1.0"
PORTFOLIO_VERSION = "follow-on-portfolio-1.1.0"


def _digest(value):
    return sha256(json.dumps(value, sort_keys=True, separators=(",", ":")).encode()).hexdigest()


def _bind(analysis_digest, reserves):
    body = {
        "modelVersion": VERSION,
        "reservesMinor": reserves,
        "legacyDecisionDigest": analysis_digest,
    }
    return {**body, "digestSha256": _digest(body)}


def preferred_follow_on_bound(c):
    """Retain the preferred-round economics and bind the supplied opening reserve."""
    result = {**preferred_follow_on(c), "modelVersion": VERSION}
    if result["computationStatus"] == "blocked":
        return result
    return {**result, "decisionDigest": _bind(result["decisionDigest"], c["fund"]["reservesMinor"])}


def portfolio_follow_on_bound(c):
    """Apply the reserve binding to each company's decision in the portfolio."""
    result = {**portfolio_follow_on(c), "modelVersion": PORTFOLIO_VERSION}
    if result["computationStatus"] == "blocked":
        return result
    return {
        **result,
        "companies": [
            {**row, "analysisModelVersion": VERSION, "decisionDigest": _bind(row["decisionDigest"], result["reservesMinor"])}
            for row in result["companies"]
        ],
        "recommendation": "none_team_records_decisions_with_record_bound_reserve_decision",
    }


def record_bound_reserve_decision(c):
    """Record a decision only against the opening reserve bound to its analysis."""
    fields(c, "currency minorDigits requestedAssurance analysisDigest decision ledger", "reserveDecision")
    meta = metadata(c, MODEL, VERSION)
    if c["requestedAssurance"] == "proof_required":
        return blocked(meta)

    digest = c["analysisDigest"]
    fields(digest, "modelVersion reservesMinor legacyDecisionDigest digestSha256", "analysisDigest")
    if digest["modelVersion"] != VERSION:
        raise NumericalError("DIGEST_VERSION", "analysisDigest.modelVersion")
    body = {key: value for key, value in digest.items() if key != "digestSha256"}
    if _digest(body) != digest["digestSha256"]:
        raise NumericalError("DIGEST_INTEGRITY", "analysisDigest.digestSha256")

    ledger = c["ledger"]
    fields(ledger, "fundId reservesMinor commitments", "ledger")
    analyzed = nonnegative(digest["reservesMinor"], "analysisDigest.reservesMinor")
    opening = nonnegative(ledger["reservesMinor"], "ledger.reservesMinor")
    if analyzed != opening:
        raise NumericalError("ANALYSIS_RESERVE_MISMATCH", "ledger.reservesMinor")

    # Reuse the existing decision and commitment checks against the verified legacy analysis.
    result = record_reserve_decision({**c, "analysisDigest": digest["legacyDecisionDigest"]})
    entry = {**result["entry"], "analysisDigestSha256": digest["digestSha256"]}
    result["ledger"]["commitments"][-1] = entry
    return {**result, **meta, "entry": entry}
