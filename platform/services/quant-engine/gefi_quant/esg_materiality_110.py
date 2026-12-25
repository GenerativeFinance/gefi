"""GF-M18 ESG materiality assessment, version 1.1.0.

Version 1.0.0 uses the last factor when one unit conversion is given twice, so
the order of the list can decide a measurement. This version refuses a repeated
conversion. Everything else is version 1.0.0, which stays unchanged.
"""
from .cash import NumericalError
from .esg_materiality import esg_materiality as version_100

VERSION = "esg-materiality-1.1.0"


def esg_materiality(c):
    result = {**version_100(c), "modelVersion": VERSION}
    if result["computationStatus"] != "blocked":
        pairs = [(u["from"], u["to"]) for u in c["unitConversions"]]
        if len(set(pairs)) != len(pairs):
            raise NumericalError("DUPLICATE_CONVERSION", "unitConversions")
    return result
