"""Apply dated, supplied comparable cap rates to acquisition exit sensitivities."""

from fractions import Fraction
from statistics import median

from .cash import NumericalError, amount, day, integer, round_even
from .real_estate import underwrite_acquisition
from .reference_common import blocked, fields, identity, metadata, ratio


VERSION = "re-underwriting-comparables-1.0.0"


def underwrite_acquisition_comparables(config):
    fields(config, "acquisition market requestedAssurance", "realEstateComparables")
    meta = metadata(config, "GF-M46", VERSION)
    if config["requestedAssurance"] == "proof_required":
        return blocked(meta)

    acquisition, market = config["acquisition"], config["market"]
    fields(market, "currency minorDigits submarketId assetClass informationCutoff maximumAgeDays dataClass comparables", "market")
    baseline = underwrite_acquisition(acquisition)
    if any(baseline[key] != market[key] for key in ("currency", "minorDigits")):
        raise NumericalError("RE_COMPARABLE_MONEY_CONTEXT", "market")
    cutoff = day(market["informationCutoff"], "informationCutoff")
    if cutoff >= day(acquisition["acquisitionDate"], "acquisitionDate"):
        raise NumericalError("RE_COMPARABLE_CUTOFF", "informationCutoff")
    maximum_age = integer(market["maximumAgeDays"], 1, 3660, "maximumAgeDays")
    submarket = identity(market["submarketId"], "submarketId")
    asset_class = identity(market["assetClass"], "assetClass")
    if market["dataClass"] not in ("synthetic", "historical", "live"):
        raise NumericalError("RE_COMPARABLE_DATA_CLASS", "dataClass")
    if not isinstance(market["comparables"], list) or not 1 <= len(market["comparables"]) <= 64:
        raise NumericalError("RE_COMPARABLE_LIMIT", "comparables")

    seen, disclosures, rates = set(), [], []
    for comparable in market["comparables"]:
        fields(comparable, "id sourceId sourceUse submarketId assetClass closingDate availableDate priceMinor forwardNoiMinor", "comparables")
        name = identity(comparable["id"], "comparables.id")
        if name in seen:
            raise NumericalError("DUPLICATE_ID", "comparables.id")
        seen.add(name)
        source = identity(comparable["sourceId"], "comparables.sourceId")
        use = comparable["sourceUse"]
        if use not in ("scenario_comparison_permitted", "not_permitted", "unknown"):
            raise NumericalError("RE_COMPARABLE_SOURCE_USE", "comparables.sourceUse")
        peer_submarket = identity(comparable["submarketId"], "comparables.submarketId")
        peer_class = identity(comparable["assetClass"], "comparables.assetClass")
        closed = day(comparable["closingDate"], "comparables.closingDate")
        available = day(comparable["availableDate"], "comparables.availableDate")
        if available < closed:
            raise NumericalError("RE_COMPARABLE_DATE_ORDER", "comparables.availableDate")
        reason = None
        rate = None
        if use != "scenario_comparison_permitted":
            reason = "source_use_not_permitted" if use == "not_permitted" else "source_use_unknown"
        elif available > cutoff:
            reason = "published_after_cutoff"
        elif (cutoff - closed).days > maximum_age:
            reason = "stale_transaction"
        elif (peer_submarket, peer_class) != (submarket, asset_class):
            reason = "different_submarket_or_asset_class"
        else:
            price = amount(comparable["priceMinor"], "comparables.priceMinor")
            noi = amount(comparable["forwardNoiMinor"], "comparables.forwardNoiMinor")
            if price <= 0 or noi <= 0:
                reason = "nonpositive_price_or_noi"
            else:
                rate = Fraction(noi, price)
                rates.append(rate)
        disclosures.append({
            "id": name, "sourceId": source, "sourceUse": use, "status": "excluded" if reason else "included",
            "closingDate": closed.isoformat(), "availableDate": available.isoformat(),
            "reason": reason, "capitalizationRate": ratio(rate) if rate is not None else None,
        })

    result = {
        **meta,
        "currency": baseline["currency"],
        "minorDigits": baseline["minorDigits"],
        "informationCutoff": cutoff.isoformat(),
        "dataClass": market["dataClass"],
        "acquisitionAtSuppliedRates": baseline,
        "comparableCoverage": {"count": len(rates), "comparables": disclosures},
        "predictiveAccuracy": baseline["predictiveAccuracy"],
        "exitScenarios": [],
    }
    if not rates:
        return {**result, "computationStatus": "unavailable_no_eligible_comparables"}

    prices, scenarios = set(), []
    for name, rate in (("downside", max(rates)), ("base", median(rates)), ("upside", min(rates))):
        ppm = round_even(rate.numerator * 1_000_000, rate.denominator)
        if 1 <= ppm <= 1_000_000:
            prices.add(ppm)
        scenarios.append({
            "name": name, "capitalizationRateExact": ratio(rate),
            "exitCapRatePpm": ppm if 1 <= ppm <= 1_000_000 else None,
        })
    alternatives = underwrite_acquisition({**acquisition, "exitCapScenariosPpm": sorted(prices)}) if prices else baseline
    exits = {row["exitCapRatePpm"]: row for row in alternatives.get("exitSensitivities", [])}
    for scenario in scenarios:
        ppm = scenario["exitCapRatePpm"]
        scenario["exit"] = exits.get(ppm)
        scenario["reason"] = ("cap_rate_outside_underwriting_range" if ppm is None
                              else "upstream_exit_unavailable" if ppm not in exits else None)
    return {
        **result,
        "computationStatus": "computed" if exits else "unavailable_comparable_exit",
        "exitScenarios": scenarios,
    }
