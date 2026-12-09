"""Financial/context conformance for a supplied ipo-1.0.0 result.

No producer execution, market valuation or authorization. The caller must obtain
the expected input independently of the result. Existing offering mechanics and
all retained evidence remain unchanged. Decimal supplies an independent fee
posting implementation; the producer uses cash.round_even.
"""
from decimal import Decimal, ROUND_HALF_EVEN, localcontext
from fractions import Fraction
import json

from .cash import NumericalError, checked, day, format_money, integer
from .cap_table import _id
from .debt import _fields, _nonnegative

VERSION = "ipo-result-validation-1.0.0"
INPUT_FIELDS = {
    "currency", "minorDigits", "offeringDate", "securities", "splitNumerator", "splitDenominator",
    "primaryShares", "secondaryShares", "extraPrimaryShares", "extraSecondaryShares", "overAllotmentPolicy",
    "pricePointsMinor", "underwritingFeePpm", "issuerFixedFeesMinor", "sellerFixedFeesMinor", "issuerOpeningCashMinor", "lockupExpiryDate",
}
POLICY = "explicit_exercised_new_primary_and_existing_secondary_no_borrowed_shares"


def _ratio(numerator, denominator):
    value = Fraction(numerator, denominator)
    return {"numerator": str(value.numerator), "denominator": str(value.denominator)}


def _underwriting(gross, rate):
    with localcontext() as context:
        context.prec = 80  # int64 gross * <=10^6 ppm is at most 26 decimal digits.
        return checked(int((Decimal(gross)*Decimal(rate)/Decimal(1_000_000)).quantize(Decimal(1), rounding=ROUND_HALF_EVEN)))


def _expected(c):
    """Independent, bounded input parsing and expected result; never calls ipo."""
    _fields(c, INPUT_FIELDS, "ipo_result_input")
    format_money("0", c["currency"], c["minorDigits"])
    offered_on, expiry = day(c["offeringDate"], "offeringDate"), day(c["lockupExpiryDate"], "lockupExpiryDate")
    if not 0 <= (expiry-offered_on).days <= 3660 or c["overAllotmentPolicy"] != POLICY:
        raise NumericalError("IPO_TIMELINE_POLICY", "overAllotmentPolicy")
    split = Fraction(integer(c["splitNumerator"], 1, 1_000_000, "splitNumerator"), integer(c["splitDenominator"], 1, 1_000_000, "splitDenominator"))
    if not isinstance(c["securities"], list) or not 1 <= len(c["securities"]) <= 100:
        raise NumericalError("IPO_SECURITY_LIMIT", "securities")
    converted, seen, pre = [], set(), 0
    for security in c["securities"]:
        _fields(security, {"id", "units", "commonNumerator", "commonDenominator", "conversionStatus"}, "security")
        sid = _id(security["id"])
        if sid in seen:
            raise NumericalError("DUPLICATE_SECURITY", "id")
        seen.add(sid)
        entitlement = Fraction(_nonnegative(security["units"], "units")) * split * Fraction(
            integer(security["commonNumerator"], 1, 1_000_000, "commonNumerator"),
            integer(security["commonDenominator"], 1, 1_000_000, "commonDenominator"))
        if security["conversionStatus"] != "supplied_approved_conversion" or entitlement.denominator != 1:
            raise NumericalError("UNRESOLVED_OR_FRACTIONAL_CONVERSION", "security")
        shares = checked(entitlement.numerator)
        converted.append({"id": sid, "postSplitCommonShares": str(shares)})
        pre = checked(pre+shares)
    primary = checked(sum(_nonnegative(c[k], k) for k in ("primaryShares", "extraPrimaryShares")))
    secondary = checked(sum(_nonnegative(c[k], k) for k in ("secondaryShares", "extraSecondaryShares")))
    if pre == 0 or secondary > pre or primary+secondary == 0:
        raise NumericalError("IPO_SHARE_DOMAIN", "shares")
    if not isinstance(c["pricePointsMinor"], list) or not 1 <= len(c["pricePointsMinor"]) <= 20:
        raise NumericalError("IPO_PRICE_LIMIT", "pricePointsMinor")
    prices = [_nonnegative(value, "pricePoint") for value in c["pricePointsMinor"]]
    if any(value <= 0 for value in prices) or any(a >= b for a, b in zip(prices, prices[1:])):
        raise NumericalError("IPO_PRICE_ORDER", "pricePointsMinor")
    rate = integer(c["underwritingFeePpm"], 0, 1_000_000, "underwritingFeePpm")
    issuer_fixed = _nonnegative(c["issuerFixedFeesMinor"], "issuerFixedFeesMinor")
    seller_fixed = _nonnegative(c["sellerFixedFeesMinor"], "sellerFixedFeesMinor")
    opening = _nonnegative(c["issuerOpeningCashMinor"], "issuerOpeningCashMinor")
    price_rows = []
    for price in prices:
        primary_cash, seller_cash = checked(primary*price), checked(secondary*price)
        issuer_fee, seller_fee = _underwriting(primary_cash, rate), _underwriting(seller_cash, rate)
        issuer_net, seller_net = checked(primary_cash-issuer_fee-issuer_fixed), checked(seller_cash-seller_fee-seller_fixed)
        closing = checked(opening+issuer_net)
        price_rows.append({"priceMinorPerShare": str(price), "primaryGrossMinor": str(primary_cash), "secondaryGrossMinor": str(seller_cash),
                           "issuerUnderwritingMinor": str(issuer_fee), "sellerUnderwritingMinor": str(seller_fee),
                           "issuerNetProceedsMinor": str(issuer_net), "sellerNetProceedsMinor": str(seller_net),
                           "issuerClosingCashMinor": str(closing), "issuerFundingGapMinor": str(max(0, -closing)),
                           "sellerFeeGapMinor": str(max(0, -seller_net)),
                           "computationStatus": "blocked_fee_funding" if closing < 0 or seller_net < 0 else "computed",
                           "proceedsResidualMinor": "0"})
    post, offered, retained = checked(pre+primary), checked(primary+secondary), pre-secondary
    return {"model": "GF-M30", "modelVersion": "ipo-1.0.0", "experimentStatus": "not_run",
            "currency": c["currency"], "minorDigits": c["minorDigits"], "convertedSecurities": converted,
            "preOfferingCommonShares": str(pre), "postOfferingCommonShares": str(post), "publicOfferedShares": str(offered),
            "retainedExistingShares": str(retained), "shareResidual": "0", "publicOwnership": _ratio(offered, post),
            "primaryDilutionFraction": _ratio(primary, post), "priceSensitivity": price_rows,
            "lockup": {"expiryDate": expiry.isoformat(), "retainedShares": str(retained), "interpretation": "expiry_is_permission_not_a_predicted_sale"},
            "pricingStatus": "indicative_assumptions_not_actual_pricing"}


