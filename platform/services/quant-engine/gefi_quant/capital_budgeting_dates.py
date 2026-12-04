"""GF-M41 slice 3: dated cash flows, discount-date conventions and valuation residuals.

Arbitrarily dated project flows (unsorted, same-day rows, delayed starts without
explicit zero rows) are mapped onto Session 03's regular valuation-date grid under
two explicit bucket conventions and each mapping is a full, unchanged slice-1
`capital_budget` run. The actual-day fractional-compounding NPV
sum(C_d * (1+r)^(-d/periodDays)) is generally irrational off the grid, so it is
never computed or rounded: it is certified inside an exact rational bracket,
because (1+r)^(-x) is monotone in x for every r > -1. Declared known NPVs are
compared with exact residuals; no residual threshold is assumed.
"""

from __future__ import annotations

import copy
from datetime import timedelta
from fractions import Fraction
import re

from .capital_budgeting import capital_budget
from .cash import NumericalError, amount, checked, day, integer
from .reference_common import blocked, fields, metadata, ratio

VERSION = "capital-budgeting-dates-1.0.0"
SLICE1_VERSION = "capital-budgeting-1.0.0"
PPM = 1_000_000
MAX_INDEX = 12  # slice 1 accepts at most 13 grid observations including time zero
MAX_ROWS = 64
CONVENTIONS = ("startOfPeriod", "endOfPeriod")
UNITS = {
    "money": "integer_minor_units_of_currency_exact_ratio_when_fractional",
    "ratePpm": "parts_per_million_per_explicit_period",
    "offsetDays": "calendar_days_after_valuation_date",
    "fractionalPeriods": "offset_days_divided_by_period_days_exact_ratio",
    "periodIndex": "index_on_declared_valuation_date_grid",
    "profitabilityIndex": "dimensionless_ratio",
    "rank": "competition_rank_1_highest_ties_share_rank",
}
_INT = re.compile(r"0|-?[1-9][0-9]{0,37}")
_POS = re.compile(r"[1-9][0-9]{0,37}")


def _frac(r: dict) -> Fraction:
    return Fraction(int(r["numerator"]), int(r["denominator"]))


def _reference(value):
    """Optional declared known NPV as an exact {numerator, denominator} ratio."""
    if value is None:
        return None
    fields(value, "numerator denominator", "referenceNpvMinor")
    if not (isinstance(value["numerator"], str) and _INT.fullmatch(value["numerator"])
            and isinstance(value["denominator"], str) and _POS.fullmatch(value["denominator"])):
        raise NumericalError("REFERENCE_NPV", "referenceNpvMinor")
    return Fraction(int(value["numerator"]), int(value["denominator"]))


def _map_flows(rows, start, period_days: int) -> list:
    """Net same-date rows exactly and locate each distinct date on the grid."""
    if not isinstance(rows, list) or not 1 <= len(rows) <= MAX_ROWS:
        raise NumericalError("DATED_FLOW_LIMIT", "datedCashFlows")
    by_date = {}
    for row in rows:
        fields(row, "date amountMinor", "datedCashFlow")
        when = day(row["date"], "date")
        if when < start:
            raise NumericalError("FLOW_BEFORE_VALUATION_DATE", "datedCashFlows")
        total, count = by_date.get(when, (0, 0))
        by_date[when] = (total + amount(row["amountMinor"]), count + 1)
    mapping = []
    for when in sorted(by_date):
        total, count = by_date[when]
        offset = (when - start).days
        q, rem = divmod(offset, period_days)
        if q + (rem > 0) > MAX_INDEX:
            raise NumericalError("DATED_HORIZON_LIMIT", "datedCashFlows")
        mapping.append({
            "date": when.isoformat(),
            "netAmountMinor": str(checked(total, "datedCashFlows")),
            "sourceRows": count,
            "offsetDays": offset,
            "fractionalPeriods": ratio(Fraction(offset, period_days)),
            "onGrid": rem == 0,
            "startOfPeriodIndex": q,
            "endOfPeriodIndex": q + (rem > 0),
            "startOfPeriodShiftDays": -rem,
            "endOfPeriodShiftDays": (period_days - rem) % period_days,
        })
    return mapping


