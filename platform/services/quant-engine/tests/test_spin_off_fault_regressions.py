"""GF-M25 regressions for recorded faults that the existing spin-off tests missed (#1236, #1243).

Covers spin_off.py and spin_off_perimeter.py. The faults are recorded in
platform/ci/financial-faults/gfm25-spin-off.json. Expected values are derived by hand below, never taken from the
producer.
"""
import copy
import json
from pathlib import Path
import unittest

from gefi_quant.cash import NumericalError
from gefi_quant.spin_off import spin_off
from gefi_quant.spin_off_perimeter import spin_off_perimeter

BASE = json.loads(Path(__file__).with_name("spin-off-fixtures.json").read_text())["cases"][0]["input"]


def line(identity, category, amount, repaid="0"):
    return {"id": identity, "category": category, "amountMinor": amount, "method": "specific_parent", "basis": None,
            "parentDriver": None, "spinDriver": None, "parentMinor": None, "spinMinor": None,
            "repaidAtSeparationMinor": repaid}


def perimeter(equity, repaid):
    # Parent-only sheet: cash 500 + plant 300 - loan 200 = equity 600. Repaying R leaves parent cash 500 - R.
    separation = copy.deepcopy(BASE)
    separation["parentOpeningCashMinor"], separation["spinOpeningCashMinor"] = str(500 - int(repaid)), "0"
    return {"separation": separation, "balanceSheet": {
        "asOf": "2026-01-01", "combinedEquityMinor": equity, "spinNewDebtMinor": "0", "spinDistributionToParentMinor": "0",
        "lines": [line("cash", "cash", "500"), line("plant", "operating_asset", "300"), line("loan", "debt", "200", repaid)]}}


class SpinOffFaultRegressions(unittest.TestCase):
    def refused(self, code, call, config):
        with self.assertRaises(NumericalError) as raised:
            call(config)
        self.assertEqual(raised.exception.code, code)

    def test_a_period_cannot_start_inside_the_historical_period(self):
        config = copy.deepcopy(BASE)  # history ends on 2026-01-01
        config["periods"][0]["startDate"] = "2025-12-31"
        config["periods"][0]["endExclusive"] = "2026-12-31"
        self.refused("SEPARATION_PERIOD_ORDER", spin_off, config)

    def test_periods_must_be_contiguous(self):
        config = copy.deepcopy(BASE)
        second = copy.deepcopy(config["periods"][0])
        second["startDate"], second["endExclusive"] = "2027-01-01", "2028-01-01"
        config["periods"].append(second)
        self.assertEqual(len(spin_off(config)["periods"]), 2)
        second["startDate"] = "2027-01-02"  # one day after the first period ends
        self.refused("SEPARATION_PERIOD_ORDER", spin_off, config)

    def test_a_loan_can_be_repaid_in_full(self):
        result = spin_off_perimeter(perimeter("600", "200"))["perimeter"]
        self.assertEqual(result["separationFinancing"]["debtRepaidAtSeparationMinor"], "200")
        self.assertEqual((result["parent"]["cashMinor"], result["parent"]["debtMinor"]), ("300", "0"))
        self.assertEqual(result["parent"]["netAssetsMinor"], "600")

    def test_equity_supplied_below_the_combined_net_assets_is_refused(self):
        # Net assets are 600. Supplying 599 or 601 must fail the combined check, before anything is separated.
        for equity in ("599", "601"):
            with self.subTest(equity=equity):
                self.refused("BALANCE_SHEET_RECONCILIATION", spin_off_perimeter, perimeter(equity, "0"))


if __name__ == "__main__":
    unittest.main()
