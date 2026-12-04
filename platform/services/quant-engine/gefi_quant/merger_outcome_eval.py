"""Out-of-sample scoring of merger completion forecasts on resolved deals (GF-M61).

This is the second slice of the GF-M61 merger-arbitrage work. It scores
supplied completion forecasts, for example the GF-M61 breakeven level or an
external model, against labelled outcomes:
- The Brier score, the Murphy decomposition over equal-width bins, and the
  reliability table are exact rational numbers.
- The log loss is computed in binary64, with forecasts clipped to
  [1e-12, 1 - 1e-12].
- The baseline is a walk-forward Beta-Binomial base rate that uses only deals
  resolved strictly before each forecast date. The baseline therefore never
  sees an outcome the forecaster could not have seen.
- Each deal's realised return runs from the entry price to the settled value
  (consideration on completion, the supplied post-break price on
  termination). It is set against the forecast-implied expected return.

Every outcome must be resolved strictly after its forecast date. Calibration
on a small resolved sample is a diagnostic and is not a calibrated
probability model.
"""
from copy import deepcopy
from fractions import Fraction
import math

from .reference_common import NumericalError, blocked, day, decimal, fields, identity, integer, metadata, ratio

VERSION = "merger-outcome-evaluation-1.0.0"
EPS = 1e-12
LIMITATIONS = [
    "forecasts, settled values and labels are caller supplied; deal selection and survivorship are not verified",
    "small resolved samples give unstable calibration estimates; no confidence interval or significance test is reported",
    "realised returns ignore financing, borrow, dividends and transaction costs",
    "a well-calibrated history does not make a forecast a calibrated probability for a new deal",
]


def _n(value):
    value = Fraction(value)
    return {"exact": ratio(value), "value": float(value)}


def _logloss(p, y):
    q = min(max(float(p), EPS), 1 - EPS)
    return -(math.log(q) if y else math.log1p(-q))


