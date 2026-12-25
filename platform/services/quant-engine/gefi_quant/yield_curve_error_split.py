"""GF-M04 split of a tenor error into forecast error and pricing-data change.

error against the latest curve = (forecast - first published curve)
                               + quote revisions + curve-construction changes.
Published vintages are compared in the forecast's own compounding. Nothing is
fitted or forecast here.
"""
from fractions import Fraction as F

from .cash import NumericalError
from .forecast_common import choice, mean, number, rows, sqrt_text, text, utc
from .reference_common import blocked, fields, identity, integer, metadata
from .yield_curve import COMPOUNDING, parse_curve, rate_from_discount

VERSION = "yield-curve-error-split-1.0.0"
STAMP = "%Y-%m-%dT%H:%M:%SZ"
PARTS = ("forecastError", "quoteRevision", "constructionChange")


def _rates(curve, compounding):
    """Exact quoted rates, or rates converted through discount factors (40-digit context)."""
    if curve["compounding"] == compounding:
        return dict(curve["points"])
    return {months: F(rate_from_discount(df, months, compounding))
            for (months, _), df in zip(curve["points"], curve["dfs"])}


def split_curve_errors(config):
    fields(config, "evaluationCutoff curveId geography compounding unit forecasts vintages requestedAssurance", "errorSplit")
    meta = metadata(config, "GF-M04", VERSION)
    if config["requestedAssurance"] == "proof_required":
        return blocked(meta)
    cutoff = utc(config["evaluationCutoff"], "evaluationCutoff")
    identity(config["curveId"], "curveId")
    identity(config["geography"], "geography")
    compounding = choice(config["compounding"], COMPOUNDING, "compounding")
    scale = 100 if choice(config["unit"], ("percent", "bp"), "unit") == "percent" else 10000

    published, withheld = {}, 0
    for i, item in enumerate(rows(config["vintages"], "vintages", 2000, 1)):
        field = f"vintages.{i}"
        curve = parse_curve(item, field)
        if (curve["curveId"], curve["geography"]) != (config["curveId"], config["geography"]):
            raise NumericalError("CURVE_SERIES_MISMATCH", field)
        if curve["asOf"] > cutoff:
            withheld += 1
            continue
        published.setdefault(curve["period"], []).append(curve)
    for period, curves in published.items():
        curves.sort(key=lambda c: c["asOf"])
        if any(a["asOf"] == b["asOf"] for a, b in zip(curves, curves[1:])):
            raise NumericalError("AMBIGUOUS_VINTAGE_ORDER", period)

    results, pending, forecast_ids = [], [], set()
    for i, item in enumerate(rows(config["forecasts"], "forecasts", 2000, 1)):
        field = f"forecasts.{i}"
        fields(item, "id madeAt targetPeriod points", field)
        if identity(item["id"], field + ".id") in forecast_ids:
            raise NumericalError("DUPLICATE_FORECAST", field)
        forecast_ids.add(item["id"])
        made = utc(item["madeAt"], field + ".madeAt")
        forecast = {}
        for j, point in enumerate(rows(item["points"], field + ".points", 60, 1)):
            fields(point, "tenorMonths rate", f"{field}.points.{j}")
            months = integer(point["tenorMonths"], 1, 600, f"{field}.points.{j}.tenorMonths")
            if months in forecast:
                raise NumericalError("TENOR_ORDER", f"{field}.points.{j}.tenorMonths")
            forecast[months] = number(point["rate"], f"{field}.points.{j}.rate", -20 * scale // 100, scale) / scale
        curves = published.get(item["targetPeriod"]) if isinstance(item["targetPeriod"], str) else None
        if not curves:
            pending.append({"forecastId": item["id"], "reason": "no_target_curve_published_by_cutoff"})
            continue
        if made >= curves[0]["asOf"]:
            raise NumericalError("FORECAST_AFTER_TARGET", field + ".madeAt")
        chain = [_rates(curve, compounding) for curve in curves]
        tenors = []
        for months in sorted(forecast):
            if any(months not in rates for rates in chain):
                tenors.append({"tenorMonths": months, "status": "tenor_missing_from_a_vintage"})
                continue
            parts = {"forecastError": forecast[months] - chain[0][months], "quoteRevision": F(0), "constructionChange": F(0)}
            for earlier, later, a, b in zip(curves, curves[1:], chain, chain[1:]):
                same = (earlier["constructionVersion"], earlier["compounding"]) == (later["constructionVersion"], later["compounding"])
                parts["quoteRevision" if same else "constructionChange"] += a[months] - b[months]
            total = forecast[months] - chain[-1][months]
            if sum(parts.values()) != total:
                raise NumericalError("ERROR_RECONCILIATION", field)
            tenors.append({"tenorMonths": months, "status": "split", "total": total, "parts": parts})
        results.append({"forecastId": item["id"], "targetPeriod": item["targetPeriod"], "vintages": len(curves),
                        "firstPublishedAt": curves[0]["asOf"].strftime(STAMP), "latestPublishedAt": curves[-1]["asOf"].strftime(STAMP), "tenors": tenors})

    def rmse(values):
        return sqrt_text(mean((value * 10000) ** 2 for value in values))

    by_tenor = {}
    for months in sorted({t["tenorMonths"] for r in results for t in r["tenors"]}):
        cells = [t for r in results for t in r["tenors"] if t["tenorMonths"] == months and t["status"] == "split"]
        by_tenor[str(months)] = {"forecasts": len(cells), "rmseAgainstLatestBp": rmse(c["total"] for c in cells),
                                 "rmseAgainstFirstPublishedBp": rmse(c["parts"]["forecastError"] for c in cells),
                                 **{"mean" + p[0].upper() + p[1:] + "Bp": text(mean(c["parts"][p] * 10000 for c in cells))
                                    for p in PARTS}}
    for result in results:
        result["tenors"] = [t if t["status"] != "split" else
                            {"tenorMonths": t["tenorMonths"], "status": "split", "totalErrorBp": text(t["total"] * 10000),
                             **{p + "Bp": text(t["parts"][p] * 10000) for p in PARTS}} for t in result["tenors"]]
    return {**meta, "computationStatus": "computed_provisional", "units": "basis_points", "sign": "forecast_minus_actual",
            "compounding": compounding, "evaluationCutoff": config["evaluationCutoff"], "forecasts": results,
            "pending": pending, "vintagesAfterCutoffWithheld": withheld, "byTenor": by_tenor,
            "limitations": ["a step that changes construction version or compounding is counted wholly as construction change, "
                            "even if quotes were revised at the same time",
                            "exact before display; displayed parts are rounded half-even to 12 places and may differ from the "
                            "displayed total in the last place",
                            "RMSE values do not add; only the per-forecast parts do"]}
