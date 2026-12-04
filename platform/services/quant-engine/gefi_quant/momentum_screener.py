"""Price momentum versus earnings-surprise momentum screen (GF-M68).

Price momentum is a split-adjusted simple return over [asOf - lookback,
asOf - skip], using the last close on or before each boundary. Earnings
surprise uses an announcement available by asOf - announcement lag and the
latest consensus snapshot strictly before that announcement, so
post-announcement expectations cannot leak. Rankings are relative and do
not describe risk or the probability of a positive return.
"""
from copy import deepcopy
from datetime import timedelta
from fractions import Fraction

from .ranking_eval import average_ranks, quantile_spread, spearman
from .reference_common import NumericalError, blocked, day, decimal, fields, identity, integer, metadata, ratio

VERSION = "momentum-screener-1.0.0"
CONVENTIONS = ("standardised_by_dispersion", "percent_of_abs_consensus")
LIMITATIONS = [
    "high momentum ranks can concentrate in sectors and suffer sharp crash-regime losses; a high rank is not low risk",
    "earnings and expectation snapshots are caller supplied; their timestamps and authenticity are not verified",
    "only split adjustments are applied; dividends and other corporate actions are not adjusted",
    "evaluation uses supplied realised outcomes for one cross-section; it is not a walk-forward study",
]


def _num(value):
    value = Fraction(value)
    return {"exact": ratio(value), "value": float(value)}


def _close_on_or_before(series, when, tolerance):
    eligible = [(d, p) for d, p in series if d <= when]
    if not eligible:
        return None
    d, p = eligible[-1]
    return (d, p) if (when - d).days <= tolerance else None


def _percentiles(values):
    ids = sorted(values)
    if len(ids) < 2:
        return {k: None for k in ids}
    ranks = average_ranks([values[k] for k in ids])
    return {k: Fraction(r - 1).limit_denominator(10**6) / (len(ids) - 1) for k, r in zip(ids, ranks)}


