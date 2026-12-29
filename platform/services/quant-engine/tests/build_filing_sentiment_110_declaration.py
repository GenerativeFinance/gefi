"""Write the declaration of filing-sentiment-1.1.0 and its worked example (GF-M03, #116).

The input is that of version 1.0.0, so its schema comes from the published file. In the output, a change of the counts may be empty.
Run from platform/: PYTHONPATH=services/quant-engine python3 services/quant-engine/tests/build_filing_sentiment_110_declaration.py
"""
from copy import deepcopy
import json

from build_deal_model_declarations import DECLARATIONS, QUANT, published, text
from build_venture_declarations import declared
from gefi_quant.filing_sentiment_110 import VERSION, analyse_filing

STUDY = "filing-language-110-2026-12-28"


def output_schema():
    schema = published("filing-sentiment-1.0.0", "outputSchema")
    for form in schema["oneOf"]:
        form["properties"]["modelVersion"] = {"const": VERSION}
        if "previousComparison" in form["properties"]:
            change = form["properties"]["previousComparison"]["anyOf"][0]["properties"]
            change["termCountChange"] = {"anyOf": [change["termCountChange"], {"type": "null"}]}
    return schema


def declaration():
    return declared(
        VERSION, "GF-M03", 116, "model-sentiment-from-filings", "filing_sentiment_110", "analyse_filing", STUDY,
        "The registered experiment read made-up texts with a separate calculation, sign by sign. It got the same sentences, terms, counts, shares, comparisons and refusals. "
        "It used no real filings and no labels from people, so it does not show how well a word list describes a filing.",
        published("filing-sentiment-1.0.0", "inputSchema"), output_schema(),
        ["AMBIGUOUS_TERM", "DUPLICATE_FILING", "DUPLICATE_SECTION", "INVALID_ID", "INVALID_TERM", "INVALID_TEXT", "INVALID_TIMESTAMP", "ROW_LIMIT", "UNSUPPORTED_OPTION"],
        units={
            "place": "start and end count the signs (Unicode code points) of the section text from 0. end is the place after the last sign.",
            "counts": "Counts are whole numbers of terms. The longest term at a place counts, and terms do not overlap. A sentence with more than one label is listed once for each label, with the same terms.",
            "netTone": "Positive minus negative terms, divided by both together: from -1 to 1. Empty without such a term. It is not a probability.",
            "per1000Words": "Terms for every 1,000 words of the sections that were read. Empty without words.",
            "sourceCoverage": "Signs in the sections that were read, as a fraction of all signs. It says nothing about the source itself."},
        horizon="One filing at its time of publication. The previous filing is the latest one of the same company that appeared before it. Nothing is said about later prices or returns.",
        rounding="Exact fractions, written with 12 decimals, half to even.",
        missingValues="A section in another language, without text, with more than 1 percent unreadable signs, or a scan with fewer letters than half its signs is left out with its reason. If one of the two filings could not be read, the change is empty and not zero.",
        permittedUse=["Count the words of a supplied list in supplied English texts, and show the sentences they stand in."],
        prohibitedUses=["Trading, credit or other decisions on the tone of a text.", "Reading netTone as a probability or as the opinion of a reader.", "Using a word list or a filing without the right to do so."],
        limitations=[
            "It counts words from a list. It does not understand the text, and it was not compared with labels from people.",
            "A sentence ends at . ! or ? before a space, and at an empty line. An abbreviation such as U.S. therefore ends a sentence too.",
            "A negation turns only positive words, and only within the stated number of words before them. Negations of more than one word have no effect.",
            "Words are the letters A to Z with hyphens and apostrophes. A letter with an accent ends a word.",
            "The result repeats passages of the filing, so it is as confidential as the filing."])


def example():
    """The first case of the study: three sentences and an older report."""
    study = json.loads((QUANT / f"tests/reference_studies/{STUDY}-inputs.json").read_text())
    return deepcopy(study["cases"][0]["input"])


VERSIONS = {VERSION: (declaration, example, analyse_filing)}


def documents():
    yield f"{VERSION}.json", declaration()
    yield f"{VERSION}-example.json", {"input": example(), "output": analyse_filing(example())}


if __name__ == "__main__":
    for file, document in documents():
        (DECLARATIONS / file).write_text(text(document))
