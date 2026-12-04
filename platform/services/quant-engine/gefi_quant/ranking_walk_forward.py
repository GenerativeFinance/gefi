"""Walk-forward evaluation of cross-sectional rankings (GF-M67, GF-M68).

This is the second slice of the GF-M67 and GF-M68 ranking work. For each
declared rebalance period, the unchanged producer is re-run on that period's
point-in-time input (`multifactor_ranking` or `momentum_screener`). Its
scores are then evaluated against that period's forward returns. Periods must
be in strictly increasing as-of order, and each outcome window must start
after its own as-of date.

For each period the harness reports:
- the Spearman rank IC;
- the top and bottom bucket means, using the `ranking_eval.quantile_spread`
  grouping;
- top- and bottom-bucket turnover, defined as the fraction of names that are
  new against the previous period (the first period counts as a full build);
- the long-short spread net of `roundTripCost` × (top turnover + bottom
  turnover); and
- the top bucket's sector shares minus the shares of the ranked universe.

The summary gives the mean IC, its standard deviation, a t-statistic
(mean / (sd / sqrt(n))), the hit rate, and mean gross and net spreads.
Outcome windows that overlap the next rebalance are flagged, because they
make the t-statistic optimistic. No threshold is applied and nothing is
preregistered here.
"""
from copy import deepcopy
import math

from .momentum_screener import momentum_screener
from .multifactor_ranking import multifactor_ranking
from .ranking_eval import quantile_spread, spearman
from .reference_common import NumericalError, blocked, day, decimal, fields, identity, integer, metadata

LIMITATIONS = [
    "evaluates supplied point-in-time inputs and outcomes; data vintages and survivorship are not verified",
    "turnover is bucket-membership turnover under equal weights, not a portfolio construction or capacity model",
    "the t-statistic assumes independent periods; overlapping outcome windows are flagged, not corrected",
    "a walk-forward diagnostic is not a preregistered study and makes no investment-utility claim",
]


def _buckets(scores, ids, k):
    order = sorted(range(len(scores)), key=lambda i: (-scores[i], ids[i]))
    size, extra = divmod(len(order), k)
    top_n = size + (1 if extra else 0)
    bottom_n = size + (1 if k - 1 < extra else 0)
    return {ids[i] for i in order[:top_n]}, {ids[i] for i in order[-bottom_n:]}


def _summary(rows):
    ics = [r["rankInformationCoefficient"] for r in rows if r["rankInformationCoefficient"] is not None]
    n = len(ics)
    mean = math.fsum(ics) / n if n else None
    sd = math.sqrt(math.fsum((x - mean) ** 2 for x in ics) / (n - 1)) if n > 1 else None
    gross = [r["topMinusBottom"] for r in rows]
    net = [r["topMinusBottomNet"] for r in rows]
    return {"periods": len(rows), "periodsWithIc": n, "meanIc": mean, "icStandardDeviation": sd,
            "icTStatistic": mean / (sd / math.sqrt(n)) if sd else None,
            "icHitRate": sum(x > 0 for x in ics) / n if n else None,
            "meanTopMinusBottom": math.fsum(gross) / len(gross), "meanTopMinusBottomNet": math.fsum(net) / len(net),
            "meanTopTurnover": math.fsum(r["topTurnover"] for r in rows[1:]) / (len(rows) - 1) if len(rows) > 1 else None}


def _evaluate(series, k, cost):
    """series: list of (periodId, asOf, {id: (score, sector)}, outcomes, outcomeEnd)."""
    rows, previous = [], None
    for index, (pid, as_of, scored, outcomes, end, extra) in enumerate(series):
        ids = sorted(i for i in scored if i in outcomes)
        if len(ids) < max(3, k):
            raise NumericalError("INSUFFICIENT_OUTCOMES", f"periods.{pid}")
        x, y = [scored[i][0] for i in ids], [outcomes[i] for i in ids]
        # quantile_spread breaks ties by input order; ids are sorted, matching _buckets.
        q = quantile_spread(x, y, k, 0.0)
        top, bottom = _buckets(x, ids, k)
        top_turn = 1.0 if previous is None else len(top - previous[0]) / len(top)
        bottom_turn = 1.0 if previous is None else len(bottom - previous[1]) / len(bottom)
        universe, top_sectors = {}, {}
        for i in ids:
            universe[scored[i][1]] = universe.get(scored[i][1], 0) + 1
        for i in top:
            top_sectors[scored[i][1]] = top_sectors.get(scored[i][1], 0) + 1
        active = {s: top_sectors.get(s, 0) / len(top) - universe[s] / len(ids) for s in sorted(universe)}
        nxt = series[index + 1][1] if index + 1 < len(series) else None
        rows.append({"periodId": pid, "asOfDate": as_of.isoformat(), "outcomeEndDate": end.isoformat(), "evaluated": len(ids),
                     "rankInformationCoefficient": spearman(x, y), "bucketMeans": q["bucketMeans"], "bucketSizes": q["bucketSizes"],
                     "topMinusBottom": q["topMinusBottom"], "topTurnover": top_turn, "bottomTurnover": bottom_turn,
                     "topMinusBottomNet": q["topMinusBottom"] - cost * (top_turn + bottom_turn),
                     "topBucketActiveSectorShare": active, "maxAbsActiveSectorShare": max(abs(v) for v in active.values()),
                     "outcomeOverlapsNextRebalance": nxt is not None and end > nxt, **extra})
        previous = (top, bottom)
    return rows


