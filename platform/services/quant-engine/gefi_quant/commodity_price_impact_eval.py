"""GF-M05 price-impact error, scored apart from flow error.

Evaluates supplied predictions of a price change over a declared horizon and
places the result next to the flow evaluation. There is no combined score. This
is an evaluator, not a price-impact model.
"""
from datetime import timedelta
from fractions import Fraction as F
import re

from .cash import NumericalError
from .commodity_flows import CANONICAL
from .commodity_flows_evaluation_110 import evaluate_flows
from .forecast_common import choice, errors, evaluation_meta, mean, number, registration, rows, text, utc
from .reference_common import fields, identity, integer

VERSION = "commodity-price-impact-evaluation-1.0.0"
FLOW_THRESHOLDS = {"volumeMaeMax", "coverageShareMin"}
PRICE_THRESHOLDS = {"maeRatioToNoChangeMax", "coverageShareMin"}


def _thresholds(reg, names, field):
    values = reg.get("thresholds") if isinstance(reg, dict) else None
    if not isinstance(values, dict) or set(values) != names:
        raise NumericalError("THRESHOLD_NAMES", field)
    return {k: number(v, field + "." + k, 0) for k, v in values.items()}


def _price(c):
    fields(c, "registration targetVersion horizonDays currency unit rows", "price")
    identity(c["targetVersion"], "price.targetVersion")
    horizon = timedelta(days=integer(c["horizonDays"], 1, 366, "price.horizonDays"))
    if not isinstance(c["currency"], str) or not re.fullmatch("[A-Z]{3}", c["currency"]):
        raise NumericalError("INVALID_CURRENCY", "price.currency")
    choice(c["unit"], CANONICAL, "price.unit")
    limits = _thresholds(c["registration"], PRICE_THRESHOLDS, "price.registration.thresholds")
    scored, published, seen = [], [], set()
    for i, r in enumerate(rows(c["rows"], "price.rows", 100000, 1)):
        field = f"price.rows.{i}"
        fields(r, "corridorId originAt predictedAt targetAt targetPublishedAt originPrice targetPrice predictedChange", field)
        key = (identity(r["corridorId"], field + ".corridorId"), r["originAt"])
        origin, target = utc(r["originAt"], field + ".originAt"), utc(r["targetAt"], field + ".targetAt")
        if key in seen:
            raise NumericalError("DUPLICATE_PRICE_ROW", field)
        seen.add(key)
        if target - origin != horizon:
            raise NumericalError("PRICE_HORIZON", field + ".targetAt")
        released = utc(r["targetPublishedAt"], field + ".targetPublishedAt")
        if released < target:
            raise NumericalError("PRICE_PUBLISHED_EARLY", field + ".targetPublishedAt")
        # Prices may be negative, so only the exact decimal form is checked.
        actual = number(r["targetPrice"], field + ".targetPrice") - number(r["originPrice"], field + ".originPrice")
        if (r["predictedAt"] is None) != (r["predictedChange"] is None):
            raise NumericalError("PREDICTION_FIELDS", field)
        predicted = None
        if r["predictedChange"] is not None:
            if utc(r["predictedAt"], field + ".predictedAt") > origin:
                raise NumericalError("PREDICTION_AFTER_ORIGIN", field + ".predictedAt")
            predicted = number(r["predictedChange"], field + ".predictedChange")
        published.append(released)
        scored.append({"corridor": key[0], "origin": origin, "predicted": predicted, "actual": actual})
    cutoff = registration(c["registration"], published, "price.registration")["cutoff"]
    if any(row["origin"] <= cutoff for row in scored):
        raise NumericalError("ORIGIN_BEFORE_CUTOFF", "price.rows")

    def summary(group):
        used = [row for row in group if row["predicted"] is not None]
        mae = mean(abs(row["predicted"] - row["actual"]) for row in used)
        no_change = mean(abs(row["actual"]) for row in used)
        ratio = mae / no_change if used and no_change else None
        coverage = F(len(used), len(group))
        return {"targets": len(group), "predicted": len(used), "coverageShare": text(coverage),
                "error": errors((row["predicted"], row["actual"]) for row in used),
                "noChangeMae": text(no_change), "maeRatioToNoChange": text(ratio)}, ratio, coverage

    overall, ratio, coverage = summary(scored)
    if coverage < limits["coverageShareMin"]:
        status = "coverage_below_threshold"
    elif ratio is None:
        status = "not_measurable"
    else:
        status = "met" if ratio <= limits["maeRatioToNoChangeMax"] else "not_met"
    return {"registrationId": c["registration"]["id"], "targetVersion": c["targetVersion"], "horizonDays": c["horizonDays"],
            "unit": c["currency"] + "_per_" + c["unit"], "baseline": "no_price_change", "status": status, "overall": overall,
            "byCorridor": {k: summary([r for r in scored if r["corridor"] == k])[0]
                           for k in sorted({r["corridor"] for r in scored})}}


def evaluate_flow_and_price(c):
    fields(c, "flow price", "evaluation")
    flow = evaluate_flows(c["flow"])
    limits = _thresholds(c["flow"]["registration"], FLOW_THRESHOLDS, "flow.registration.thresholds")
    measured = flow["overall"]
    # Compare exact values; the evaluator's text is rounded for display.
    holdout = [r for r in c["flow"]["rows"] if r["split"] == "holdout"]
    errors_ = [abs(F(r["estimate"]) - F(r["actual"])) for r in holdout if r["estimate"] is not None]
    if text(mean(errors_)) != measured["volumeMae"]:
        raise NumericalError("FLOW_RECONCILIATION", "flow.rows")
    if F(len(errors_), len(holdout)) < limits["coverageShareMin"]:
        status = "coverage_below_threshold"
    elif not errors_:
        status = "not_measurable"
    else:
        status = "met" if mean(errors_) <= limits["volumeMaeMax"] else "not_met"
    price = _price(c["price"])
    return {**evaluation_meta("GF-M05", VERSION),
            "flow": {"status": status, "evaluationVersion": flow["evaluationVersion"], "registrationId": flow["registrationId"],
                     "unit": flow["unit"], "overall": measured, "byCorridor": flow["byCorridor"]},
            "price": price, "combinedScore": None,
            "allComponentsMet": status == "met" and price["status"] == "met",
            "componentsNotMet": [name for name, value in (("flow", status), ("price", price["status"])) if value != "met"],
            "limitations": ["predictions, prices and registrations are caller-supplied",
                            "a price error does not show whether flows caused the price change"]}
