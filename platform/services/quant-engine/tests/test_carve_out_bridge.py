"""carve-out-1.1.0 monthly working-capital and accrual bridge (#139).

Arithmetic on a hand-derived synthetic segment only: no allocation or accrual policy is approved here.
"""

import copy
import hashlib
import json
import unittest
from fractions import Fraction
from pathlib import Path

from gefi_quant.carve_out import carve_out
from gefi_quant.carve_out_bridge import carve_out_monthly_bridge
from gefi_quant.cash import NumericalError

HERE = Path(__file__).resolve().parent
ENGINE = HERE.parent
OBSERVED = HERE / "reference_studies" / "carve-out-2026-12-04-observed.json"


def _bal(a, i, p, x):
    return {"receivablesMinor": a, "inventoryMinor": i, "payablesMinor": p, "accruedExpensesMinor": x}


def _period(start, end, revenue, direct, one_time, fee):
    return {
        "startDate": start, "endExclusive": end,
        "parentRevenueMinor": "200", "spinRevenueMinor": revenue,
        "parentDirectCostMinor": "100", "spinDirectCostMinor": direct,
        "poolOutcomes": [{"poolId": "it", "unseparatedCostMinor": "10", "parentCostMinor": "6",
                          "spinCostMinor": "3", "eliminatedMinor": "1", "parentStrandedSubsetMinor": "1"}],
        "spinNewCostMinor": "8", "parentOneTimeCostMinor": "0", "spinOneTimeCostMinor": one_time,
        "fullPeriodTransitionFeeMinor": fee,
    }


def hand_case():
    """Feb-Apr 2026; the TSA runs 15 Feb to 15 Apr inclusive so both edge months prorate to an exact half."""
    return {
        "separation": {
            "currency": "USD", "minorDigits": 2,
            "historicalPeriodStart": "2025-02-01", "historicalPeriodEndExclusive": "2026-02-01",
            "history": {"parentRevenueMinor": "600", "spinRevenueMinor": "400", "parentDirectCostMinor": "300",
                        "spinDirectCostMinor": "200", "reportedRevenueMinor": "1000", "reportedCostMinor": "600"},
            "pools": [{"id": "it", "costMinor": "100", "basis": "usage", "parentDriver": "1", "spinDriver": "3"}],
            "parentOpeningCashMinor": "1000", "spinOpeningCashMinor": "0",
            "transitionStartDate": "2026-02-15", "transitionEndExclusive": "2026-04-16",
            "periods": [
                _period("2026-02-01", "2026-03-01", "120", "50", "20", "25"),
                _period("2026-03-01", "2026-04-01", "130", "55", "5", "25"),
                _period("2026-04-01", "2026-05-01", "110", "45", "0", "35"),
            ],
        },
        "ledgerLines": [
            {"id": "pr", "kind": "revenue", "perimeter": "parent", "poolId": None, "amountMinor": "600"},
            {"id": "sr", "kind": "revenue", "perimeter": "spin", "poolId": None, "amountMinor": "400"},
            {"id": "pc", "kind": "cost", "perimeter": "parent", "poolId": None, "amountMinor": "300"},
            {"id": "sc", "kind": "cost", "perimeter": "spin", "poolId": None, "amountMinor": "200"},
            {"id": "it", "kind": "cost", "perimeter": "shared", "poolId": "it", "amountMinor": "100"},
        ],
        "dependencies": [{"id": "erp", "kind": "system", "status": "unresolved"},
                         {"id": "payroll", "kind": "staff", "status": "resolved"}],
        "unmappedPolicy": "block_reconstruction",
        "monthlyBridge": {
            "openingBalances": _bal("60", "30", "25", "10"),
            "periods": [
                {"endExclusive": "2026-03-01", "closingBalances": _bal("100", "35", "30", "22")},
                {"endExclusive": "2026-04-01", "closingBalances": _bal("120", "40", "35", "25")},
                {"endExclusive": "2026-05-01", "closingBalances": _bal("90", "38", "30", "20")},
            ],
        },
    }


