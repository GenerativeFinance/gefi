"""Write the declaration of fixed-income-arb-1.0.1 and its worked example (GF-M60, #172).

The input and output have the shape of version 1.0.0, so both schemas come from its published file.
Run from platform/: PYTHONPATH=services/quant-engine python3 services/quant-engine/tests/build_fixed_income_101_declaration.py
"""
from copy import deepcopy
import json

from build_deal_model_declarations import DECLARATIONS, text
from build_venture_declarations import declared
from gefi_quant.fixed_income_arb_101 import VERSION, fixed_income_arb

EARLIER = "fixed-income-arb-1.0.0"


def schemas():
    supplied = json.loads((DECLARATIONS / f"{EARLIER}.json").read_text().replace(f'"{EARLIER}"', f'"{VERSION}"'))
    return ({key: value for key, value in supplied[name].items() if key != "$schema"} for name in ("inputSchema", "outputSchema"))


def declaration():
    return declared(
        VERSION, "GF-M60", 172, "model-fixed-income-arbitrage-engine", "fixed_income_arb_101", "fixed_income_arb", "fixed-income-arb-101-2026-12-27",
        "The registered experiment replayed made-up bond pairs as a list of payments and got the same prices, hedge, results and labels. Its first attempt failed on two comparisons in the measuring code and is kept. It used no market price.",
        *schemas(),
        ["ASSURANCE_POLICY", "COUPON_RANGE", "DAY_COUNT", "DECIMAL_RANGE", "FREQUENCY", "HAIRCUT_RANGE", "INVALID_DECIMAL", "INVALID_ID", "MARK_COUNT", "MARK_DATES",
         "NONPOSITIVE_DV01", "PATH_COUNT", "SETTLEMENT_AFTER_MATURITY", "VALUE_RANGE", "YIELD_RANGE"],
        units={
            "amounts": "Money and face values are in whole units of one currency, such as dollars, with decimals. The input names no currency. Both bonds must be in the same one.",
            "price": "A price is for 100 of face value. The dirty price includes accrued interest and the clean price does not.",
            "yields": "Yields, coupon rates, loan rates and haircuts are decimals per year or of the value: 0.045 is 4.5 percent. A yield compounds as often as the bond pays.",
            "spread": "entrySpreadBps, spreadBps and targetSpreadBps are in basis points of yield. One basis point is 0.0001.",
            "risk": "dv01Per100 is the change in the price of 100 face for one basis point. residualDv01 is the same for the whole position, in currency.",
            "accrual": "accruedFraction and accruedPer100 are exact fractions, by 30/360 or ACT/ACT_ICMA as the bond says.",
            "funding": "Interest on both loans is simple, on ACT/360."},
        horizon="From settlement to the last date of each path. All dates come before both maturities. Up to 20 paths with up to 500 dates each.",
        rounding="Accrued interest, spreads and the label at the end of a path are exact. Prices and amounts are binary numbers and are not rounded to cents. The hedge is rounded to whole lots, half to even.",
        missingValues="Every field is required, and no yield or rate is filled in between two dates.",
        permittedUse=["Replay a bought bond against one sold short on supplied yields, loan rates and costs, for research and review."],
        prohibitedUses=["Placing, sizing or financing a real trade from this result.", "Reading a path as a forecast, or its result as an expected return."],
        limitations=[
            "The yields, loan rates, haircuts and costs are typed in. Nobody checked that a market offered them.",
            "Two bonds with regular fixed coupons only. A first or last coupon of another length, a settlement calendar and default are not modelled.",
            "The face values stay as they are at the start. The hedge is not adjusted later.",
            "The amounts borrowed stay as they are at the start. A higher haircut raises the margin that is asked for, and its interest cost is not part of the result.",
            "A lender that ends the loan, a recall of the bond sold short and a forced sale are not modelled.",
            "Two paths may have the same name. The result keeps the order in which they were supplied."])


def example():
    """The example of 1.0.0, which this version answers with the same prices and amounts."""
    return json.loads((DECLARATIONS / f"{EARLIER}-example.json").read_text())["input"]


VERSIONS = {VERSION: (declaration, example, fixed_income_arb)}


def documents():
    yield f"{VERSION}.json", declaration()
    yield f"{VERSION}-example.json", {"input": example(), "output": fixed_income_arb(deepcopy(example()))}


if __name__ == "__main__":
    for file, document in documents():
        (DECLARATIONS / file).write_text(text(document))