def _periods(c, model, version, producer):
    if not isinstance(c, dict):
        raise NumericalError("INPUT_FIELDS", "walk_forward")
    meta = metadata(c, model, version)
    if c.get("requestedAssurance") == "proof_required":
        return meta, None
    fields(c, "periods buckets roundTripCost requestedAssurance", "walk_forward")
    k = integer(c["buckets"], 2, 10, "buckets")
    cost = float(decimal(c["roundTripCost"], "roundTripCost"))
    if cost < 0:
        raise NumericalError("COST_DOMAIN", "roundTripCost")
    if not isinstance(c["periods"], list) or not 2 <= len(c["periods"]) <= 120:
        raise NumericalError("PERIOD_LIMIT", "periods")
    out, ids, last = [], set(), None
    for p in c["periods"]:
        fields(p, "id config forwardReturns outcomeStartDate outcomeEndDate", "periods")
        identity(p["id"], "periods.id")
        if p["id"] in ids:
            raise NumericalError("DUPLICATE_ID", "periods.id")
        ids.add(p["id"])
        if not isinstance(p["config"], dict) or p["config"].get("evaluation") is not None or p["config"].get("requestedAssurance") != "none":
            raise NumericalError("PERIOD_CONFIG", "periods.config")
        as_of = day(p["config"].get("asOfDate"), "periods.config.asOfDate")
        if last is not None and as_of <= last:
            raise NumericalError("PERIOD_ORDER", "periods")
        last = as_of
        start, end = day(p["outcomeStartDate"], "periods.outcomeStartDate"), day(p["outcomeEndDate"], "periods.outcomeEndDate")
        if start <= as_of:
            raise NumericalError("OUTCOME_NOT_AFTER_AS_OF", "periods.outcomeStartDate")
        if end < start:
            raise NumericalError("OUTCOME_WINDOW", "periods.outcomeEndDate")
        if not isinstance(p["forwardReturns"], dict):
            raise NumericalError("EVALUATION_DOMAIN", "forwardReturns")
        outcomes = {identity(s, "forwardReturns"): float(decimal(v, "forwardReturns")) for s, v in p["forwardReturns"].items()}
        out.append((p["id"], as_of, producer(deepcopy(p["config"])), outcomes, end))
    return meta, (out, k, cost)


def _wrap(meta, artifact, body, c):
    return {**meta, "artifactType": artifact, "artifactVersion": 1, "computationStatus": "computed_provisional", **body,
            "turnoverDefinition": "fraction_of_bucket_names_new_versus_previous_period_first_period_full_build",
            "netSpreadDefinition": "topMinusBottom - roundTripCost * (topTurnover + bottomTurnover)",
            "status": "walk_forward_diagnostic_not_preregistered_study",
            "permittedUse": "research_evaluation_only", "limitations": LIMITATIONS, "input": deepcopy(c)}


def multifactor_walk_forward(c):
    meta, parsed = _periods(c, "GF-M67", "multifactor-walk-forward-1.0.0", multifactor_ranking)
    if parsed is None:
        return blocked(meta)
    periods, k, cost = parsed
    series = [(pid, as_of, {r["id"]: (r["score"], r["sector"]) for r in res["ranking"]}, outcomes, end,
               {"producerConfigurationSha256": res["configurationSha256"], "ranked": res["coverage"]["ranked"]})
              for pid, as_of, res, outcomes, end in periods]
    rows = _evaluate(series, k, cost)
    return _wrap(meta, "multifactor_walk_forward", {"producerVersion": "multifactor-ranking-1.0.0", "periods": rows, "summary": _summary(rows)}, c)


def momentum_walk_forward(c):
    meta, parsed = _periods(c, "GF-M68", "momentum-walk-forward-1.0.0", momentum_screener)
    if parsed is None:
        return blocked(meta)
    periods, k, cost = parsed
    by_ranking = {}
    for name, key in (("priceOnly", "pricePercentile"), ("surpriseOnly", "surprisePercentile"), ("combined", "combinedPercentile")):
        series = []
        for pid, as_of, res, outcomes, end in periods:
            scored = {r["id"]: (r[key]["value"], r["sector"]) for r in res["securities"] if r[key] is not None}
            series.append((pid, as_of, scored, outcomes, end, {"producerConfigurationSha256": res["configurationSha256"],
                                                                "crashRegimeFlag": (res["crashRegime"] or {}).get("flag")}))
        rows = _evaluate(series, k, cost)
        by_ranking[name] = {"periods": rows, "summary": _summary(rows)}
    flags = [(r["crashRegime"] or {}).get("flag") for _, _, r, _, _ in periods]
    return _wrap(meta, "momentum_walk_forward", {"producerVersion": "momentum-screener-1.0.0", "rankings": by_ranking,
                                                  "crashRegimeFlaggedPeriods": sum(f == "elevated_momentum_crash_exposure_post_bear_market" for f in flags)}, c)
