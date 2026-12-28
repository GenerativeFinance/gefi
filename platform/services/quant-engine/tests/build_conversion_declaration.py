"""Write the GF-M36 SAFE and note conversion declaration and its worked example (#149).

Run from platform/: PYTHONPATH=services/quant-engine python3 services/quant-engine/tests/build_conversion_declaration.py
"""
from copy import deepcopy

from build_deal_model_declarations import (CURRENCY, DATE, DECLARATIONS, DIGITS, DRAFT, ITEM_ID, NONNEGATIVE, NULL, OWNER, POSITIVE,
                                           REPRESENTATION, SHARED, closure, meta, pin, ratio, record, text)
from gefi_quant.conversion import convert_instruments

NAME = "conversion-1.0.0"
STUDY = "conversion-s04-2026-12-04"
STUDIES = "services/quant-engine/tests/reference_studies"
MODULE = "services/quant-engine/gefi_quant/conversion.py"
SHARE_POLICY = "exact_fractional_simulation_not_ledger_commit"
PRE, POST = "base_excludes_all_conversions", "base_plus_all_conversions_excludes_new_money"
RULE = "lower_of_cap_and_discounted_round"


def whole(low, high):
    return {"type": "integer", "minimum": low, "maximum": high}


def instrument(kind, capitalization, interest):
    return record({
        "id": ITEM_ID, "kind": {"const": kind}, "principalMinor": POSITIVE, "capMinor": {"oneOf": [NULL, POSITIVE]}, "discountPpm": whole(0, 999999),
        "issuedOn": DATE, **interest, "capitalizationPolicy": {"const": capitalization}, "conversionRule": {"const": RULE},
        "qualifiedFinancingMinimumMinor": NONNEGATIVE})


NO_INTEREST = {"annualInterestPpm": {"const": 0}, "dayCount": {"const": "not_applicable"}, "maturityDate": NULL, "interestTreatment": {"const": "none"}}
SIMPLE_INTEREST = {"annualInterestPpm": whole(0, 1000000), "dayCount": {"enum": ["ACT/365F", "ACT/360", "ACT/ACT_ISDA"]}, "maturityDate": DATE,
                   "interestTreatment": {"const": "simple_same_conversion_price"}}
INPUT = record({
    "currency": CURRENCY, "minorDigits": DIGITS, "conversionDate": DATE, "baseCapitalizationShares": POSITIVE,
    "roundPriceExactMinorPerShare": record({"numerator": POSITIVE, "denominator": POSITIVE}),
    "newInvestmentMinor": NONNEGATIVE, "sharePolicy": {"const": SHARE_POLICY},
    "instruments": {"type": "array", "minItems": 1, "maxItems": 10, "items": {"oneOf": [
        instrument("post_money_safe", POST, NO_INTEREST), instrument("pre_money_safe", PRE, NO_INTEREST), instrument("note_pre_money", PRE, SIMPLE_INTEREST)]}},
})
NOTHING_LEFT = {"const": {"numerator": "0", "denominator": "1"}}
OUTPUT = record({
    **meta("GF-M36", NAME),
    "instruments": {"type": "array", "minItems": 1, "maxItems": 10, "items": record({
        "id": ITEM_ID, "kind": {"enum": ["post_money_safe", "pre_money_safe", "note_pre_money"]}, "accruedInterestMinor": NONNEGATIVE,
        "conversionAmountMinor": POSITIVE, "conversionPriceExactMinorPerShare": ratio("positive"), "conversionShares": ratio("positive"),
        "bindingRule": {"enum": ["cap", "cap_discount_tie", "discounted_round"]}, "postFinancingOwnership": ratio("positive"),
        "amountResidualExactMinor": NOTHING_LEFT})},
    "unresolvedClauseCount": {"const": 0}, "totalConversionShares": ratio("positive"), "newMoneyShares": ratio("nonnegative"),
    "postFinancingShares": ratio("positive"), "baseOwnership": ratio("positive"), "newMoneyOwnership": ratio("nonnegative"),
    "shareResidual": NOTHING_LEFT, "circularityMethod": {"const": "exact_active_set_shared_post_money_denominator"},
})


