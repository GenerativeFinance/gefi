"""Rules of eight models that no quant-engine test checked before (#1236). Amounts are in minor units and worked out by hand.

The faults are in ci/financial-faults, in the files for GF-M07, GF-M26, GF-M28, GF-M29, GF-M30, GF-M43, GF-M44 and GF-M47.
"""
from copy import deepcopy
from datetime import date, timedelta
import json
from pathlib import Path
import unittest

from gefi_quant.carve_out import carve_out
from gefi_quant.cash import NumericalError
from gefi_quant.growth_equity import growth_equity
from gefi_quant.infrastructure import infrastructure
from gefi_quant.ipo import ipo
from gefi_quant.lease_buy import lease_vs_buy
from gefi_quant.liquidity_stress import liquidity_stress
from gefi_quant.purchase_allocation import purchase_allocation
from gefi_quant.renewable import renewable_v1_1
from test_liquidity_stress import asset, config, flow


def fixture(name, index=0):
    path = Path(__file__).with_name(f"{name}-fixtures.json")
    return deepcopy(json.loads(path.read_text())["cases"][index]["input"])


class Base(unittest.TestCase):
    def refused(self, code, change):
        c = self.build(); change(c)
        with self.assertRaises(NumericalError) as raised:
            self.run_model(c)
        self.assertEqual(raised.exception.code, code)

    def result(self, change=lambda c: None):
        c = self.build(); change(c)
        return self.run_model(c)


class LeaseBuy(Base):
    """One period of 365 days at 10%, with a lease payment of 110 and a purchase price of 100."""
    run_model, build = staticmethod(lease_vs_buy), staticmethod(lambda: fixture("lease-buy"))

    def test_only_the_stated_refund_comes_back(self):
        # Paid 50 now; 110 less a refund of 22 in a year is 88, worth 80 today.
        r = self.result(lambda c: c.update(leaseDepositMinor="50", leaseDepositRefundMinor="22"))
        self.assertEqual(r["leasePresentCostMinor"], "130")

    def test_costs_round_half_to_even(self):
        # At 100% a period, 3 next period is worth 1.5, which rounds to 2, and 5 is worth 2.5, which also rounds to 2.
        for later in ("3", "5"):
            def change(c):
                c.update(discountRatePpmPerPeriod=1_000_000, purchaseCostMinor="0")
                c["periods"][0].update(leasePaymentMinor=later, buyMaintenanceMinor=later)
            r = self.result(change)
            self.assertEqual((r["leasePresentCostMinor"], r["buyPresentCostMinor"]), ("2", "2"), later)

    def test_termination_terms(self):
        self.refused("REPLACEMENT_REQUIRES_TERMINATION", lambda c: c["periods"][0].update(replacementServiceMinor="1"))
        self.refused("LEASE_DEPOSIT_OR_TERMINATION_TERMS", lambda c: c.update(terminationFeeMinor="1"))
        for index in (0, 2):
            self.refused("INVALID_INTEGER", lambda c: c.update(terminationPeriodIndex=index))
        stopped = fixture("lease-buy", 2)  # two periods, terminated after the first
        stopped["periods"][1]["leaseMaintenanceMinor"] = "1"
        self.refused("LEASE_PAYMENTS_AFTER_TERMINATION", lambda c: (c.clear(), c.update(stopped)))

    def test_limits(self):
        def daily(count):
            def change(c):
                c.update(periodDays=1, periods=[{**c["periods"][0], "date": (date(2026, 1, 1) + timedelta(days=d)).isoformat()} for d in range(1, count + 1)])
            return change
        self.assertEqual(len(self.result(daily(120))["cashFlows"]), 121)
        self.refused("PERIOD_LIMIT", daily(121))
        self.assertEqual(len(self.result(lambda c: c.update(residualScenariosMinor=["0"] * 30))["residualSensitivities"]), 30)
        self.refused("SENSITIVITY_LIMIT", lambda c: c.update(residualScenariosMinor=["0"] * 31))
        self.refused("INVALID_INTEGER", lambda c: c.update(periodDays=0))
        self.refused("DATE_RANGE", lambda c: c.update(valuationDate="9999-12-31"))