def merger_outcome_eval(c):
    if not isinstance(c, dict):
        raise NumericalError("INPUT_FIELDS", "merger_outcome_eval")
    meta = metadata(c, "GF-M61", VERSION)
    if c.get("requestedAssurance") == "proof_required":
        return blocked(meta)
    fields(c, "forecastSource bins baseRatePrior deals requestedAssurance", "merger_outcome_eval")
    identity(c["forecastSource"], "forecastSource")
    bins = integer(c["bins"], 2, 20, "bins")
    prior = c["baseRatePrior"]
    fields(prior, "completions terminations", "baseRatePrior")
    pa, pb = decimal(prior["completions"], "baseRatePrior.completions"), decimal(prior["terminations"], "baseRatePrior.terminations")
    if pa <= 0 or pb <= 0:
        raise NumericalError("PRIOR_DOMAIN", "baseRatePrior")
    if not isinstance(c["deals"], list) or not 2 <= len(c["deals"]) <= 5_000:
        raise NumericalError("DEAL_LIMIT", "deals")
    deals, ids = [], set()
    for d in c["deals"]:
        fields(d, "dealId forecastDate forecast entryPrice completionValue failureValue resolutionDate outcome sourceId", "deals")
        identity(d["dealId"], "deals.dealId"); identity(d["sourceId"], "deals.sourceId")
        if d["dealId"] in ids:
            raise NumericalError("DUPLICATE_ID", "deals.dealId")
        ids.add(d["dealId"])
        f, r = day(d["forecastDate"], "deals.forecastDate"), day(d["resolutionDate"], "deals.resolutionDate")
        if r <= f:
            raise NumericalError("LABEL_NOT_AFTER_FORECAST", "deals.resolutionDate")
        p = decimal(d["forecast"], "deals.forecast")
        if not 0 <= p <= 1:
            raise NumericalError("FORECAST_DOMAIN", "deals.forecast")
        entry, done, fail = (decimal(d[k], "deals." + k) for k in ("entryPrice", "completionValue", "failureValue"))
        if entry <= 0 or done < 0 or fail < 0:
            raise NumericalError("PRICE_DOMAIN", "deals")
        if d["outcome"] not in ("completed", "terminated"):
            raise NumericalError("OUTCOME_DOMAIN", "deals.outcome")
        deals.append({"id": d["dealId"], "forecastDate": f, "resolutionDate": r, "p": p, "y": d["outcome"] == "completed",
                      "entry": entry, "done": done, "fail": fail})
    deals.sort(key=lambda d: (d["forecastDate"], d["id"]))
    rows = []
    for d in deals:
        seen = [e for e in deals if e["resolutionDate"] < d["forecastDate"]]
        base = (pa + sum(e["y"] for e in seen)) / (pa + pb + len(seen))
        y = Fraction(int(d["y"]))
        settled = d["done"] if d["y"] else d["fail"]
        days = (d["resolutionDate"] - d["forecastDate"]).days
        realised = settled / d["entry"] - 1
        expected = (d["p"] * d["done"] + (1 - d["p"]) * d["fail"]) / d["entry"] - 1
        rows.append({"dealId": d["id"], "forecastDate": d["forecastDate"].isoformat(), "resolutionDate": d["resolutionDate"].isoformat(),
                     "outcome": "completed" if d["y"] else "terminated", "forecast": _n(d["p"]), "baselineForecast": _n(base),
                     "baselineHistoryCount": len(seen), "brier": _n((d["p"] - y) ** 2), "baselineBrier": _n((base - y) ** 2),
                     "logLoss": _logloss(d["p"], d["y"]), "baselineLogLoss": _logloss(base, d["y"]),
                     "holdingDays": days, "realisedReturn": _n(realised), "forecastImpliedExpectedReturn": _n(expected),
                     "realisedReturnAnnualisedAct365": _n(realised * 365 / days), "_p": d["p"], "_y": y, "_base": base,
                     "_realised": realised, "_expected": expected})
    n = len(rows)
    brier = sum((r["_p"] - r["_y"]) ** 2 for r in rows) / n
    base_brier = sum((r["_base"] - r["_y"]) ** 2 for r in rows) / n
    rate = sum(r["_y"] for r in rows) / n
    table, reliability, resolution = [], Fraction(0), Fraction(0)
    for b in range(bins):
        lo, hi = Fraction(b, bins), Fraction(b + 1, bins)
        members = [r for r in rows if lo <= r["_p"] < hi or (b == bins - 1 and r["_p"] == 1)]
        if not members:
            table.append({"bin": b, "from": _n(lo), "to": _n(hi), "count": 0, "meanForecast": None, "observedFrequency": None}); continue
        mean_p = sum(r["_p"] for r in members) / len(members)
        obs = sum(r["_y"] for r in members) / len(members)
        reliability += len(members) * (mean_p - obs) ** 2
        resolution += len(members) * (obs - rate) ** 2
        table.append({"bin": b, "from": _n(lo), "to": _n(hi), "count": len(members), "meanForecast": _n(mean_p),
                      "observedFrequency": _n(obs), "gap": _n(mean_p - obs)})
    reliability, resolution = reliability / n, resolution / n
    uncertainty = rate * (1 - rate)
    within_bin = brier - (reliability - resolution + uncertainty)
    mean_realised = sum(r["_realised"] for r in rows) / n
    mean_expected = sum(r["_expected"] for r in rows) / n
    for r in rows:
        for k in ("_p", "_y", "_base", "_realised", "_expected"):
            r.pop(k)
    return {**meta, "artifactType": "merger_outcome_evaluation", "artifactVersion": 1, "forecastSource": c["forecastSource"],
            "computationStatus": "computed_provisional", "dealCount": n, "completionRate": _n(rate),
            "brierScore": _n(brier), "baselineBrierScore": _n(base_brier),
            "brierSkillScore": _n(1 - brier / base_brier) if base_brier else None,
            "logLoss": math.fsum(r["logLoss"] for r in rows) / n, "baselineLogLoss": math.fsum(r["baselineLogLoss"] for r in rows) / n,
            "logLossClip": EPS,
            "murphyDecomposition": {"reliability": _n(reliability), "resolution": _n(resolution), "uncertainty": _n(uncertainty),
                                    "withinBinVariance": _n(within_bin),
                                    "identity": "brier = reliability - resolution + uncertainty + withinBinVariance"},
            "reliabilityTable": table, "baseline": "walk_forward_beta_binomial_on_deals_resolved_before_forecast_date",
            "meanRealisedReturn": _n(mean_realised), "meanForecastImpliedExpectedReturn": _n(mean_expected),
            "meanRealisedMinusExpected": _n(mean_realised - mean_expected), "deals": rows,
            "probabilityInterpretation": "evaluation_of_supplied_forecasts_not_a_calibrated_model",
            "permittedUse": "research_evaluation_only", "limitations": LIMITATIONS, "input": deepcopy(c)}
