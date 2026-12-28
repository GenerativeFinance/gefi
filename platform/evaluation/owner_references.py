"""Execute pinned owner reference scenarios with the shared time-aware protocol."""
import argparse
from hashlib import sha256
import json
from pathlib import Path
import subprocess
import sys

from harness import Protocol, ProtocolLedger, Sample, split

PLATFORM = Path(__file__).resolve().parents[1]
QUANT = PLATFORM / "services/quant-engine"
sys.path.insert(0, str(QUANT))
from gefi_quant.cash_artifact import cash_flow_artifact
from gefi_quant.vc_portfolio import vc_portfolio


def at(day):
    return day + "T00:00:00Z"


def observation(actual, expected):
    return {"actual": actual, "expected": expected, "matches": actual == expected}


def project(actual, expected):
    if isinstance(expected, dict):
        return {key: project(actual[key], value) for key, value in expected.items()}
    if isinstance(expected, list) and len(actual) == len(expected):
        return [project(item, value) for item, value in zip(actual, expected)]
    return actual


def cash_observation(case):
    artifact = cash_flow_artifact(case["producerInput"])
    result = artifact["result"]
    expected = case["expected"]
    observed = {
        "periodClosingMinor": [row["closingMinor"] for row in result["periods"]],
        "thresholdDate": result["thresholdCrossing"].get("date"),
        "zeroDate": result["zeroCashCrossing"].get("date"),
        "staticStatus": result["staticRunway"]["status"],
        "pendingReceiptsMinor": result["pendingReceiptsMinor"],
    }
    return artifact, {
        "period-balances": observation(observed["periodClosingMinor"], expected["periodClosingMinor"]),
        "cash-crossing-and-runway-tags": observation(
            {key: observed[key] for key in ("thresholdDate", "zeroDate", "staticStatus")},
            {key: expected[key] for key in ("thresholdDate", "zeroDate", "staticStatus")}),
        "pending-receipt-balance": observation(observed["pendingReceiptsMinor"], expected["pendingReceiptsMinor"]),
        "complete-owner-artifact": observation(artifact, case["artifact"]),
    }


def portfolio_observation(case):
    result = vc_portfolio(case["input"])
    expected = case["expected"]
    balances = {key: value for key, value in expected.items() if key.endswith("Minor")}
    holdings = {key: value for key, value in expected.items() if key not in balances}
    criteria = {"exact-cash-and-nav": observation(project(result, balances), balances)}
    if holdings:
        criteria["position-units-and-rational-multiples"] = observation(project(result, holdings), holdings)
    return result, criteria


PROFILES = {
    "cash": {
        "fixture": "cash-artifact-producer-fixtures.json",
        "fixture_sha256": "9f4048965ca6bb3b7b2f5dd323de90cb5390f499937c371f6e6d2df9177a861f",
        "baseline": "session03-independent-cash-hand-reference",
        "costs": "Explicit forecast receipts, payments and dated events from owner inputs.",
        "horizon": "Owner-declared calendar month periods",
        "universe_policy": "All named public synthetic cash scenarios from the frozen owner fixture.",
        "producer": "gefi_quant.cash_artifact.cash_flow_artifact",
        "criteria": {"period-balances": "USD minor units", "cash-crossing-and-runway-tags": "UTC dates and state tags",
                     "pending-receipt-balance": "USD minor units", "complete-owner-artifact": "exact serialized values"},
    },
    "vc-portfolio": {
        "fixture": "vc-portfolio-fixtures.json",
        "fixture_sha256": "207357cfdf5cfcc44d3a706008abbe9e422a4c8d76cb74b8cef6e21f904b7372",
        "baseline": "session03-independent-portfolio-hand-reference",
        "costs": "Whole-as-converted owner fixture policy with no fund fees. Input includes actual scenario cash events and explicit FX where applicable.",
        "horizon": "Owner-declared valuation as-of date",
        "universe_policy": "Frozen synthetic holdings from the owner cases, including the written-off position.",
        "producer": "gefi_quant.vc_portfolio.vc_portfolio",
        "criteria": {"exact-cash-and-nav": "USD minor units",
                     "position-units-and-rational-multiples": "exact units, rational numerators and denominators"},
    },
}