class PurchaseAllocation(Base):
    """One asset worth 100 over three months, a debt of 20 and deferred tax of 10, so net assets are 70."""
    run_model, build = staticmethod(purchase_allocation), staticmethod(lambda: fixture("purchase-allocation"))

    def test_a_price_equal_to_net_assets_is_not_a_bargain(self):
        r = self.result(lambda c: c.update(cashConsiderationMinor="70", stockFairValueMinor="0", contingentFairValueMinor="0"))
        self.assertEqual((r["signedResidualMinor"], r["goodwillMinor"], r["computationStatus"]), ("0", "0", "computed_provisional"))

    def test_a_missing_liability_value_blocks_the_result(self):
        r = self.result(lambda c: c["liabilities"][0].update(fairValueMinor=None))
        self.assertEqual((r["unresolvedValuationIds"], r["goodwillMinor"], r["computationStatus"]), (["debt"], None, "blocked_unresolved_valuations"))

    def test_no_charge_after_a_one_month_life(self):
        r = self.result(lambda c: c["assets"][0].update(usefulLifeMonths=1))
        self.assertEqual(r["amortizationByMonthMinor"], ["100", "0", "0"])

    def test_refusals_and_limits(self):
        for key in ("assets", "liabilities"):
            self.refused("DUPLICATE_ALLOCATION_ITEM", lambda c: c[key].append(dict(c[key][0])))
        self.refused("DUPLICATE_ALLOCATION_ITEM", lambda c: c["liabilities"][0].update(id="technology"))
        self.refused("NEGATIVE_DOMAIN", lambda c: c["assets"][0].update(taxBaseMinor="-1"))
        self.refused("PPA_POLICY_DATE", lambda c: c.update(amortizationStartDate="2025-12-01"))
        self.refused("PPA_POLICY_DATE", lambda c: c.update(measurementPolicy="us_gaap"))
        self.assertEqual(len(self.result(lambda c: c.update(horizonMonths=600))["amortizationByMonthMinor"]), 600)
        self.refused("INVALID_INTEGER", lambda c: c.update(horizonMonths=601))
        self.result(lambda c: c["assets"][0].update(usefulLifeMonths=600))
        self.refused("INVALID_INTEGER", lambda c: c["assets"][0].update(usefulLifeMonths=601))
        def debts(count):
            return lambda c: c.update(liabilities=[{"id": f"d{i}", "fairValueMinor": "0"} for i in range(count)])
        self.assertEqual(self.result(debts(100))["netIdentifiableAssetsMinor"], "90")
        self.refused("PPA_ITEM_LIMIT", debts(101))


