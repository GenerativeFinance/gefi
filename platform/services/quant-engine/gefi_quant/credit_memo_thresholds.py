"""Add cited supplied covenant terms without rewriting GF-M77's frozen1.0 producer.

This1.1 projection reuses1.0 reconciliation/tests; terms are supplied requirements,
not approved legal covenants. Original fact order/values remain unchanged.
"""
from __future__ import annotations
from copy import deepcopy
from .credit_memo_facts import VERSION as PREVIOUS_VERSION, credit_memo_facts
from .grounding import decimal_text, domain_digest, fact, payload
from .reference_common import decimal

VERSION = "credit-memo-facts-1.1.0"
LIMITATION = ("Covenant threshold facts are caller-supplied requirements, not independently "
              "approved legal terms; test basis and comparison remain explicit.")


def credit_memo_thresholds(config: dict) -> dict:
    result = credit_memo_facts(config)
    result["modelVersion"] = VERSION
    if result["computationStatus"] != "computed":
        return result
    original, thresholds = result["groundingPayload"], []
    for covenant in config["covenants"]:
        #1.0 already validated all definitions, even for undetermined ratios.
        value, exact = decimal_text(decimal(covenant["threshold"], "covenant.threshold"), 12)
        if not exact:
            raise AssertionError("validated decimal threshold was rounded")
        name = covenant["id"]
        thresholds.append(fact(
            f"covenant-{name}-threshold", f"covenant_{name}_threshold", value,
            "ratio", None, "requirement", severity="critical",
            qualifiers=["threshold", "supplied_covenant_threshold",
                        f"limit_{covenant['comparison']}", f"test_basis_{covenant['basis']}"],
        ))
    result["groundingPayload"] = payload(original["period"], original["facts"] + thresholds,
                                         original["paragraphs"], original["limitations"] + [LIMITATION])
    result["groundingPayloadSha256"] = domain_digest("grounding-payload", result["groundingPayload"])
    result["suppliedCovenantDefinitions"] = deepcopy(config["covenants"])
    result["projectionCompatibility"] = {
        "previousProducer": PREVIOUS_VERSION,
        "unchanged": "Original fact order, values, ratios and headroom; threshold facts appended.",
        "registeredExperiment": "Original GF-M77 receipt retained; this extension is not that experiment.",
    }
    return result
