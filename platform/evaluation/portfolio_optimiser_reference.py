"""Validate the Session 03 GF-M02 reference profile with the shared protocol."""
from hashlib import sha256
import json
from pathlib import Path
import sys

from harness import Protocol, ProtocolLedger, Sample, split

OWNER_TESTS = Path(__file__).resolve().parents[1] / "services/quant-engine/tests"
sys.path.insert(0, str(OWNER_TESTS))
from reference_study import replay

PROFILE = "portfolio-2026-12-03"
STUDIES = OWNER_TESTS / "reference_studies"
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
    ledger = ProtocolLedger()
    ledger.register(protocol)
    samples = []
    for case in cases:
        market = case["input"]["market"]
        samples.append(Sample(case["id"], case["id"], at(market["asOfDate"]),
                              at(market["covarianceAsOfDate"]), at(market["period"]["endExclusive"]),
                              market["covarianceSourceId"], (0,), 0))
    manifest = split(samples, protocol)
    if set(manifest["splits"]["test"]) != set(ids) or manifest["excluded"]:
        raise ValueError("optimiser evaluation population differs from its plan")
    return protocol, manifest


def run_portfolio_reference():
    if not __debug__:
        raise RuntimeError("required owner reference checks need Python assertions")
    source = (STUDIES / f"{PROFILE}-inputs.json").read_bytes()
    archive = (STUDIES / f"{PROFILE}-observed.json").read_bytes()
    if sha256(source).hexdigest() != INPUT_DIGEST or sha256(archive).hexdigest() != ARCHIVE_DIGEST:
        raise ValueError("portfolio reference inputs or archived receipt changed")
    cases = json.loads(source)["cases"]
    protocol, manifest = portfolio_split(cases)
    rows = replay(PROFILE)
    metrics = {name: {"unit": unit, "matched": sum(check["path"] == name for row in rows for check in row["checks"])}
               for name, unit in UNITS.items()}
    for metric in metrics.values():
        metric["denominator"] = metric["matched"]
    if len(rows) != len(cases) or any(not metric["matched"] for metric in metrics.values()):
        raise ValueError("portfolio reference criteria were not fully covered")
    return {
        "profile": PROFILE, "version": protocol.version, "scope": "public_synthetic_reference", "status": "passed",
        "experiment_id": "GF-M02", "experiment_status": "not_run", "proof_status": "not_run", "privacy_status": "not_run",
        "producer": "gefi_quant.portfolio_optimiser.portfolio_optimiser", "fixture_sha256": INPUT_DIGEST,
        "archived_observations_sha256": ARCHIVE_DIGEST, "baseline_id": protocol.baseline_id,
        "horizon": protocol.horizon, "cost_basis": protocol.cost_basis, "protocol": manifest,
        "metrics": metrics, "observations": rows,
    }
