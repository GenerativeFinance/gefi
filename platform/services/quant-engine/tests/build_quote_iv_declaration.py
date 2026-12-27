"""Write the GF-M89 implied volatility declaration and its worked example (#201).

Run from platform/: PYTHONPATH=services/quant-engine python3 services/quant-engine/tests/build_quote_iv_declaration.py
"""
from copy import deepcopy

from build_deal_model_declarations import CURRENCY, DATE, DECLARATIONS, DIGITS, DRAFT, NULL, OWNER, REPRESENTATION, closure, pin, ratio, record, text
from gefi_quant.quote_iv import quote_iv

NAME = "quote-iv-black76-1.0.0"
STUDY = "quote-iv-2026-12-03"
STUDIES = "services/quant-engine/tests/reference_studies"

ID = {"type": "string", "pattern": "^[A-Za-z0-9_.:-]{1,128}$"}
# A decimal of zero or more, and one above zero.
DECIMAL = {"type": "string", "pattern": r"^(0|[1-9][0-9]{0,6})(\.[0-9]{1,12})?$"}
ABOVE_ZERO = {"type": "string", "pattern": r"^(?!0(\.0+)?$)(0|[1-9][0-9]{0,6})(\.[0-9]{1,12})?$"}
NUMBER = {"type": "number"}
NONNEGATIVE = {"type": "number", "minimum": 0}
SHARE = {"type": "integer", "minimum": 0, "maximum": 64}
PAIR = {"type": "array", "minItems": 2, "maxItems": 2, "items": NUMBER}
FALSE, TRUE = {"const": False}, {"const": True}
STEPS = {"type": "integer", "minimum": 1, "maximum": 128}

CONTEXT = {"currency": CURRENCY, "minorDigits": DIGITS, "underlyingId": ID, "valuationDate": DATE,
           "pricingConvention": {"const": "european_black76_forward"}, "volatilityUnit": {"const": "annualized_decimal"}, "dayCount": {"const": "ACT/365F"}}
INPUT = record({
    **CONTEXT,
    "solver": record({"maxVolatility": ABOVE_ZERO, "priceTolerance": ABOVE_ZERO, "volatilityTolerance": ABOVE_ZERO, "minimumVega": DECIMAL,
                      "maxIterations": STEPS, "parityTolerance": ABOVE_ZERO}),
    "quotes": {"type": "array", "minItems": 1, "maxItems": 64, "items": record({
        "id": ID, "sourceId": ID, "contractType": {"const": "european_forward_option"}, "expiryDate": DATE, "yearFraction": DECIMAL,
        "strike": ABOVE_ZERO, "optionType": {"enum": ["call", "put"]}, "forward": ABOVE_ZERO, "discountFactor": ABOVE_ZERO, "bid": DECIMAL, "ask": DECIMAL})},
    "requestedAssurance": {"enum": ["none", "proof_required"]},
})

DIGEST = {"type": "string", "pattern": "^[a-f0-9]{64}$"}
META = {"model": {"const": "GF-M89"}, "modelVersion": {"const": NAME}, "configurationSha256": DIGEST, "experimentStatus": {"const": "not_run"},
        "assurance": {"const": "unsupported_complete_workload"}, "sourceIdentityStatus": {"const": "caller_declared_not_registry_verified"}}
QUOTE_CODES = ["ASK_BELOW_INTRINSIC_BOUND", "BID_ABOVE_UPPER_BOUND", "CROSSED_QUOTE", "DAY_COUNT_MISMATCH", "EXPIRY_BEFORE_VALUATION",
               "MID_OUTSIDE_PRICE_BOUNDS", "OPTION_TYPE", "QUOTE_DOMAIN", "UNSUPPORTED_CONTRACT"]
SHARED_QUOTE_CODES = ["DECIMAL_RANGE", "INPUT_FIELDS", "INVALID_DATE", "INVALID_DECIMAL", "INVALID_ID"]
READ = {"id": ID, "sourceId": ID, "expiryDate": DATE, "optionType": {"enum": ["call", "put"]}, "yearFraction": NONNEGATIVE,
        "yearFractionExact": ratio("nonnegative"), "forward": NUMBER, "strike": NUMBER, "discountFactor": NUMBER, "bid": NONNEGATIVE, "ask": NONNEGATIVE,
        "mid": NONNEGATIVE, "lowerPriceBound": NONNEGATIVE, "upperPriceBound": NONNEGATIVE}


