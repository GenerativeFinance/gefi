"""GF-M41 follow-up: discount-rate ranking sensitivity, Fisher crossovers and nominal/real basis.

Calls the unchanged slice-1 `capital_budgeting` module: every grid rate is a full
`capital_budget` rerun with only its rate field (and, after an explicit basis
conversion, its matching `cashFlowBasis`) replaced. Crossover rates are read from
slice-1 `appraise` on difference flows. Nominal/real conversion is exact.
"""

from __future__ import annotations

import copy
from fractions import Fraction

from .capital_budgeting import appraise, capital_budget
from .cash import NumericalError, amount, integer
from .reference_common import blocked, fields, metadata, ratio

VERSION = "capital-budgeting-sensitivity-1.0.0"
SLICE1_FIELDS = (
    "currency minorDigits valuationDate periodDays discountRatePpmPerPeriod "
    "cashFlowBasis paybackConvention capitalBudgetMinor projects"
)
PPM = 1_000_000
RATE_MIN, RATE_MAX = -999_999, 10_000_000  # slice-1 `discounting.npv` domain
WORK_LIMIT = 2**21  # grid rates x subsets enumerated by slice-1 selection
BASES = ("nominal", "real")
UNITS = {
    "money": "integer_minor_units_of_currency_exact_ratio_when_fractional",
    "ratePpm": "parts_per_million_per_explicit_period",
    "rate": "ratio_per_explicit_period",
    "inflationPpm": "parts_per_million_per_explicit_period",
    "profitabilityIndex": "dimensionless_ratio",
    "rank": "competition_rank_1_highest_ties_share_rank",
    "periodIndex": "index_on_declared_valuation_date_grid",
}


def _frac(r: dict) -> Fraction:
    return Fraction(int(r["numerator"]), int(r["denominator"]))


def _to_nominal(rate: Fraction, basis: str, infl: Fraction) -> Fraction:
    """Exact Fisher relation (1+n) = (1+r)(1+i)."""
    return rate if basis == "nominal" else (1 + rate) * (1 + infl) - 1


def _to_basis(rate: Fraction, basis: str, target: str, infl: Fraction) -> Fraction:
    nominal = _to_nominal(rate, basis, infl)
    return nominal if target == "nominal" else (1 + nominal) / (1 + infl) - 1


def _flows_on(flows: list, basis: str, target: str, infl: Fraction) -> list:
    """Exact (1+i)^t restatement; t is the period index on the declared grid."""
    if basis == target:
        return [Fraction(c) for c in flows]
    sign = 1 if target == "nominal" else -1
    return [Fraction(c) * (1 + infl) ** (sign * t) for t, c in enumerate(flows)]


def _npv(flows: list, rate: Fraction) -> Fraction:
    return sum((Fraction(c) / (1 + rate) ** t for t, c in enumerate(flows)), Fraction(0))


def _ranks(values: dict) -> dict:
    """Competition ranks by exact value descending; ties share a rank."""
    return {k: 1 + sum(w > v for w in values.values()) for k, v in values.items()}


def _validate_inflation(value) -> tuple:
    fields(value, "basis inflationPpm convertTo", "inflation")
    if value["basis"] not in BASES:
        raise NumericalError("INFLATION_BASIS", "inflation.basis")
    if value["convertTo"] not in BASES + (None,):
        raise NumericalError("INFLATION_BASIS", "inflation.convertTo")
    ppm = integer(value["inflationPpm"], RATE_MIN, RATE_MAX, "inflation.inflationPpm")
    return value["basis"], Fraction(ppm, PPM), value["convertTo"]


def _validate_grid(grid) -> list:
    if not isinstance(grid, list) or not 1 <= len(grid) <= 50:
        raise NumericalError("RATE_GRID_LIMIT", "rateGridPpm")
    for rate in grid:
        integer(rate, RATE_MIN, RATE_MAX, "rateGridPpm")
    if any(b <= a for a, b in zip(grid, grid[1:])):
        raise NumericalError("RATE_GRID_ORDER", "rateGridPpm")
    return grid


