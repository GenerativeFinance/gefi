"""Write the declaration of macro-signal-1.2.0 and its worked example (GF-M55, #167).

The input and output have the shape of version 1.1.0, so their schemas come from its published file.
Run from platform/: PYTHONPATH=services/quant-engine python3 services/quant-engine/tests/build_macro_signal_120_declaration.py
"""
from copy import deepcopy
import json

from build_deal_model_declarations import DECLARATIONS, QUANT, published, text
from build_venture_declarations import declared
from gefi_quant.macro_signal_120 import VERSION, macro_signal

STUDY = "macro-signal-120-2026-12-28"


def input_schema():
    schema = published("macro-signal-1.1.0", "inputSchema")
    rows = {name: schema["properties"][name]["items"]["properties"] for name in ("releases", "consensus", "events")}
    for name, key in (("releases", "publishedOn"), ("consensus", "snapshotOn"), ("events", "signalOn"), ("events", "tradeOn")):
        rows[name][key]["format"] = "date"
    return schema


def output_schema():
    schema = published("macro-signal-1.1.0", "outputSchema")
    for form in schema["oneOf"]:
        form["properties"]["modelVersion"] = {"const": VERSION}
    return schema


def declaration():
    return declared(
        VERSION, "GF-M55", 167, "model-global-macro-signal-engine", "macro_signal_120", "macro_signal", STUDY,
        "The registered experiment replayed made-up releases with a separate calculation that reads the calendar day by day. It got the same surprises, positions, costs, correlations and totals. "
        "A first attempt failed because of the measuring code and is kept. The experiment used no real releases or returns, and the failed replay of version 1.0.0 stays failed.",
        input_schema(), output_schema(),
        ["ASSET_COUNT", "ASSET_EXPOSURES", "ASSURANCE_POLICY", "BASELINE_EXPOSURE", "CONSENSUS_NOT_BEFORE_RELEASE", "DECIMAL_RANGE", "DUPLICATE_CONSENSUS", "DUPLICATE_ID", "DUPLICATE_VINTAGE", "EVENTS_NOT_CHRONOLOGICAL", "EVENT_COUNT",
         "INVALID_DATE", "INVALID_DECIMAL", "INVALID_ID", "INVALID_INTEGER", "MIXED_PERIODS", "PERIOD_FORMAT", "RELEASE_BEFORE_PERIOD", "RELEASE_COUNT", "RETURN_ASSETS", "SERIES_COUNT", "SERIES_SIGN", "TRADE_LAG_MISMATCH", "UNKNOWN_SERIES",
         "VALUE_RANGE"],
        units={
            "releases": "A release and its expected number are in the unit of their series. scale turns their difference into a surprise: a surprise of 2 is two scales above what was expected.",
            "positions": "Positions, exposures, limits and turnover are fractions of the capital: 0.25 is 25 percent. A negative position gains when the price falls.",
            "returns": "Returns, costs, totals, means, standard errors and drawdowns are fractions of the capital for each event: 0.01 is 1 percent. They are added up, not compounded.",
            "costs": "costPerUnitTurnover times the sum of all position changes since the event before. The first event starts from no position. Closing the last one costs nothing here.",
            "correlation": "informationCoefficient is the rank correlation between positions and later returns, from -1 to 1.",
            "days": "tradeLagDays and maxStalenessDays are calendar days."},
        horizon="At each signal only releases of that day or earlier count. Each series gives its latest period with a visible first release, if that release is no older than maxStalenessDays. A late release of an older period is ignored. "
                "The surprise uses the first number of the period. Later changes are only reported. Each position is held for one supplied return.",
        rounding="Everything is an exact fraction. Sums over events and roots are taken with 50 digits. Each reported number is the nearest binary64 number.",
        missingValues="A series without a recent enough release, or without an expected number for that period, is left out, and coverage gives the part of the series that is used. A theme without any series counts as 0. "
                      "With fewer than three assets, or when all positions or all returns are equal, there is no rank correlation. One event has no standard error.",
        permittedUse=["Replay supplied releases, expectations and returns, for research and review."],
        prohibitedUses=["Trading, investment advice or a claim about later returns.", "Showing the result of the rule without the two simple rules next to it."],
        limitations=[
            "Releases, expectations and returns are typed in. Nothing checks where they come from or whether they were known on their day.",
            "Themes, signs, scales and exposures are choices of the user. Nothing is fitted or tested here.",
            "One cost rate counts for every asset. The model has no price impact, borrowing cost, holidays or trading between events.",
            "Periods are months or quarters, and one series cannot mix them."])


def example():
    """The second frozen case: two signals, the second after disappointing prices."""
    study = json.loads((QUANT / f"tests/reference_studies/{STUDY}-inputs.json").read_text())
    return deepcopy(study["cases"][1]["input"])


VERSIONS = {VERSION: (declaration, example, macro_signal)}


def documents():
    yield f"{VERSION}.json", declaration()
    yield f"{VERSION}-example.json", {"input": example(), "output": macro_signal(example())}


if __name__ == "__main__":
    for file, document in documents():
        (DECLARATIONS / file).write_text(text(document))
