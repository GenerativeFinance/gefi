"""GF-M01 macro-nowcast-evaluation-1.1.0: score each target on its own and each forecast once.

macro-nowcast-evaluation-1.0.0 rows do not name their target, so growth and inflation errors are averaged together,
and a repeated row is counted twice. Every score here is a 1.0.0 score over the rows of one target.

targetPeriod is a quarter (2024Q1) or a month (2024-03). Any other spelling is refused, because two names for one
period would hide a repeated forecast or two different actuals.
"""
import re

from .cash import NumericalError
from .forecast_common import evaluation_meta, number, rows, utc
from .macro_nowcast import evaluate_nowcasts as score_rows
from .reference_common import fields, identity

VERSION = "macro-nowcast-evaluation-1.1.0"
OUTCOME = ("targetId", "geography", "targetPeriod")


def evaluate_nowcasts(request):
    fields(request, "registration rows", "evaluation")
    groups, seen, actuals, plain = {}, set(), {}, []
    for i, row in enumerate(rows(request["rows"], "rows", 10000, 1)):
        at = f"rows.{i}"
        fields(row, "targetId targetPeriod unit geography horizon forecast lower upper baseline actual previousForecast "
                    "actualPublishedAt forecastOrigin", at)
        for name in ("targetId", "targetPeriod", "unit", "geography", "horizon"):
            identity(row[name], f"{at}.{name}")
        if not re.fullmatch(r"[0-9]{4}(?:Q[1-4]|-(?:0[1-9]|1[0-2]))", row["targetPeriod"]):
            raise NumericalError("INVALID_PERIOD", f"{at}.targetPeriod")
        plain.append({k: v for k, v in row.items() if k not in ("targetId", "targetPeriod", "unit")})
    score_rows({"registration": request["registration"], "rows": plain})  # every 1.0.0 refusal, at its own row index
    for i, (row, scored) in enumerate(zip(request["rows"], plain, strict=True)):
        at, target = f"rows.{i}", groups.setdefault(row["targetId"], {"unit": row["unit"], "rows": [], "outcomes": set()})
        if row["unit"] != target["unit"]:
            raise NumericalError("TARGET_UNIT_CONFLICT", at + ".unit")
        outcome = tuple(row[name] for name in OUTCOME)
        key = (*outcome, row["horizon"], utc(row["forecastOrigin"], at + ".forecastOrigin"))
        if key in seen:
            raise NumericalError("DUPLICATE_FORECAST", at)
        seen.add(key)
        actual = number(row["actual"], at + ".actual"), utc(row["actualPublishedAt"], at + ".actualPublishedAt")
        if actuals.setdefault(outcome, actual) != actual:
            raise NumericalError("ACTUAL_CONFLICT", at + ".actual")
        target["rows"].append(scored)
        target["outcomes"].add(outcome)
    by_target = {}
    for name, group in sorted(groups.items()):
        scored = score_rows({"registration": request["registration"], "rows": group["rows"]})
        by_target[name] = {"unit": group["unit"], "forecasts": len(group["rows"]), "distinctOutcomes": len(group["outcomes"]),
                           **{k: scored[k] for k in ("overall", "byGeography", "byHorizon", "criteria")}}
    met = [t["criteria"]["met"] for t in by_target.values()]
    return {**evaluation_meta("GF-M01", VERSION), "registrationId": request["registration"]["id"], "byTarget": by_target,
            "criteriaMetForEveryTarget": False if False in met else None if None in met else True,
            "limitations": ["targets are never pooled; no all-target error is reported",
                            "forecasts of one outcome from several origins are not independent; see distinctOutcomes"]}
