"""Write the GF-M35 waterfall declaration and its worked example (#148).

Run from platform/: PYTHONPATH=services/quant-engine python3 services/quant-engine/tests/build_waterfall_declaration.py
"""
from copy import deepcopy

from build_deal_model_declarations import (CURRENCY, DECLARATIONS, DIGITS, DRAFT, ITEM_ID, NONNEGATIVE, NULL, OWNER, POSITIVE,
                                           REPRESENTATION, SHARED, closure, meta, pin, ratio, record, text)
from gefi_quant.waterfall import distribute_waterfall

NAME = "waterfall-1.0.0"
STUDY = "waterfall-s04-2026-12-04"
STUDIES = "services/quant-engine/tests/reference_studies"
MODULE = "services/quant-engine/gefi_quant/waterfall.py"
ELECTION, ROUNDING = "class_best_response_preference_on_tie", "largest_remainder_id_tie"


def whole(low, high):
    return {"type": "integer", "minimum": low, "maximum": high}


def share_class(kind, invested, multiple, cap, right):
    return record({
        "id": ITEM_ID, "kind": {"const": kind}, "seniority": whole(0, 100), "asConvertedShares": POSITIVE, "investedMinor": invested,
        "preferenceMultiplePpm": multiple, "participationCapMultiplePpm": cap, "conversionRight": right})


RIGHT = {"enum": ["elect_common", "never"]}
INPUT = record({
    "currency": CURRENCY, "minorDigits": DIGITS, "proceedsMinor": NONNEGATIVE, "electionPolicy": {"const": ELECTION}, "roundingPolicy": {"const": ROUNDING},
    "classes": {"type": "array", "minItems": 1, "maxItems": 10, "items": {"oneOf": [
        share_class("common", {"const": "0"}, {"const": 0}, NULL, {"const": "already_common"}),
        share_class("non_participating", NONNEGATIVE, whole(0, 10_000_000), NULL, RIGHT),
        share_class("participating", NONNEGATIVE, whole(0, 10_000_000), {"oneOf": [NULL, whole(0, 100_000_000)]}, RIGHT)]}},
})
OUTPUT = record({
    **meta("GF-M35", NAME), "proceedsMinor": NONNEGATIVE,
    "classes": {"type": "array", "minItems": 1, "maxItems": 10, "items": record({
        "classId": ITEM_ID, "payoutExactMinor": ratio("nonnegative"), "payoutMinor": NONNEGATIVE,
        "election": {"enum": ["common", "converted_common", "preference"]}, "preferenceClaimMinor": NONNEGATIVE,
        "participationCapMinor": {"oneOf": [NULL, NONNEGATIVE]}})},
    "conservationResidualMinor": {"const": "0"}, "exactConservationResidualMinor": {"const": {"numerator": "0", "denominator": "1"}},
    "electionProfilesEvaluated": whole(1, 512), "unresolvedClauseCount": {"const": 0},
})


