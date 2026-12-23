"""#157: GF-M45 cost-budget, debt-draw and financing-fee reconciliation for re-development-1.0.0.

The unit and inventory ledger is checked in test_re_development_unit_inventory.py. That file does not check the cash
side, and no retained case has a non-zero facility fee or reserve. These tests rebuild that side from the input alone:
- each month's cash cost is land + other + the phase costs; phase spend, budget variance and total cost add up;
- the operating cash handed to the debt schedule is collected cash - cash cost + equity;
- on a complete path, draws are fully repaid and developer profit = receipts - costs - interest paid - fees paid,
  final distribution + reserve = profit + equity;
- a hand case adds an arrangement fee and an undrawn-commitment fee, at exact minor units (ACT/360, half-even);
- an unpayable fee blocks the result and stays in the debt tail instead of disappearing;
- a draw still outstanding at the horizon leaves profit, distribution, MOIC and IRR null.

Pinned 1.0.0 convention, recorded not changed: reserve cash held at the forecast end is not distributed, so the final
distribution is short of profit + equity by the reserve. Whether a later version releases it is an owner decision.
"""
import copy
import json
from pathlib import Path
import sys
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parent))
from test_re_development_unit_inventory import retained_inputs, run  # noqa: E402
from gefi_quant.cash import NumericalError  # noqa: E402

HERE = Path(__file__).resolve().parent
REFERENCE = json.loads((HERE / "reference_studies/re-development-2026-12-04-inputs.json").read_text())["cases"][0]
assert REFERENCE["id"] == "reference-three-home-scheme"


def facility_total(out, key):
    return sum(int(f[key]) for p in out["debtSchedule"]["periods"] for f in p["facilities"])


