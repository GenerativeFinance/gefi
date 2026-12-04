"""Announced-deal spread arithmetic with versioned public terms (GF-M61).

Bounded numerical slice: exact consideration per target share for cash, fixed
ratio stock, mixed and fixed-value collar terms; spread, simple annualised
spread, supplied-failure scenario downside and a breakeven completion level
that depends on caller-supplied failure value and discounting. It never
infers or calibrates a completion probability and never uses information
dated after the declared information cutoff.
"""
from copy import deepcopy
from fractions import Fraction

from .reference_common import NumericalError, blocked, day, decimal, fields, format_money, identity, integer, metadata, ratio

VERSION = "merger-arbitrage-spread-1.0.0"
EVENT_KINDS = ("announcement", "terms_revision", "regulatory_filing", "regulatory_clearance", "shareholder_vote",
               "financing", "litigation", "deadline_extension", "completion", "withdrawal", "other")
OUTCOMES = ("completed", "withdrawn", "repriced", "delayed", "pending")
LIMITATIONS = [
    "breakeven completion level is conditional on supplied failure value and discount factor; it is not a calibrated probability",
    "no non-public information; caller declares public sources and their identity is not registry verified",
    "no execution, borrow availability, dividend, tax or financing cost modelling beyond supplied inputs",
    "collar support is limited to a fixed-value floating-ratio collar on one acquirer share price",
]


def _positive(value, field, allow_zero=False):
    result = decimal(value, field)
    if result < 0 or (result == 0 and not allow_zero):
        raise NumericalError("NEGATIVE_DOMAIN" if result < 0 else "ZERO_DOMAIN", field)
    return result


def _terms(t):
    fields(t, "id effectiveDate publishedDate sourceId cashPerShare stockConsideration", "terms")
    identity(t["id"], "terms.id")
    if t["sourceId"] is None:
        return None
    identity(t["sourceId"], "terms.sourceId")
    effective, published = day(t["effectiveDate"], "terms.effectiveDate"), day(t["publishedDate"], "terms.publishedDate")
    if published < effective:
        # Terms cannot be public before they are announced as effective.
        raise NumericalError("PUBLICATION_BEFORE_EFFECTIVE", "terms.publishedDate")
    cash = _positive(t["cashPerShare"], "terms.cashPerShare", allow_zero=True)
    stock = t["stockConsideration"]
    if stock is None:
        if cash == 0:
            raise NumericalError("EMPTY_CONSIDERATION", "terms")
        return {"input": t, "effective": effective, "published": published, "cash": cash, "stock": None}
    kind = stock.get("type") if isinstance(stock, dict) else None
    if kind == "fixed_ratio":
        fields(stock, "type exchangeRatio", "terms.stockConsideration")
        parsed = {"type": kind, "ratio": _positive(stock["exchangeRatio"], "exchangeRatio")}
    elif kind == "fixed_value_collar":
        fields(stock, "type stockValue lowerAcquirerPrice upperAcquirerPrice", "terms.stockConsideration")
        value = _positive(stock["stockValue"], "stockValue")
        lower, upper = _positive(stock["lowerAcquirerPrice"], "lowerAcquirerPrice"), _positive(stock["upperAcquirerPrice"], "upperAcquirerPrice")
        if not lower < upper:
            raise NumericalError("COLLAR_BOUNDS", "terms.stockConsideration")
        parsed = {"type": kind, "value": value, "lower": lower, "upper": upper}
    else:
        raise NumericalError("UNSUPPORTED_CONSIDERATION", "terms.stockConsideration.type")
    return {"input": t, "effective": effective, "published": published, "cash": cash, "stock": parsed}


def consideration(terms, acquirer_price):
    """Exact value per target share and acquirer shares per target share."""
    stock = terms["stock"]
    if stock is None:
        return terms["cash"], Fraction(0), Fraction(0), "cash_only"
    if stock["type"] == "fixed_ratio":
        shares, sensitivity, regime = stock["ratio"], stock["ratio"], "fixed_ratio"
    else:
        if acquirer_price < stock["lower"]:
            shares, regime = stock["value"] / stock["lower"], "below_collar_fixed_ratio"
            sensitivity = shares
        elif acquirer_price > stock["upper"]:
            shares, regime = stock["value"] / stock["upper"], "above_collar_fixed_ratio"
            sensitivity = shares
        else:
            # Inside the band the ratio floats so the stock value is fixed.
            shares, sensitivity, regime = stock["value"] / acquirer_price, Fraction(0), "inside_collar_fixed_value"
    return terms["cash"] + shares * acquirer_price, shares, sensitivity, regime


def _number(value):
    return {"exact": ratio(value), "value": float(value)}