def declaration():
    return {
        "declaration": "model-version-declaration", "modelDefinitionId": "model-waterfall-distribution", "experimentId": "GF-M35", "issue": 148,
        "owner": OWNER,
        "producer": {"version": NAME, "modelVersionId": NAME.replace(".", "_"), "module": "gefi_quant.waterfall",
                     "entry": "gefi_quant.waterfall.distribute_waterfall", **pin(MODULE),
                     "dependencies": [pin(path) for path in closure("gefi_quant/waterfall.py")]},
        "evidence": {"registered": {
            "version": "v1", "profile": STUDY, "protocol": pin("evaluation/gfm_protocols/GF-M35.json"),
            "inputs": pin(f"{STUDIES}/{STUDY}-inputs.json"), "observations": pin(f"{STUDIES}/{STUDY}-observed.json"),
            "outcome": "passed", "outcomeMeaning": "The registered experiment shared the same made-up proceeds by another exact method and got the same payouts and choices. It did not compare a result with signed terms or a completed sale.",
            "execution": "Retained registered result is separate from per-call experimentStatus:not_run; replays do not register new attempts."}},
        "capability": "deterministic", "dataRequirement": "none",
        "units": {
            "money": "Money is a whole number of minor units of one currency, written as text. minorDigits is 2 for dollars and cents.",
            "exactPayout": "payoutExactMinor is an exact fraction in minor units. payoutMinor is the same payout in whole minor units.",
            "shares": "Shares are whole numbers. A preferred class is counted as the common shares it can convert into.",
            "multiples": "preferenceMultiplePpm and participationCapMultiplePpm are in millionths of the amount invested: 1000000 is one time.",
            "counts": "seniority and electionProfilesEvaluated are whole numbers. A class with a lower seniority number is paid first."},
        "horizon": "One distribution on one date. Earlier or later payments, escrow and earn-outs are not modelled.",
        "rounding": "Each preference and cap rounds half to even once. Payouts stay exact until the end. Then the largest remainders get the spare minor units, with ties in the order of the class ids.",
        "missingValues": "participationCapMultiplePpm null means that the class has no cap. Every other term is required. A term that is unknown or not supported is refused, and never guessed.",
        "permittedUse": ["Work out how supplied sale proceeds are shared between share classes with supplied rights, for planning and review."],
        "prohibitedUses": ["Paying holders, or deciding a distribution, from this result.",
                           "Reading the result as legal advice, or as the meaning of a signed charter or agreement."],
        "limitations": [
            "The rights are typed in. The model reads no charter or agreement, and nobody checked that the rights match a signed one.",
            "Debt, tax and the costs of the sale must already be taken off the proceeds.",
            "Each class chooses as one holder, and only to raise its own payout. Votes, forced conversion and agreements between classes are not modelled.",
            "Dividends, option prices, warrants, escrow and earn-outs are not modelled.",
            "A payout in whole minor units can fall by one when the proceeds rise by one. Compare amounts with the exact payout."],
        "proof": "unsupported_complete_workload",
        "errors": {
            "representation": REPRESENTATION, "sharedCodes": SHARED,
            "waterfallCodes": ["ALLOCATION_CONSERVATION", "CLASS_LIMIT", "COMMON_CLASS_TERMS", "COMMON_RESIDUAL_CLASS_REQUIRED", "DUPLICATE_CLASS", "LEDGER_ID",
                               "NO_UNIQUE_STABLE_ELECTION_PAYOUT", "POSITIVE_CLASS_SHARES", "UNALLOCATED_PROCEEDS_TERMS_REQUIRED",
                               "UNRESOLVED_PREFERENCE_CLAUSE", "UNSUPPORTED_PREFERENCE_KIND", "WATERFALL_POLICY"]},
        "inputSchema": {"$schema": DRAFT, **INPUT}, "outputSchema": {"$schema": DRAFT, **OUTPUT},
    }


def example():
    """A made-up sale for $40 million with one class of each kind."""
    def item(name, kind, seniority, shares, invested, multiple, cap, right):
        return {"id": name, "kind": kind, "seniority": seniority, "asConvertedShares": shares, "investedMinor": invested,
                "preferenceMultiplePpm": multiple, "participationCapMultiplePpm": cap, "conversionRight": right}
    return {
        "currency": "USD", "minorDigits": 2, "proceedsMinor": "4000000000", "electionPolicy": ELECTION, "roundingPolicy": ROUNDING,
        "classes": [
            item("common", "common", 100, "6000000", "0", 0, None, "already_common"),
            item("series-a", "non_participating", 1, "2000000", "400000000", 1000000, None, "elect_common"),
            item("series-b", "participating", 0, "2000000", "600000000", 1000000, 3000000, "elect_common")],
    }


def documents():
    yield f"{NAME}.json", declaration()
    yield f"{NAME}-example.json", {"input": example(), "output": distribute_waterfall(deepcopy(example()))}


if __name__ == "__main__":
    for file, document in documents():
        (DECLARATIONS / file).write_text(text(document))
