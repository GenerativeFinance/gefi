"""Write the worked example of liquidity-stress-1.0.0 (#120). Its declaration is published and stays as it is.

Usage: PYTHONPATH=services/quant-engine python services/quant-engine/tests/build_liquidity_example.py
"""
from copy import deepcopy
import json
from pathlib import Path

from gefi_quant.liquidity_stress import liquidity_stress

FILE = Path(__file__).resolve().parents[1] / "declarations/liquidity-stress-1.0.0-example.json"


def supplied():
    """A made-up company for ten days. Receipts come two days late and a fifth smaller, payments are a tenth larger."""
    flow = lambda name, when, kind, account, amount: {"id": name, "currency": "USD", "settlementDate": when, "kind": kind, "account": account,
                                                      "amountMinor": amount, "sourceId": "made-up-plan", "collateralId": None}
    return {
        "currency": "USD", "minorDigits": 2, "asOfDate": "2027-01-04", "horizonEndExclusive": "2027-01-14",
        "openingCashMinor": "50000000", "openingRestrictedMinor": "10000000",
        "flows": [flow("customers", "2027-01-05", "inflow", "free", "40000000"), flow("payroll", "2027-01-06", "outflow", "free", "25000000"),
                  flow("escrow-release", "2027-01-08", "release_restricted", "restricted", "10000000"), flow("suppliers", "2027-01-08", "outflow", "free", "35000000")],
        "collateral": [{"id": "bill", "currency": "USD", "faceMinor": "20000000", "pledged": False, "maturityDate": "2027-01-06", "monetizationDate": "2027-01-06",
                        "fundingSourceId": "bill-sale"}],
        "scenario": {"id": "late-and-smaller", "ownerId": "made-up-owner", "sourceId": "made-up-scenario", "effectiveDate": "2027-01-01",
                     "inflowMultiplier": "0.8", "outflowMultiplier": "1.1", "inflowDelayDays": 2, "collateralHaircut": "0.05"},
        "settlementOrder": "inflows_before_outflows", "requestedAssurance": "none"}


def example():
    return {"input": supplied(), "output": liquidity_stress(deepcopy(supplied()))}


if __name__ == "__main__":
    FILE.write_text(json.dumps(example(), indent=2, ensure_ascii=False) + "\n")
