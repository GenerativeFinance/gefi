"""Write the declaration of securitization-1.2.0 and its worked example (GF-M50, #162).

The input and output have the shape of version 1.1.0, so their schemas come from its two published files: one for a
supplied pool and one for a pool from constant rates.
Run from platform/: PYTHONPATH=services/quant-engine python3 services/quant-engine/tests/build_securitization_120_declaration.py
"""
from copy import deepcopy
import json

from build_deal_model_declarations import DECLARATIONS, QUANT, published, text
from build_venture_declarations import declared
from gefi_quant.securitization_120 import VERSION, model_securitization

STUDY = "securitization-120-2026-12-27"
DATE = {"type": "string", "format": "date", "pattern": "^[0-9]{4}-[0-9]{2}-[0-9]{2}$"}


def input_schema():
    schema = published("securitization-waterfall-1.1.0", "inputSchema")
    schema["$defs"]["date"] = DATE
    properties = schema["properties"]
    properties["pool"] = {"oneOf": [properties["pool"], published("securitization-stress-1.1.0", "inputSchema")["properties"]["pool"]]}
    return schema


def output_schema():
    schema = published("securitization-waterfall-1.1.0", "outputSchema")
    for form in schema["oneOf"]:
        form["properties"]["modelVersion"] = {"const": VERSION}
    computed = schema["oneOf"][0]["properties"]
    computed["poolModel"] = {"enum": ["explicit_schedule", "constant_rate_projection"]}
    computed["poolSummary"]["properties"]["recoveriesBeyondHorizonMinor"] = {"$ref": "#/$defs/money"}
    schema["$defs"]["date"] = DATE
    # A yield compares one payment with later receipts, so other signs of cash cannot occur.
    unpriced, open_claim, undefined, _, inconclusive, unique = schema["$defs"]["realisedYield"]["oneOf"]
    unpriced["properties"]["reason"] = {"const": "PURCHASE_PRICE_REQUIRED"}
    undefined["properties"]["reason"] = {"const": "no_opposite_sign_cashflows"}
    inconclusive["properties"]["reason"] = {"enum": ["root_outside_declared_log_rate_bounds", "iteration_or_residual_limit", "rate_too_close_to_total_loss"]}
    schema["$defs"]["realisedYield"]["oneOf"] = [unpriced, open_claim, undefined, inconclusive, unique]
    return schema


def declaration():
    return declared(
        VERSION, "GF-M50", 162, "model-securitization-modeler", "securitization_120", "model_securitization", STUDY,
        "The registered experiment rebuilt made-up deals with a separate calculation and got the same payments, tests, losses and yields. A first attempt failed on the name of a cause and on yields close to a total loss. "
        "It is kept, and both faults were corrected before this version was declared. The experiment used no real loans.",
        input_schema(), output_schema(),
        ["ASSURANCE_POLICY", "CASH_BEFORE_SETTLEMENT", "DATE_RANGE", "DOUBLE_RECOVERY", "DUPLICATE_TRANCHE", "INTEREST_ON_ZERO_POOL", "INVALID_ID", "NOTES_EXCEED_COLLATERAL", "PAYMENT_PRIORITY_AMBIGUOUS", "PERIOD_DATE_ORDER",
         "PERIOD_LIMIT", "POOL_BALANCE_NEGATIVE", "POOL_KIND", "POSITIVE_PRICE_REQUIRED", "PRICE_FOR_UNKNOWN_TRANCHE", "RECOVERY_BEFORE_DEFAULT", "RECOVERY_LIMIT", "RESERVE_ABOVE_TARGET", "SETTLEMENT_TERMS",
         "TRANCHE_LIMIT", "TRIGGER_LIMIT", "TRIGGER_TERMS", "UNSUPPORTED_WATERFALL_VERSION"],
        units={
            "money": "Money is a whole number of minor units of one currency, written as text. minorDigits is 2 for dollars and cents.",
            "rates": "Coupons and the servicing fee are parts per million for one year: 50000 is 5 percent. The rates of a projected pool other than its coupon are parts per million for one period.",
            "thresholds": "Limits of tests are parts per million: 1200000 is 120 percent. A value equal to its limit passes.",
            "ratios": "Cover, credit support, average life and cash multiple are exact fractions. Average life is in years of 365 days from the closing.",
            "yield": "The yearly rate at which the receipts of a note are worth its supplied price, on actual days over 365. It is a binary number."},
        horizon="1 to 480 periods of 1 to 366 days after the closing. Interest and yearly fees accrue on actual days over 365.",
        rounding="Accrued interest, fees and amounts of a projected pool are rounded to one minor unit, half to even. Principal that is shared pro rata goes out in full: the last units go to the largest remainders.",
        missingValues="Every amount of a supplied pool is required, with 0 for none. A test without notes above it does not apply. A note without principal has no average life. A note without a supplied price, or with an open claim at the end, "
                      "has no yield, and the result gives the reason.",
        permittedUse=["Inspect how the supplied cash of a pool is shared out to notes under supplied terms, for research and review."],
        prohibitedUses=["Rating, pricing or recommending a note.", "Paying investors, or replacing the calculation that the documents of a deal prescribe."],
        limitations=[
            "Defaults, prepayments and recoveries are typed in or follow constant rates. Nothing is fitted to real loans, and losses are not random here.",
            "The collateral test counts the pool after the period and the principal cash that is collected in it. Documents of a real deal can define it in another way.",
            "Excess interest that no failed test holds back leaves the deal before a loss of the same date is written down.",
            "The model has no swaps, clean-up calls, revolving periods, step-down dates or interest on unpaid interest."])


def example():
    """The second frozen case: a loss of 20 percent, a failed test and a partly repaid junior note."""
    study = json.loads((QUANT / f"tests/reference_studies/{STUDY}-inputs.json").read_text())
    return deepcopy(study["cases"][1]["input"])


VERSIONS = {VERSION: (declaration, example, model_securitization)}


def documents():
    yield f"{VERSION}.json", declaration()
    yield f"{VERSION}-example.json", {"input": example(), "output": model_securitization(example())}


if __name__ == "__main__":
    for file, document in documents():
        (DECLARATIONS / file).write_text(text(document))