def solved(statuses, accepted, volatility, **found):
    """One inverted quote. Only an accepted one has an implied volatility."""
    tried = found or {"candidateImpliedVolatility": NONNEGATIVE, "reconstructedPrice": NONNEGATIVE, "priceResidual": NUMBER, "vegaPerAnnualizedVolatility": NONNEGATIVE}
    return record({**READ, "status": {"enum": statuses}, "acceptedForCalibration": accepted, "impliedVolatility": volatility, **tried,
                   "illConditioned": {"type": "boolean"}, "linearizedHalfSpreadVolatility": {"type": ["number", "null"], "minimum": 0},
                   "solver": record({"method": {"const": "bounded_bisection"}, "iterations": {"type": "integer", "minimum": 0, "maximum": 128},
                                     "converged": {"type": "boolean"}, "volatilityBracket": PAIR, "initialPriceBracket": PAIR, "priceTolerance": NUMBER,
                                     "volatilityTolerance": NUMBER, "maxIterations": STEPS, "minimumVega": NONNEGATIVE})})


NOTHING = {key: NULL for key in ("candidateImpliedVolatility", "reconstructedPrice", "priceResidual", "vegaPerAnnualizedVolatility")}
QUOTES = {"oneOf": [
    solved(["converged", "zero_volatility_boundary"], TRUE, NONNEGATIVE),
    solved(["ill_conditioned", "iteration_limit", "zero_volatility_boundary"], FALSE, NULL),
    solved(["expired_no_identifiable_volatility", "expired_price_mismatch", "no_finite_implied_volatility", "upper_boundary_unidentifiable",
            "outside_solver_volatility_bracket"], FALSE, NULL, **NOTHING),
    record({**READ, "status": {"enum": ["inconsistent_tenor_market_context", "duplicate_contract_quote", "put_call_spread_parity_failed"]}, "acceptedForCalibration": FALSE}),
    record({"id": {"type": ["string", "null"]}, "status": {"const": "excluded_invalid_quote"}, "code": {"enum": sorted(QUOTE_CODES + SHARED_QUOTE_CODES)},
            "field": {"type": "string"}, "acceptedForCalibration": FALSE}),
]}
OUTPUT = {"oneOf": [
    record({**META, "computationStatus": {"const": "blocked"}, "code": {"const": "UNSUPPORTED_CAPABILITY"}}),
    record({**META, "artifactType": {"const": "validated_european_forward_quote_iv"}, "artifactVersion": {"const": 1}, **CONTEXT,
            "priceUnit": {"const": "currency_per_one_underlying_unit_unrounded"}, "minorDigitsPolicy": {"const": "display_context_only_not_posted_cash"},
            "numericBackend": {"const": "CPython_math_binary64"},
            "roundoffPolicy": {"const": "negative_OTM_time_value_floored_only_within_8_ulp_of_price_scale"},
            "computationStatus": {"enum": ["computed_provisional", "computed_with_exclusions", "unavailable_no_identifiable_quotes"]},
            "acceptedCount": SHARE, "excludedCount": SHARE, "quotes": {"type": "array", "minItems": 1, "maxItems": 64, "items": QUOTES},
            "parityChecks": {"type": "array", "maxItems": 32, "items": record({"callId": ID, "putId": ID, "requiredForwardParity": NUMBER,
                                                                               "spreadDifferenceBounds": PAIR, "midpointResidual": NUMBER,
                                                                               "matched": {"type": "boolean"}, "tolerance": NUMBER})},
            "input": {"type": "object"}, "linearizedUncertaintyStatus": {"const": "local_spread_over_vega_not_statistical_confidence"}, "artifactSha256": DIGEST}),
]}