def merger_arbitrage(c):
    if not isinstance(c, dict):
        raise NumericalError("INPUT_FIELDS", "merger_arbitrage")
    meta = metadata(c, "GF-M61", VERSION)
    if c.get("requestedAssurance") == "proof_required":
        return blocked(meta)
    fields(c, "currency minorDigits dealId targetId acquirerId informationCutoff maxQuoteAgeDays maxTermsAgeDays "
              "termsVersions market expectedCloseDate outsideDate discountFactorToClose failureScenarios events outcome requestedAssurance", "merger_arbitrage")
    format_money("0", c["currency"], c["minorDigits"])
    for key in ("dealId", "targetId", "acquirerId"):
        identity(c[key], key)
    cutoff = day(c["informationCutoff"], "informationCutoff")
    max_quote_age = integer(c["maxQuoteAgeDays"], 0, 31, "maxQuoteAgeDays")
    max_terms_age = integer(c["maxTermsAgeDays"], 1, 3660, "maxTermsAgeDays")
    expected, outside = day(c["expectedCloseDate"], "expectedCloseDate"), day(c["outsideDate"], "outsideDate")
    if not cutoff < expected <= outside:
        raise NumericalError("CLOSE_DATE_ORDER", "expectedCloseDate/outsideDate")
    discount = decimal(c["discountFactorToClose"], "discountFactorToClose")
    if not 0 < discount <= 1:
        raise NumericalError("DISCOUNT_DOMAIN", "discountFactorToClose")

    reasons = []
    if not isinstance(c["termsVersions"], list) or not 1 <= len(c["termsVersions"]) <= 32:
        raise NumericalError("TERMS_LIMIT", "termsVersions")
    versions, ids = [], set()
    for t in c["termsVersions"]:
        parsed = _terms(t)
        if t["id"] in ids:
            raise NumericalError("DUPLICATE_ID", "termsVersions.id")
        ids.add(t["id"])
        if parsed is None:
            reasons.append("terms_source_missing:" + t["id"])
        else:
            versions.append(parsed)
    effective_dates = [v["effective"] for v in versions]
    if len(set(effective_dates)) != len(effective_dates):
        raise NumericalError("AMBIGUOUS_TERMS_VERSION", "termsVersions.effectiveDate")
    # Only terms already published by the information cutoff are visible.
    visible = sorted((v for v in versions if v["published"] <= cutoff), key=lambda v: v["effective"])
    future_terms = [v["input"]["id"] for v in versions if v["published"] > cutoff]
    active = visible[-1] if visible else None
    if active is None:
        reasons.append("no_public_terms_by_cutoff")
    elif (cutoff - active["published"]).days > max_terms_age:
        reasons.append("terms_stale")

    m = c["market"]
    fields(m, "targetPrice acquirerPrice quoteDate sourceId", "market")
    quote_date = day(m["quoteDate"], "market.quoteDate")
    if m["sourceId"] is None:
        reasons.append("market_source_missing")
    else:
        identity(m["sourceId"], "market.sourceId")
    if quote_date > cutoff:
        raise NumericalError("QUOTE_AFTER_CUTOFF", "market.quoteDate")
    if (cutoff - quote_date).days > max_quote_age:
        reasons.append("market_quote_stale")
    target = _positive(m["targetPrice"], "market.targetPrice")
    needs_acquirer = active is not None and active["stock"] is not None
    acquirer = None
    if m["acquirerPrice"] is None:
        if needs_acquirer:
            reasons.append("acquirer_price_missing_for_stock_consideration")
    else:
        acquirer = _positive(m["acquirerPrice"], "market.acquirerPrice")

    if not isinstance(c["failureScenarios"], list) or not 1 <= len(c["failureScenarios"]) <= 16:
        raise NumericalError("SCENARIO_LIMIT", "failureScenarios")
    scenarios, scenario_ids = [], set()
    for s in c["failureScenarios"]:
        fields(s, "id targetFailurePrice sourceId", "failureScenarios")
        identity(s["id"], "failureScenarios.id"); identity(s["sourceId"], "failureScenarios.sourceId")
        if s["id"] in scenario_ids:
            raise NumericalError("DUPLICATE_ID", "failureScenarios.id")
        scenario_ids.add(s["id"])
        scenarios.append((s, _positive(s["targetFailurePrice"], "targetFailurePrice", allow_zero=True)))

    if not isinstance(c["events"], list) or len(c["events"]) > 256:
        raise NumericalError("EVENT_LIMIT", "events")
    timeline, excluded, event_ids = [], [], set()
    for e in c["events"]:
        fields(e, "id date kind sourceId", "events")
        identity(e["id"], "events.id"); identity(e["sourceId"], "events.sourceId")
        if e["id"] in event_ids:
            raise NumericalError("DUPLICATE_ID", "events.id")
        event_ids.add(e["id"])
        if e["kind"] not in EVENT_KINDS:
            raise NumericalError("EVENT_KIND", "events.kind")
        when = day(e["date"], "events.date")
        (timeline if when <= cutoff else excluded).append((when, e["id"], e))
    timeline.sort(key=lambda x: (x[0], x[1]))
    if any(e["kind"] in ("completion", "withdrawal") for _, _, e in timeline):
        reasons.append("deal_resolved_by_cutoff")

    o = c["outcome"]
    fields(o, "status labelDate sourceId", "outcome")
    if o["status"] not in OUTCOMES:
        raise NumericalError("OUTCOME_STATUS", "outcome.status")
    label_date = None if o["labelDate"] is None else day(o["labelDate"], "outcome.labelDate")
    if (o["status"] == "pending") != (label_date is None):
        raise NumericalError("OUTCOME_LABEL_DATE", "outcome.labelDate")
    if o["sourceId"] is not None:
        identity(o["sourceId"], "outcome.sourceId")
    # Labels resolved after the cutoff are evaluation targets only; labels
    # resolved before or on the cutoff mean the deal is not a live signal.
    if label_date is not None and label_date <= cutoff:
        reasons.append("outcome_known_at_cutoff")
    outcome = {"status": o["status"], "labelDate": o["labelDate"],
               "visibility": "pending" if label_date is None else "known_at_cutoff" if label_date <= cutoff else "evaluation_only_after_cutoff",
               "usedInSignal": False}

    result = {**meta, "artifactType": "merger_arbitrage_spread", "artifactVersion": 1,
              "currency": c["currency"], "dealId": c["dealId"], "informationCutoff": c["informationCutoff"],
              "priceUnit": "currency_per_target_share_unrounded", "spreadPercentUnit": "decimal_fraction_of_target_price",
              "annualisationConvention": "simple_ACT/365F_to_expected_close", "minorDigitsPolicy": "display_context_only_not_posted_cash",
              "activeTermsId": active["input"]["id"] if active else None, "futureTermsExcluded": future_terms,
              "timeline": [{"date": e["date"], "id": e["id"], "kind": e["kind"], "sourceId": e["sourceId"]} for _, _, e in timeline],
              "eventsAfterCutoffExcluded": sorted(i for _, i, _ in excluded), "outcome": outcome,
              "permittedUse": "research_signal_only_no_execution", "limitations": LIMITATIONS, "input": deepcopy(c)}
    if reasons:
        result.update(signalStatus="suspended", suspensionReasons=sorted(set(reasons)), spread=None, scenarios=[], acquirerExposure=None)
        return result
    value, shares, sensitivity, regime = consideration(active, acquirer if acquirer is not None else Fraction(1))
    spread = value - target
    days_to_close = (expected - cutoff).days
    days_to_outside = (outside - cutoff).days
    stock_value = value - active["cash"]
    rows = []
    for s, failure in scenarios:
        if value == failure:
            breakeven = None
        else:
            breakeven = (target / discount - failure) / (value - failure)
        rows.append({"id": s["id"], "sourceId": s["sourceId"], "targetFailurePrice": _number(failure),
                     "downsidePerShare": _number(failure - target), "downsidePercent": _number((failure - target) / target),
                     "upsideToDownsideRatio": _number(spread / (target - failure)) if target > failure else None,
                     "breakevenCompletionLevel": _number(breakeven) if breakeven is not None else None,
                     "breakevenInterpretation": "conditional_on_supplied_failure_value_and_discount_not_probability",
                     "breakevenInsideUnitInterval": breakeven is not None and 0 <= breakeven <= 1})
    result.update(signalStatus="computed_provisional", suspensionReasons=[],
                  considerationRegime=regime,
                  spread={"considerationPerShare": _number(value), "cashPerShare": _number(active["cash"]),
                          "stockValuePerShare": _number(stock_value), "targetPrice": _number(target),
                          "spreadPerShare": _number(spread), "spreadPercent": _number(spread / target),
                          "daysToExpectedClose": days_to_close, "daysToOutsideDate": days_to_outside,
                          "annualisedSpreadToExpectedClose": _number(spread / target * Fraction(365, days_to_close)),
                          "annualisedSpreadToOutsideDate": _number(spread / target * Fraction(365, days_to_outside))},
                  acquirerExposure={"acquirerSharesPerTargetShare": _number(shares),
                                    "considerationSensitivityPerAcquirerPriceUnit": _number(sensitivity),
                                    "hedgeInterpretation": "short_acquirer_shares_per_long_target_share_to_neutralise_first_order_stock_consideration",
                                    "acquirerPriceUsed": _number(acquirer) if acquirer is not None else None},
                  scenarios=rows)
    return result