def _half_even(x: Fraction) -> int:
    floor = x.numerator // x.denominator
    rest = x - floor
    return floor + (rest > Fraction(1, 2) or (rest == Fraction(1, 2) and floor % 2 == 1))


def _without_bridge(c):
    return {k: v for k, v in c.items() if k != "monthlyBridge"}


class HandDerivedBridge(unittest.TestCase):
    def setUp(self):
        self.case = hand_case()
        self.out = carve_out_monthly_bridge(self.case)

    def test_tsa_proration_ties_round_half_even(self):
        # Feb: 14 of 28 days x 25 = 12.5 -> 12; Mar: 31/31 x 25 = 25; Apr: 15 of 30 days x 35 = 17.5 -> 18.
        exact = [Fraction(25 * 14, 28), Fraction(25 * 31, 31), Fraction(35 * 15, 30)]
        self.assertEqual(exact, [Fraction(25, 2), Fraction(25), Fraction(35, 2)])
        fees = [int(m["pnl"]["transitionFeeMinor"]) for m in self.out["months"]]
        self.assertEqual(fees, [_half_even(x) for x in exact])
        self.assertEqual(fees, [12, 25, 18])

    def test_monthly_pnl_working_capital_and_cash(self):
        out = self.out
        self.assertEqual(out["modelVersion"], "carve-out-1.1.0")
        self.assertEqual(out["experimentStatus"], "not_run")
        self.assertEqual(out["bridgeStatus"], "computed_with_cash_funding_gap")
        self.assertEqual(out["openingNetWorkingCapitalMinor"], "55")  # 60 + 30 - 25 - 10
        # Contribution = revenue - direct - spin pool share 3 - new cost 8 - one-time - TSA fee.
        contribution = [120 - 50 - 3 - 8 - 20 - 12, 130 - 55 - 3 - 8 - 5 - 25, 110 - 45 - 3 - 8 - 0 - 18]
        self.assertEqual(contribution, [27, 34, 36])
        nwc = [55, 100 + 35 - 30 - 22, 120 + 40 - 35 - 25, 90 + 38 - 30 - 20]
        change = [b - a for a, b in zip(nwc, nwc[1:])]
        self.assertEqual(change, [28, 17, -22])
        flow = [p - w for p, w in zip(contribution, change)]
        self.assertEqual(flow, [-1, 17, 58])
        rows = out["months"]
        self.assertEqual([r["pnl"]["contributionMinor"] for r in rows], [str(x) for x in contribution])
        self.assertEqual([r["workingCapital"]["netWorkingCapitalMinor"] for r in rows], [str(x) for x in nwc[1:]])
        self.assertEqual([r["workingCapital"]["changeMinor"] for r in rows], [str(x) for x in change])
        self.assertEqual([r["cashFlowMinor"] for r in rows], [str(x) for x in flow])
        self.assertEqual([r["cashBasisClosingCashMinor"] for r in rows], ["-1", "16", "74"])
        self.assertEqual([r["accrualBasisClosingCashMinor"] for r in rows], ["27", "61", "97"])
        self.assertEqual([r["cumulativeWorkingCapitalChangeMinor"] for r in rows], ["28", "45", "23"])
        # The accrual basis never goes negative; only the cash basis shows February's shortfall of 1.
        self.assertEqual([r["cashFundingGapMinor"] for r in rows], ["1", "0", "0"])
        self.assertEqual(out["carveOut"]["computationStatus"], "computed_with_diligence_gaps")

    def test_reconciliation_residuals_are_exactly_zero(self):
        rows = self.out["months"]
        forecast = self.out["carveOut"]["columns"]["standaloneForecast"]
        for row, f in zip(rows, forecast):
            self.assertEqual(row["pnlResidualMinor"], "0")
            self.assertEqual(row["accrualToCashResidualMinor"], "0")
            self.assertEqual(row["pnl"]["contributionMinor"], f["operatingCashMinor"])
            self.assertEqual(row["pnl"]["transitionFeeMinor"], f["transitionFeeMinor"])
            self.assertEqual(row["accrualBasisClosingCashMinor"], f["closingCashMinor"])
            self.assertEqual(int(row["accrualBasisClosingCashMinor"]) - int(row["cashBasisClosingCashMinor"]),
                             int(row["cumulativeWorkingCapitalChangeMinor"]))
        # Over the horizon the cumulative change equals closing minus opening net working capital.
        self.assertEqual(int(rows[-1]["cumulativeWorkingCapitalChangeMinor"]),
                         int(rows[-1]["workingCapital"]["netWorkingCapitalMinor"])
                         - int(self.out["openingNetWorkingCapitalMinor"]))

    def test_carve_out_1_0_0_output_is_carried_verbatim(self):
        self.assertEqual(self.out["carveOut"], carve_out(_without_bridge(self.case)))
        self.assertEqual(self.out["carveOut"]["modelVersion"], "carve-out-1.0.0")
        # Reported and allocated historical columns stay separate from the monthly pro forma rows.
        columns = self.out["carveOut"]["columns"]
        self.assertEqual(columns["reportedHistory"]["directContributionMinor"], "200")
        self.assertEqual(columns["allocatedHistory"]["allocatedSharedCostMinor"], "75")
        self.assertEqual(columns["allocatedHistory"]["allocatedContributionMinor"], "125")