class LiquidityStress(Base):
    """Free cash 100 and restricted cash 40 on 28 February 2024; the horizon ends before 3 March."""
    run_model, build = staticmethod(liquidity_stress), staticmethod(config)

    @staticmethod
    def scenario(**values):
        return lambda c: c["scenario"].update(values)

    @staticmethod
    def flows(*rows, **values):
        return lambda c: c.update(flows=list(rows), **values)

    def test_stress_never_improves_the_position(self):
        for values in ({"inflowMultiplier": "1.1"}, {"outflowMultiplier": "0.9"}, {"outflowMultiplier": "10.1"}, {"collateralHaircut": "1.1"}):
            self.refused("STRESS_COEFFICIENT", self.scenario(**values))
        for values in ({"inflowMultiplier": "0"}, {"outflowMultiplier": "10"}, {"collateralHaircut": "1"}):
            self.result(self.scenario(**values))

    def test_collateral_is_stressed_delayed_and_cut_off_at_the_end(self):
        # 100 less a 20% haircut is 80, halved by the inflow stress to 40; 29 February plus one day is 1 March.
        def change(delay):
            def apply(c):
                c.update(flows=[], collateral=[asset()])
                c["scenario"].update(collateralHaircut="0.2", inflowMultiplier="0.5", inflowDelayDays=delay)
            return apply
        r = self.result(change(1))
        row = r["collateral"][0]
        self.assertEqual((row["proceedsMinor"], row["cashDate"], row["state"], r["closingFreeMinor"]), ("40", "2024-03-01", "monetized_once", "140"))
        r = self.result(change(3))  # 3 March is outside the horizon
        self.assertEqual((r["collateral"][0]["cashDate"], r["collateral"][0]["state"], r["closingFreeMinor"]), ("2024-03-03", "after_horizon", "100"))

    def test_collateral_terms(self):
        def with_asset(**values):
            return lambda c: c.update(collateral=[{**asset(), **values}])
        self.refused("COLLATERAL_CONTEXT", with_asset(currency="EUR"))
        self.refused("COLLATERAL_CONTEXT", with_asset(pledged=0))
        self.refused("COLLATERAL_MATURITY_POLICY", with_asset(maturityDate="2024-03-01"))
        self.refused("COLLATERAL_MATURITY_POLICY", with_asset(maturityDate="2024-02-01", monetizationDate="2024-02-27"))
        def shared(kind):
            return lambda c: c.update(collateral=[asset()], flows=[{**flow("x", kind, 5), "sourceId": "bond-principal"}])
        self.refused("DUPLICATE_COLLATERAL_CAPACITY", shared("inflow"))
        self.assertEqual(self.result(shared("outflow"))["closingFreeMinor"], "195")

    def test_flow_terms(self):
        self.refused("FLOW_CONTEXT", self.flows({**flow("x", "inflow", 5), "currency": "EUR"}))
        self.refused("RESTRICTED_RELEASE_ACCOUNT", self.flows(flow("x", "release_restricted", 5)))
        self.refused("FLOW_BEFORE_START", self.flows(flow("x", "outflow", 5, "2024-02-27")))
        self.assertEqual(self.result(self.flows(flow("x", "outflow", 5, "2024-02-28")))["periods"][0]["free"]["closingMinor"], "95")

    def test_a_release_is_not_stressed_and_waits_for_outflows(self):
        release = flow("r", "release_restricted", 40, account="restricted")
        def doubled(c):
            c.update(flows=[release]); c["scenario"]["outflowMultiplier"] = "2"
        r = self.result(doubled)
        self.assertEqual((r["closingFreeMinor"], r["closingRestrictedMinor"]), ("140", "0"))
        terms = {"openingCashMinor": "0", "settlementOrder": "outflows_before_inflows"}
        r = self.result(self.flows(flow("bill", "outflow", 40), release, **terms))
        self.assertEqual((r["firstUnmetObligation"]["id"], r["firstUnmetObligation"]["gapMinor"]), ("bill", "40"))
        r = self.result(self.flows(flow("bill", "outflow", 40), release, openingCashMinor="0"))
        self.assertIsNone(r["firstUnmetObligation"])

    def test_scheduled_free_outflows_leave_out_restricted_ones(self):
        r = self.result(self.flows(flow("a", "outflow", 20), flow("b", "outflow", 10, account="restricted")))
        day = r["periods"][1]
        self.assertEqual((day["scheduledFreeOutflowsMinor"], day["contractualCoverageRatio"]), ("20", {"numerator": "5", "denominator": "1"}))

    def test_limits(self):
        def horizon(end):
            return lambda c: c.update(flows=[], horizonEndExclusive=end)
        self.assertEqual(self.result(horizon("2034-03-07"))["daysCovered"], 3660)
        self.refused("HORIZON_RANGE", horizon("2034-03-08"))
        self.refused("HORIZON_RANGE", horizon("2024-02-28"))
        rows = [flow(f"f{i}", "inflow", 0) for i in range(1001)]
        self.result(self.flows(*rows[:1000]))
        self.refused("EVENT_LIMIT", self.flows(*rows))
        assets = [{**asset(), "id": f"a{i}", "fundingSourceId": f"s{i}", "faceMinor": "0"} for i in range(101)]
        self.result(self.flows(collateral=assets[:100]))
        self.refused("EVENT_LIMIT", self.flows(collateral=assets))
        self.refused("INVALID_INTEGER", self.scenario(inflowDelayDays=3661))
        def last_days(c):
            c.update(asOfDate="9999-12-01", horizonEndExclusive="9999-12-31", flows=[flow("x", "inflow", 1, "9999-12-30")])
            c["scenario"]["inflowDelayDays"] = 2
        self.refused("DATE_RANGE", last_days)


