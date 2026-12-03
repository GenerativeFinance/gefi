"""GF-M30 supplied conversion and exercised offering mechanics."""

from fractions import Fraction
from .cash import NumericalError, checked, day, format_money, integer, round_even
from .debt import _fields, _nonnegative
from .discounting import ratio
from .cap_table import _id


def ipo(c):
    _fields(
        c,
        {
            "currency",
            "minorDigits",
            "offeringDate",
            "securities",
            "splitNumerator",
            "splitDenominator",
            "primaryShares",
            "secondaryShares",
            "extraPrimaryShares",
            "extraSecondaryShares",
            "overAllotmentPolicy",
            "pricePointsMinor",
            "underwritingFeePpm",
            "issuerFixedFeesMinor",
            "sellerFixedFeesMinor",
            "issuerOpeningCashMinor",
            "lockupExpiryDate",
        },
        "ipo",
    )
    format_money("0", c["currency"], c["minorDigits"])
    when = day(c["offeringDate"], "offeringDate")
    expiry = day(c["lockupExpiryDate"], "lockupExpiryDate")
    if (
        expiry < when
        or (expiry - when).days > 3660
        or c["overAllotmentPolicy"]
        != "explicit_exercised_new_primary_and_existing_secondary_no_borrowed_shares"
    ):
        raise NumericalError("IPO_TIMELINE_POLICY", "overAllotmentPolicy")
    split = Fraction(
        integer(c["splitNumerator"], 1, 1000000, "splitNumerator"),
        integer(c["splitDenominator"], 1, 1000000, "splitDenominator"),
    )
    securities = c["securities"]
    if not isinstance(securities, list) or not 1 <= len(securities) <= 100:
        raise NumericalError("IPO_SECURITY_LIMIT", "securities")
    pre = 0
    ids = set()
    converted = []
    for s in securities:
        _fields(
            s,
            {"id", "units", "commonNumerator", "commonDenominator", "conversionStatus"},
            "security",
        )
        identity = _id(s["id"])
        if identity in ids:
            raise NumericalError("DUPLICATE_SECURITY", "id")
        ids.add(identity)
        units = _nonnegative(s["units"], "units")
        n = integer(s["commonNumerator"], 1, 1000000, "commonNumerator")
        d = integer(s["commonDenominator"], 1, 1000000, "commonDenominator")
        result = units * Fraction(n, d) * split
        if (
            s["conversionStatus"] != "supplied_approved_conversion"
            or result.denominator != 1
        ):
            raise NumericalError("UNRESOLVED_OR_FRACTIONAL_CONVERSION", "security")
        pre = checked(pre + result.numerator)
        converted.append(
            {"id": identity, "postSplitCommonShares": str(result.numerator)}
        )
    primary = checked(
        _nonnegative(c["primaryShares"], "primaryShares")
        + _nonnegative(c["extraPrimaryShares"], "extraPrimaryShares")
    )
    secondary = checked(
        _nonnegative(c["secondaryShares"], "secondaryShares")
        + _nonnegative(c["extraSecondaryShares"], "extraSecondaryShares")
    )
    if not pre or secondary > pre or not primary + secondary:
        raise NumericalError("IPO_SHARE_DOMAIN", "shares")
    prices = c["pricePointsMinor"]
    if not isinstance(prices, list) or not 1 <= len(prices) <= 20:
        raise NumericalError("IPO_PRICE_LIMIT", "pricePointsMinor")
    prices = [_nonnegative(x, "pricePoint") for x in prices]
    if any(x <= 0 for x in prices) or prices != sorted(set(prices)):
        raise NumericalError("IPO_PRICE_ORDER", "pricePointsMinor")
    rate = integer(c["underwritingFeePpm"], 0, 1000000, "underwritingFeePpm")
    issuerfee = _nonnegative(c["issuerFixedFeesMinor"], "issuerFixedFeesMinor")
    sellerfee = _nonnegative(c["sellerFixedFeesMinor"], "sellerFixedFeesMinor")
    opening = _nonnegative(c["issuerOpeningCashMinor"], "issuerOpeningCashMinor")
    rows = []
    for price in prices:
        a = checked(primary * price)
        b = checked(secondary * price)
        af = round_even(a * rate, 1000000)
        bf = round_even(b * rate, 1000000)
        issuer = checked(a - af - issuerfee)
        seller = checked(b - bf - sellerfee)
        endcash = checked(opening + issuer)
        rows.append(
            {
                "priceMinorPerShare": str(price),
                "primaryGrossMinor": str(a),
                "secondaryGrossMinor": str(b),
                "issuerUnderwritingMinor": str(af),
                "sellerUnderwritingMinor": str(bf),
                "issuerNetProceedsMinor": str(issuer),
                "sellerNetProceedsMinor": str(seller),
                "issuerClosingCashMinor": str(endcash),
                "issuerFundingGapMinor": str(max(0, -endcash)),
                "sellerFeeGapMinor": str(max(0, -seller)),
                "computationStatus": (
                    "computed"
                    if endcash >= 0 and seller >= 0
                    else "blocked_fee_funding"
                ),
                "proceedsResidualMinor": str(
                    a + b - issuer - seller - af - bf - issuerfee - sellerfee
                ),
            }
        )
    return {
        "model": "GF-M30",
        "modelVersion": "ipo-1.0.0",
        "experimentStatus": "not_run",
        "assurance": "unsupported_complete_workload",
        "currency": c["currency"],
        "minorDigits": c["minorDigits"],
        "convertedSecurities": converted,
        "preOfferingCommonShares": str(pre),
        "postOfferingCommonShares": str(checked(pre + primary)),
        "publicOfferedShares": str(checked(primary + secondary)),
        "retainedExistingShares": str(pre - secondary),
        "shareResidual": str(pre + primary - (pre - secondary) - (primary + secondary)),
        "publicOwnership": ratio(Fraction(primary + secondary, pre + primary)),
        "primaryDilutionFraction": ratio(Fraction(primary, pre + primary)),
        "lockup": {
            "expiryDate": expiry.isoformat(),
            "retainedShares": str(pre - secondary),
            "interpretation": "expiry_is_permission_not_a_predicted_sale",
        },
        "priceSensitivity": rows,
        "pricingStatus": "indicative_assumptions_not_actual_pricing",
    }
