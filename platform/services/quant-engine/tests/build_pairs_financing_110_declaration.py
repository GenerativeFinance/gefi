"""Write the declaration of pairs-financing-ledger-1.1.0 and its worked example (GF-M58, #170).

The input has the shape of version 1.0.0, so its schema comes from the published file.
Run from platform/: PYTHONPATH=services/quant-engine python3 services/quant-engine/tests/build_pairs_financing_110_declaration.py
"""
from copy import deepcopy
import json

from build_deal_model_declarations import CURRENCY, DECLARATIONS, NULL, QUANT, published, record, text
from build_venture_declarations import BOOLEAN, declared, either, rows, whole
from gefi_quant.pairs_financing_110 import VERSION, pairs_financing

STUDY = "pairs-financing-110-2026-12-27"
AMOUNT = {"type": "string", "pattern": r"^-?(0|[1-9][0-9]*)(\.[0-9]*[1-9])?$"}
UNSIGNED = {"type": "string", "pattern": r"^(0|[1-9][0-9]*)(\.[0-9]*[1-9])?$"}
NUMBER, NAME = {"type": "number"}, {"type": "string", "pattern": "^[A-Za-z0-9_.:-]{1,128}$"}
BAR, COUNT = whole(0, 9999), whole(0, 2000)
LEGS = {"type": "array", "maxItems": 2, "uniqueItems": True, "items": {"enum": ["y", "x"]}}
REASONS = ["stop", "exit", "forced_end_of_evaluation"]
COSTS = {key: UNSIGNED for key in ("transactionCost", "slippageCost", "borrowCost", "fundingCost")}


def input_schema():
    schema = published("pairs-financing-ledger-1.0.0", "inputSchema")
    for leg in ("y", "x"):  # 1.0.0 published 20,000 values for a control pair; both versions refuse more than 10,000 for the pair itself
        schema["properties"]["signal"]["properties"]["controlPairs"]["items"]["properties"][leg]["maxItems"] = 10_000
    return schema


def output_schema():
    head = {"model": {"const": "GF-M58"}, "modelVersion": {"const": VERSION}, "configurationSha256": {"type": "string", "pattern": "^[a-f0-9]{64}$"},
            "experimentStatus": {"const": "not_run"}, "assurance": {"const": "unsupported_complete_workload"}, "sourceIdentityStatus": {"const": "caller_declared_not_registry_verified"}}
    plan = {"decisionBar": BAR, "entryBar": BAR, "hedgeRatio": AMOUNT, "direction": {"enum": ["long_spread", "short_spread"]}, "scheduledExitBar": BAR, "scheduledExitReason": {"enum": REASONS},
            "quantities": record({"y": {"enum": ["1", "-1"]}, "x": AMOUNT}), "entryGrossNotional": UNSIGNED, "unavailableBorrowLegs": LEGS}
    test = {"adfStatistic": either(NULL, NUMBER), "rejectsUnitRoot": BOOLEAN}
    computed = record({
        **head, "computationStatus": {"const": "computed_provisional"}, "executionStatus": {"const": "simulated_only"}, "currency": CURRENCY,
        "schedulePolicy": {"const": "frozen_schedule_no_replacement_after_refusal_or_recall"},
        "formation": record({"intercept": either(NULL, NUMBER), "hedgeRatio": either(NULL, NUMBER), **test, "declaredCriticalValue": AMOUNT,
                             "statistic": {"const": "engle_granger_residual_dickey_fuller_no_constant_lag0"}}),
        "relationshipStability": record({"decisions": COUNT, "decisionsWithoutFit": COUNT, "meanHedgeRatio": either(NULL, NUMBER), "hedgeRatioStd": either(NULL, {"type": "number", "minimum": 0}),
                                         "minHedgeRatio": either(NULL, AMOUNT), "maxHedgeRatio": either(NULL, AMOUNT)}),
        "falseDiscovery": record({"controls": rows(record({"id": NAME, **test}), 0, 100), "controlRejectionRate": either(NULL, {"type": "number", "minimum": 0, "maximum": 1})}),
        "decisions": rows(either(
            record({"bar": BAR, "zScore": NUMBER, "hedgeRatio": AMOUNT, "action": {"enum": ["none", "enter_long_spread", "enter_short_spread", "exit", "stop", "wait_after_stop"]}}),
            record({"bar": BAR, "zScore": NULL, "hedgeRatio": NULL, "action": {"enum": ["no_fit_x_constant", "no_fit_no_residual"]}})), 1, 2000),
        "trades": rows(either(
            record({**plan, "status": {"enum": ["refused_borrow", "refused_exposure"]}}),
            record({**plan, "status": {"const": "simulated_closed"}, "exitBar": BAR, "exitReason": {"enum": [*REASONS, "borrow_recalled"]}, "recalledLegs": LEGS, "barsHeld": COUNT, "exitGrossNotional": UNSIGNED,
                    **{key: UNSIGNED for key in ("entryCost", "exitCost", "entrySlippage", "exitSlippage")}, "grossPnl": AMOUNT, "borrowCost": UNSIGNED, "fundingCost": UNSIGNED, "netPnl": AMOUNT,
                    "netReturnOnEntryGross": NUMBER})), 0, 2000),
        "rows": rows(record({"bar": BAR, "grossPnl": AMOUNT, **COSTS, "turnover": UNSIGNED, "netPnl": AMOUNT}), 3, 2000),
        "summary": record({"scheduledTrades": COUNT, "acceptedTrades": COUNT, "refusedTrades": COUNT, "recalledTrades": COUNT, "grossPnl": AMOUNT, **COSTS, "netPnl": AMOUNT, "turnover": UNSIGNED,
                           "barsInPosition": COUNT, "perBarNetPnl": record({"count": whole(3, 2000), "mean": NUMBER, "standardError": {"type": "number", "minimum": 0}}), "maxDrawdown": UNSIGNED})})
    return either(computed, record({**head, "computationStatus": {"const": "blocked"}, "code": {"const": "UNSUPPORTED_CAPABILITY"}}))