def _grid_flows(mapping, key, start, period_days):
    """Bucketed slice-1 rows; empty grid dates carry explicit zero observations."""
    sums = [0] * (max(m[key] for m in mapping) + 1)
    for m in mapping:
        sums[m[key]] += int(m["netAmountMinor"])
    try:
        return [{"date": (start + timedelta(days=period_days * i)).isoformat(),
                 "amountMinor": str(checked(s, "datedCashFlows"))} for i, s in enumerate(sums)]
    except OverflowError as error:
        raise NumericalError("DATE_RANGE", "datedCashFlows") from error


def _bracket(mapping, rate: Fraction) -> dict:
    """Exact bracket of sum C_d (1+r)^(-d/P): each term lies between its bucket endpoints."""
    lo = hi = Fraction(0)
    for m in mapping:
        c = int(m["netAmountMinor"])
        a = c / (1 + rate) ** m["startOfPeriodIndex"]
        b = c / (1 + rate) ** m["endOfPeriodIndex"]
        lo, hi = lo + min(a, b), hi + max(a, b)
    return {"status": "exact" if lo == hi else "certified_bracket",
            "lowerExactMinor": ratio(lo), "upperExactMinor": ratio(hi),
            "widthExactMinor": ratio(hi - lo), "_lo": lo, "_hi": hi}


def _residual(ref, actual, rate: Fraction) -> dict:
    """Exact valuation residual (computed minus declared reference); no threshold."""
    if ref is None:
        return {"status": "no_reference_supplied", "referenceNpvExactMinor": None,
                "residualExactMinor": None, "residualToLowerExactMinor": None,
                "residualToUpperExactMinor": None}
    lo, hi = actual["_lo"], actual["_hi"]
    out = {"referenceNpvExactMinor": ratio(ref), "residualExactMinor": None,
           "residualToLowerExactMinor": ratio(lo - ref), "residualToUpperExactMinor": ratio(hi - ref)}
    if lo != hi:
        inside = lo <= ref <= hi
        return {**out, "status": "reference_within_actual_day_bracket" if inside
                else "reference_outside_actual_day_bracket"}
    if lo == ref:
        status = "exact_match"
    elif ref == lo / (1 + rate):  # spreadsheet NPV() discounts the first value one period
        status = "matches_first_flow_discounted_one_period"
    else:
        status = "residual_nonzero"
    return {**out, "status": status, "residualExactMinor": ratio(lo - ref)}


def _ranks(values: dict) -> dict:
    return {k: 1 + sum(w > v for w in values.values()) for k, v in values.items()}


def _view(project: dict, rank: int, grid: list) -> dict:
    return {"gridFlowsMinor": [g["amountMinor"] for g in grid], "npvExactMinor": project["npvExactMinor"],
            "npvMinor": project["npvMinor"], "npvRank": rank,
            "profitabilityIndex": project["profitabilityIndex"], "payback": project["payback"],
            "irrStatus": project["irr"]["status"],
            "irrRatesPerPeriod": [r["ratePerPeriod"] for r in project["irr"]["roots"]]}