class CarveOut(Base):
    """Ledger: parent 600 and 300, separated company 400 and 200, shared IT cost 100."""
    run_model, build = staticmethod(carve_out), staticmethod(lambda: fixture("carve-out"))

    @staticmethod
    def line(identity="x", kind="cost", perimeter="parent", pool=None, amount="0"):
        return {"id": identity, "kind": kind, "perimeter": perimeter, "poolId": pool, "amountMinor": amount}

    def test_ledger_lines_are_classified(self):
        # Every added line is for nothing, so only the named rule can refuse it.
        for code, line in (
            ("DUPLICATE_LEDGER_LINE", self.line("pr", "revenue")),
            ("LEDGER_CLASSIFICATION", self.line(kind="asset")),
            ("UNMAPPED_POOL", self.line(perimeter="unmapped", pool="it")),
            ("SHARED_LEDGER_POOL", self.line(kind="revenue", perimeter="shared", pool="it")),
            ("SHARED_LEDGER_POOL", self.line(perimeter="shared", pool="hr")),
            ("SHARED_LEDGER_POOL", self.line(perimeter="shared", pool=["it"])),
            ("DIRECT_LINE_SHARED_POOL", self.line(pool="it")),
        ):
            with self.subTest(line=line):
                self.refused(code, lambda c: c["ledgerLines"].append(line))
        self.refused("UNMAPPED_POLICY", lambda c: c.update(unmappedPolicy="ignore"))

    def test_split_lines_add_up(self):
        whole = self.result()
        def split(c):
            for i, part in ((0, "250"), (1, "150"), (4, "40")):
                row = c["ledgerLines"][i]
                rest = str(int(row["amountMinor"]) - int(part)); row["amountMinor"] = part
                c["ledgerLines"].append({**row, "id": row["id"] + "2", "amountMinor": rest})
        self.assertEqual(self.result(split), whole)

    def test_each_total_is_reconciled(self):
        for index, code in ((0, "LEDGER_PERIMETER_RECONCILIATION"), (1, "LEDGER_PERIMETER_RECONCILIATION"), (4, "LEDGER_POOL_RECONCILIATION")):
            for change in (-1, 1):
                def apply(c):
                    row = c["ledgerLines"][index]; row["amountMinor"] = str(int(row["amountMinor"]) + change)
                with self.subTest(index=index, change=change):
                    self.refused(code, apply)

    def test_dependencies_and_open_items(self):
        def dependency(**values):
            return lambda c: c["dependencies"].append({"id": "x", "kind": "staff", "status": "resolved", **values})
        for values in ({"id": "erp"}, {"kind": "building"}, {"status": "maybe"}):
            self.refused("DEPENDENCY_STATUS", dependency(**values))
        def gaps(c):
            c["dependencies"] += [{"id": i, "kind": "staff", "status": "unresolved"} for i in ("z", "a")]
            c["ledgerLines"] += [self.line(i, perimeter="unmapped") for i in ("z", "a")]
        r = self.result(gaps)
        self.assertEqual((r["unmappedLedgerIds"], r["unresolvedDependencyIds"], r["unresolvedDiligenceCount"]), (["a", "z"], ["a", "erp", "z"], 5))

    def test_limits(self):
        def lines(count):
            return lambda c: c["ledgerLines"].extend(self.line(f"n{i}") for i in range(count - 5))
        def dependencies(count):
            return lambda c: c.update(dependencies=[{"id": f"d{i}", "kind": "staff", "status": "resolved"} for i in range(count)])
        self.result(lines(10000)); self.result(dependencies(1000))
        self.refused("CARVE_OUT_LIMIT", lines(10001))
        self.refused("CARVE_OUT_LIMIT", dependencies(1001))
        self.refused("CARVE_OUT_LIMIT", lambda c: c.update(ledgerLines=[]))


class GrowthEquity(Base):
    """Twenty new units at 10 for a company with 100 units and cash of 50."""
    run_model, build = staticmethod(growth_equity), staticmethod(lambda: fixture("growth-equity"))

    def test_fees_equal_to_cash_can_be_paid(self):
        r = self.result(lambda c: c.update(issuerFeesMinor="250"))
        self.assertEqual((r["computationStatus"], r["issuerClosingCashMinor"], r["issuerFundingGapMinor"]), ("computed", "0", "0"))
        self.assertIsNotNone(r["exitWaterfall"])

    def test_refusals_and_limits(self):
        def held(days):
            return lambda c: c.update(entryDate="1950-01-01", exitDate=(date(1950, 1, 1) + timedelta(days=days)).isoformat())
        self.result(held(36600))
        self.refused("GROWTH_PERIOD_BASIS", held(36601))
        self.refused("GROWTH_PERIOD_BASIS", lambda c: c.update(capitalizationBasis="pre_conversion"))
        self.refused("GROWTH_SHARE_DOMAIN", lambda c: c.update(priceMinorPerUnit="0"))
        none = {"kind": "none", "preferenceMultiplePpm": 0, "participationCapMultiplePpm": None, "conversionRight": "not_applicable"}
        self.refused("GROWTH_SHARE_DOMAIN", lambda c: c.update(primaryUnits="0", primaryPreference=none))
        self.refused("NO_PRIMARY_PREFERENCE", lambda c: c.update(primaryUnits="0", secondaryUnits="20"))