class PriorVersionPreserved(unittest.TestCase):
    def test_frozen_gf_m26_cases_replay_unchanged_through_1_1_0(self):
        frozen = json.loads(OBSERVED.read_text())
        self.assertEqual(len(frozen["cases"]), 7)
        for case in frozen["cases"]:
            with self.subTest(case=case["id"]):
                c = {**case["input"], "monthlyBridge": None}
                if "errorCode" in case["observed"]:
                    with self.assertRaises(NumericalError) as raised:
                        carve_out_monthly_bridge(c)
                    self.assertEqual({"errorCode": raised.exception.code, "field": raised.exception.field},
                                     case["observed"])
                    continue
                out = carve_out_monthly_bridge(c)
                self.assertEqual(out["carveOut"], case["observed"])
                self.assertEqual(out["bridgeStatus"], "not_supplied")
                self.assertIsNone(out["months"])

    def test_carve_out_module_bytes_match_the_1_0_0_pin(self):
        declaration = json.loads((ENGINE / "declarations" / "carve-out-1.0.0.json").read_text())
        pinned = declaration["producer"]["sha256"]
        actual = hashlib.sha256((ENGINE / "gefi_quant" / "carve_out.py").read_bytes()).hexdigest()
        self.assertEqual(actual, pinned)
        self.assertEqual(json.loads(OBSERVED.read_text())["moduleSha256"], actual)


class MissingValuesAndBlocks(unittest.TestCase):
    def test_missing_month_end_balance_stops_the_bridge_at_that_month(self):
        c = hand_case()
        c["monthlyBridge"]["periods"][1]["closingBalances"]["payablesMinor"] = None
        out = carve_out_monthly_bridge(c)
        self.assertEqual(out["bridgeStatus"], "blocked_missing_balance")
        self.assertEqual(out["firstMissingPeriodIndex"], 1)
        self.assertEqual(out["missingBalances"], [{"periodIndex": 1, "field": "payablesMinor"}])
        self.assertEqual(len(out["months"]), 1)
        self.assertEqual(out["months"][0]["cashBasisClosingCashMinor"], "-1")
        # The 1.0.0 accrual-basis forecast is unaffected by a missing balance.
        self.assertEqual(out["carveOut"], carve_out(_without_bridge(c)))

    def test_missing_opening_balance_blocks_every_month(self):
        c = hand_case()
        c["monthlyBridge"]["openingBalances"]["inventoryMinor"] = None
        c["monthlyBridge"]["periods"][2]["closingBalances"]["receivablesMinor"] = None
        out = carve_out_monthly_bridge(c)
        self.assertEqual(out["bridgeStatus"], "blocked_missing_balance")
        self.assertEqual(out["firstMissingPeriodIndex"], 0)
        self.assertEqual(out["missingBalances"], [{"periodIndex": None, "field": "inventoryMinor"},
                                                  {"periodIndex": 2, "field": "receivablesMinor"}])
        self.assertEqual(out["months"], [])
        self.assertIsNone(out["openingNetWorkingCapitalMinor"])

    def test_unmapped_ledger_line_blocks_the_bridge(self):
        c = hand_case()
        c["ledgerLines"].append({"id": "unknown", "kind": "cost", "perimeter": "unmapped",
                                 "poolId": None, "amountMinor": "5"})
        out = carve_out_monthly_bridge(c)
        self.assertEqual(out["bridgeStatus"], "blocked_carve_out")
        self.assertIsNone(out["months"])
        self.assertEqual(out["carveOut"]["computationStatus"], "blocked_unmapped_ledger")
        self.assertEqual(out["carveOut"]["unmappedLedgerIds"], ["unknown"])

    def test_zero_balances_are_not_missing(self):
        c = hand_case()
        c["monthlyBridge"]["periods"][0]["closingBalances"]["inventoryMinor"] = "0"
        out = carve_out_monthly_bridge(c)
        self.assertEqual(out["missingBalances"], [])
        self.assertEqual(out["months"][0]["workingCapital"]["changeMinor"], str(48 - 55))


