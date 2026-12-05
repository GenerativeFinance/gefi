"""Bounded public-synthetic fixed-predictor coalition evaluation; no payout."""
from __future__ import annotations
from dataclasses import dataclass, replace, asdict
import argparse
from datetime import datetime, timezone
import hashlib
import itertools
import json
import math
from pathlib import Path
import platform
import random
import re
import statistics
import subprocess
import sys
import time

ROOT = Path(__file__).resolve().parents[3]
sys.path.insert(0, str(ROOT / "evaluation"))
from harness import Protocol, Sample, ProtocolLedger, split, compare_mse

METHOD = "exact-uniform-fixed-predictor-coalition-shapley-v1"
LIMITATIONS = [
    "Public synthetic fixed predictors; no training, retraining Shapley, financial dataset or measured economic value.",
    "Coalition value is baseline MSE minus uniform-ensemble MSE; identities change the game and are not Sybil resistant.",
    "Sample-weight shares use unverified declared counts and are allocation references, not quality or payment approval.",
    "Individual, owner and paired-contrast normal intervals condition on fixed predictors and IID synthetic rows; no multiplicity, selection or regime correction. All games reuse the same seeded row resamples.",
    "Access and query accounting are local research controls, not durable admission or a private-data disclosure mechanism.",
    "v2 extends summary analysis of a previously observed public synthetic holdout; it is not a new independent confirmation or model selection experiment.",
    "Proof, DP, production privacy, economic value and live payout are not established.",
]

def digest(value):
    return hashlib.sha256(json.dumps(value, sort_keys=True, separators=(",", ":"), allow_nan=False).encode()).hexdigest()

def finite(value, bound=1e6):
    return type(value) in (float, int) and math.isfinite(value) and abs(value) <= bound

@dataclass(frozen=True)
class Predictor:
    id: str
    owner: str
    slope: float
    intercept: float
    declared_count: int

    def validate(self):
        if not all(isinstance(v, str) and re.fullmatch(r"[A-Za-z0-9_-]{1,128}", v) for v in (self.id, self.owner)):
            raise ValueError("invalid identity")
        if not finite(self.slope, 100) or not finite(self.intercept, 100):
            raise ValueError("invalid fixed predictor")
        if type(self.declared_count) is not int or not 1 <= self.declared_count <= 10**9:
            raise ValueError("invalid unverified count")

@dataclass(frozen=True)
class Access:
    reader: str
    snapshot_id: str
    snapshot_digest: str
    mode: str

class PublicHoldout:
    """Loader deliberately invoked only after explicit public-synthetic policy."""
    def __init__(self, snapshot_id, snapshot_digest, loader, authorize):
        self.snapshot_id, self.snapshot_digest = snapshot_id, snapshot_digest
        self.loader, self.authorize = loader, authorize
        self.reads = 0

    def read(self, access):
        if access.mode != "public_synthetic" or not self.authorize(access) or access.snapshot_id != self.snapshot_id or access.snapshot_digest != self.snapshot_digest:
            raise PermissionError("evaluation data admission denied before read")
        self.reads += 1
        rows = self.loader()
        if digest([asdict(row) for row in rows]) != self.snapshot_digest:
            raise ValueError("immutable holdout changed")
        return rows

def protocol():
    return Protocol("contribution-fixed-predictors", "v2", "2026-01-01T00:00:00Z", "2026-02-01T00:00:00Z", "2026-03-01T00:00:00Z", "2026-04-01T00:00:00Z", 0, ("public-synthetic",), "not_applicable_synthetic", "no_financial_execution", "one_synthetic_observation", "synthetic_target", "fixed-zero", (20261201, 701))

def synthetic_rows(n=96):
    if type(n) is not int or not 2 <= n <= 256:
        raise ValueError("holdout size must be 2..256")
    rng = random.Random(20261201)
    rows = []
    for i in range(n):
        x = rng.uniform(-2, 2)
        rows.append(Sample(f"row-{i}", "public-synthetic", "2026-03-02T00:00:00Z", "2026-03-01T00:00:00Z", "2026-03-03T00:00:00Z", "public-synthetic-v1", (x,), 1.5*x + .3 + rng.gauss(0, .2)))
    return rows