class CostBudgetAndFinancingReconciliation(unittest.TestCase):
    def computed(self):
        cases = [(n, i, run(i)) for n, i in retained_inputs()]
        cases = [(n, i, o) for n, i, o in cases if not isinstance(o, NumericalError)]
        self.assertGreaterEqual(len(cases), 6)
        return cases

    def test_monthly_costs_phase_spend_and_budget_variance_reconcile_to_the_input(self):
        for name, inp, out in self.computed():
            with self.subTest(case=name):
                spent = {p["id"]: 0 for p in inp["phases"]}
                total = 0
                for month, row, period in zip(inp["months"], out["months"], out["debtSchedule"]["periods"]):
                    build = sum(int(z["amountMinor"]) for z in month["phaseCosts"])
                    for z in month["phaseCosts"]:
                        spent[z["phaseId"]] += int(z["amountMinor"])
                    cost = int(month["landCostMinor"]) + int(month["otherCashCostsMinor"]) + build
                    total += cost
                    self.assertEqual(row["cashCostMinor"], str(cost))
                    self.assertEqual(int(period["operatingCashFlowMinor"]),
                                     int(row["collectedCashMinor"]) - cost + int(month["equityContributionMinor"]))
                budgets = {p["id"]: int(p["constructionBudgetMinor"]) for p in inp["phases"]}
                self.assertEqual(out["phaseBudgets"], [
                    {"phaseId": k, "spentMinor": str(spent[k]), "budgetMinor": str(budgets[k]),
                     "varianceMinor": str(spent[k] - budgets[k])} for k in sorted(spent)])
                self.assertEqual(sum(int(r["cashCostMinor"]) for r in out["months"]),
                                 sum(int(m["landCostMinor"]) + int(m["otherCashCostsMinor"]) for m in inp["months"])
                                 + sum(spent.values()))
                self.assertEqual(total, sum(int(r["cashCostMinor"]) for r in out["months"]))

    def test_complete_paths_repay_every_draw_and_profit_equals_cash_less_financing(self):
        complete = 0
        for name, inp, out in self.computed():
            if out["realizationStatus"] != "complete":
                continue
            complete += 1
            with self.subTest(case=name):
                draws = facility_total(out, "drawMinor")
                repaid = facility_total(out, "mandatoryPrincipalPaidMinor") + facility_total(out, "sweepPrincipalPaidMinor")
                self.assertEqual(draws, repaid)
                self.assertEqual(out["debtTailMinor"], "0")
                receipts = sum(int(r["collectedCashMinor"]) for r in out["months"])
                costs = sum(int(r["cashCostMinor"]) for r in out["months"])
                financing = facility_total(out, "interestPaidMinor") + facility_total(out, "feesPaidMinor")
                equity = sum(int(m["equityContributionMinor"]) for m in inp["months"])
                self.assertEqual(int(out["developerProfitMinor"]), receipts - costs - financing)
                self.assertEqual(int(out["finalDistributionMinor"]) + int(inp["debt"]["reserveCashMinor"]),
                                 int(out["developerProfitMinor"]) + equity)
        self.assertGreaterEqual(complete, 4)

    def test_hand_arrangement_and_undrawn_commitment_fees(self):
        base = run(REFERENCE["input"])
        # Reference: 600,000 drawn in January at 7.2% ACT/360 -> interest 3,720 + 3,360 + 3,720 = 10,800.
        self.assertEqual(facility_total(base, "interestPaidMinor"), 10800)
        self.assertEqual((base["developerProfitMinor"], base["finalDistributionMinor"]), ("1219200", "1819200"))
        inp = copy.deepcopy(REFERENCE["input"])
        facility = inp["debt"]["facilities"][0]
        facility.update(commitmentMinor="800000", undrawnFeePpm=10_000)   # 200,000 undrawn at 1%/yr
        inp["debt"]["periods"][0]["actions"][0]["fixedFeeMinor"] = "6000"  # arrangement fee in January
        out = run(inp)
        accrued = [f["accruedFeesMinor"] for p in out["debtSchedule"]["periods"] for f in p["facilities"]]
        # 200,000 x 1% x 31/360 = 172.2 -> 172 (+6,000); x 28/360 = 155.6 -> 156; x 31/360 -> 172.
        self.assertEqual(accrued, ["6172", "156", "172"])
        self.assertEqual(facility_total(out, "feesPaidMinor"), 6500)
        self.assertEqual(facility_total(out, "interestPaidMinor"), 10800)   # interest is on drawn principal only
        self.assertEqual((out["developerProfitMinor"], out["finalDistributionMinor"]), ("1212700", "1812700"))
        # Peak equity need is in January, when the 6,172 of fees are paid: 523,720 + 6,172.
        self.assertEqual((base["peakEquityNeedAtScheduledServiceMinor"], out["peakEquityNeedAtScheduledServiceMinor"]),
                         ("523720", "529892"))

    def test_an_unpayable_fee_blocks_the_result_and_stays_in_the_debt_tail(self):
        inp = copy.deepcopy(REFERENCE["input"])
        inp["debt"]["periods"][0]["actions"][0]["fixedFeeMinor"] = "100000"  # January has only 80,000 of cash
        out = run(inp)
        self.assertEqual((out["computationStatus"], out["equityNeedCoverage"]), ("blocked_funding", "partial_path_before_default"))
        first = out["debtSchedule"]["periods"][0]["facilities"][0]
        self.assertEqual((first["feesPaidMinor"], first["unpaidFeesMinor"], first["unpaidInterestMinor"]), ("80000", "20000", "3720"))
        self.assertEqual(out["debtTailMinor"], "623720")  # 600,000 principal + 3,720 interest + 20,000 fees
        for metric in ("developerProfitMinor", "finalDistributionMinor", "developerMoic", "developerIrr"):
            self.assertIsNone(out[metric], metric)

    def test_a_draw_still_outstanding_at_the_horizon_is_not_counted_as_profit(self):
        inp = copy.deepcopy(REFERENCE["input"])
        inp["debt"]["facilities"][0]["maturityDate"] = "2026-05-01"   # matures after the last month
        inp["debt"]["periods"][-1]["actions"][0]["scheduledPrincipalMinor"] = "0"
        out = run(inp)
        self.assertEqual((out["computationStatus"], out["unsoldUnits"], out["uncollectedContractMinor"]), ("computed", "0", "0"))
        self.assertEqual(out["debtTailMinor"], "600000")
        self.assertEqual(out["realizationStatus"], "incomplete_no_inventory_or_receivable_mark_assumed")
        for metric in ("developerProfitMinor", "finalDistributionMinor", "developerMoic", "developerIrr"):
            self.assertIsNone(out[metric], metric)

    def test_reserve_cash_at_the_forecast_end_is_not_distributed(self):
        inp = copy.deepcopy(REFERENCE["input"])
        inp["debt"]["reserveCashMinor"] = "50000"
        out = run(inp)
        self.assertEqual(out["realizationStatus"], "complete")
        self.assertEqual(out["debtSchedule"]["periods"][-1]["closingCashMinor"], "1819200")
        self.assertEqual((out["developerProfitMinor"], out["finalDistributionMinor"]), ("1219200", "1769200"))
        self.assertEqual(out["peakEquityNeedAtScheduledServiceMinor"], "573720")  # 523,720 + 50,000 held back


if __name__ == "__main__":
    unittest.main()