class Refusals(unittest.TestCase):
    def _refuses(self, c, code, field):
        with self.assertRaises(NumericalError) as raised:
            carve_out_monthly_bridge(c)
        self.assertEqual((raised.exception.code, raised.exception.field), (code, field))

    def test_annual_frozen_periods_are_not_monthly(self):
        frozen = json.loads(OBSERVED.read_text())["cases"][0]["input"]
        bridge = {"openingBalances": _bal("0", "0", "0", "0"),
                  "periods": [{"endExclusive": "2027-01-01", "closingBalances": _bal("0", "0", "0", "0")}]}
        self._refuses({**frozen, "monthlyBridge": bridge}, "BRIDGE_PERIOD_NOT_MONTH", "periods")

    def test_mid_month_start_is_not_a_calendar_month(self):
        c = hand_case()
        c["separation"]["periods"][0]["startDate"] = "2026-02-02"
        c["separation"]["historicalPeriodEndExclusive"] = "2026-02-02"
        self._refuses(c, "BRIDGE_PERIOD_NOT_MONTH", "periods")

    def test_period_count_and_alignment(self):
        c = hand_case()
        c["monthlyBridge"]["periods"].pop()
        self._refuses(c, "BRIDGE_PERIOD_COUNT", "monthlyBridge.periods")
        c = hand_case()
        c["monthlyBridge"]["periods"][1]["endExclusive"] = "2026-03-31"
        self._refuses(c, "BRIDGE_PERIOD_ALIGNMENT", "monthlyBridge.periods")

    def test_balance_domain_and_fields(self):
        c = hand_case()
        c["monthlyBridge"]["periods"][0]["closingBalances"]["receivablesMinor"] = "-1"
        self._refuses(c, "NEGATIVE_DOMAIN", "receivablesMinor")
        c = hand_case()
        c["monthlyBridge"]["periods"][0]["closingBalances"]["receivablesMinor"] = 100
        self._refuses(c, "INVALID_AMOUNT", "receivablesMinor")
        c = hand_case()
        c["monthlyBridge"]["openingBalances"]["prepaidMinor"] = "0"
        self._refuses(c, "INPUT_FIELDS", "monthlyBridge.openingBalances")
        c = hand_case()
        del c["monthlyBridge"]
        self._refuses(c, "INPUT_FIELDS", "carveOut")

    def test_carve_out_refusals_pass_through_unchanged(self):
        c = hand_case()
        c["ledgerLines"].pop()  # removes the shared pool line
        self._refuses(c, "LEDGER_POOL_RECONCILIATION", "pools")
        c = hand_case()
        c["unmappedPolicy"] = "allocate_by_revenue"
        self._refuses(c, "UNMAPPED_POLICY", "unmappedPolicy")

    def test_input_is_not_mutated(self):
        c = hand_case()
        before = copy.deepcopy(c)
        carve_out_monthly_bridge(c)
        self.assertEqual(c, before)


if __name__ == "__main__":
    unittest.main()