def _grid_row(base, flows, rate_ppm, rate_basis, flow_basis, analysis, infl):
    rate = Fraction(rate_ppm, PPM)
    on_flow = _to_basis(rate, rate_basis, flow_basis, infl)
    row = {
        "ratePpm": rate_ppm,
        "rateBasis": rate_basis,
        "rateOnFlowBasis": ratio(on_flow),
        "rateOnAnalysisBasis": ratio(_to_basis(rate, rate_basis, analysis, infl)),
        "slice1RatePpm": None,
    }
    scaled = on_flow * PPM
    if scaled.denominator != 1:
        return {**row, "status": "unavailable_converted_rate_not_integer_ppm"}
    if not RATE_MIN <= scaled <= RATE_MAX:
        return {**row, "status": "unavailable_converted_rate_outside_slice1_domain"}
    config = copy.deepcopy(base)
    config["discountRatePpmPerPeriod"] = int(scaled)
    config["cashFlowBasis"] = flow_basis + "_after_tax"
    run = capital_budget(config)
    npvs = {p["id"]: _frac(p["npvExactMinor"]) for p in run["projects"]}
    pis = {
        p["id"]: _frac(p["profitabilityIndex"])
        for p in run["projects"]
        if p["profitabilityIndex"]["status"] == "finite"
    }
    npv_rank, pi_rank = _ranks(npvs), _ranks(pis)
    # Cross-basis check: slice-1 NPV vs the other basis' flows at the Fisher rate.
    other = "real" if flow_basis == "nominal" else "nominal"
    other_rate = _to_basis(on_flow, flow_basis, other, infl)
    residual = max(
        abs(npvs[i] - _npv(_flows_on(flows[i], flow_basis, other, infl), other_rate))
        for i in npvs
    )
    return {
        **row,
        "slice1RatePpm": int(scaled),
        "status": "computed_provisional",
        "projects": [
            {
                "id": p["id"],
                "npvExactMinor": p["npvExactMinor"],
                "npvMinor": p["npvMinor"],
                "profitabilityIndex": p["profitabilityIndex"],
                "npvRank": npv_rank[p["id"]],
                "piRank": pi_rank.get(p["id"]),
            }
            for p in run["projects"]
        ],
        "selectedProjectIds": run["selectedProjectIds"],
        "selectedNpvExactMinor": run["selectedNpvExactMinor"],
        "committedCapitalMinor": run["committedCapitalMinor"],
        "unusedCapitalMinor": run["unusedCapitalMinor"],
        "feasibleSubsetsEvaluated": run["feasibleSubsetsEvaluated"],
        "fisherIdentityMaxAbsResidualExactMinor": ratio(residual),
    }


def _changes(a: dict, b: dict) -> dict:
    out = {"fromRatePpm": a["ratePpm"], "toRatePpm": b["ratePpm"]}
    if "projects" not in a or "projects" not in b:
        return {**out, "status": "unavailable_row", "npvRankChanges": None,
                "piRankChanges": None, "selectedSetChanged": None}
    later = {p["id"]: p for p in b["projects"]}
    moved = {
        key: [
            {"id": p["id"], "fromRank": p[key], "toRank": later[p["id"]][key]}
            for p in a["projects"]
            if p[key] != later[p["id"]][key]
        ]
        for key in ("npvRank", "piRank")
    }
    return {**out, "status": "compared", "npvRankChanges": moved["npvRank"],
            "piRankChanges": moved["piRank"],
            "selectedSetChanged": a["selectedProjectIds"] != b["selectedProjectIds"]}


def _crossover(a, b, flows, flow_basis, analysis, infl):
    fa, fb = flows[a], flows[b]
    n = max(len(fa), len(fb))
    diff = [(fa[t] if t < len(fa) else 0) - (fb[t] if t < len(fb) else 0) for t in range(n)]
    irr = appraise(diff, 0)["irr"]  # rate argument does not affect slice-1 IRR roots
    converted = [
        {
            "lowerRate": ratio(_to_basis(_frac(r["lowerRate"]), flow_basis, analysis, infl)),
            "upperRate": ratio(_to_basis(_frac(r["upperRate"]), flow_basis, analysis, infl)),
            "ratePerPeriod": float(
                _to_basis(Fraction(r["ratePerPeriod"]), flow_basis, analysis, infl)
            ),
        }
        for r in irr["roots"]
    ]
    return {
        "projectIds": [a, b],
        "alignment": "equal_length" if len(fa) == len(fb)
        else "declared_grid_trailing_absent_observations_contribute_zero",
        "differenceFlowsMinor": [str(c) for c in diff],
        "status": irr["status"],
        "reason": irr["reason"],
        "rootsOnFlowBasis": irr["roots"],
        "rootsOnAnalysisBasis": converted,
    }


