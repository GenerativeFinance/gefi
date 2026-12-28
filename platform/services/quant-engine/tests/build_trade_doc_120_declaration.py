"""Write the declaration of trade-doc-recon-1.2.0 and its worked example (GF-M13, #126).

The input and output have the shape of version 1.1.0, so their schemas come from its published file.
Run from platform/: PYTHONPATH=services/quant-engine python3 services/quant-engine/tests/build_trade_doc_120_declaration.py
"""
from copy import deepcopy
import json

from build_deal_model_declarations import DECLARATIONS, QUANT, published, text
from build_venture_declarations import declared
from gefi_quant.trade_doc_120 import RULES_1_2, VERSION, reconcile_documents

STUDY = "trade-doc-recon-120-2026-12-28"


def output_schema():
    schema = published("trade-doc-recon-1.1.0", "outputSchema")
    for form in schema["oneOf"]:
        form["properties"]["modelVersion"] = {"const": VERSION}
        if "rules" in form["properties"]:
            form["properties"]["rules"] = {"const": RULES_1_2}
    return schema


def declaration():
    return declared(
        VERSION, "GF-M13", 126, "model-trade-finance-doc-ai", "trade_doc_120", "reconcile_documents", STUDY,
        "The registered experiment read made-up document texts with a separate calculation, sign by sign. It got the same values, comparisons, differences and lists for a person. "
        "It used no scanned pages and no real documents, and it made no statement about compliance with a letter of credit.",
        published("trade-doc-recon-1.1.0", "inputSchema"), output_schema(),
        ["ASSURANCE_POLICY", "CHECK_COUNT", "CHECK_KIND_MISMATCH", "CONFIDENCE_RANGE", "CONFIDENCE_THRESHOLD_RANGE", "CURRENCY_TABLE", "DOCUMENT_COUNT", "DUPLICATE_DOCUMENT_ID", "DUPLICATE_DOCUMENT_TYPE", "DUPLICATE_FIELD", "DUPLICATE_RULE_ID",
         "FIELD_COUNT", "INVALID_CHECK_TYPE", "INVALID_DECIMAL", "INVALID_DOCUMENT_TYPE", "INVALID_ID", "INVALID_PARTY_SUFFIX", "INVALID_RAW_VALUE", "INVALID_SOURCE_BBOX", "INVALID_UNIT", "SOURCE_PAGE_RANGE", "TOLERANCE_NOT_ALLOWED",
         "TOLERANCE_RANGE", "UNIT_FACTOR_RANGE", "UNIT_TABLE", "UNKNOWN_FIELD"],
        units={
            "money": "amountMinor and the bounds of an amount are whole or exact numbers of minor units of the stated currency. Money is never converted.",
            "quantity": "baseQuantity is an exact number in the base unit, the one with factor 1 in quantityUnits. 1 MT with factor 1000 is 1000 kg.",
            "tolerance": "lower and upper are fractions of the value on the right side: 0.05 is 5 percent. deviation is left minus right as a fraction of right.",
            "confidence": "Confidence is a fraction from 0 to 1, supplied with each text. It is not a tested probability.",
            "days": "tolerance.days and daysAfter are calendar days.",
            "place": "page is a page number. bbox gives the corners of the text as fractions of the page width and height."},
        horizon="One set of up to four documents, one of each type, as received up to the day informationCutoff. A document that came later is counted and not used.",
        rounding="Nothing is rounded. An amount with more decimals than its currency has goes to a person.",
        missingValues="A missing document or field, a text that cannot be read and a reading below minConfidence give review_required and never consistent. A required document that is missing is also a discrepancy. "
                      "A comma separates thousands and a point separates decimals. A number such as 0,500 cannot be that and goes to a person.",
        permittedUse=["Compare supplied texts of trade documents under supplied rules, as a draft for a person who checks it."],
        prohibitedUses=["Deciding whether documents comply with a letter of credit, UCP 600 or ISBP.", "Paying, refusing or exporting on the result, or screening for sanctions.", "Reading no_discrepancy_detected as acceptance of the documents."],
        limitations=[
            "No page is read here. The texts, their places and their confidence are supplied.",
            "1,500 is read as fifteen hundred. Where a comma separates decimals, such a number is read wrongly.",
            "A name matches when it is equal without accents, signs and the listed legal forms. Two companies that differ only in the legal form therefore match.",
            "Names in other alphabets go to a person.",
            "The result repeats the supplied texts, so it is as confidential as the documents."])


def example():
    """The case with one cent too much: a difference in the amount, and four checks that agree."""
    study = json.loads((QUANT / f"tests/reference_studies/{STUDY}-inputs.json").read_text())
    return deepcopy(study["cases"][1]["input"])


VERSIONS = {VERSION: (declaration, example, reconcile_documents)}


def documents():
    yield f"{VERSION}.json", declaration()
    yield f"{VERSION}-example.json", {"input": example(), "output": reconcile_documents(example())}


if __name__ == "__main__":
    for file, document in documents():
        (DECLARATIONS / file).write_text(text(document))