def validate_game(models, xs, ys):
    if not isinstance(models, (list, tuple)) or not 1 <= len(models) <= 8:
        raise ValueError("one to eight fixed predictors required")
    for model in models:
        model.validate()
    if len({m.id for m in models}) != len(models):
        raise ValueError("duplicate contribution identity")
    if not 2 <= len(xs) <= 256 or len(xs) != len(ys) or not all(finite(x) for x in (*xs, *ys)):
        raise ValueError("invalid aligned held-out rows")

def coalition_scores(models, predictions, ys):
    """Exact marginal average over all subsets, empty coalition is zero baseline."""
    n = len(models)
    baseline = math.fsum(y*y for y in ys) / len(ys)
    values = {0: 0.0}
    for mask in range(1, 1 << n):
        selected = [i for i in range(n) if mask & (1 << i)]
        error = math.fsum((y - math.fsum(predictions[i][j] for i in selected)/len(selected))**2 for j, y in enumerate(ys))/len(ys)
        values[mask] = baseline - error
    scores = []
    for i in range(n):
        scores.append(math.fsum((values[mask | (1 << i)] - values[mask]) / (n * math.comb(n-1, mask.bit_count())) for mask in range(1 << n) if not mask & (1 << i)))
    return scores, values[(1 << n)-1]

def normal_summary(value, draws):
    if (type(value) not in (int, float) or not math.isfinite(value)
            or not 2 <= len(draws) <= 200
            or not all(type(v) in (int, float) and math.isfinite(v) for v in draws)):
        raise ValueError("invalid bounded bootstrap summary")
    se = statistics.stdev(draws)
    return {"score": value, "bootstrap_standard_error": se,
            "nominal_normal_95_interval": [value - 1.96*se, value + 1.96*se]}


def paired_normal_delta(value, baseline_draws, scenario_draws):
    if len(baseline_draws) != len(scenario_draws):
        raise ValueError("paired bootstrap draws must align")
    # Validate before subtraction so booleans/nonfinite values cannot be hidden
    # by arithmetic coercion. These are internal public research summaries.
    normal_summary(0.0, baseline_draws); normal_summary(0.0, scenario_draws)
    return normal_summary(value, [new - old for old, new in zip(baseline_draws, scenario_draws)])


def configuration(bootstrap):
    if type(bootstrap) is not int or not 2 <= bootstrap <= 200:
        raise ValueError("invalid bounded bootstrap")
    return {"bootstrap": bootstrap, "seed": 701, "coefficients_fixed_before_holdout": True,
            "training_runs": 0, "uncertainty": "paired_row_bootstrap_nominal_normal_v1"}


def _evaluate_with_draws(models, xs, ys, bootstrap=80, seed=701):
    validate_game(models, xs, ys)
    if type(bootstrap) is not int or not 2 <= bootstrap <= 200 or type(seed) is not int or not 0 <= seed <= 2**32-1:
        raise ValueError("invalid bounded bootstrap")
    predictions = [[m.slope*x + m.intercept for x in xs] for m in models]
    scores, grand = coalition_scores(models, predictions, ys)
    rng = random.Random(seed)
    samples = []
    for _ in range(bootstrap):
        indices = [rng.randrange(len(ys)) for _ in ys]
        samples.append(coalition_scores(models, [[p[i] for i in indices] for p in predictions], [ys[i] for i in indices])[0])
    total_count = sum(m.declared_count for m in models)
    contributions = []
    for i, model in enumerate(models):
        summary = normal_summary(scores[i], [sample[i] for sample in samples])
        contributions.append({"id": model.id, "owner": model.owner, "declared_count": model.declared_count,
            "unverified_sample_weight_share": model.declared_count/total_count,
            "heldout_contribution": scores[i], "bootstrap_standard_error": summary["bootstrap_standard_error"],
            "nominal_normal_95_interval": summary["nominal_normal_95_interval"]})
    owners, owner_draws = {}, {}
    for owner in sorted({m.owner for m in models}):
        indices = [i for i, model in enumerate(models) if model.owner == owner]
        draws = [math.fsum(sample[i] for i in indices) for sample in samples]
        owner_draws[owner] = draws
        owners[owner] = {**normal_summary(math.fsum(scores[i] for i in indices), draws),
                        "unverified_sample_weight_share": math.fsum(models[i].declared_count/total_count for i in indices)}
    report = {"method": METHOD, "contributions": contributions, "owners": owners,
        "grand_coalition_mse_improvement": grand, "efficiency_residual": abs(math.fsum(scores)-grand),
        "cost": {"fixed_predictors": len(models), "heldout_rows": len(ys),
            "prediction_values_computed": len(models)*len(ys),
            "coalition_utility_evaluations": (bootstrap+1)*((1 << len(models))-1),
            "baseline_mse_evaluations": bootstrap+1, "bootstrap_resamples": bootstrap,
            "private_epsilon": None, "private_release": "unavailable",
            "published_score_values": len(models), "published_interval_endpoints": 2*len(models),
            "scope": "Game/resampling calculations and individual outputs only; full report inventory is separate."}}
    return report, owner_draws


