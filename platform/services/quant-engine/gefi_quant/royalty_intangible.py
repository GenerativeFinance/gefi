"""Indicative relief-from-royalty value for one identifiable intangible (GF-M28)."""

from fractions import Fraction

from .cash import NumericalError, checked, day, format_money, integer
from .reference_common import blocked, fields, identity, metadata, nonnegative, posted, ratio


VERSION = "royalty-intangible-1.0.0"
CASES = ("base", "upside", "downside")
PPM = 1_000_000
LIMITATIONS = [
    "The supplied revenue, comparable royalty, cash tax and discount rates are assumptions.",
    "No terminal value, market comparable selection, tax amortization benefit, or specialist approval is inferred.",
    "An acquisition-date value and tax basis still require independent review before allocation or journal preparation.",
]


def royalty_intangible(config):
    fields(config, "assetId currency minorDigits valuationDate bookValueMinor cases requestedAssurance", "royalty_intangible")
    meta = metadata(config, "GF-M28", VERSION)
    if config["requestedAssurance"] == "proof_required":
        return blocked(meta)
    asset_id = identity(config["assetId"], "assetId")
    currency, minor_digits = config["currency"], config["minorDigits"]
    format_money("0", currency, minor_digits)
    valuation_date = day(config["valuationDate"], "valuationDate")
    book = None if config["bookValueMinor"] is None else nonnegative(config["bookValueMinor"], "bookValueMinor")
    cases = config["cases"]
    if not isinstance(cases, dict) or set(cases) != set(CASES):
        raise NumericalError("VALUATION_CASES_REQUIRED", "cases")

    valuations = {}
    horizon = None
    for label in CASES:
        terms = cases[label]
        fields(terms, "royaltyRatePpm cashTaxRatePpm annualDiscountRatePpm annualEligibleRevenueMinor", label)
        royalty = Fraction(integer(terms["royaltyRatePpm"], 0, PPM, "royaltyRatePpm"), PPM)
        tax = Fraction(integer(terms["cashTaxRatePpm"], 0, PPM, "cashTaxRatePpm"), PPM)
        discount = Fraction(integer(terms["annualDiscountRatePpm"], 0, 10 * PPM, "annualDiscountRatePpm"), PPM)
        revenues = terms["annualEligibleRevenueMinor"]
        if not isinstance(revenues, list) or not 1 <= len(revenues) <= 50:
            raise NumericalError("VALUATION_HORIZON_LIMIT", "annualEligibleRevenueMinor")
        if horizon is not None and len(revenues) != horizon:
            raise NumericalError("VALUATION_HORIZONS_DIFFER", "annualEligibleRevenueMinor")
        horizon = len(revenues)
        rows, total = [], Fraction(0)
        for index, revenue in enumerate(revenues, 1):
            amount = nonnegative(revenue, "annualEligibleRevenueMinor")
            gross = amount * royalty
            net = gross * (1 - tax)
            present = net / (1 + discount)**index
            total += present
            rows.append({"year": index, "eligibleRevenueMinor": str(amount), "grossRoyaltyMinorExact": ratio(gross),
                         "afterTaxSavingsMinorExact": ratio(net), "presentValueMinorExact": ratio(present)})
        value = posted(total)
        valuations[label] = {"assumptions": terms, "annual": rows, "presentValueMinorExact": ratio(total),
                             "indicativeFairValueMinor": str(value),
                             "indicativeBookAdjustmentMinor": str(checked(value - book)) if book is not None else None}

    values = [int(row["indicativeFairValueMinor"]) for row in valuations.values()]
    return {
        **meta, "assetId": asset_id, "currency": currency, "minorDigits": minor_digits, "moneyUnit": "integer_minor_units",
        "valuationDate": valuation_date.isoformat(), "projectionYears": horizon, "computationStatus": "computed_provisional",
        "bookValueMinor": str(book) if book is not None else None, "accountingApproval": "review_required",
        "cases": valuations, "indicativeRangeMinor": {"low": str(min(values)), "high": str(max(values))},
        "permittedUse": "caller_supplied_valuation_sensitivity", "limitations": LIMITATIONS,
    }