def momentum_screener(c):
    if not isinstance(c, dict):
        raise NumericalError("INPUT_FIELDS", "momentum_screener")
    meta = metadata(c, "GF-M68", VERSION)
    if c.get("requestedAssurance") == "proof_required":
        return blocked(meta)
    fields(c, "asOfDate lookbackDays skipDays priceToleranceDays announcementLagDays maxAnnouncementAgeDays surpriseConvention "
              "securities prices corporateActions earnings expectations market topFraction evaluation requestedAssurance", "momentum_screener")
    as_of = day(c["asOfDate"], "asOfDate")
    lookback = integer(c["lookbackDays"], 2, 3660, "lookbackDays")
    skip = integer(c["skipDays"], 0, lookback - 1, "skipDays")
    tolerance = integer(c["priceToleranceDays"], 0, 10, "priceToleranceDays")
    lag = integer(c["announcementLagDays"], 0, 30, "announcementLagDays")
    max_age = integer(c["maxAnnouncementAgeDays"], 1, 730, "maxAnnouncementAgeDays")
    if c["surpriseConvention"] not in CONVENTIONS:
        raise NumericalError("SURPRISE_CONVENTION", "surpriseConvention")
    top_fraction = decimal(c["topFraction"], "topFraction")
    if not 0 < top_fraction <= 1:
        raise NumericalError("TOP_FRACTION", "topFraction")
    start, end = as_of - timedelta(days=lookback), as_of - timedelta(days=skip)

    if not isinstance(c["securities"], list) or not 2 <= len(c["securities"]) <= 5_000:
        raise NumericalError("UNIVERSE_LIMIT", "securities")
    secs, excluded = {}, []
    for s in c["securities"]:
        fields(s, "id sector listedFrom delistDate", "securities")
        identity(s["id"], "securities.id"); identity(s["sector"], "securities.sector")
        if s["id"] in secs or any(e["id"] == s["id"] for e in excluded):
            raise NumericalError("DUPLICATE_ID", "securities.id")
        listed = day(s["listedFrom"], "securities.listedFrom")
        delisted = None if s["delistDate"] is None else day(s["delistDate"], "securities.delistDate")
        if delisted is not None and delisted <= as_of:
            excluded.append({"id": s["id"], "reason": "delisted_by_as_of"})
        elif listed > start:
            excluded.append({"id": s["id"], "reason": "insufficient_listing_history"})
        else:
            secs[s["id"]] = s["sector"]
    series = {}
    for p in c["prices"] if isinstance(c["prices"], list) else []:
        fields(p, "securityId date close", "prices")
        when, close = day(p["date"], "prices.date"), decimal(p["close"], "prices.close")
        if close <= 0:
            raise NumericalError("PRICE_DOMAIN", "prices.close")
        if when > as_of:
            continue  # information after the as-of date is never visible
        series.setdefault(p["securityId"], {})
        if when in series[p["securityId"]]:
            raise NumericalError("DUPLICATE_PRICE", "prices")
        series[p["securityId"]][when] = close
    splits = {}
    for a in c["corporateActions"] if isinstance(c["corporateActions"], list) else []:
        fields(a, "securityId exDate splitRatio sourceId", "corporateActions")
        identity(a["sourceId"], "corporateActions.sourceId")
        r = decimal(a["splitRatio"], "corporateActions.splitRatio")
        if r <= 0:
            raise NumericalError("SPLIT_DOMAIN", "corporateActions.splitRatio")
        when = day(a["exDate"], "corporateActions.exDate")
        if when <= as_of:
            splits.setdefault(a["securityId"], []).append((when, r))

    def adjusted(sec, when):
        factor = Fraction(1)
        for ex, r in splits.get(sec, []):
            if when < ex:
                factor *= r
        return factor

    price_mom, price_rows = {}, {}
    for sec in sorted(secs):
        rows = sorted(series.get(sec, {}).items())
        a, b = _close_on_or_before(rows, start, tolerance), _close_on_or_before(rows, end, tolerance)
        if a is None or b is None:
            excluded.append({"id": sec, "reason": "missing_boundary_price"}); continue
        pa, pb = a[1] / adjusted(sec, a[0]), b[1] / adjusted(sec, b[0])
        price_mom[sec] = pb / pa - 1
        price_rows[sec] = {"startPriceDate": a[0].isoformat(), "endPriceDate": b[0].isoformat()}

    expectations, leakage = {}, 0
    for e in c["expectations"] if isinstance(c["expectations"], list) else []:
        fields(e, "securityId fiscalPeriod snapshotDate consensusEps dispersion sourceId", "expectations")
        identity(e["sourceId"], "expectations.sourceId"); identity(e["fiscalPeriod"], "expectations.fiscalPeriod")
        disp = decimal(e["dispersion"], "expectations.dispersion")
        if disp < 0:
            raise NumericalError("DISPERSION_DOMAIN", "expectations.dispersion")
        expectations.setdefault((e["securityId"], e["fiscalPeriod"]), []).append((day(e["snapshotDate"], "expectations.snapshotDate"), decimal(e["consensusEps"], "consensusEps"), disp, e["sourceId"]))
    surprise, surprise_rows = {}, {}
    announcements = {}
    for e in c["earnings"] if isinstance(c["earnings"], list) else []:
        fields(e, "securityId fiscalPeriod announcementDate actualEps sourceId", "earnings")
        identity(e["sourceId"], "earnings.sourceId"); identity(e["fiscalPeriod"], "earnings.fiscalPeriod")
        when = day(e["announcementDate"], "earnings.announcementDate")
        if when + timedelta(days=lag) > as_of or (as_of - when).days > max_age:
            continue
        current = announcements.get(e["securityId"])
        if current is None or when > current[0]:
            announcements[e["securityId"]] = (when, e)
    for sec, (when, e) in sorted(announcements.items()):
        if sec not in secs:
            continue
        snaps = expectations.get((sec, e["fiscalPeriod"]), [])
        before = [s for s in snaps if s[0] < when]
        leakage += len(snaps) - len(before)
        if not before:
            excluded.append({"id": sec, "reason": "no_pre_announcement_expectation"}); continue
        snap = max(before, key=lambda s: s[0])
        actual = decimal(e["actualEps"], "earnings.actualEps")
        if c["surpriseConvention"] == "standardised_by_dispersion":
            if snap[2] == 0:
                excluded.append({"id": sec, "reason": "zero_dispersion"}); continue
            value = (actual - snap[1]) / snap[2]
        else:
            if snap[1] == 0:
                excluded.append({"id": sec, "reason": "zero_consensus"}); continue
            value = (actual - snap[1]) / abs(snap[1])
        surprise[sec] = value
        surprise_rows[sec] = {"announcementDate": when.isoformat(), "fiscalPeriod": e["fiscalPeriod"], "expectationSnapshotDate": snap[0].isoformat(),
                              "expectationSourceId": snap[3], "earningsSourceId": e["sourceId"]}

    p_pct, s_pct = _percentiles({k: float(v) for k, v in price_mom.items()}), _percentiles({k: float(v) for k, v in surprise.items()})
    rows = []
    for sec in sorted(secs):
        if sec not in price_mom and sec not in surprise:
            continue
        pp, sp = p_pct.get(sec), s_pct.get(sec)
        combined = (pp + sp) / 2 if pp is not None and sp is not None else None
        agreement = None
        if combined is not None:
            agreement = "agree_high" if pp >= Fraction(2, 3) and sp >= Fraction(2, 3) else "agree_low" if pp <= Fraction(1, 3) and sp <= Fraction(1, 3) else "disagree"
        rows.append({"id": sec, "sector": secs[sec], "priceMomentum": _num(price_mom[sec]) if sec in price_mom else None,
                     "priceWindow": price_rows.get(sec), "earningsSurprise": _num(surprise[sec]) if sec in surprise else None,
                     "surpriseSource": surprise_rows.get(sec), "pricePercentile": _num(pp) if pp is not None else None,
                     "surprisePercentile": _num(sp) if sp is not None else None, "combinedPercentile": _num(combined) if combined is not None else None,
                     "agreement": agreement})

    def ranking(key):
        scored = [(r[key]["value"], r["id"]) for r in rows if r[key] is not None]
        return [i for _, i in sorted(scored, key=lambda x: (-x[0], x[1]))]
    combined_order = ranking("combinedPercentile")
    top_n = max(1, int(len(combined_order) * top_fraction)) if combined_order else 0
    top = combined_order[:top_n]
    concentration = {}
    for sec in top:
        concentration[secs[sec]] = concentration.get(secs[sec], 0) + 1
    regime = None
    if c["market"] is not None:
        fields(c["market"], "indexId prices bearThreshold", "market")
        identity(c["market"]["indexId"], "market.indexId")
        index = sorted((day(p["date"], "market.date"), decimal(p["close"], "market.close")) for p in c["market"]["prices"] if day(p["date"], "market.date") <= as_of)
        a, b = _close_on_or_before(index, start, tolerance), _close_on_or_before(index, end, tolerance)
        threshold = decimal(c["market"]["bearThreshold"], "market.bearThreshold")
        if a is None or b is None:
            regime = {"status": "unavailable_missing_index_boundary"}
        else:
            ret = b[1] / a[1] - 1
            regime = {"status": "computed", "marketLookbackReturn": _num(ret),
                      "flag": "elevated_momentum_crash_exposure_post_bear_market" if ret < threshold else "no_bear_market_lookback_flag"}
    result = {**meta, "artifactType": "momentum_screen", "artifactVersion": 1, "asOfDate": c["asOfDate"],
              "window": {"start": start.isoformat(), "endInclusive": end.isoformat(), "lookbackDays": lookback, "skipDays": skip},
              "priceMomentumUnit": "simple_return_decimal_split_adjusted", "surpriseUnit": c["surpriseConvention"],
              "percentileUnit": "average_rank_percentile_in_[0,1]", "holdingHorizon": "caller_declared_outside_screen",
              "computationStatus": "computed_provisional", "securities": rows,
              "rankings": {"priceOnly": ranking("pricePercentile"), "surpriseOnly": ranking("surprisePercentile"), "combined": combined_order},
              "topBucket": {"ids": top, "sectorCounts": dict(sorted(concentration.items())),
                            "maxSectorShare": _num(Fraction(max(concentration.values()), len(top))) if top else None},
              "coverage": {"universe": len(secs), "priceMomentum": len(price_mom), "earningsSurprise": len(surprise), "both": len(combined_order),
                           "postAnnouncementSnapshotsExcluded": leakage},
              "excluded": excluded, "crashRegime": regime, "riskInterpretation": "high_rank_is_not_low_risk",
              "permittedUse": "research_screen_only", "limitations": LIMITATIONS, "input": deepcopy(c)}
    e = c["evaluation"]
    if e is None:
        result["evaluation"] = None
        return result
    fields(e, "forwardReturns buckets roundTripCost outcomeStartDate", "evaluation")
    if day(e["outcomeStartDate"], "evaluation.outcomeStartDate") <= as_of:
        raise NumericalError("OUTCOME_NOT_AFTER_AS_OF", "evaluation.outcomeStartDate")
    buckets, cost = integer(e["buckets"], 2, 10, "buckets"), float(decimal(e["roundTripCost"], "roundTripCost"))
    outcomes = {k: float(decimal(v, "forwardReturns")) for k, v in e["forwardReturns"].items()}
    out = {}
    for name, key in (("priceOnly", "pricePercentile"), ("surpriseOnly", "surprisePercentile"), ("combined", "combinedPercentile")):
        pairs = [(r[key]["value"], outcomes[r["id"]]) for r in rows if r[key] is not None and r["id"] in outcomes]
        if len(pairs) < max(3, buckets):
            out[name] = {"status": "insufficient_outcomes", "count": len(pairs)}; continue
        x, y = [p[0] for p in pairs], [p[1] for p in pairs]
        out[name] = {"count": len(pairs), "rankCorrelation": spearman(x, y), "quantiles": quantile_spread(x, y, buckets, cost)}
    result["evaluation"] = {**out, "status": "diagnostic_single_cross_section_not_walk_forward_study"}
    return result