def declaration():
    return {
        "declaration": "model-version-declaration", "modelDefinitionId": "model-safe-note-conversion", "experimentId": "GF-M36", "issue": 149,
        "owner": OWNER,
        "producer": {"version": NAME, "modelVersionId": NAME.replace(".", "_"), "module": "gefi_quant.conversion",
                     "entry": "gefi_quant.conversion.convert_instruments", **pin(MODULE),
                     "dependencies": [pin(path) for path in closure("gefi_quant/conversion.py")]},
        "evidence": {"registered": {
            "version": "v1", "profile": STUDY, "protocol": pin("evaluation/gfm_protocols/GF-M36.json"),
            "inputs": pin(f"{STUDIES}/{STUDY}-inputs.json"), "observations": pin(f"{STUDIES}/{STUDY}-observed.json"),
            "outcome": "passed", "outcomeMeaning": "The registered experiment solved the same made-up contracts by another exact method and got the same prices, shares and ownership. It did not compare a result with a signed contract.",
            "execution": "Retained registered result is separate from per-call experimentStatus:not_run; replays do not register new attempts."}},
        "capability": "deterministic", "dataRequirement": "none",
        "units": {
            "money": "Money is a whole number of minor units of one currency, written as text. minorDigits is 2 for dollars and cents.",
            "price": "A price for each share is an exact fraction in minor units.",
            "shares": "Shares after conversion are exact fractions. They are not rounded to whole shares.",
            "ownership": "Ownership is a fraction of all shares after the round, not a percentage.",
            "rates": "discountPpm and annualInterestPpm are in millionths: 200000 is 20%.",
            "time": "Dates are calendar days. Interest counts the day of issue and not the day of conversion."},
        "horizon": "One conversion date and one financing round. Later rounds are not modelled.",
        "rounding": "Interest rounds half to even to one minor unit. Prices, shares and ownership are exact and are never rounded.",
        "missingValues": "capMinor null means that the contract has no cap. Every other term is required. A term that is unknown or not supported is refused, and never guessed.",
        "permittedUse": ["Work out how supplied SAFEs and convertible notes turn into shares in one priced round, for planning and review."],
        "prohibitedUses": ["Issuing shares, or changing a cap table or share ledger, from this result.",
                           "Reading the result as legal advice, or as the meaning of a signed contract."],
        "limitations": [
            "The terms are typed in. The model reads no contract, and nobody checked that the terms match a signed one.",
            "The price of the round is supplied. It is not worked out from a company value, and the round adds no option pool.",
            "Shares stay fractional. How to round them, and who gets the money that is left, must be agreed before any share is issued.",
            "The model does not cover most-favoured-nation terms, side letters, seniority, a sale of the company or a note past its maturity date.",
            "The smallest qualifying round is compared with the new money only. It is not a legal test of the round."],
        "proof": "unsupported_complete_workload",
        "errors": {
            "representation": REPRESENTATION, "sharedCodes": SHARED,
            "conversionCodes": ["CIRCULAR_CONVERSION_NO_UNIQUE_FINITE_SOLUTION", "CONVERSION_DATE_ORDER", "CONVERSION_SHARE_POLICY", "DUPLICATE_INSTRUMENT",
                                "INSTRUMENT_LIMIT", "LEDGER_ID", "MATURITY_CONVERSION_TERMS_REQUIRED", "POSITIVE_CAP_REQUIRED", "POSITIVE_PRICE_REQUIRED",
                                "POSITIVE_PRINCIPAL_REQUIRED", "QUALIFIED_FINANCING_NOT_MET", "UNRESOLVED_CAPITALIZATION_OR_CUSTOM_CYCLE",
                                "UNRESOLVED_CONVERSION_CLAUSE", "UNRESOLVED_NOTE_CLAUSE", "UNRESOLVED_SAFE_CLAUSE", "UNSUPPORTED_DAY_COUNT",
                                "UNSUPPORTED_INSTRUMENT_RULE"]},
        "inputSchema": {"$schema": DRAFT, **INPUT}, "outputSchema": {"$schema": DRAFT, **OUTPUT},
    }


def example():
    """A made-up round at $1.50 a share with one contract of each kind. Every result is a round number of shares."""
    def item(name, kind, principal, cap, discount, **interest):
        return {"id": name, "kind": kind, "principalMinor": principal, "capMinor": cap, "discountPpm": discount, "issuedOn": "2025-11-30",
                **{"annualInterestPpm": 0, "dayCount": "not_applicable", "maturityDate": None, "interestTreatment": "none", **interest},
                "capitalizationPolicy": POST if kind == "post_money_safe" else PRE, "conversionRule": RULE, "qualifiedFinancingMinimumMinor": "100000000"}
    return {
        "currency": "USD", "minorDigits": 2, "conversionDate": "2026-11-30", "baseCapitalizationShares": "8000000",
        "roundPriceExactMinorPerShare": {"numerator": "150", "denominator": "1"}, "newInvestmentMinor": "300000000", "sharePolicy": SHARE_POLICY,
        "instruments": [
            item("post-money-safe", "post_money_safe", "100000000", "1000000000", 0),
            item("discount-safe", "pre_money_safe", "48000000", None, 200000),
            item("note", "note_pre_money", "50000000", "720000000", 200000, annualInterestPpm=80000, dayCount="ACT/365F",
                 maturityDate="2027-11-30", interestTreatment="simple_same_conversion_price")],
    }


def documents():
    yield f"{NAME}.json", declaration()
    yield f"{NAME}-example.json", {"input": example(), "output": convert_instruments(deepcopy(example()))}


if __name__ == "__main__":
    for file, document in documents():
        (DECLARATIONS / file).write_text(text(document))