def declaration():
    return {
        "declaration": "model-version-declaration", "modelDefinitionId": "model-volatility-surface-service", "experimentId": "GF-M89", "issue": 201,
        "owner": OWNER,
        "producer": {"version": NAME, "modelVersionId": NAME.replace(".", "_"), "module": "gefi_quant.quote_iv", "entry": "gefi_quant.quote_iv.quote_iv",
                     **pin("services/quant-engine/gefi_quant/quote_iv.py"), "dependencies": [pin(path) for path in closure("gefi_quant/quote_iv.py")]},
        "evidence": {"registered": {
            "version": "v1", "profile": STUDY, "protocol": pin("evaluation/gfm_protocols/GF-M89.json"),
            "inputs": pin(f"{STUDIES}/{STUDY}-inputs.json"), "observations": pin(f"{STUDIES}/{STUDY}-observed.json"), "outcome": "passed",
            "outcomeMeaning": "The registered experiment checked known volatilities and prices on synthetic quotes, for this program and for the separate term curve built on it.",
            "execution": "Retained registered result is separate from per-call experimentStatus:not_run; replays do not register new attempts.",
            "separateProducers": ["black-term-variance-1.0.0 fits a term curve to these quotes. It is not part of this declaration."]}},
        "capability": "deterministic", "dataRequirement": "none",
        "units": {
            "prices": "Bid, ask, forward and strike are decimal strings in the currency for one unit of the underlying. Results are unrounded binary64 numbers in the same unit.",
            "volatility": "Volatility is a decimal for one year: 0.2 means 20% a year.",
            "vega": "Vega is the change of the price for a change of 1.00 in volatility.",
            "counts": "Whole numbers: count of quotes, and count of solver steps.",
            "time": "yearFraction is the days from valuationDate to expiryDate divided by 365, to 12 decimals."},
        "horizon": "One valuation date. Each quote is solved on its own expiry of at most 50 years. Nothing is forecast.",
        "rounding": "No value is rounded. minorDigits is only for display. A volatility is accepted when the price and the bracket both reach their tolerance.",
        "missingValues": "A quote that breaks a rule stays in the result with its status or code and without a volatility. With no accepted quote the result is unavailable_no_identifiable_quotes. Volatility is then null, never zero.",
        "permittedUse": ["Work out the volatility implied by supplied prices of European options on a forward, for research and review."],
        "prohibitedUses": ["Quoting, hedging or trading options without independent review, or placing any order.",
                           "Reading an implied volatility as a forecast of how much a price will move."],
        "limitations": [
            "Only European options on one supplied forward. Early exercise, dividends, margin rules and negative prices are not modelled.",
            "It solves quotes one by one. It fits no smile and no surface, and fills no gap between strikes or dates.",
            "Prices, forwards and discount factors are supplied, with source names that nobody checked. The model reads no market.",
            "The half-spread volatility is the spread divided by vega. It is not a confidence interval.",
            "The registered experiment used synthetic quotes, not prices from a market.",
            "The last digits of a result can differ between computers, because their mathematics libraries round differently. An exact replay needs the same environment."],
        "proof": "unsupported_complete_workload",
        "errors": {
            "representation": REPRESENTATION,
            "sharedCodes": ["ASSURANCE_POLICY", "DECIMAL_RANGE", "INPUT_FIELDS", "INVALID_CURRENCY", "INVALID_DATE", "INVALID_DECIMAL", "INVALID_ID", "INVALID_INTEGER", "INVALID_JSON_INPUT"],
            "quoteIvCodes": ["DUPLICATE_QUOTE_ID", "QUOTE_LIMIT", "SOLVER_DOMAIN", "SOLVER_TOLERANCE", "UNSUPPORTED_PRICING_CONVENTION"],
            "excludedQuoteCodes": QUOTE_CODES, "arithmeticGuardCodes": ["NEGATIVE_COMPUTED_TIME_VALUE", "PRICING_DOMAIN"]},
        "inputSchema": {"$schema": DRAFT, **INPUT}, "outputSchema": {"$schema": DRAFT, **OUTPUT},
    }


def example():
    """A call and a put at the forward price, two years out, and one quote whose bid is above its ask."""
    def quote(name, kind, strike, bid, ask):
        return {"id": name, "sourceId": "made-up-quotes", "contractType": "european_forward_option", "expiryDate": "2027-01-01", "yearFraction": "2",
                "strike": strike, "optionType": kind, "forward": "50", "discountFactor": "0.9", "bid": bid, "ask": ask}
    return {
        "currency": "USD", "minorDigits": 2, "underlyingId": "made-up-forward", "valuationDate": "2025-01-01",
        "pricingConvention": "european_black76_forward", "volatilityUnit": "annualized_decimal", "dayCount": "ACT/365F",
        "solver": {"maxVolatility": "5", "priceTolerance": "0.0000000001", "volatilityTolerance": "0.0000000001", "minimumVega": "0.000001",
                   "maxIterations": 128, "parityTolerance": "0.0000000001"},
        "quotes": [quote("call-50", "call", "50", "7.549818714231", "7.569818714231"), quote("put-50", "put", "50", "7.549818714231", "7.569818714231"),
                   quote("crossed", "call", "60", "4", "3.9")],
        "requestedAssurance": "none",
    }


def documents():
    yield f"{NAME}.json", declaration()
    yield f"{NAME}-example.json", {"input": example(), "output": quote_iv(deepcopy(example()))}


if __name__ == "__main__":
    for file, document in documents():
        (DECLARATIONS / file).write_text(text(document))