class Ipo(Base):
    """100 existing shares; 23 new and 12 existing shares sold at 10 or 20 with a 7% fee."""
    run_model, build = staticmethod(ipo), staticmethod(lambda: fixture("ipo"))

    def test_cash_of_exactly_zero_is_enough(self):
        # 23 x 10 = 230, less 16 (7% is 16.1) and a fixed fee of 214.
        row = self.result(lambda c: c.update(issuerFixedFeesMinor="214"))["priceSensitivity"][0]
        self.assertEqual((row["issuerClosingCashMinor"], row["issuerFundingGapMinor"], row["computationStatus"]), ("0", "0", "computed"))

    def test_holders_may_sell_everything_but_not_nothing(self):
        r = self.result(lambda c: c.update(secondaryShares="98"))  # 98 and 2 extra
        self.assertEqual((r["retainedExistingShares"], r["lockup"]["retainedShares"]), ("0", "0"))
        self.refused("IPO_SHARE_DOMAIN", lambda c: c.update({k: "0" for k in ("primaryShares", "secondaryShares", "extraPrimaryShares", "extraSecondaryShares")}))
        def no_holders(c):
            c.update(secondaryShares="0", extraSecondaryShares="0")
            for security in c["securities"]:
                security["units"] = "0"
        self.refused("IPO_SHARE_DOMAIN", no_holders)

    def test_refusals_and_limits(self):
        def lockup(days):
            return lambda c: c.update(lockupExpiryDate=(date(2026, 1, 1) + timedelta(days=days)).isoformat())
        self.result(lockup(0)); self.result(lockup(3660))
        for days in (-1, 3661):
            self.refused("IPO_TIMELINE_POLICY", lockup(days))
        self.refused("IPO_TIMELINE_POLICY", lambda c: c.update(overAllotmentPolicy="borrowed_shares"))
        self.refused("DUPLICATE_SECURITY", lambda c: c["securities"][1].update(id="common"))
        for prices in (["0", "10"], ["10", "10"]):
            self.refused("IPO_PRICE_ORDER", lambda c: c.update(pricePointsMinor=prices))
        self.result(lambda c: c.update(pricePointsMinor=[str(p) for p in range(1, 21)]))
        self.refused("IPO_PRICE_LIMIT", lambda c: c.update(pricePointsMinor=[str(p) for p in range(1, 22)]))
        def securities(count):
            return lambda c: c.update(securities=[{**c["securities"][0], "id": f"s{i}"} for i in range(count)])
        self.assertEqual(self.result(securities(100))["preOfferingCommonShares"], "6000")
        self.refused("IPO_SECURITY_LIMIT", securities(101))
        self.refused("INVALID_INTEGER", lambda c: c.update(underwritingFeePpm=1_000_001))


