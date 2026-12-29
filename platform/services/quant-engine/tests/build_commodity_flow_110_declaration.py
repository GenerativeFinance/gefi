"""Write the declaration of commodity-flow-interface-1.1.0 and its worked example (GF-M05, #118).

The input and output have the shape of version 1.0.0, so their schemas come from its published file.
Run from platform/: PYTHONPATH=services/quant-engine python3 services/quant-engine/tests/build_commodity_flow_110_declaration.py
"""
from copy import deepcopy
import json

from build_deal_model_declarations import DECLARATIONS, QUANT, published, text
from build_venture_declarations import declared
from gefi_quant.commodity_flow_110 import VERSION, estimate_observed_flows

STUDY = "commodity-flow-110-2026-12-28"


def output_schema():
    schema = published("commodity-flow-interface-1.0.0", "outputSchema")
    for form in schema["oneOf"]:
        form["properties"]["modelVersion"] = {"const": VERSION}
    return schema


def declaration():
    return declared(
        VERSION, "GF-M05", 118, "model-commodities-flow-nowcast", "commodity_flow_110", "estimate_observed_flows", STUDY,
        "The registered experiment followed made-up ship records with a separate calculation. It got the same records, voyages, weekly quantities, limits, coverage states and refusals. "
        "It used no real ship or customs data and no measured quantities, so it does not show how close the flows come to the real ones.",
        published("commodity-flow-interface-1.0.0", "inputSchema"), output_schema(),
        ["CONVERSION_CONTRADICTS_DEFINITION", "COVERAGE_KEY", "CROSS_DIMENSION_CONVERSION_UNDECLARED", "CUSTOMS_BEFORE_ARRIVAL", "DECIMAL_RANGE", "DUPLICATE_CONVERSION", "DUPLICATE_CORRIDOR", "DUPLICATE_RECORD", "DUPLICATE_WEEK", "INVALID_DECIMAL",
         "INVALID_ID", "INVALID_TIMESTAMP", "INVALID_WEEK", "OVERLAPPING_CORRIDOR", "REVISION_CHAIN", "REVISION_FORK", "ROW_LIMIT", "UNDECLARED_CARGO_CLASS", "UNIT_CONVERSION_UNDECLARED", "UNSUPPORTED_OPTION", "UNSUPPORTED_UNIT", "VOYAGE_ORDER"],
        units={
            "quantity": "Tonnes, barrels or MWh, one unit for each cargo class. 1 tonne is 1,000 kg, 1 barrel is 0.158987294928 cubic metres and 1 GWh is 1,000 MWh. Any other conversion needs a supplied factor with its source.",
            "voyageQuantity": "quantity and relativeError of a voyage are exact fractions.",
            "relativeError": "A fraction of the quantity, supplied with each record: 0.1 is 10 percent. It is not a tested error.",
            "fraction": "Share of the ships of a corridor and week that the sources can see, from 0 to 1.",
            "weeks": "Weeks of the ISO calendar, from Monday to Sunday in UTC. A voyage belongs to the week of its arrival.",
            "hours": "overlapToleranceHours are hours between the end of one record and the start of the next."},
        horizon="The requested weeks, as known at asOf. A record received at that moment still counts. Nothing is forecast.",
        rounding="Exact fractions. Weekly quantities, limits and shares are written with 12 decimals, half to even.",
        missingValues="A week without a share of ships seen, or with a share below minCoverage, has no estimate. What was seen stays visible as observedQuantity. A record whose arrival is not confirmed does not count and is listed as provisionalArrival.",
        permittedUse=["Add up supplied ship, customs and satellite records by corridor and week, for research."],
        prohibitedUses=["Trading or price decisions on the result alone.", "Reading the limits as a confidence interval.", "Using ship or customs data without the right to do so."],
        limitations=[
            "Of a record and its revisions, only the last one received by asOf counts.",
            "Records of one ship, corridor and cargo class whose times at sea overlap are one voyage. Customs speak before AIS, and AIS before satellites. The quantities are not added up, so a cargo declared in parts is counted with one part only.",
            "Nothing is added for ships that were not seen.",
            "Ships are told apart by the supplied names only.",
            "The limits add up the supplied errors. They were not compared with measured quantities."])


def example():
    """The first case of the study: two sources that saw one ship, a second ship, and a third in a corridor with an unknown share."""
    study = json.loads((QUANT / f"tests/reference_studies/{STUDY}-inputs.json").read_text())
    return deepcopy(study["cases"][0]["input"])


VERSIONS = {VERSION: (declaration, example, estimate_observed_flows)}


def documents():
    yield f"{VERSION}.json", declaration()
    yield f"{VERSION}-example.json", {"input": example(), "output": estimate_observed_flows(example())}


if __name__ == "__main__":
    for file, document in documents():
        (DECLARATIONS / file).write_text(text(document))