def declaration():
    return declared(
        VERSION, "GF-M58", 170, "model-pairs-trading-engine", "pairs_financing_110", "pairs_financing", STUDY,
        "The registered experiment replayed made-up price pairs with a separate calculation and got the same hedges, decisions, trades and amounts. It used no market price and says nothing about a gain.",
        input_schema(), output_schema(),
        ["ASSURANCE_POLICY", "BORROW_AVAILABILITY", "CONTROL_COUNT", "DECIMAL_RANGE", "DUPLICATE_CONTROL_ID", "EMPTY_RANGE", "EVALUATION_BEFORE_FORMATION_END", "EVALUATION_TOO_LONG", "EVALUATION_TOO_SHORT",
         "INSUFFICIENT_HISTORY", "INVALID_DECIMAL", "INVALID_ID", "NONPOSITIVE_PRICE", "PRICE_CONVENTION", "RATE_DIMENSION", "REPLAY_WORK_BOUND", "SERIES_DIMENSION", "SERIES_LENGTH", "SIGNAL_ASSURANCE",
         "THRESHOLD_ORDER", "VALUE_RANGE"],
        units={
            "amounts": "Prices, notional values, costs and results are in whole units of the named currency, such as dollars, with decimals. They are exact and are not rounded to cents.",
            "quantities": "Every trade holds one unit of y. The quantity of x is the hedge ratio at the decision, with the opposite sign.",
            "hedgeRatio": "Units of x for one unit of y, from the least-squares line y = a + b x, rounded to 12 decimals.",
            "zScore": "The z-score is the distance of y from the line, in standard deviations of the earlier residuals. It is not a probability.",
            "rates": "borrowPerBar and fundingPerBar are parts of the value per bar: 0.001 is 0.1 percent. costPerUnitGross is a part of the traded value.",
            "slippage": "slippageBps is in basis points of the traded value, at the entry and at the exit.",
            "bars": "Bars are counted from 0 in the order of the supplied prices. The model knows no dates.",
            "statistics": "Means, deviations, returns and the unit-root statistic are binary numbers."},
        horizon="10 to 10,000 supplied closing prices per side. The replay covers 3 to 2,000 bars after the formation range. A decision at a bar is filled 1 to 20 bars later, and the last bar closes an open trade.",
        rounding="Every comparison with a limit, and every amount, is exact. Only the hedge is rounded, to 12 decimals, half to even.",
        missingValues="Every price, loan flag and rate is required. A window in which x does not move, or without residuals, gives no hedge: the bar is listed with that reason and makes no decision.",
        permittedUse=["Replay a trading rule on the gap between two supplied prices, with loan terms and costs, for research and review."],
        prohibitedUses=["Placing, sizing or financing a real trade from this result.", "Reading the result as an expected return, or the unit-root statistic as proof that two prices belong together."],
        limitations=[
            "Prices, loan terms and rates are typed in. Nobody checked that a market offered them.",
            "Every trade is filled in full at the closing price. The trade does not move the price, and there is no margin call.",
            "The size limit is checked at the entry only.",
            "The planned trades stay as they are. After a refusal or a recall no other trade takes their place.",
            "Money from a sale earns no interest, and gains are not invested again.",
            "The unit-root statistic is compared with the limit that you supply. It is not adjusted for the number of pairs that were tried."])


def example():
    """The first frozen case: six bars that lie around a line, a gap of three deviations, and one trade."""
    study = json.loads((QUANT / f"tests/reference_studies/{STUDY}-inputs.json").read_text())
    return deepcopy(study["cases"][0]["input"])


VERSIONS = {VERSION: (declaration, example, pairs_financing)}


def documents():
    yield f"{VERSION}.json", declaration()
    yield f"{VERSION}-example.json", {"input": example(), "output": pairs_financing(example())}


if __name__ == "__main__":
    for file, document in documents():
        (DECLARATIONS / file).write_text(text(document))