class Infrastructure(Base):
    """A year of construction, then two years with 30 trips a year at a capped tariff of 2."""
    run_model, build = staticmethod(infrastructure), staticmethod(lambda: fixture("infrastructure"))

    @staticmethod
    def drivers(**values):
        return lambda c: [d.update(values) for d in c["operatingDrivers"]]

    def test_revenue_is_rounded_once_and_half_to_even(self):
        # Half of one trip at 3 is 1.5, which rounds to 2.
        r = self.result(self.drivers(fullPeriodUnits="1", utilizationPpm=500_000, tariffCapMinorPerUnit=None))
        self.assertEqual([x["operatingRevenueMinor"] for x in r["operatingTimeline"]], ["0", "2", "2"])

    def test_a_cap_of_zero_is_a_cap(self):
        r = self.result(self.drivers(tariffCapMinorPerUnit="0"))
        self.assertEqual([(x["appliedTariffMinorPerUnit"], x["operatingRevenueMinor"]) for x in r["operatingTimeline"]], [("0", "0")] * 3)

    def test_compensation_is_shown_once_and_a_stopped_run_has_no_value(self):
        early = infrastructure(fixture("infrastructure", 2))
        self.assertEqual([x["terminationCompensationMinor"] for x in early["operatingTimeline"]], ["0", "40"])
        stopped = infrastructure(fixture("infrastructure", 1))  # the debt cannot be paid in the second year
        self.assertEqual((stopped["computationStatus"], stopped["projectNpvMinor"]), ("blocked_default_terms_required", None))

    def test_timeline(self):
        same = self.result(lambda c: c.update(terminationDate="2028-12-31"))
        self.assertEqual(same, self.result())
        for values in ({"terminationDate": "2029-01-01"}, {"completionDate": "2028-12-31"}, {"completionDate": "2029-01-01"}):
            self.refused("CONCESSION_TIMELINE", lambda c: c.update(values))
        self.refused("INCOMPLETE_CONCESSION_HORIZON", lambda c: c.update(concessionEndExclusive="2029-12-31"))

    def test_refusals_and_limits(self):
        self.refused("INFRASTRUCTURE_UNIT_POLICY", lambda c: c.update(pricingBasis="cpi_linked"))
        self.refused("INFRASTRUCTURE_UNIT_POLICY", lambda c: c.update(quantityUnit="mwh"))
        self.refused("INFRASTRUCTURE_DRIVER_COUNT", lambda c: c["operatingDrivers"].append(c["operatingDrivers"][0]))
        def long(c):
            c["operatingDrivers"] *= 41; c["project"]["periods"] *= 41
            del c["operatingDrivers"][121:], c["project"]["periods"][121:]
        self.refused("INFRASTRUCTURE_DRIVER_COUNT", long)
        self.refused("INVALID_INTEGER", self.drivers(utilizationPpm=1_000_001))


class Renewable(Base):
    """One megawatt through 2024, a leap year of 8,784 hours."""
    run_model, build = staticmethod(renewable_v1_1), staticmethod(lambda: fixture("renewable"))

    @staticmethod
    def interval(**values):
        return lambda c: c["intervals"][0].update(values)

    def test_settlement_is_rounded_once_and_half_to_even(self):
        # Three hours give 3 MWh. Half at 1 and half at 0 is 0.5 per MWh, so 1.5, which rounds to 2.
        r = self.result(self.interval(outageHours=8781, capacityFactorPpm=1_000_000, curtailmentPpm=0, contractPriceMinorPerMwh="1", merchantPriceMinorPerMwh="0"))
        self.assertEqual((r["generation"][0]["generationMwh"], r["generation"][0]["electricitySettlementMinor"]), ({"numerator": "3", "denominator": "1"}, "2"))

    def test_credit_cash_reaches_the_project(self):
        # 3,942 MWh at 4 is 15,768, and credits add 100.
        self.assertEqual(self.result()["projectFinance"]["periods"][0]["cfadsMinor"], "15868")

    def test_no_hours_before_operation(self):
        def later(c):
            c.update(commercialOperationDate="2026-01-01"); c["intervals"][0].update(outageHours=0, realizedCreditCashMinor="0")
        row = self.result(later)["generation"][0]
        self.assertEqual((row["activeHours"], row["electricitySettlementMinor"]), (0, "0"))

    def test_refusals_and_limits(self):
        for capacity in (0, 1_000_000_001):
            self.refused("INVALID_INTEGER", lambda c: c.update(capacityMilliMw=capacity))
        self.refused("INVALID_INTEGER", self.interval(contractSharePpm=1_000_001))
        self.refused("RENEWABLE_INTERVAL_LIMIT", lambda c: c["intervals"].append(c["intervals"][0]))
        def long(c):
            c["intervals"] *= 121; c["project"]["periods"] *= 121
        self.refused("RENEWABLE_INTERVAL_LIMIT", long)
        self.refused("RENEWABLE_INTERVAL_CONTEXT", lambda c: c["project"]["periods"][0].update(endExclusive="2025-01-02"))
        self.refused("RENEWABLE_INTERVAL_CONTEXT", lambda c: c["project"]["periods"][0].update(revenueMinor="1"))
        self.assertEqual(self.result(lambda c: c.update(commercialOperationDate="1924-01-01"))["generation"][0]["completedDegradationYears"], 100)
        self.refused("DEGRADATION_HORIZON", lambda c: c.update(commercialOperationDate="1923-01-01"))


if __name__ == "__main__":
    unittest.main()
