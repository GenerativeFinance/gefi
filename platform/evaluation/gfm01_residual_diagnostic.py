"""Post-hoc interval diagnostic on the retained GF-M01 vintage-replay artifacts."""

import argparse
from hashlib import sha256
import json
from pathlib import Path
import platform
from random import Random
from statistics import mean
import subprocess

from gfm_experiments import HERE
from backtest import instant
from cashflow_generator_experiment import crps, quantile

RESULTS = HERE / "results/gfm01-vintage-replay"
SOURCES = {
    "development": ("development-attempt-1.json", "450b179e78f2cc78d39c00b140a1c3aa3151667d360d8d569039a697bbc23262"),
    "final": ("final-attempt-1.json", "32f1ccc1e23a26431c39ec4c00b4bada57a2d40fc2e65102be65caf93e59dfb8"),
}
SEED = 11461
DRAWS = 128
LEVEL = 0.8


def load_sources(folder=RESULTS):
    selected = {}
    for stage, (name, expected) in SOURCES.items():
        raw = (folder / name).read_bytes()
        if sha256(raw).hexdigest() != expected:
            raise ValueError(f"{stage} retained attempt digest differs")
        selected[stage] = json.loads(raw)
    if selected["development"]["protocolSha256"] != selected["final"]["protocolSha256"]:
        raise ValueError("retained protocol identities differ")
    return selected


def empirical_samples(development, row, conditioned, rng):
    origin = instant(row["forecastOrigin"])
    residuals = [float(ref["actual"]) - float(ref["forecast"]) for ref in development
                 if instant(ref["actualPublishedAt"]) < origin and (not conditioned or row["horizon"] == ref["horizon"])]
    if not residuals:
        raise ValueError("no eligible development residuals")
    centre = float(row["forecast"])
    return [centre + rng.choice(residuals) for _ in range(DRAWS)], len(residuals)


def interval_scores(lo, hi, y):
    if hi < lo:
        raise ValueError("reversed interval")
    width = hi - lo
    penalty = max(lo - y, y - hi, 0) * 2 / (1 - LEVEL)
    return {"coverage": int(lo <= y <= hi), "width": width, "intervalScore": width + penalty}


def analyse(retained):
    summary = {}
    rng = Random(SEED)
    for target, table in sorted(retained["final"]["targets"].items()):
        development = retained["development"]["targets"][target]
        if table["unit"] != development["unit"]:
            raise ValueError("retained target unit differs")
        rows = []
        for row in table["observations"]:
            if instant(row["actualPublishedAt"]) <= instant(row["forecastOrigin"]):
                raise ValueError("the target was already public at prediction")
            y = float(row["actual"])
            ensemble = {}
            for method, conditioned in (("targetPooled", False), ("horizonConditional", True)):
                predicted, support = empirical_samples(development["observations"], row, conditioned, rng)
                if target == "unemployment" and any(not 0 <= value <= 100 for value in predicted):
                    raise ValueError("unemployment sample outside the rate domain")
                lo, hi = quantile(predicted, 0.1), quantile(predicted, 0.9)
                ensemble[method] = {"samples": predicted, "developmentSupport": support, "crps": crps(predicted, y),
                                    "bounds": [lo, hi], **interval_scores(lo, hi, y)}
            rows.append({
                "retained": row, "ensembles": ensemble,
                "retainedInterval": interval_scores(float(row["lower"]), float(row["upper"]), y),
                "lastReleaseAbsoluteError": abs(float(row["baseline"]) - y),
                "retainedPointAbsoluteError": abs(float(row["forecast"]) - y),
            })
        categories = {method: {k: mean(row["ensembles"][method][k] for row in rows)
                              for k in ("coverage", "width", "intervalScore", "crps")}
                      for method in ("targetPooled", "horizonConditional")}
        categories["retainedInterval"] = {k: mean(row["retainedInterval"][k] for row in rows)
                                          for k in ("coverage", "width", "intervalScore")}
        summary[target] = {
            "unit": table["unit"], "retainedTargetStatus": table["status"], "rows": rows, "metrics": categories,
            "lastReleaseMae": mean(row["lastReleaseAbsoluteError"] for row in rows),
            "retainedPointMae": mean(row["retainedPointAbsoluteError"] for row in rows),
        }
    return {"modelId": "GF-M01", "diagnostic": "gfm01-residual-diagnostic-1.0.0", "scope": "posthoc_retained_synthetic_observations",
            "originalFinalStatus": retained["final"]["status"], "sourceAttempts": SOURCES,
            "protocolSha256": retained["final"]["protocolSha256"], "draws": DRAWS, "seed": SEED, "intervalLevel": LEVEL,
            "targets": summary}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    report = analyse(load_sources())
    report["python"] = platform.python_version()
    report["sourceRevision"] = subprocess.check_output(["git", "rev-parse", "HEAD"], cwd=HERE, text=True).strip()
    with args.output.open("x", encoding="utf-8") as output:
        json.dump(report, output, separators=(",", ":"), allow_nan=False)
        output.write("\n")


if __name__ == "__main__":
    main()