def capital_budgeting_dates(c: dict) -> dict:
    fields(c, "currency minorDigits valuationDate periodDays discountRatePpmPerPeriod "
              "cashFlowBasis paybackConvention capitalBudgetMinor projects requestedAssurance",
           "config")
    meta = metadata(c, "GF-M41", VERSION)
    if c["requestedAssurance"] == "proof_required":
        return blocked(meta)
    start = day(c["valuationDate"], "valuationDate")
    period_days = integer(c["periodDays"], 1, 366, "periodDays")
    rate = Fraction(integer(c["discountRatePpmPerPeriod"], -999_999, 10_000_000,
                            "discountRatePpmPerPeriod"), PPM)
    if not isinstance(c["projects"], list) or not 1 <= len(c["projects"]) <= 16:
        raise NumericalError("PROJECT_LIMIT", "projects")
    mapped = []
    for p in c["projects"]:
        fields(p, "id capitalCommitmentMinor requires exclusionGroup datedCashFlows "
                  "referenceNpvMinor", "project")
        mapped.append((_map_flows(p["datedCashFlows"], start, period_days),
                       _reference(p["referenceNpvMinor"])))
    base = {k: copy.deepcopy(c[k]) for k in c if k not in ("projects", "requestedAssurance")}
    runs, grids = {}, {}
    for key, conv in zip(("startOfPeriodIndex", "endOfPeriodIndex"), CONVENTIONS):
        grids[conv] = [_grid_flows(m, key, start, period_days) for m, _ in mapped]
        config = {**copy.deepcopy(base), "projects": [
            {"id": p["id"], "capitalCommitmentMinor": p["capitalCommitmentMinor"],
             "requires": copy.deepcopy(p["requires"]), "exclusionGroup": p["exclusionGroup"],
             "cashFlows": g} for p, g in zip(c["projects"], grids[conv])]}
        runs[conv] = capital_budget(config)  # unchanged slice-1 validation and selection
    ranks = {conv: _ranks({p["id"]: _frac(p["npvExactMinor"]) for p in runs[conv]["projects"]})
             for conv in CONVENTIONS}
    projects, residual_counts, exact_residuals = [], {}, []
    for i, (mapping, ref) in enumerate(mapped):
        pid = runs["startOfPeriod"]["projects"][i]["id"]
        actual = _bracket(mapping, rate)
        valuation = _residual(ref, actual, rate)
        residual_counts[valuation["status"]] = residual_counts.get(valuation["status"], 0) + 1
        if valuation["residualExactMinor"] is not None:
            exact_residuals.append(abs(_frac(valuation["residualExactMinor"])))
        views = {conv: _view(runs[conv]["projects"][i], ranks[conv][pid], grids[conv][i])
                 for conv in CONVENTIONS}
        projects.append({
            "id": pid,
            "allFlowsOnGrid": all(m["onGrid"] for m in mapping),
            "flowMapping": mapping,
            **views,
            "actualDayFractionalCompounding": {k: v for k, v in actual.items() if k[0] != "_"},
            "valuation": valuation,
        })
    rank_changes = [{"id": p["id"], "startOfPeriodRank": p["startOfPeriod"]["npvRank"],
                     "endOfPeriodRank": p["endOfPeriod"]["npvRank"]}
                    for p in projects if p["startOfPeriod"]["npvRank"] != p["endOfPeriod"]["npvRank"]]
    return {
        **meta,
        "computationStatus": "computed_provisional",
        "slice1ModelVersion": SLICE1_VERSION,
        "currency": c["currency"],
        "minorDigits": c["minorDigits"],
        "units": UNITS,
        "dateConvention": {
            "gridAnchor": c["valuationDate"],
            "periodDays": period_days,
            "discountRatePpmPerPeriod": c["discountRatePpmPerPeriod"],
            "sameDateRows": "netted_exactly_before_mapping",
            "startOfPeriod": "flow_moved_back_to_grid_date_on_or_before_it",
            "endOfPeriod": "flow_moved_forward_to_grid_date_on_or_after_it",
            "actualDayFractionalCompounding": "sum_C*(1+r)^(-offsetDays/periodDays)_exact_bracket_only",
        },
        "projects": projects,
        "selection": {conv: {k: runs[conv][k] for k in (
            "selectedProjectIds", "selectedNpvExactMinor", "committedCapitalMinor",
            "unusedCapitalMinor", "feasibleSubsetsEvaluated", "selectionMethod")}
            for conv in CONVENTIONS},
        "conventionComparison": {
            "npvRankChanges": rank_changes,
            "selectedSetChanged": runs["startOfPeriod"]["selectedProjectIds"]
            != runs["endOfPeriod"]["selectedProjectIds"],
            "actualDaySelection": "not_computed_bucket_selections_do_not_certify_it",
        },
        "valuationResiduals": {
            "projectsWithReference": sum(ref is not None for _, ref in mapped),
            "statusCounts": dict(sorted(residual_counts.items())),
            "maxAbsExactResidualExactMinor": ratio(max(exact_residuals)) if exact_residuals else None,
            "threshold": "none_assumed",
        },
    }