def capital_budgeting_sensitivity(c: dict) -> dict:
    fields(c, SLICE1_FIELDS + " rateGridPpm inflation requestedAssurance", "config")
    meta = metadata(c, "GF-M41", VERSION)
    if c["requestedAssurance"] == "proof_required":
        return blocked(meta)
    grid = _validate_grid(c["rateGridPpm"])
    flow_basis, infl, convert_to = _validate_inflation(c["inflation"])
    base = {k: copy.deepcopy(c[k]) for k in SLICE1_FIELDS.split()}
    capital_budget(copy.deepcopy(base))  # full slice-1 validation of the unchanged config
    rate_basis = base["cashFlowBasis"].split("_")[0]
    if rate_basis != flow_basis and convert_to is None:
        raise NumericalError("BASIS_MISMATCH", "inflation.convertTo")
    if len(grid) * 2 ** len(base["projects"]) > WORK_LIMIT:
        raise NumericalError("SENSITIVITY_WORK_LIMIT", "rateGridPpm")
    analysis = convert_to or flow_basis
    flows = {
        p["id"]: [amount(row["amountMinor"]) for row in p["cashFlows"]]
        for p in base["projects"]
    }
    base_rate = Fraction(base["discountRatePpmPerPeriod"], PPM)
    nominal_rate = _to_basis(base_rate, rate_basis, "nominal", infl)
    real_rate = _to_basis(base_rate, rate_basis, "real", infl)
    restated, identity = [], []
    for pid, f in flows.items():
        nominal = _flows_on(f, flow_basis, "nominal", infl)
        real = _flows_on(f, flow_basis, "real", infl)
        nominal_npv, real_npv = _npv(nominal, nominal_rate), _npv(real, real_rate)
        restated.append({
            "id": pid,
            "suppliedFlowsMinor": [str(x) for x in f],
            "nominalFlowsExactMinor": [ratio(x) for x in nominal],
            "realFlowsExactMinor": [ratio(x) for x in real],
        })
        identity.append({
            "id": pid,
            "nominalNpvAtNominalRateExactMinor": ratio(nominal_npv),
            "realNpvAtRealRateExactMinor": ratio(real_npv),
            "residualExactMinor": ratio(nominal_npv - real_npv),
            "status": "exact_identity" if nominal_npv == real_npv else "identity_violated",
        })
    rows = [_grid_row(base, flows, r, rate_basis, flow_basis, analysis, infl) for r in grid]
    steps = [_changes(a, b) for a, b in zip(rows, rows[1:])]
    ids = list(flows)
    return {
        **meta,
        "computationStatus": "computed_provisional",
        "slice1ModelVersion": "capital-budgeting-1.0.0",
        "currency": base["currency"],
        "minorDigits": base["minorDigits"],
        "units": UNITS,
        "basis": {
            "suppliedFlowBasis": flow_basis,
            "rateBasis": rate_basis,
            "convertTo": convert_to,
            "analysisBasis": analysis,
            "inflationPpmPerPeriod": c["inflation"]["inflationPpm"],
            "flowConversion": "exact_factor_(1+i)^t_on_period_index",
            "rateConversion": "exact_fisher_(1+n)=(1+r)(1+i)",
            "slice1RerunBasis": flow_basis,
        },
        "discountRate": {
            "suppliedPpm": base["discountRatePpmPerPeriod"],
            "nominal": ratio(nominal_rate),
            "real": ratio(real_rate),
            "analysisBasis": ratio(nominal_rate if analysis == "nominal" else real_rate),
        },
        "projectFlows": restated,
        "fisherIdentity": identity,
        "fisherIdentityMaxAbsResidualExactMinor": ratio(
            max(abs(_frac(x["residualExactMinor"])) for x in identity)
        ),
        "grid": rows,
        "consecutiveRateChanges": steps,
        "selectedSetChanges": [
            {"fromRatePpm": s["fromRatePpm"], "toRatePpm": s["toRatePpm"],
             "fromSelectedProjectIds": a["selectedProjectIds"],
             "toSelectedProjectIds": b["selectedProjectIds"]}
            for s, a, b in zip(steps, rows, rows[1:])
            if s["selectedSetChanged"]
        ],
        "crossovers": [
            _crossover(ids[i], ids[j], flows, flow_basis, analysis, infl)
            for i in range(len(ids))
            for j in range(i + 1, len(ids))
        ],
    }