def run_profile(name, source=None):
    profile = PROFILES[name]
    path = QUANT / "tests" / profile["fixture"]
    raw = path.read_bytes() if source is None else source
    fixture_digest = sha256(raw).hexdigest()
    if fixture_digest != profile["fixture_sha256"]:
        raise ValueError("reference fixture identity mismatch")
    cases = json.loads(raw)["cases"]
    if not cases:
        raise ValueError("required reference population is empty")
    ids = tuple(case["id"] for case in cases)
    protocol = Protocol(
        f"{name}-owner-reference", "v1", at("2025-01-01"), at("2025-07-01"),
        at("2026-01-01"), at("2029-01-01"), 0, ids, profile["universe_policy"], profile["costs"],
        profile["horizon"], "criterion comparisons", profile["baseline"], (0,),
    )
    ledger = ProtocolLedger()
    ledger.register(protocol)
    samples = []
    for case in cases:
        if name == "cash":
            cutoff = at(case["producerInput"]["input"]["startDate"])
            end = at(case["artifact"]["result"]["endExclusive"])
        else:
            cutoff = at(case["input"]["asOfDate"])
            # The frozen reference is evaluated immediately after the as-of cutoff.
            end = cutoff.replace("00:00:00Z", "00:00:01Z")
        samples.append(Sample(case["id"], case["id"], cutoff, cutoff, end, fixture_digest, (0,), 0))
    split_manifest = split(samples, protocol)
    if set(split_manifest["splits"]["test"]) != set(ids) or split_manifest["excluded"]:
        raise ValueError("reference population does not match its protocol")
    observe = cash_observation if name == "cash" else portfolio_observation
    rows = []
    for case, sample in zip(cases, samples):
        result, criteria = observe(case)
        rows.append({"id": case["id"], "information_cutoff": sample.prediction_at, "criteria": criteria, "result": result})
    metrics = {}
    for criterion, unit in profile["criteria"].items():
        checks = [row["criteria"][criterion] for row in rows if criterion in row["criteria"]]
        if not checks:
            raise ValueError(f"required reference criterion was not executed: {criterion}")
        metrics[criterion] = {"unit": unit, "matched": sum(check["matches"] for check in checks), "denominator": len(checks)}
    return {
        "profile": protocol.id, "version": protocol.version, "scope": "public_synthetic_reference",
        "status": "passed" if all(m["matched"] == m["denominator"] for m in metrics.values()) else "failed",
        "experiment_status": "not_run", "proof_status": "not_run", "privacy_status": "not_run",
        "producer": profile["producer"], "fixture": profile["fixture"], "fixture_sha256": fixture_digest,
        "baseline_id": protocol.baseline_id, "cost_basis": protocol.cost_basis, "horizon": protocol.horizon,
        "design": "Frozen public reference cases with no fit or blind holdout.",
        "protocol": split_manifest, "metrics": metrics, "observations": rows,
    }


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--output", type=Path, required=True)
    args = parser.parse_args()

    def git(*argv):
        return subprocess.check_output(["git", *argv], cwd=PLATFORM)

    if git("status", "--porcelain").strip():
        raise ValueError("reference receipt needs a clean source checkout")
    revision = git("rev-parse", "HEAD").decode().strip()
    source_tree = git("ls-tree", "-r", "HEAD", "--", "evaluation", "services/quant-engine")
    from black_variance_curve_reference import run_black_variance_curve_reference
    from gfm44_v11_reference import run_gfm44_v11_reference
    from gfm36_conversion_reference import run_gfm36_conversion_reference
    from gfm57_causal_reference import run_gfm57_causal_reference
    from gfm73_execution_references import run_gfm73_execution_references
    from irrbb_nmd_admission import run_irrbb_nmd_reference
    from liquidity_reference import run_liquidity_reference
    from portfolio_optimiser_reference import run_portfolio_reference
    from quote_iv_reference import run_quote_iv_reference
    from reserving_reference import run_reserving_reference
    from risk_parity_reference import run_risk_parity_reference
    from s02_model_references import run_s02_model_references
    from s03_model_references import run_s03_model_references
    from s06_model_references import run_s06_model_references
    from s07_model_references import run_s07_model_references
    from treasury_reference import run_treasury_reference

    results = [run_profile(name) for name in PROFILES] + [
        run_quote_iv_reference(), run_black_variance_curve_reference(),
        run_portfolio_reference(), run_liquidity_reference(), run_risk_parity_reference(), run_reserving_reference(),
        run_treasury_reference(), *run_s02_model_references(), *run_s03_model_references(), run_irrbb_nmd_reference(),
        *run_s06_model_references(),
        *run_s07_model_references(),
        *run_gfm73_execution_references(),
        run_gfm57_causal_reference(),
        run_gfm36_conversion_reference(),
        run_gfm44_v11_reference(),
    ]
    with args.output.open("x") as file:
        json.dump({"source_revision": revision, "source_tree_sha256": sha256(source_tree).hexdigest(),
                   "python_version": sys.version.split()[0], "profiles": results}, file, indent=2)
        file.write("\n")
    return int(any(result["status"] != "passed" for result in results))


if __name__ == "__main__":
    raise SystemExit(main())
