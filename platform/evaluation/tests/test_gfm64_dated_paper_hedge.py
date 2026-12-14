import json
from copy import deepcopy
from datetime import date
from decimal import Decimal
from hashlib import sha256
from pathlib import Path
import sys
import unittest


sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "services/quant-engine"))

from gfm64_dated_paper_hedge import (  # noqa: E402
    PLATFORM, PROTOCOL, Close, load_paths, option_mark, paper_ledger,
)
from gfm64_paper_hedge_reference import reference_rows  # noqa: E402


class DatedPaperHedgeTests(unittest.TestCase):
    def setUp(self):
        self.protocol = json.loads(PROTOCOL.read_bytes())
        self.closes = [
            Close(date(2026, 9, 18), 28, Decimal(100), Decimal("0.2"), Decimal(1), Decimal("0.10")),
            Close(date(2026, 9, 21), 25, Decimal(102), Decimal("0.2"), Decimal(1), Decimal("0.10")),
        ]
        self.marks = [{"optionMid": Decimal(price), "spotDeltaPerUnit": Decimal("0.5")} for price in (5, 6)]

    def test_hand_hedged_cash_and_carry_reconciliation(self):
        self.protocol["costs"]["debitAnnualRate"] = "0.365"
        entry, exit = paper_ledger(self.protocol, self.closes, self.marks, hedged=True)
        self.assertEqual(entry["cashUsd"], Decimal("-4560.70"))
        self.assertEqual(entry["equityUsd"], Decimal("-60.70"))
        self.assertEqual(exit["elapsedDays"], 3)
        self.assertEqual(exit["carryUsd"], Decimal("-13.6821"))
        self.assertEqual(exit["optionMarkPnlUsd"], Decimal("-100"))
        self.assertEqual(exit["spotMarkPnlUsd"], Decimal("100"))
        self.assertEqual(exit["equityUsd"], Decimal("-135.0821"))
        self.assertEqual(exit["equityUsd"], exit["cashUsd"])
        self.assertEqual((exit["optionUnits"], exit["spotUnits"], exit["reconciliationResidualUsd"]), (0, 0, 0))

    def test_hand_unhedged_comparator_retains_credit_carry(self):
        self.protocol["costs"]["creditAnnualRate"] = "0.365"
        entry, exit = paper_ledger(self.protocol, self.closes, self.marks, hedged=False)
        self.assertEqual(entry["cashUsd"], Decimal("489.50"))
        self.assertEqual(exit["carryUsd"], Decimal("1.4685"))
        self.assertEqual(exit["optionMarkPnlUsd"], Decimal("-100"))
        self.assertEqual(exit["equityUsd"], Decimal("-119.5315"))
        self.assertEqual((entry["spotTradeUnits"], exit["spotTradeUnits"], exit["spotMarkPnlUsd"]), (0, 0, 0))

    def test_hold_previous_delta_through_gap_before_rebalancing(self):
        closes = [*self.closes, Close(date(2026, 9, 22), 24, Decimal(101), Decimal("0.2"), Decimal(1), Decimal("0.10"))]
        marks = [self.marks[0], {"optionMid": Decimal(6), "spotDeltaPerUnit": Decimal("0.8")}, self.marks[0].copy()]
        before, gap, exit = paper_ledger(self.protocol, closes, marks, hedged=True)
        self.assertEqual((before["spotUnits"], gap["spotTradeUnits"], gap["spotUnits"]), (50, 30, 80))
        self.assertEqual((gap["spotMarkPnlUsd"], exit["spotMarkPnlUsd"]), (100, -80))
        self.assertEqual(gap["optionTradeUnits"], 0)
        self.assertEqual(gap["optionSpreadUsd"], 0)
        changed = deepcopy(marks)
        changed[-1]["optionMid"] = Decimal(30)
        alternative = paper_ledger(self.protocol, closes, changed, hedged=True)
        self.assertEqual(alternative[:2], [before, gap])
        self.assertEqual(alternative[-1]["spotUnits"], 0)

    def test_forward_greek_to_spot_units_agrees_with_independent_spot_formula(self):
        mark = option_mark(self.protocol, self.closes[0])
        independent = reference_rows(self.protocol, self.closes, hedged=True)[0]
        tolerances = {rule["id"]: rule["threshold"] for rule in self.protocol["criteria"]}
        self.assertLessEqual(abs(float(mark["optionMid"]) - independent["optionMid"]), tolerances["independent-mark-max"])
        spot_units = float(mark["spotDeltaPerUnit"]) * 100
        self.assertLessEqual(abs(spot_units - independent["spotUnits"]), tolerances["independent-spot-position-max"])
        self.assertNotEqual(mark["forwardPvDeltaPerUnit"], mark["spotDeltaPerUnit"])

    def test_registered_close_bytes_dates_and_matched_shocks(self):
        definition = self.protocol["population"]
        data = (PLATFORM / definition["path"]).read_bytes()
        paths = load_paths(data, self.protocol)
        self.assertEqual([len(rows) for rows in paths.values()], [5, 5, 5])
        for narrow, wide in zip(paths["gap"], paths["gap-wide"], strict=True):
            self.assertEqual((narrow.date, narrow.spot, narrow.volatility), (wide.date, wide.spot, wide.volatility))
        changed = data.replace(b"2026-09-21", b"2026-09-20", 1)
        with self.assertRaisesRegex(ValueError, "bytes differ"):
            load_paths(changed, self.protocol)
        definition["sha256"] = sha256(changed).hexdigest()
        with self.assertRaisesRegex(ValueError, "observation dates differ"):
            load_paths(changed, self.protocol)