def _unit(path, currency):
    if path.endswith("priceMinorPerShare"):
        return currency+"_minor_per_post_split_share"
    if path.endswith("Minor"):
        return currency+"_minor"
    if path.endswith("Shares") or path.endswith("shareResidual"):
        return "whole_post_split_common_shares"
    if "Ownership" in path or "Dilution" in path:
        return "exact_ratio_component"
    return "identity_or_state"


def validate_ipo_result(expected_input, result):
    """Validate a result against independent expected input, without executing it.

    Invalid/unsupported input raises NumericalError. Malformed or inconsistent
    result returns failed checks. Exact field types, order and canonical integer/
    rational representations of ipo-1.0.0 are required. Result-supplied zero
    residuals and a computed flag cannot override recomputed expectations.
    """
    expected = _expected(expected_input)
    checks = []

    def record(path, wanted, actual, present=True):
        checks.append({"path": path, "unit": _unit(path, expected["currency"]), "expected": wanted,
                       "observed": actual, "present": present,
                       "matches": present and type(wanted) is type(actual) and wanted == actual})

    def compare(wanted, actual, path):
        if type(wanted) is not type(actual):
            record(path+".type", type(wanted).__name__, type(actual).__name__)
        elif isinstance(wanted, dict):
            # Preserve the legacy nonfinancial assurance field but do not evaluate
            # it. This arithmetic validator is never an assurance/authority gate.
            permitted = set(wanted) | ({"assurance"} if path == "$" else set())
            record(path+".unexpectedFields", [], sorted(str(k) for k in set(actual)-permitted))
            for key, value in wanted.items():
                if key not in actual:
                    record(path+"."+key, value, None, False)
                else:
                    compare(value, actual[key], path+"."+key)
        elif isinstance(wanted, list):
            record(path+".length", len(wanted), len(actual))
            for index, (value, observed) in enumerate(zip(wanted, actual)):
                compare(value, observed, path+f".{index}")
        else:
            record(path, wanted, actual)

    try:
        size = len(json.dumps(result, allow_nan=False).encode())
    except (TypeError, ValueError, RecursionError):
        record("$.json", "finite JSON result", "invalid JSON result")
    else:
        if size > 1_048_576:
            record("$.bytes", "at most 1048576", "result too large")
        else:
            compare(expected, result, "$")
    failed = [item["path"] for item in checks if not item["matches"]]
    return {"validatorVersion": VERSION, "producerVersion": "ipo-1.0.0", "status": "failed" if failed else "passed",
            "scope": "input_bound_ipo_financial_result_conformance", "checks": checks, "failedPaths": failed,
            "limitations": ["Expected input must be independently authorized and bound by the calling service; this checker supplies no authorization or data rights.",
                            "Supplied conversion approvals are assertions; multi-holder rights, borrowed shares and actual offering prices are not established.",
                            "Legacy assurance metadata is not evaluated; passing arithmetic is not assurance, activation or an investment recommendation."]}