def evaluate(models, xs, ys, bootstrap=80, seed=701):
    return _evaluate_with_draws(models, xs, ys, bootstrap, seed)[0]


def disclosure_inventory(reports, contrasts):
    individuals = sum(len(report["contributions"]) for report in reports.values())
    owners = sum(len(report["owners"]) for report in reports.values())
    return {"individual_score_values": individuals, "individual_standard_errors": individuals,
        "individual_interval_endpoints": 2*individuals,
        "owner_score_values": owners, "owner_standard_errors": owners, "owner_interval_endpoints": 2*owners,
        "paired_owner_contrast_values": len(contrasts), "paired_owner_contrast_standard_errors": len(contrasts),
        "paired_owner_contrast_interval_endpoints": 2*len(contrasts),
        "ensemble_summary_values": 4*len(reports), "owner_a_score_aliases": len(reports),
        "observations_summary_values": 5,
        "unverified_sample_allocation_shares": individuals + owners + len(reports),
        "unverified_sample_share_contrasts": len(contrasts),
        "heldout_population_id_occurrences": sum(len(r["evaluation_contract"]["population_ids"]) for r in reports.values()),
        "raw_holdout_labels": 0, "raw_prediction_vectors": 0, "raw_bootstrap_draws": 0,
        "private_epsilon": None,
        "scope": "Occurrences in this public report, including repeated aliases; excludes structural/runtime/cost metadata and the separate evidence export. Counts are not a DP guarantee."}

