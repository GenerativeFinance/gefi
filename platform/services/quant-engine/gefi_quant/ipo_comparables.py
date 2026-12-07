"""Exact EV/EBITDA comparables connected to the existing IPO mechanics."""

from fractions import Fraction
from statistics import median

from .cash import NumericalError, amount, checked, day, round_even
from .debt import _nonnegative
from .ipo import ipo
from .reference_common import blocked, fields, identity, metadata, ratio


VERSION = "ipo-comparables-1.0.0"


def ipo_comparables(config):
    fields(config, "offering market requestedAssurance", "ipoComparables")
    meta = metadata(config, "GF-M30", VERSION)
    if config["requestedAssurance"] == "proof_required":
        return blocked(meta)

    offering, market = config["offering"], config["market"]
    fields(market, "currency minorDigits informationCutoff dataClass target peers", "market")
    baseline = ipo(offering)
    if any(baseline[key] != market[key] for key in ("currency", "minorDigits")):
        raise NumericalError("IPO_COMPARABLE_MONEY_CONTEXT", "market")
    cutoff = day(market["informationCutoff"], "informationCutoff")
    if cutoff >= day(offering["offeringDate"], "offeringDate"):
        raise NumericalError("IPO_COMPARABLE_CUTOFF", "informationCutoff")
    if market["dataClass"] not in ("synthetic", "historical", "live"):
        raise NumericalError("IPO_COMPARABLE_DATA_CLASS", "dataClass")

    target = market["target"]
    fields(target, "ltmEbitdaMinor netDebtMinor otherSeniorClaimsMinor", "target")
    target_ebitda = amount(target["ltmEbitdaMinor"], "target.ltmEbitdaMinor")
    debt = amount(target["netDebtMinor"], "target.netDebtMinor")
    claims = _nonnegative(target["otherSeniorClaimsMinor"], "target.otherSeniorClaimsMinor")
    peers = market["peers"]
    if not isinstance(peers, list) or not 1 <= len(peers) <= 64:
        raise NumericalError("IPO_COMPARABLE_PEER_LIMIT", "peers")
    seen, multiples, disclosures = set(), [], []
    for peer in peers:
        fields(peer, "id sourceId availableDate enterpriseValueMinor ltmEbitdaMinor", "peers")
        name = identity(peer["id"], "peers.id")
        if name in seen:
            raise NumericalError("DUPLICATE_ID", "peers.id")
        seen.add(name)
        source = identity(peer["sourceId"], "peers.sourceId")
        available = day(peer["availableDate"], "peers.availableDate")
        ev = amount(peer["enterpriseValueMinor"], "peers.enterpriseValueMinor")
        ebitda = amount(peer["ltmEbitdaMinor"], "peers.ltmEbitdaMinor")
        reason = None
        if available > cutoff:
            reason = "published_after_cutoff"
        elif ebitda <= 0 or ev <= 0:
            reason = "nonpositive_enterprise_value_or_ebitda"
        multiple = None if reason else Fraction(ev, ebitda)
        if multiple is not None:
            multiples.append(multiple)
        disclosures.append({
            "id": name, "sourceId": source, "availableDate": available.isoformat(),
            "status": "excluded" if reason else "included", "reason": reason,
            "evToEbitda": ratio(multiple) if multiple is not None else None,
        })

    result = {
        **meta,
        "currency": baseline["currency"],
        "minorDigits": baseline["minorDigits"],
        "informationCutoff": cutoff.isoformat(),
        "dataClass": market["dataClass"],
        "pricingStatus": "indicative_comparable_assumptions",
        "offeringAtSuppliedPrices": baseline,
        "peers": disclosures,
        "eligiblePeerCount": len(multiples),
        "evToEbitdaRange": None,
        "comparableScenarios": [],
    }
    if target_ebitda <= 0 or not multiples:
        return {
            **result, "computationStatus": "unavailable_comparable_valuation",
            "reason": "nonpositive_target_ebitda" if target_ebitda <= 0 else "no_eligible_comparables",
        }

    low, base, high = min(multiples), median(multiples), max(multiples)
    result["evToEbitdaRange"] = {
        "minimum": ratio(low), "median": ratio(base), "maximum": ratio(high), "spread": ratio(high - low),
    }
    original_shares = int(baseline["preOfferingCommonShares"])
    prices, scenarios = set(), []
    for name, multiple in (("downside", low), ("base", base), ("upside", high)):
        enterprise = multiple * target_ebitda
        equity = enterprise - debt - claims
        price = equity / original_shares
        posted = checked(round_even(price.numerator, price.denominator)) if price > 0 else 0
        if posted:
            prices.add(posted)
        scenarios.append({
            "name": name, "evToEbitda": ratio(multiple),
            "enterpriseValueMinorExact": ratio(enterprise), "netDebtMinor": str(debt),
            "otherSeniorClaimsMinor": str(claims), "preIssueEquityMinorExact": ratio(equity),
            "preIssueCommonShares": str(original_shares), "priceMinorPerShareExact": ratio(price),
            "postedPriceMinorPerShare": str(posted) if posted else None,
            "reason": None if posted else "price_below_posting_unit" if equity > 0 else "nonpositive_preissue_equity",
        })
    computed = ipo({**offering, "pricePointsMinor": [str(price) for price in sorted(prices)]}) if prices else None
    proceeds = {row["priceMinorPerShare"]: row for row in computed["priceSensitivity"]} if computed else {}
    for scenario in scenarios:
        scenario["offeringAtComparablePrice"] = proceeds.get(scenario["postedPriceMinorPerShare"])
    return {
        **result,
        "computationStatus": "computed" if prices else "unavailable_positive_comparable_prices",
        "comparableScenarios": scenarios,
    }
