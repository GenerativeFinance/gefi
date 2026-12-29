"""Write the declaration of vendor-risk-1.2.0 and its worked example (GF-M09, #122).

The input and output have the shape of version 1.1.0, so their schemas come from its published file.
Run from platform/: PYTHONPATH=services/quant-engine python3 services/quant-engine/tests/build_vendor_risk_120_declaration.py
"""
from copy import deepcopy
import json

from build_deal_model_declarations import DECLARATIONS, QUANT, text
from build_venture_declarations import declared
from gefi_quant.vendor_risk_120 import RULES_1_2, VERSION, assess_vendors

STUDY = "vendor-risk-120-2026-12-28"


def earlier(key):
    return json.loads((DECLARATIONS / "vendor-risk-1.1.0.json").read_text())[key]


def input_schema():
    schema = earlier("inputSchema")
    schema["properties"]["asOf"]["format"] = "date"
    for name, keys in (("evidence", ("observedOn", "receivedOn")), ("incidents", ("occurredOn", "reportedOn")), ("incidentCoverage", ("coveredFrom", "coveredThrough")), ("priorAssessments", ("asOf",))):
        for key in keys:
            schema["properties"][name]["items"]["properties"][key]["format"] = "date"
    return schema


def output_schema():
    schema = earlier("outputSchema")
    for form in schema["oneOf"]:
        form["properties"]["modelVersion"] = {"const": VERSION}
        if "rules" in form["properties"]:
            form["properties"]["rules"]["properties"]["identityMerge"] = {"const": RULES_1_2["identityMerge"]}
    return schema


def declaration():
    return declared(
        VERSION, "GF-M09", 122, "model-vendor-risk-aiops", "vendor_risk_120", "assess_vendors", STUDY,
        "The registered experiment scored made-up vendors with a separate calculation in whole numbers. It got the same scores, bounds, tasks, changed scores and possible duplicates. "
        "A first attempt failed because of the measuring code and is kept. The experiment says nothing about later incidents: the incident replay of version 1.0.0 stays inconclusive, and its reviewer case stays failed.",
        input_schema(), output_schema(),
        ["ASSURANCE_POLICY", "CHANGE_DELTA_RANGE", "COVERAGE_AFTER_ASOF", "COVERAGE_ORDER", "DATE_RANGE", "DUPLICATE_COVERAGE", "DUPLICATE_EVIDENCE_ID", "DUPLICATE_INCIDENT_ID", "DUPLICATE_PRIOR", "DUPLICATE_VENDOR_ID", "EVIDENCE_DATE_CONFLICT",
         "INVALID_APPROVAL_STATUS", "INVALID_COMPONENT", "INVALID_COUNTRY", "INVALID_DATE", "INVALID_DECIMAL", "INVALID_ID", "INVALID_INTEGER", "INVALID_NAME", "INVALID_RATIO", "INVALID_SEVERITY", "INVALID_TAX_ID", "NEGATIVE_DOMAIN",
         "PRIOR_NOT_BEFORE_ASOF", "RECEIVED_BEFORE_OBSERVED", "RECORD_COUNT", "REPORTED_BEFORE_OCCURRED", "SCORE_RANGE", "UNKNOWN_VENDOR", "WEIGHTS_ZERO", "WEIGHT_RANGE"],
        units={
            "scores": "Every score, bound, limit and point is a fraction from 0 to 1, and 1 is the highest risk. A score is not a probability.",
            "weights": "Weights are positive numbers or 0. Only their proportions matter.",
            "money": "annualSpendMinor and approvedSpendMinor are whole minor units of the stated currency.",
            "shares": "spendShare is the vendor's part of the spend with all approved vendors. spendConcentrationHhi is the sum of the squares of these parts, from 0 to 1.",
            "days": "Ages, limits and the look-back are calendar days."},
        horizon="One assessment on the day asOf. A report counts from the day it was received, and an incident from the day it was reported. Incidents count if they happened within incidentLookbackDays, the day asOf included. Later records are only counted.",
        rounding="Every score is an exact fraction. Nothing is rounded.",
        missingValues="A part without a current report or feed has no score. The total is the weighted mean of the other parts, and the bounds show what the missing parts could change. "
                      "Without a complete and recent feed, no incidents does not mean no risk. Known incidents still raise the lower bound, and a mean below that bound is not published. Without any spend there is no share.",
        permittedUse=["Put supplied vendor records in order for a person to look at, for research and review."],
        prohibitedUses=["Approving, rejecting or ending the work with a vendor without a person.", "Calling a score a probability, a certificate or an approval."],
        limitations=[
            "Reports, scores, incidents and vendors are typed in. Nothing checks where they come from.",
            "Weights, limits and points are choices of the user. Nothing is fitted, and no link with later incidents has been shown.",
            "Nobody checks that a feed is complete. Its dates are stated by the user.",
            "Possible duplicates have the same tax number, or the same name in one country after normalization. Accents and scripts must match. Groups are listed by rule and shared key. They are never merged, and their spend is only added for information."])


def example():
    """The first frozen case: a vendor just at the limit, one without a security report and one without any report."""
    study = json.loads((QUANT / f"tests/reference_studies/{STUDY}-inputs.json").read_text())
    return deepcopy(study["cases"][0]["input"])


VERSIONS = {VERSION: (declaration, example, assess_vendors)}


def documents():
    yield f"{VERSION}.json", declaration()
    yield f"{VERSION}-example.json", {"input": example(), "output": assess_vendors(example())}


if __name__ == "__main__":
    for file, document in documents():
        (DECLARATIONS / file).write_text(text(document))