def run(bootstrap=80):
    started_at = datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")
    wall, cpu = time.perf_counter(), time.process_time()
    rows = synthetic_rows()
    p = protocol()
    split_manifest = split(rows, p)
    if split_manifest["splits"]["train"] or split_manifest["splits"]["validation"] or len(split_manifest["splits"]["test"]) != len(rows):
        raise ValueError("not a held-out population")
    snapshot_digest = digest([asdict(row) for row in rows])
    access = Access("research-evaluator", "public-synthetic-v1", snapshot_digest, "public_synthetic")
    store = PublicHoldout(access.snapshot_id, snapshot_digest, lambda: rows, lambda a: a.reader == "research-evaluator")
    # Coefficients and scenarios are declared in source before any held-out read.
    models = [Predictor("a", "owner-a", 1.4, .25, 100), Predictor("b", "owner-b", 1.8, .1, 100), Predictor("c", "owner-c", -.7, 1, 100)]
    scenarios = {
        "baseline": models,
        "manipulated_count": [replace(models[0], declared_count=10**8), *models[1:]],
        "duplicate_content_new_identity": [*models, replace(models[0], id="a-clone")],
        "sybil_split_same_total_count": [replace(models[0], declared_count=50), replace(models[0], id="a-sybil", declared_count=50), *models[1:]],
        "cohort_without_c": models[:2],
    }
    ledger = ProtocolLedger()
    ledger.register(replace(p, version="v1"))
    protocol_change = "v2 adds owner covariance, paired contrasts and disclosure inventory to previously observed public synthetic mechanics; predictors/data/games unchanged"
    # Every scenario that reads the holdout is declared with the version, before any read.
    ledger.register(p, parent_version="v1", change_reason=protocol_change,
                    attempts=tuple(f"public-sensitivity-{name}" for name in scenarios))
    reports, owner_draws = {}, {}
    for name, cohort in scenarios.items():
        ledger.use_holdout(p, f"public-sensitivity-{name}")
        selected = store.read(access)
        xs, ys = [row.features[0] for row in selected], [row.actual for row in selected]
        result, draws = _evaluate_with_draws(cohort, xs, ys, bootstrap)
        owner_draws[name] = draws
        predicted = [math.fsum(m.slope*x+m.intercept for m in cohort)/len(cohort) for x in xs]
        result["evaluation_contract"] = compare_mse(p, ys, predicted, [0.0]*len(ys), [r.id for r in selected],
                                                    split_manifest=split_manifest, samples=selected)
        reports[name] = result
    baseline = reports["baseline"]["contributions"]
    for name, result in reports.items():
        result["owner_a_score"] = result["owners"]["owner-a"]["score"]
        result["owner_a_sample_share"] = result["owners"]["owner-a"]["unverified_sample_weight_share"]
    contrasts = {}
    for name in scenarios:
        if name == "baseline":
            continue
        point = reports[name]["owner_a_score"] - reports["baseline"]["owner_a_score"]
        summary = paired_normal_delta(point, owner_draws["baseline"]["owner-a"], owner_draws[name]["owner-a"])
        contrasts[name] = {"owner_id": "owner-a", "score_delta": summary["score"],
            "paired_bootstrap_standard_error": summary["bootstrap_standard_error"],
            "nominal_normal_95_interval": summary["nominal_normal_95_interval"],
            "unverified_sample_weight_share_delta": reports[name]["owner_a_sample_share"] - reports["baseline"]["owner_a_sample_share"],
            "paired_resamples": bootstrap, "additional_holdout_reads": 0,
            "additional_coalition_utility_evaluations": 0}
    count_delta = max(abs(a["heldout_contribution"]-b["heldout_contribution"]) for a,b in zip(baseline,reports["manipulated_count"]["contributions"]))
    return {"source_revision": subprocess.check_output(["git", "rev-parse", "HEAD"], cwd=ROOT, text=True).strip(), "method": METHOD, "started_at": started_at, "completed_at": datetime.now(timezone.utc).isoformat().replace("+00:00", "Z"), "protocol": asdict(p), "protocol_digest": p.digest(), "protocol_change": {"parent_version":"v1","parent_digest":replace(p, version="v1").digest(),"reason":protocol_change}, "snapshot_id": access.snapshot_id, "snapshot_digest": snapshot_digest, "configuration": configuration(bootstrap), "scenarios": reports, "paired_owner_contrasts": contrasts, "disclosure_inventory": disclosure_inventory(reports, contrasts), "observations": {"max_efficiency_residual": max(r["efficiency_residual"] for r in reports.values()), "count_manipulation_score_delta": count_delta, "count_manipulation_share_delta": reports["manipulated_count"]["owner_a_sample_share"]-reports["baseline"]["owner_a_sample_share"], "sybil_owner_score_delta": reports["sybil_split_same_total_count"]["owner_a_score"]-reports["baseline"]["owner_a_score"], "cohort_owner_score_delta": reports["cohort_without_c"]["owner_a_score"]-reports["baseline"]["owner_a_score"]}, "access_cost": {"actual_holdout_reads": store.reads, "public_synthetic_rows_read": store.reads*len(rows), "immutable_attempts": len(ledger.holdout_uses[(p.id,p.version)]), "holdout_scenarios_predeclared": True, "private_data_read": False, "private_epsilon": None, "production_disclosure_authorization": "unavailable", "bootstrap_index_vectors_per_game": bootstrap, "paired_resample_positions": bootstrap, "resampled_coalition_games": bootstrap*len(scenarios), "shared_mse_comparisons": len(scenarios), "scope": "Authorized scoring-loader calls in this experiment; public generation, metadata fingerprinting and unit fixtures are separate."}, "runtime": {"python": platform.python_version(), "platform": platform.platform(), "wall_seconds": time.perf_counter()-wall, "process_cpu_seconds": time.process_time()-cpu}, "limitations": LIMITATIONS}

if __name__ == "__main__":
    parser = argparse.ArgumentParser();parser.add_argument("--out", type=Path);parser.add_argument("--bootstrap", type=int, default=80);parser.add_argument("--describe", action="store_true")
    args = parser.parse_args()
    if args.describe:
        rows = synthetic_rows()
        print(json.dumps({"snapshot_id":"public-synthetic-v1", "snapshot_digest":digest([asdict(r) for r in rows]), "protocol_digest":protocol().digest(), "python":platform.python_version(), "platform":platform.platform(), "configuration":configuration(args.bootstrap)}))
        sys.exit(0)
    if not args.out: parser.error("--out required for an actual experiment")
    report = run(args.bootstrap)
    args.out.parent.mkdir(parents=True, exist_ok=True)
    args.out.write_text(json.dumps(report, indent=2, allow_nan=False)+"\n")
    print(json.dumps({"out":str(args.out),"observations":report["observations"],"proof":"not_run","privacy":"not_run","payout":"not_run"}))
