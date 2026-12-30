"""What the engine versions that projects run refuse, and the last value that each limit still allows (#1236).

Every refusal is given with its code and its place, so that no other check can stand in for it. The amounts are worked
out by hand in the comments. The inputs start from the frozen studies of the same versions.
"""
import copy
import hashlib
import json
import math
import statistics
import unittest
from datetime import date, timedelta
from fractions import Fraction as F
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch

from gefi_quant import fund_cash_model as fund, fund_performance_101, mortgage_dated_path as mortgage, securitization_120, strategy_joint_lots as joint
from gefi_quant.breakout_freshness import breakout_signals_with_freshness
from gefi_quant.capital_budgeting_101 import capital_budget
from gefi_quant.cash import NumericalError
from gefi_quant.commodity_flow_110 import estimate_observed_flows
from gefi_quant.filing_sentiment_110 import analyse_filing
from gefi_quant.macro_signal_120 import macro_signal
from gefi_quant.pairs_financing_110 import Sums, decide, dickey_fuller, engle_granger, finance, pairs_financing, rounded_hedge, signed_root, spread_of, text
from gefi_quant.trade_doc_120 import reconcile_documents
from gefi_quant.vendor_risk_120 import assess_vendors
from gefi_quant.vendor_risk_coverage import assess_vendors_with_coverage
from gefi_quant.yield_curve_forecast import curve_forecast
from test_capital_budgeting_integrity import config as budget_config, project
from test_fund_cash_model import config as fund_config
from test_mortgage_dated_path import months
from test_strategy_joint_lots import config as joint_config
from test_yield_curve import curve
from test_yield_curve_forecast import config as curve_config, flat

STUDIES = Path(__file__).parent / "reference_studies"


def study(name, case=0):
    return json.loads((STUDIES / f"{name}-inputs.json").read_text())["cases"][case]["input"]


def changed(data, *changes):
    """A copy of the input with (path, value) pairs replaced."""
    data = copy.deepcopy(data)
    for path, value in changes:
        *way, last = [int(part) if part.isdigit() else part for part in path.split(".")]
        place = data
        for part in way:
            place = place[part]
        if isinstance(place, list) and last == len(place):
            place.append(value)
        else:
            place[last] = value
    return data


def hash_of(data):
    return hashlib.sha256(json.dumps(data, sort_keys=True, separators=(",", ":")).encode()).hexdigest()


class Limits(unittest.TestCase):
    def refused(self, run, data, code, field):
        with self.assertRaises(NumericalError) as caught:
            run(data)
        self.assertEqual((caught.exception.code, caught.exception.field), (code, field))

    def refusals(self, run, base, table):
        for path, value, code, field in table:
            with self.subTest(path=path, value=str(value)[:60]):
                self.refused(run, changed(base, (path, value)), code, field)

    def allowed(self, run, base, table):
        for path, value in table:
            with self.subTest(path=path, value=str(value)[:60]):
                run(changed(base, (path, value)))


class Breakout(Limits):
    BASE = study("breakout-freshness-2026-12-28")

    def test_only_an_old_price_gives_a_warning(self):
        day_after = changed(self.BASE, ("decisionDate", "2025-03-07"))
        for limit, status, warnings in ((1, "fresh", []), (0, "stale", ["stale_source_observation"])):
            result = breakout_signals_with_freshness({**day_after, "maxAgeDays": limit})
            self.assertEqual((result["dataFreshness"]["status"], result["warnings"]), (status, warnings))

    def test_the_longest_age(self):
        self.allowed(breakout_signals_with_freshness, self.BASE, [("maxAgeDays", 3660)])
        self.refusals(breakout_signals_with_freshness, self.BASE, [("maxAgeDays", 3661, "INVALID_INTEGER", "maxAgeDays")])


    def test_the_result_names_this_version_and_its_own_input(self):
        result = breakout_signals_with_freshness(self.BASE)
        self.assertEqual(result["modelVersion"], "breakout-1.1.0")
        self.assertEqual(result["configurationSha256"], hash_of(self.BASE))


class CapitalBudgeting(Limits):
    def test_a_wrong_amount_of_the_selection_is_stated(self):
        # Project a costs 10 of the 20. A selection that reports 11 is off by 1.
        data = budget_config([project("a", 10, [-10, 22])], 20)
        right = capital_budget(data)
        with patch("gefi_quant.capital_budgeting_101.allocate", lambda config: {**copy.deepcopy(right), "committedCapitalMinor": "11"}):
            self.assertEqual((right["capitalResidualMinor"], capital_budget(data)["capitalResidualMinor"]), ("0", "1"))


class FundPerformance(Limits):
    def test_a_rate_that_misses_the_tolerance_is_not_given(self):
        # -100 today and +110 in 365 days: 10% is exact, 9% leaves 0.917 and 11% leaves -0.900.
        dates = [{"date": "2025-01-01", "netAmountMinor": "-100"}, {"date": "2026-01-01", "netAmountMinor": "110"}]
        irr = {"status": "unique", "annualRate": "0", "npvResidualMinor": "0"}
        for low, high, tolerance, rate in (("0.1", "0.11", "0", "0.1"), ("0.09", "0.1", "0", "0.1"), ("0.09", "0.11", "0.5", None), ("0.09", "0.11", "0.95", "0.11")):
            found = fund_performance_101._decimal_irr({**irr, "lowerAnnualRate": low, "upperAnnualRate": high, "npvAbsoluteToleranceMinor": tolerance}, dates)
            with self.subTest(low=low, high=high, tolerance=tolerance):
                self.assertEqual((found["annualRate"], found["status"]), (rate, "unique" if rate else "inconclusive"))


class TradeDocuments(Limits):
    BASE = study("trade-doc-recon-120-2026-12-28")

    def test_an_input_of_another_shape_is_refused_and_does_not_fail(self):
        for data in (None, [], "text", {}, {"documents": []}, *(changed(self.BASE, change) for change in (
                ("documents", None), ("documents", {"0": 1}), ("documents.0", None), ("documents.0", "text"), ("documents.0.fields", None),
                ("documents.0.fields", 3), ("documents.0.fields.0", None), ("documents.0.fields.0.field", []), ("documents.0.fields.0.rawValue", 5)))):
            with self.subTest(data=str(data)[:60]), self.assertRaises(NumericalError):
                reconcile_documents(data)


    def test_an_answer_with_a_doubtful_number_belongs_to_the_input_that_was_sent(self):
        data = changed(self.BASE, ("documents.0.fields.2.rawValue", "0,500 KG"))
        result = reconcile_documents(data)
        self.assertEqual(result["configurationSha256"], hash_of(data))
        self.assertIn("0,500", result["rules"]["zeroGroup"])


class VendorRisk(Limits):
    def test_a_vendor_without_any_other_action_is_reviewed_and_not_only_monitored(self):
        base = study("vendor-risk-120-2026-12-28")
        rows = [{"id": f"{vendor}-{part}", "vendorId": vendor, "component": part, "observedOn": "2026-06-01", "receivedOn": "2026-06-02", "riskScore": "0.1", "source": "made-up"} for vendor in ("alpha", "beta") for part in ("financial", "cyber")]
        data = changed(base, ("evidence", rows), ("incidents", []), ("incidentCoverage", [{"vendorId": vendor, "source": "feed", "coveredFrom": "2025-01-01", "coveredThrough": "2026-06-30"} for vendor in ("alpha", "beta")]),
                       ("vendors.0.legalName", "O'Brien"), ("vendors.1.legalName", "O\u2019Brien"), ("vendors.2.approvalStatus", "pending"), ("vendors.0.annualSpendMinor", "300000"))
        actions = lambda result: [row["actions"] for row in result["vendors"]]
        self.assertEqual(actions(assess_vendors_with_coverage(data)), [["monitor"]] * 2)
        self.assertEqual(actions(assess_vendors(data)), [["identity_review"]] * 2)
        self.assertEqual(assess_vendors(data)["reviewQueue"], ["alpha", "beta"])


class Filing(Limits):
    BASE = study("filing-language-110-2026-12-28")

    def test_the_number_of_filings_and_the_words_looked_at(self):
        before = self.BASE["previousFilings"][0]
        many = [{**before, "id": f"old-{i}"} for i in range(51)]
        self.allowed(analyse_filing, self.BASE, [("negationWindow", 0), ("negationWindow", 10), ("previousFilings", many[:50])])
        self.refusals(analyse_filing, self.BASE, [("negationWindow", 11, "INVALID_INTEGER", "negationWindow"), ("negationWindow", -1, "INVALID_INTEGER", "negationWindow"),
                                                  ("previousFilings", many, "ROW_LIMIT", "previousFilings")])

    def test_each_section_counts_its_own_sentences(self):
        # One section with one sentence of rising sales, one that cannot be read, and one with two sentences.
        text = ["Sales rose.", "", "We expect gains. It may fall."]
        sections = [{"id": f"s{i}", "title": "Made-up section", "text": body} for i, body in enumerate(text)]
        result = analyse_filing(changed(self.BASE, ("filing.sections", sections)))
        self.assertEqual([row.get("spans") for row in result["sections"]], [1, None, 4])
        self.assertEqual(result["measurementStatus"], "measured")
        self.assertEqual(result["aggregates"]["sourceCoverage"], "1.000000000000", "every letter lies in a section that was measured")

    def test_the_longer_of_two_terms_counts(self):
        data = changed(self.BASE, ("filing.sections.0.text", "This is a record loss."), ("lexicon.categories.positive", ["record"]), ("lexicon.categories.negative", ["record loss"]))
        counts = analyse_filing(data)["aggregates"]["termCounts"]
        self.assertEqual((counts["positive"], counts["negative"]), (0, 1))


class YieldCurve(Limits):
    def test_the_ranges(self):
        base = curve_config()
        self.allowed(curve_forecast, base, [("horizonMonths", 120), ("lambdaPerMonth", "0.001"), ("lambdaPerMonth", "1"), ("minHistory", 2), ("intervalLevel", "0.99")])
        self.refusals(curve_forecast, base, [
            *(("horizonMonths", value, "INVALID_INTEGER", "horizonMonths") for value in (0, 121)),
            *(("minHistory", value, "INVALID_INTEGER", "minHistory") for value in (1, 241)),
            ("minHistory", 240, "INSUFFICIENT_HISTORY", "curves"),
            *(("lambdaPerMonth", value, "DECIMAL_RANGE", "lambdaPerMonth") for value in ("0.0009999", "1.0001")),
            *(("intervalLevel", value, "DECIMAL_RANGE", "intervalLevel") for value in ("0.4999", "0.99005", "1")),
            ("curves", [base["curves"][0]] * 241, "ROW_LIMIT", "curves"), ("curves", base["curves"][:2], "ROW_LIMIT", "curves")])

    def test_rates_at_the_ends_of_the_range_are_forecast(self):
        # Three equal flat curves: the forecast is the same rate.
        for rate, stated in (("100", "100.000000000000"), ("-20", "-20.000000000000")):
            result = curve_forecast(curve_config(flat([rate] * 3), minHistory=2))
            self.assertEqual({point["forecastRatePercent"] for point in result["points"]}, {stated})
            self.assertEqual(result["originPublishedAt"], "2024-03-28T21:00:00Z")
            # One earlier forecast has its outcome. At a level of one half, the smallest of one error is enough.
            self.assertEqual((result["interval"]["maturedErrors"], result["interval"]["status"]), (1, "available"))
        # A rise of 10 a month goes on to 110, and a fall of 3 a month to -22.
        for rates in (["70", "80", "90", "100"], ["-10", "-13", "-16", "-19"]):
            self.refused(curve_forecast, curve_config(flat(rates), minHistory=2), "FORECAST_OUT_OF_DOMAIN", "tenorMonths.12")
        for rate in ("100.01", "-20.01"):
            with self.assertRaises(NumericalError):
                curve_forecast(curve_config(flat([rate] * 3), minHistory=2))

    def test_the_last_year(self):
        history = [curve(["1"] * 4, period=f"9999-{month:02d}") for month in (1, 2, 3)]
        data = curve_config(history, minHistory=2, informationCutoff="9999-12-31T00:00:00Z")
        self.assertEqual(curve_forecast({**data, "horizonMonths": 9})["targetPeriod"], "9999-12")
        self.refused(curve_forecast, {**data, "horizonMonths": 10}, "DATE_RANGE", "horizonMonths")


class CommodityFlow(Limits):
    BASE = study("commodity-flow-110-2026-12-28")

    def test_refusals(self):
        base, (first, customs) = self.BASE, self.BASE["observations"][:2]
        again, lane = {**first, "recordId": "later", "revisionOf": first["recordId"], "receivedAt": "2026-01-20T00:00:00Z"}, base["corridors"][0]
        end, link = f"observations.{len(base['observations'])}", "REVISION_CHAIN"
        convert = {"cargoClass": "grain", "fromUnit": "tonnes", "toUnit": "tonnes", "sourceId": "made-up"}
        self.allowed(estimate_observed_flows, base, [(end, again), ("conversions", [{**convert, "factor": "1"}]), ("minCoverage", "1"), ("overlapToleranceHours", 0),
                                                     ("overlapToleranceHours", 240), ("observations.1.receivedAt", customs["arrivedAt"]), ("observations.0.quantity", "1000000000000"),
                                                     ("canonicalUnits", {**base["canonicalUnits"], **{f"cargo{i}": "tonnes" for i in range(18)}}),
                                                     ("corridors.0.loadPorts", [f"port{i}" for i in range(100)])])
        self.refusals(estimate_observed_flows, base, [
            ("canonicalUnits", {}, "INPUT_FIELDS", "canonicalUnits"), ("canonicalUnits", [], "INPUT_FIELDS", "canonicalUnits"),
            ("canonicalUnits", {f"cargo{i}": "tonnes" for i in range(21)}, "INPUT_FIELDS", "canonicalUnits"),
            ("conversions", [{**convert, "factor": "2"}], "CONVERSION_CONTRADICTS_DEFINITION", "conversions.0.factor"),
            ("corridors", [], "ROW_LIMIT", "corridors"), ("corridors", [lane] * 101, "ROW_LIMIT", "corridors"),
            ("corridors.0.loadPorts", [], "ROW_LIMIT", "corridors.0.loadPorts"), ("corridors.0.loadPorts", [f"port{i}" for i in range(101)], "ROW_LIMIT", "corridors.0.loadPorts"),
            ("corridors.1.id", lane["id"], "DUPLICATE_CORRIDOR", "corridors.1"), ("corridors.1.dischargePorts", ["Q"], "OVERLAPPING_CORRIDOR", "corridors.1"),
            (end, first, "DUPLICATE_RECORD", f"{end}.recordId"), ("observations.0.cargoClass", "coal", "UNDECLARED_CARGO_CLASS", "observations.0.cargoClass"),
            ("observations.0.arrivedAt", "2025-12-31T00:00:00Z", "VOYAGE_ORDER", "observations.0"),
            ("observations.1.receivedAt", "2026-01-05T23:59:59Z", "CUSTOMS_BEFORE_ARRIVAL", "observations.1.receivedAt"),
            ("observations.0.quantity", "1000000000000.1", "DECIMAL_RANGE", "observations.0.quantity"), ("observations.0.relativeError", "1.01", "DECIMAL_RANGE", "observations.0.relativeError"),
            (end, {**again, "revisionOf": "nobody"}, link, "later"), (end, {**again, "receivedAt": first["receivedAt"]}, link, "later"), (end, {**again, "vesselId": "ship-9"}, link, "later"),
            ("weeks", [], "ROW_LIMIT", "weeks"), ("weeks", ["2026-W02"] * 521, "ROW_LIMIT", "weeks"), ("weeks", ["2026-W02", "2026-W02"], "DUPLICATE_WEEK", "weeks"),
            ("minCoverage", "1.01", "DECIMAL_RANGE", "minCoverage"), ("coverage.0.fraction", "1.01", "DECIMAL_RANGE", "coverage.0.fraction"),
            ("overlapToleranceHours", 241, "INVALID_INTEGER", "overlapToleranceHours"),
            ("coverage.0.corridorId", "west", "COVERAGE_KEY", "coverage.0"), ("coverage.1.week", "2026-W02", "COVERAGE_KEY", "coverage.1"),
            ("coverage", [None] * 52001, "ROW_LIMIT", "coverage"), ("observations", [None] * 100001, "ROW_LIMIT", "observations")])

    def test_one_corridor_and_one_kind_of_cargo_are_enough(self):
        data = changed(self.BASE, ("canonicalUnits", {"grain": "tonnes"}), ("corridors", self.BASE["corridors"][:1]), ("coverage", self.BASE["coverage"][:1]),
                       ("observations", self.BASE["observations"][:1]), ("weeks", ["2026-W02"]))
        self.assertEqual([cell["estimate"] for cell in estimate_observed_flows(data)["cells"]], ["1000.000000000000"])

    def test_the_cells_do_not_follow_the_order_of_the_units(self):
        for units in ({"grain": "tonnes", "oil": "barrels"}, {"oil": "barrels", "grain": "tonnes"}):
            cells = estimate_observed_flows(changed(self.BASE, ("canonicalUnits", units)))["cells"]
            self.assertEqual([cell["cargoClass"] for cell in cells], ["grain", "oil"] * 4)


class Mortgage(Limits):
    BASE = study("mortgage-path-hand-2026-12-27")

    def path(self, count, index="100"):
        base = changed(self.BASE, ("loan.remainingTermMonths", max(count, 3)), ("loan.loanAgeMonths", 0), ("horizonMonths", count))
        for kind in ("default", "prepay"):
            base["model"][kind] = {"intercept": "-1", "age": "0", "ltv": "0", "incentive": "0"}
        base["scenario"]["months"] = months("2024-12", ["12"] * count, [index] * count)
        return base

    def test_refusals(self):
        run, long = mortgage.project_mortgage_path, self.path(480)
        self.refusals(run, self.BASE, [
            *(("loan.vintage", value, "INVALID_PERIOD", "loan.vintage") for value in (2016, "216", "20160")),
            *((f"loan.{key}", value, "NONPOSITIVE_DOMAIN", "loan.balanceMinor/propertyValueMinor") for key in ("balanceMinor", "propertyValueMinor") for value in ("0", "-1")),
            ("loan.noteRatePercent", "30.01", "DECIMAL_RANGE", "loan.noteRatePercent"),
            *(("loan.remainingTermMonths", value, "INVALID_INTEGER", "loan.remainingTermMonths") for value in (0, 481)),
            *(("loan.loanAgeMonths", value, "INVALID_INTEGER", "loan.loanAgeMonths") for value in (-1, 481)),
            ("scenario.baseHousePriceIndex", "1000000.1", "DECIMAL_RANGE", "scenario.baseHousePriceIndex"), ("scenario.baseHousePriceIndex", "0", "NONPOSITIVE_DOMAIN", "scenario.baseHousePriceIndex"),
            ("scenario.months.1.housePriceIndex", "0", "NONPOSITIVE_DOMAIN", "scenario.months.1.housePriceIndex"),
            ("scenario.months.1.housePriceIndex", "1000000.1", "DECIMAL_RANGE", "scenario.months.1.housePriceIndex"),
            *(("scenario.months.1.marketRatePercent", value, "DECIMAL_RANGE", "scenario.months.1.marketRatePercent") for value in ("-15.1", "40.1")),
            ("scenario.months.0.month", "0000-12", "INVALID_PERIOD", "scenario.months.0.month"),
            ("scenario.months", long["scenario"]["months"] + [{}], "ROW_LIMIT", "scenario.months"), ("scenario.months", [], "ROW_LIMIT", "scenario.months"),
            ("horizonMonths", 481, "INVALID_INTEGER", "horizonMonths"), ("horizonMonths", 0, "INVALID_INTEGER", "horizonMonths")])

    def test_the_last_allowed_values(self):
        short = self.path(3)
        self.allowed(mortgage.project_mortgage_path, short, [
            ("loan.balanceMinor", "1"), ("loan.propertyValueMinor", "1"), ("loan.noteRatePercent", "30"), ("loan.loanAgeMonths", 480), ("scenario.baseHousePriceIndex", "1000000"),
            ("scenario.months.1.housePriceIndex", "1000000"), ("scenario.months.1.marketRatePercent", "-15"), ("scenario.months.1.marketRatePercent", "40")])
        self.allowed(mortgage.project_mortgage_path, self.path(1), [("loan.remainingTermMonths", 1)])

    def test_the_longest_path(self):
        result = mortgage.project_mortgage_path(self.path(480))
        self.assertEqual((result["scenario"]["firstMonth"], result["scenario"]["lastMonth"], len(result["periods"])), ("2024-12", "2064-11", 480))

    def test_a_home_without_value(self):
        # 100000 times 0.000004 is 0.4 minor units, which is posted as nothing; 0.00001 leaves one minor unit.
        self.refused(mortgage.project_mortgage_path, self.path(1, "0.0004"), "NONPOSITIVE_DOMAIN", "period.1.propertyValue")
        self.assertEqual(mortgage.project_mortgage_path(self.path(1, "0.001"))["periods"][0]["propertyValueMinor"], "1")

    def test_more_events_than_loans_are_refused(self):
        with patch.object(mortgage, "grid", lambda value: F(3, 5)):
            self.refused(mortgage.project_mortgage_path, self.path(1), "PROBABILITY_MASS", "period.1")


class JointLots(Limits):
    def test_refusals(self):
        run, base, big = joint.construct_joint_lots, joint_config(), 10 ** 9
        self.refusals(run, base, [
            ("construction.requestedAssurance", "proof_required", "ASSURANCE_POLICY", "construction.requestedAssurance"),
            ("construction.portfolio", [], "JOINT_ASSET_LIMIT", "construction.portfolio.positions"), ("construction.portfolio.positions", [], "JOINT_ASSET_LIMIT", "construction.portfolio.positions"),
            *(("construction.portfolio.positions.0.currentShares", str(value), "JOINT_SHARE_DOMAIN", "construction.portfolio.positions.currentShares") for value in (big + 1, -big - 1)),
            *(("jointPolicy.maxJointCandidates", value, "INVALID_INTEGER", "jointPolicy.maxJointCandidates") for value in (0, 20001)),
            *(("jointPolicy.maxTradeShares.B", str(value), "JOINT_LIQUIDITY_DOMAIN", "jointPolicy.maxTradeShares") for value in (-1, big + 1))])
        self.allowed(run, base, [("jointPolicy.maxTradeShares.B", str(big)), ("jointPolicy.maxTradeShares", {"A": "0", "B": "0"})])
        self.assertEqual(run(changed(base, ("jointPolicy.maxJointCandidates", 1)))["reason"], "JOINT_CANDIDATE_LIMIT")

    def test_hand_worked_portfolio_and_what_each_limit_leaves(self):
        # One share is 1% of the capital. A earns 0.1% per share, costs 0.04% and adds at most 0.032% risk: buy up to its limit of 40%.
        # B earns 0.02% and costs 0.04%: only the 5% it must have. 10 and 2 shares are held, so 33 are bought for a fee of 0.04 * 3300 = 132.
        data = changed(joint_config(), ("construction.constraints", {"lower": {"A": "0.05", "B": "0.05"}, "upper": {"A": "0.4", "B": "0.4"}, "maxGross": "0.7", "minNet": "0.2", "maxNet": "0.8"}),
                       ("construction.portfolio.positions.0.currentShares", "10"), ("construction.portfolio.positions.1.currentShares", "2"), ("jointPolicy.minPostCostCashMinor", "100"))
        result = joint.construct_joint_lots(data)
        value = lambda row: F(int(row["numerator"]), int(row["denominator"]))
        self.assertEqual([(row["targetShares"], row["tradeShares"], value(row["finalWeight"]), value(row["targetExposureMinor"]), value(row["deltaFromCurrentWeight"])) for row in result["targets"]],
                         [(40, 30, F("0.4"), 4000, F("0.3")), (5, 3, F("0.05"), 500, F("0.03"))])
        slack = result["constraints"]["residuals"]
        self.assertEqual({key: value(row) for key, row in slack.items() if key != "byAsset"},
                         {"grossSlack": F("0.15"), "netLowerSlack": F("0.25"), "netUpperSlack": F("0.35"), "turnoverSlack": F("0.835"), "postCostCashSlackMinor": 5268, "budgetIdentityResidualMinor": 0})
        self.assertEqual([(row["assetId"], value(row["lowerSlack"]), value(row["upperSlack"]), row["liquiditySlackShares"]) for row in slack["byAsset"]], [("A", F("0.35"), 0, 70), ("B", 0, F("0.35"), 97)])
        self.assertEqual({key: value(result["objective"][key]) for key in ("expectedAlpha", "annualisedVariance", "riskTerm", "costTerm", "net", "oneWayTurnover", "preCostCashMinor", "postCostCashMinor")},
                         {"expectedAlpha": F("0.041"), "annualisedVariance": F("0.0065"), "riskTerm": F("0.0065"), "costTerm": F("0.0132"), "net": F("0.0213"), "oneWayTurnover": F("0.165"),
                          "preCostCashMinor": 5500, "postCostCashMinor": 5368})
        self.assertEqual((value(result["grossBudget"]), value(result["costs"]["costChargedMinor"]), value(result["constraints"]["costChargedMinor"])), (F("0.6"), 132, 0))
        self.assertEqual([(row["status"], row["excludedPositionPolicy"]) for row in result["signalEligibility"]], [("eligible", None)] * 2)
        self.assertEqual([(row["firstLot"], row["lastLot"], row["includeHeld"], row["count"]) for row in result["search"]["domainByAsset"]], [("5", "40", False, "36")] * 2)

        # With 45 shares held, 5 have to be sold: 95 of the 100 allowed shares are left.
        sold = joint.construct_joint_lots(changed(data, ("construction.portfolio.positions.0.currentShares", "45")))
        self.assertEqual((sold["targets"][0]["tradeShares"], sold["constraints"]["residuals"]["byAsset"][0]["liquiditySlackShares"]), (-5, 95))

    def test_the_lower_of_the_two_gross_limits_holds(self):
        for target, most in (("0.3", "0.9"), ("0.9", "0.3")):
            data = changed(joint_config(), ("construction.targetGross", target), ("construction.constraints.maxGross", most), ("construction.constraints.minNet", "0"))
            result = joint.construct_joint_lots(data)
            self.assertEqual([row["targetShares"] for row in result["targets"]], [30, 0])
            self.assertEqual(result["constraints"]["residuals"]["grossSlack"], {"numerator": "0", "denominator": "1"})

    def test_a_signal_of_the_last_allowed_day_and_a_frozen_position_at_its_limits(self):
        base = changed(joint_config(), ("construction.constraints.minNet", "0"), ("construction.portfolio.positions.0.currentShares", "20"))
        for as_of, bounds, status, count in (("2039-12-28", ("0", "0.5"), "eligible", "51"), ("2039-12-27", ("0", "0.5"), "stale_signal", "1"), ("2039-12-27", ("0.2", "0.5"), "stale_signal", "1"),
                                             ("2039-12-27", ("0", "0.2"), "stale_signal", "1"), ("2039-12-27", ("0.21", "0.5"), "stale_signal", "0"), ("2039-12-27", ("0", "0.19"), "stale_signal", "0")):
            result = joint.construct_joint_lots(changed(base, ("construction.signals.0.asOf", as_of), ("construction.constraints.lower.A", bounds[0]), ("construction.constraints.upper.A", bounds[1])))
            with self.subTest(as_of=as_of, bounds=bounds):
                row, domain = result["signalEligibility"][0], result["search"]["domainByAsset"][0]
                self.assertEqual((row["status"], row["excludedPositionPolicy"]), (status, None if status == "eligible" else "freeze_current_no_trade"))
                self.assertEqual((domain["count"], domain["includeHeld"]), (count, status != "eligible" and count == "1"))
                self.assertEqual((domain["firstLot"], domain["lastLot"]), ("0", "50") if status == "eligible" else (None, None))
                if count == "0":
                    self.assertEqual((result["reason"], result["constraints"]["costChargedMinor"]), ("NO_FEASIBLE_DECLARED_GRID_POINT", {"numerator": "0", "denominator": "1"}))

    def test_an_odd_number_of_shares_may_stay_at_a_limit(self):
        base = changed(joint_config(), ("construction.constraints.minNet", "0"), ("construction.portfolio.positions.0.currentShares", "15"), ("construction.portfolio.positions.0.lotSize", 10))
        for lower, upper, kept in (("0.15", "0.5", True), ("0", "0.15", True), ("0.16", "0.5", False), ("0", "0.14", False)):
            result = joint.construct_joint_lots(changed(base, ("construction.constraints.lower.A", lower), ("construction.constraints.upper.A", upper)))
            self.assertEqual(result["search"]["domainByAsset"][0]["includeHeld"], kept, (lower, upper))

    def test_no_portfolio_within_the_limits(self):
        # The most that can be invested is 60%, but 65% is asked for.
        result = joint.construct_joint_lots(changed(joint_config(), ("construction.constraints.minNet", "0.65"), ("construction.constraints.maxNet", "0.7")))
        self.assertEqual((result["reason"], result["constraints"]["costChargedMinor"]), ("NO_FEASIBLE_DECLARED_GRID_POINT", {"numerator": "0", "denominator": "1"}))

    def test_very_large_lots(self):
        # One lot of a billion shares at 1 is the whole capital. Two lots are outside the share limit, on either side.
        big = 10 ** 9
        for held, lower, upper, reason in ((big, "0", "2", "JOINT_TARGET_SHARE_DOMAIN"), (-big, "-2", "0", "JOINT_TARGET_SHARE_DOMAIN"), (0, "-1", "1", None)):
            data = changed(joint_config(), ("construction.portfolio.navMinor", str(big)), ("construction.constraints.lower.A", lower), ("construction.constraints.upper.A", upper),
                           ("construction.constraints.upper.B", "0"), ("construction.constraints.minNet", "-3"), ("construction.constraints.maxNet", "3"), ("construction.constraints.maxGross", "3"), ("construction.targetGross", "3"),
                           ("jointPolicy.maxTradeShares.A", str(big)), ("construction.portfolio.positions.0", {"assetId": "A", "priceMinor": "1", "lotSize": big, "currentShares": str(held)}),
                           ("jointPolicy.minPostCostCashMinor", str(-10 * big)))
            with self.subTest(held=held):
                self.assertEqual(joint.construct_joint_lots(data)["reason"], reason)


class FundCash(Limits):
    def long(self, count, investors=1):
        """`count` periods of ten days without cash, and one purchase of 1."""
        base, start, step = fund_config(), date(2025, 1, 1), timedelta(10)
        row = {**base["plan"]["periods"][0], "ordinaryCallMinor": "0"}
        base["plan"]["periods"] = [{**row, "startDate": str(start + i * step), "endExclusive": str(start + (i + 1) * step)} for i in range(count)]
        end = str(start + count * step)
        base["plan"].update(investmentPeriodEndExclusive=end, recyclingEndExclusive=end, lps=[{"id": f"LP-{i}", "commitmentMinor": "100", "callFulfillmentPpm": 1_000_000} for i in range(investors)])
        base.update(postingDates=[str(start + i * step) for i in range(count)], minimumLiquidityMinor=["0"] * count)
        base["feeTerms"]["amountsMinor"], base["valuation"]["date"] = ["0"] * count, end
        base["investmentDetails"][0]["amountMinor"] = "1"
        return base

    @staticmethod
    def timed(base, investments=((0, "1"),), distributions=((0, "1"),), **changes):
        delays = lambda rows: [{"delayPeriods": delay, "weight": weight} for delay, weight in rows]
        return {**copy.deepcopy(base), "mode": "seeded_timing", "timing": {"seed": "1", "scenarioCount": 1, "investmentDelays": delays(investments), "distributionDelays": delays(distributions), "quantiles": ["0.5"], **changes}}

    def test_refusals(self):
        base, first = fund_config(), fund_config()["investmentDetails"][0]
        rate = changed(base, ("feeTerms.method", "original_commitment_ACT365F"), ("feeTerms.annualRatePpm", 1_000_000), ("feeTerms.amountsMinor", None))
        self.refusals(fund.fund_cash_model, base, [
            ("mode", "guess", "SCENARIO_MODE", "mode"), ("plan.periods", [], "PERIOD_LIMIT", "periods"), ("plan.periods", {}, "PERIOD_LIMIT", "periods"),
            ("plan.lps", [], "LP_PERIOD_WORK_LIMIT", "plan"), ("plan.lps", {}, "LP_PERIOD_WORK_LIMIT", "plan"),
            *((key, value, "PERIOD_ALIGNMENT", key) for key in ("postingDates", "minimumLiquidityMinor") for value in (None, base[key][:1], base[key] + base[key][:1])),
            ("feeTerms.amountsMinor", ["500"], "CONTRADICTORY_FEE_TERMS", "feeTerms"), ("feeTerms.amountsMinor", None, "CONTRADICTORY_FEE_TERMS", "feeTerms"),
            ("feeTerms.annualRatePpm", 1, "CONTRADICTORY_FEE_TERMS", "feeTerms"), ("feeTerms.method", "guess", "FEE_POLICY", "feeTerms.method"),
            ("investmentDetails", None, "INVESTMENT_DETAIL_LIMIT", "investmentDetails"), ("investmentDetails", [first] * 1001, "INVESTMENT_DETAIL_LIMIT", "investmentDetails"),
            ("investmentDetails.1", first, "DUPLICATE_INVESTMENT", "initial-A"), ("investmentDetails.1", {**first, "id": "again"}, "DUPLICATE_INITIAL_INVESTMENT", "A"),
            ("investmentDetails.0.periodIndex", 2, "INVALID_INTEGER", "periodIndex"), ("investmentDetails.0.amountMinor", "0", "INVESTMENT_TERMS", "initial-A"),
            ("investmentDetails.0.recycledMinor", "10001", "INVESTMENT_TERMS", "initial-A"), ("investmentDetails.0.kind", "other", "INVESTMENT_KIND", "initial-A"),
            ("timing", {}, "TIMING_NOT_APPLICABLE", "timing")])
        self.refusals(fund.fund_cash_model, rate, [("feeTerms.amountsMinor", ["500", "500"], "CONTRADICTORY_FEE_TERMS", "amountsMinor"),
                                                   *(("feeTerms.annualRatePpm", value, "INVALID_INTEGER", "annualRatePpm") for value in (-1, 1_000_001))])
        self.allowed(fund.fund_cash_model, rate, [("feeTerms.annualRatePpm", 1_000_000), ("feeTerms.annualRatePpm", 0)])

    def test_the_largest_plans(self):
        for count, investors, code in ((120, 1, None), (121, 1, "PERIOD_LIMIT"), (20, 100, None), (1, 101, "LP_PERIOD_WORK_LIMIT"), (21, 96, "LP_PERIOD_WORK_LIMIT"), (87, 23, "LP_PERIOD_WORK_LIMIT")):
            data = self.long(count, investors)
            with self.subTest(count=count, investors=investors):
                if code:
                    self.refused(fund.fund_cash_model, data, code, "periods" if code == "PERIOD_LIMIT" else "plan")
                else:
                    self.assertEqual(len(fund.fund_cash_model(data)["cashFlowTable"]), count)
        data = self.long(1)
        data["investmentDetails"] += [{"id": f"more-{i}", "companyId": "A", "kind": "follow_on", "periodIndex": 0, "amountMinor": "1", "recycledMinor": "0"} for i in range(999)]
        self.assertEqual(fund.fund_cash_model(data)["cashFlowTable"][0]["investmentsMinor"], "1000")

    def test_the_largest_result(self):
        self.assertEqual(fund.MAX_OUTPUT_BYTES, 3_500_000)
        size = len(json.dumps(fund.fund_cash_model(fund_config()), sort_keys=True, separators=(",", ":")).encode())
        with patch.object(fund, "MAX_OUTPUT_BYTES", size):
            fund.fund_cash_model(fund_config())
        with patch.object(fund, "MAX_OUTPUT_BYTES", size - 1):
            self.refused(fund.fund_cash_model, fund_config(), "FUND_OUTPUT_LIMIT", "result")

    def test_the_limits_of_the_draws(self):
        base = self.timed(fund_config())
        self.refusals(fund.fund_cash_model, base, [
            *(("timing.seed", value, "INVALID_SEED", "timing.seed") for value in (1, "01", "")), ("timing.seed", str(2 ** 63), "INVALID_INTEGER", "timing.seed"),
            *(("timing.scenarioCount", value, "INVALID_INTEGER", "scenarioCount") for value in (0, 33)),
            ("timing.quantiles", None, "QUANTILES", "timing.quantiles"), ("timing.quantiles", ["0.5"] * 11, "QUANTILES", "timing.quantiles")])
        self.allowed(fund.fund_cash_model, base, [("timing.seed", "0"), ("timing.seed", str(2 ** 63 - 1)), ("timing.scenarioCount", 32), ("timing.quantiles", [f"0.{i}" for i in range(1, 10)] + ["1"])])
        self.refused(fund.fund_cash_model, self.timed(self.long(79), scenarioCount=19), "SCENARIO_PERIOD_WORK_LIMIT", "timing")
        self.assertEqual(fund.fund_cash_model(self.timed(self.long(100), scenarioCount=15))["timing"]["scenarioCount"], 15)

    def test_hand_worked_plan_of_three_years(self):
        # Year 1: 10700 called, 10000 invested, fee 500: 200 left. Year 2: 12000 back, fee 500, 11650 paid out: 50 left. Year 3: 1000 back, fee 500: 550 left.
        base = fund_config()
        base["plan"]["periods"].append({**base["plan"]["periods"][1], "startDate": "2027-01-01", "endExclusive": "2028-01-01", "portfolioDistributionsMinor": "1000", "lpDistributionsMinor": "0"})
        base["plan"].update(investmentPeriodEndExclusive="2028-01-01", recyclingEndExclusive="2028-01-01")
        base["plan"]["periods"][0]["ordinaryCallMinor"], base["plan"]["periods"][1]["lpDistributionsMinor"] = "10700", "11650"
        base["feeTerms"]["amountsMinor"].append("500")
        base.update(postingDates=["2025-01-01", "2026-01-01", "2027-01-01"], minimumLiquidityMinor=["0", "100", "600"])
        base["valuation"].update(date="2028-01-01", portfolioNavMinor="2500", otherAssetsMinor="400", accruedLiabilitiesMinor="300", accruedCarryMinor="150")
        result = fund.fund_cash_model(base)
        self.assertEqual([(row["closingCashMinor"], row["fundingGapMinor"], row["grossPortfolioNetCashMinor"], row["lpNetCashMinor"]) for row in result["cashFlowTable"]],
                         [("200", "0", "-10000", "-10700"), ("50", "50", "12000", "11650"), ("550", "50", "1000", "0")])
        self.assertEqual({key: result["liquidity"][key] for key in ("minClosingCashMinor", "endingCashMinor", "maxFundingGapMinor", "firstFundingGapDate")},
                         {"minClosingCashMinor": "50", "endingCashMinor": "550", "maxFundingGapMinor": "50", "firstFundingGapDate": "2027-01-01"})
        # 2500 + 400 + 550 - 300 - 150 = 3000
        bridge = result["navBridge"]
        self.assertEqual((bridge["closingFundCashMinor"], bridge["netAssetValueMinor"], bridge["residualMinor"], bridge["status"]), ("550", "3000", "0", "computed"))
        gross, net = result["returns"]["gross"], result["returns"]["net"]
        for found, value in ((gross["tvpi"], F(15500, 10000)), (gross["moic"], F(15500, 10000)), (net["tvpi"], F(14650, 10700)), (net["moic"], F(14650, 10700)), (net["rvpi"], F(3000, 10700))):
            self.assertEqual((found["status"], F(int(found["numerator"]), int(found["denominator"]))), ("finite", value))
        self.assertEqual([row["netAmountMinor"] for row in net["cashDates"]], ["-10700", "11650", "0", "3000"])
        self.assertIsNone(fund.fund_cash_model(changed(base, ("minimumLiquidityMinor", ["0"] * 3)))["liquidity"]["firstFundingGapDate"])
        # 3001 more of liabilities: one below zero, so nothing is stated about what the investors' share is worth. Exactly zero is a value.
        for more, nav, status in ((3000, "0", "computed"), (3001, "-1", "negative_nav_requires_liability_allocation")):
            result = fund.fund_cash_model(changed(base, ("valuation.accruedLiabilitiesMinor", str(300 + more))))
            net = result["returns"]["net"]
            with self.subTest(nav=nav):
                self.assertEqual((result["navBridge"]["netAssetValueMinor"], result["navBridge"]["status"], result["navBridge"]["residualMinor"]), (nav, status, "0"))
                self.assertEqual({net[key]["status"] for key in ("rvpi", "tvpi", "moic")}, {"finite" if nav == "0" else "unavailable"})
                self.assertEqual(net["dpi"]["status"], "finite")
                self.assertEqual("2028-01-01" in {row["date"] for row in net["cashDates"]}, nav == "0")

    def test_investors_who_pay_half_of_a_call(self):
        row = fund.fund_cash_model(changed(fund_config(), ("plan.lps.0.callFulfillmentPpm", 500_000)))["cashFlowTable"][0]
        self.assertEqual((row["ordinaryCallMinor"], row["paidCallsMinor"], row["lpNetCashMinor"], row["closingCashMinor"]), ("10500", "5250", "-5250", "-5250"))

    def test_a_rounded_fee_states_the_difference(self):
        # 2% of 100000 for 366 days of a 365-day year is 2005 and 35/73; 2005 is posted.
        data = changed(fund_config(), ("feeTerms.method", "original_commitment_ACT365F"), ("feeTerms.annualRatePpm", 20000), ("feeTerms.amountsMinor", None), ("plan.periods.0.endExclusive", "2026-01-02"),
                       ("plan.periods.1.startDate", "2026-01-02"), ("postingDates.1", "2026-01-02"))
        self.assertEqual((fee := fund.fund_cash_model(data)["fees"][0])["postedMinor"], "2005")
        self.assertEqual(fee["roundingDeltaMinor"], {"numerator": "-35", "denominator": "73"})

    def test_which_draws_can_be_carried_out(self):
        later = {"id": "later", "companyId": "A", "kind": "follow_on", "periodIndex": 0, "amountMinor": "100", "recycledMinor": "0"}
        same = changed(fund_config(), ("investmentDetails.1", later))
        result = fund.fund_cash_model(self.timed(same, scenarioCount=3))
        self.assertEqual([row["status"] for row in result["scenarios"]], ["computed"] * 3, "a second purchase in the period of the first one")
        self.assertEqual((result["timing"]["feasibleScenarioCount"], result["timing"]["infeasibleScenarioCount"], result["timing"]["liquidityDispersion"]["status"]), (3, 0, "computed"))
        self.assertEqual([row["plannedCallDate"] for row in result["timing"]["callDateDistributions"]], ["2025-01-01"])
        # Both purchases move behind the last period, in either order: neither is made, so their order does not matter.
        behind = self.timed(changed(fund_config(), ("investmentDetails.1", {**later, "periodIndex": 1})), investments=((1, "0.5"), (3, "0.5")), scenarioCount=32)
        rows = [row for row in fund.fund_cash_model(behind)["scenarios"] if row["sampledDelayPeriods"][:2] == [3, 1]]
        self.assertTrue(rows)
        self.assertEqual({row["status"] for row in rows}, {"computed"})

    def test_a_draw_that_the_plan_refuses(self):
        # The second purchase uses money that is kept from the sale of year 2. When the sale moves behind the end, that money is missing.
        base = changed(fund_config(), ("plan.recyclingLimitMinor", "3000"), ("plan.periods.1.lpDistributionsMinor", "5000"), ("plan.periods.1.retainedForRecyclingMinor", "6000"),
                       ("investmentDetails.1", {"id": "later", "companyId": "A", "kind": "follow_on", "periodIndex": 1, "amountMinor": "3000", "recycledMinor": "3000"}))
        result = fund.fund_cash_model(self.timed(base, distributions=((1, "1"),), scenarioCount=2))
        self.assertEqual([row["status"] for row in result["scenarios"]], ["infeasible_shifted_plan"] * 2)
        self.assertNotIn(result["scenarios"][0]["errorCode"], (None, "FOLLOW_ON_BEFORE_INITIAL"))
        self.assertEqual((result["timing"]["infeasibleScenarioCount"], result["timing"]["liquidityDispersion"]), (2, {"status": "unavailable_no_feasible_scenarios", "scenarioCount": 0}))


class MacroSignal(Limits):
    BASE = study("macro-signal-120-2026-12-28")

    def test_refusals(self):
        base, big = self.BASE, "1000000.1"
        series, release, consensus, event = base["series"][0], base["releases"][0], base["consensus"][0], base["events"][0]
        returns, last = event["forwardReturns"], len(base["releases"])
        self.refusals(macro_signal, base, [
            *((key, value, code, key) for key, code, most in (("series", "SERIES_COUNT", 50), ("releases", "RELEASE_COUNT", 5000), ("assets", "ASSET_COUNT", 50), ("events", "EVENT_COUNT", 2000))
              for value in ([], None, {}, (base[key] * (most + 1))[:most + 1])),
            *(("series.0.sign", value, "SERIES_SIGN", "series.sign") for value in (0, 2, True, 1.0, "1")), ("series.0.scale", "0", "VALUE_RANGE", "series.scale"),
            ("series.2", series, "DUPLICATE_ID", "series.id"), ("releases.0.series", "sales", "UNKNOWN_SERIES", "releases.series"),
            (f"releases.{last}", {**release, "value": "9"}, "DUPLICATE_VINTAGE", "releases"), ("consensus", {}, "INPUT_FIELDS", "consensus"),
            (f"consensus.{len(base['consensus'])}", consensus, "DUPLICATE_CONSENSUS", "consensus"),
            ("assets.1.id", "dollar", "ASSET_EXPOSURES", "assets"), ("assets.0.exposures", [], "ASSET_EXPOSURES", "assets"), ("assets.0.exposures", {"rates": "1"}, "ASSET_EXPOSURES", "assets"),
            *(("assets.0.exposures.inflation", value, "VALUE_RANGE", "assets.exposures") for value in ("100.1", "-100.1")),
            *(("events.1", {**event, "id": "next", "signalOn": day, "tradeOn": trade}, "EVENTS_NOT_CHRONOLOGICAL", "events.signalOn") for day, trade in (("2025-02-14", "2025-02-15"), ("2025-02-13", "2025-02-14"))),
            *(("events.0.tradeOn", day, "TRADE_LAG_MISMATCH", "events.tradeOn") for day in ("2025-02-14", "2025-02-16")),
            ("events.0.forwardReturns", [], "RETURN_ASSETS", "events.forwardReturns"), ("events.0.forwardReturns", {"dollar": "0"}, "RETURN_ASSETS", "events.forwardReturns"),
            *(("events.0.forwardReturns", {**returns, "dollar": value}, "VALUE_RANGE", "events.forwardReturns") for value in ("-1.1", "10.1")),
            *(("policy.tradeLagDays", value, "INVALID_INTEGER", "policy.tradeLagDays") for value in (-1, 91)), *(("policy.maxStalenessDays", value, "INVALID_INTEGER", "policy.maxStalenessDays") for value in (-1, 401)),
            *((f"policy.{key}", value, "VALUE_RANGE", f"policy.{key}") for key in ("positionScale", "maxGrossPosition") for value in ("0", "100.1", "-1")),
            *(("policy.costPerUnitTurnover", value, "VALUE_RANGE", "policy.costPerUnitTurnover") for value in ("-0.1", "0.101")),
            ("baselines.unchangedExposure", [], "BASELINE_EXPOSURE", "baselines.unchangedExposure"), ("baselines.unchangedExposure", {"dollar": "1"}, "BASELINE_EXPOSURE", "baselines.unchangedExposure"),
            *(("baselines.unchangedExposure.dollar", value, "VALUE_RANGE", "baselines.unchangedExposure") for value in ("100.1", "-100.1")),
            *(("baselines.simpleSurpriseSeries", value, "UNKNOWN_SERIES", "baselines.simpleSurpriseSeries") for value in ("sales", None, []))])
        # The number type itself ends at a million, so a larger one never reaches the range of these three.
        self.refusals(macro_signal, base, [(path, big, "DECIMAL_RANGE", field) for path, field in (("series.0.scale", "series.scale"), ("releases.0.value", "releases.value"), ("consensus.0.value", "consensus.value"))])

    def test_the_last_allowed_values(self):
        event = self.BASE["events"][0]
        self.allowed(macro_signal, self.BASE, [
            ("series.0.scale", "1000000"), ("releases.0.value", "1000000"), ("releases.0.value", "-1000000"), ("consensus.0.value", "-1000000"), ("consensus.0.value", "1000000"),
            ("releases.2.publishedOn", "2025-03-11"), ("consensus", []), ("policy.maxStalenessDays", 0), ("policy.maxStalenessDays", 400), ("policy.positionScale", "100"), ("policy.maxGrossPosition", "100"),
            ("policy.costPerUnitTurnover", "0"), ("policy.costPerUnitTurnover", "0.1"), ("assets.0.exposures.inflation", "100"), ("assets.0.exposures.inflation", "-100"),
            ("baselines.unchangedExposure.dollar", "100"), ("baselines.unchangedExposure.dollar", "-100"), ("events.0.forwardReturns.dollar", "-1"), ("events.0.forwardReturns.dollar", "10")])
        for lag, trade in ((0, "2025-02-14"), (90, "2025-05-15")):
            macro_signal(changed(self.BASE, ("policy.tradeLagDays", lag), ("events", [{**event, "tradeOn": trade}])))
        # A number that comes out on the first day of its own month is accepted, and is 44 days old at the event: left out.
        early = changed(self.BASE, ("releases.0.publishedOn", "2025-01-01"), ("consensus.0.snapshotOn", "2024-12-31"))
        self.assertEqual(macro_signal(early)["events"][0]["inputsUsed"], macro_signal(self.BASE)["events"][0]["inputsUsed"][1:])

    def test_the_longest_lists(self):
        names = [f"a{i}" for i in range(50)]
        wide = changed(self.BASE, ("series", [{"id": f"s{i}", "theme": "inflation", "sign": 1, "scale": "1"} for i in range(50)]), ("releases", [{"series": "s0", "period": "2000-01", "value": "1", "publishedOn": "2000-02-01"}]),
                       ("consensus", []), ("assets", [{"id": name, "exposures": {}} for name in names]), ("baselines", {"unchangedExposure": dict.fromkeys(names, "0"), "simpleSurpriseSeries": "s0"}),
                       ("events", [{**self.BASE["events"][0], "forwardReturns": dict.fromkeys(names, "0")}]))
        self.assertEqual(len(macro_signal(wide)["events"][0]["positions"]), 50)
        start = date(2000, 2, 1)
        long = changed(self.BASE, ("releases", [{"series": "prices", "period": "2000-01", "value": "1", "publishedOn": str(start + timedelta(i))} for i in range(5000)]), ("consensus", []),
                       ("events", [{**self.BASE["events"][0], "id": f"e{i}", "signalOn": str(start + timedelta(i)), "tradeOn": str(start + timedelta(i + 1))} for i in range(2000)]))
        self.assertEqual(macro_signal(long)["summary"]["events"], 2000)


class Securitization(Limits):
    BASE = study("securitization-120-2026-12-27")

    def test_the_pool(self):
        run = securitization_120.model_securitization
        self.refusals(run, self.BASE, [("pool", None, "POOL_KIND", "pool.kind"), ("pool", [], "POOL_KIND", "pool.kind"), ("pool", {}, "POOL_KIND", "pool.kind"), ("pool.kind", "guess", "POOL_KIND", "pool.kind"),
                                       ("tranches.1.openingBalanceMinor", "30001", "NOTES_EXCEED_COLLATERAL", "tranches")])
        self.allowed(run, self.BASE, [("tranches.1.openingBalanceMinor", "30000")])

    def test_when_a_yearly_rate_gives_back_the_price(self):
        # One year at 100%: a price of a billion comes back as two billion. One unit in a billion may be missing or too much, two may not.
        price, start, later = 10 ** 9, date(2025, 1, 1), "2026-01-01"
        for change, answer in ((0, True), (1, True), (-1, True), (2, False), (-2, False), (-price, False)):
            for rate, factor in (("0", 1), ("1", 2)):
                with self.subTest(change=change, rate=rate):
                    self.assertEqual(securitization_120._reproduces(rate, price, start, [(later, (price + change) * factor)]), answer)
        self.assertFalse(securitization_120._reproduces("-1", price, start, [(later, price)]))


class PairsFinancing(Limits):
    BASE = study("pairs-financing-110-2026-12-27")

    def longer(self, bars, evaluated=5):
        """The first prices again and again."""
        data = copy.deepcopy(self.BASE)
        repeat = lambda values: (values * (bars // len(values) + 1))[:bars]
        for leg in ("y", "x"):
            data["signal"][leg] = repeat(data["signal"][leg])
            data["terms"][leg] = {key: repeat(values) for key, values in data["terms"][leg].items()}
        data["signal"]["evaluation"] = {"start": bars - evaluated, "end": bars}
        return data

    def test_refusals(self):
        base, signal = self.BASE, self.BASE["signal"]
        control = {"id": "made-up", "y": signal["y"], "x": signal["x"]}
        many = {**control, "y": ["1"] * 10_000, "x": ["1"] * 10_000}
        self.refusals(pairs_financing, base, [
            *(("currency", value, "INVALID_CURRENCY", "currency") for value in ("usd", None, "USDX")), ("priceConvention", "raw", "PRICE_CONVENTION", "priceConvention"),
            ("signal.requestedAssurance", "proof_required", "SIGNAL_ASSURANCE", "signal.requestedAssurance"),
            *((f"signal.{leg}", value, "SERIES_LENGTH", f"signal.{leg}") for leg in ("y", "x") for value in (None, signal[leg][:9], ["1"] * 10_001)),
            ("signal.x", signal["x"] + ["9"], "SERIES_DIMENSION", "signal.x"), ("signal.formation.end", 7, "EVALUATION_BEFORE_FORMATION_END", "signal.evaluation"),
            *(("signal.lookbackBars", value, "INVALID_INTEGER", "signal.lookbackBars") for value in (4, 1001)), ("signal.lookbackBars", 7, "INSUFFICIENT_HISTORY", "signal.evaluation.start"),
            *((f"signal.thresholds.{key}", value, "VALUE_RANGE", f"signal.thresholds.{key}") for key, values in (("entryZ", ("0", "20.1")), ("exitZ", ("-0.1", "20.1")), ("stopZ", ("0", "100.1"))) for value in values),
            *((f"signal.thresholds.{key}", value, "THRESHOLD_ORDER", "signal.thresholds") for key, value in (("exitZ", "2"), ("stopZ", "2"), ("stopZ", "1"))),
            *(("signal.fillDelayBars", value, "INVALID_INTEGER", "signal.fillDelayBars") for value in (0, 21)), ("signal.fillDelayBars", 3, "EVALUATION_TOO_SHORT", "signal.evaluation"),
            *(("signal.costPerUnitGross", value, "VALUE_RANGE", "signal.costPerUnitGross") for value in ("-0.01", "0.101")), *(("signal.adfCriticalValue", value, "VALUE_RANGE", "signal.adfCriticalValue") for value in ("-20.1", "0.1")),
            ("signal.controlPairs", None, "CONTROL_COUNT", "signal.controlPairs"), ("signal.controlPairs", [control] * 101, "CONTROL_COUNT", "signal.controlPairs"),
            ("signal.controlPairs", [control] * 2, "DUPLICATE_CONTROL_ID", "signal.controlPairs.id"), ("signal.controlPairs", [{**control, "x": control["x"] + ["9"]}], "SERIES_DIMENSION", "signal.controlPairs"),
            ("signal.controlPairs", [{**many, "id": f"c{i}"} for i in range(10)] + [control], "REPLAY_WORK_BOUND", "signal.controlPairs"),
            *((f"terms.{leg}.borrowAvailable", value, "BORROW_AVAILABILITY", f"terms.{leg}.borrowAvailable") for leg in ("y", "x") for value in (None, [True] * 9, [True] * 9 + [1])),
            *((f"terms.{leg}.{rate}", value, "RATE_DIMENSION", f"terms.{leg}.{rate}") for leg in ("y", "x") for rate in ("borrowPerBar", "fundingPerBar") for value in (None, ["0"] * 9)),
            *((f"terms.x.{rate}.3", value, "VALUE_RANGE", f"terms.x.{rate}") for rate in ("borrowPerBar", "fundingPerBar") for value in ("-0.01", "0.101")),
            *(("slippageBps", value, "VALUE_RANGE", "slippageBps") for value in ("-1", "1000.1"))])

    def test_the_last_allowed_values(self):
        control = {"id": "made-up", "y": self.BASE["signal"]["y"], "x": self.BASE["signal"]["x"]}
        self.allowed(pairs_financing, self.BASE, [
            ("signal.lookbackBars", 5), ("signal.thresholds", {"entryZ": "20", "exitZ": "0", "stopZ": "100"}), ("signal.fillDelayBars", 1), ("signal.costPerUnitGross", "0"), ("signal.costPerUnitGross", "0.1"),
            ("signal.adfCriticalValue", "-20"), ("signal.adfCriticalValue", "0"), ("signal.controlPairs", [{**control, "id": f"c{i}"} for i in range(100)]), ("terms.x.borrowPerBar.3", "0"), ("terms.x.borrowPerBar.3", "0.1"),
            ("terms.x.fundingPerBar.3", "0.1"), ("slippageBps", "0"), ("slippageBps", "1000")])

    def test_the_longest_histories(self):
        self.assertEqual(len(pairs_financing(self.longer(2006, 2000))["rows"]), 2000)
        self.refused(pairs_financing, self.longer(2007, 2001), "EVALUATION_TOO_LONG", "signal.evaluation")
        self.assertEqual(pairs_financing(changed(self.longer(10_000, 30), ("signal.lookbackBars", 1000), ("signal.fillDelayBars", 20)))["rows"][0]["bar"], 9970)
        flat = {"y": ["1"] * 10_000, "x": ["1"] * 10_000}
        full = pairs_financing(changed(self.BASE, ("signal.controlPairs", [{**flat, "id": f"c{i}"} for i in range(10)])))
        self.assertEqual((len(full["falseDiscovery"]["controls"]), full["falseDiscovery"]["controlRejectionRate"]), (10, 0))

    def test_distances_exactly_at_the_limits(self):
        # The fit is supplied so that the distance is the gap itself: gap^2 * (4 - 2) / (4 * 1 * 1/2). Enter at 2, leave at 1, stop at 3.
        gaps = [2, 3, 2, 1, -2, 1, 1]
        sums = SimpleNamespace(fit=lambda start, end: {"vx": 1, "unexplained": F(1, 2), "cov": 1}, residual=lambda fit, t: gaps[t])
        decisions, schedule = decide(sums, 0, len(gaps), 4, 2, 1, 3, 1)
        self.assertEqual([row["action"] for row in decisions], ["enter_short_spread", "stop", "wait_after_stop", "none", "enter_long_spread", "exit"])
        self.assertEqual([row["zScore"] for row in decisions], [2, 3, 2, 1, -2, 1])
        self.assertEqual([(row["entryBar"], row["exitBar"], row["sign"], row["exitReason"]) for row in schedule], [(1, 2, -1, "stop"), (5, 6, 1, "exit")])

    def test_the_unit_root_statistic(self):
        # Levels 2 1 1 and moves -1 0 -1: 6, -3 and 2. The square of t is 9 * 2 / (6 * 2 - 9) = 6.
        self.assertEqual(dickey_fuller([2, 1, 1, 0]), (-3, 6))
        self.assertIsNone(dickey_fuller([2, 1, 0]))
        sums = Sums([5, 7, 6, 9], [1, 2, 3, 5])
        for square, rejected in ((F(4), False), (F(4001, 1000), True)):
            with patch("gefi_quant.pairs_financing_110.dickey_fuller", lambda values: (-1, square)):
                self.assertIs(engle_granger(sums, 0, 4, F(-2))["rejectsUnitRoot"], rejected)
        with patch("gefi_quant.pairs_financing_110.dickey_fuller", lambda values: (1, F(9))):
            self.assertIs(engle_granger(sums, 0, 4, F(-2))["rejectsUnitRoot"], False)

    def test_the_share_of_controls_that_are_rejected(self):
        # Around a line, the first control jumps from one side to the other and the second one walks away and back.
        line, side, walk = range(20, 40), [(-1) ** i * (3 + i % 3) for i in range(20)], [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 9, 8, 7, 6, 5, 4, 3, 2, 1, 0]
        controls = [{"id": name, "x": [str(v) for v in line], "y": [str(2 * v + gap) for v, gap in zip(line, gaps)]} for name, gaps in (("jumps", side), ("walks", walk))]
        found = pairs_financing(changed(self.BASE, ("signal.controlPairs", controls)))["falseDiscovery"]
        self.assertEqual([row["rejectsUnitRoot"] for row in found["controls"]], [True, False])
        self.assertEqual(found["controlRejectionRate"], 0.5)

    def test_how_stable_the_hedge_was(self):
        data = self.longer(30, 20)
        data["signal"]["x"][16:24] = ["9"] * 8  # no movement for a while, so some bars have no fit
        result = pairs_financing(data)
        found, rows = result["relationshipStability"], result["decisions"]
        hedges = [F(row["hedgeRatio"]) for row in rows if row["hedgeRatio"] is not None]
        self.assertTrue(len(rows) > len(hedges) >= len(set(hedges)) > 5)
        self.assertEqual((found["decisions"], found["decisionsWithoutFit"]), (len(rows), sum(row["zScore"] is None for row in rows)))
        self.assertEqual((F(found["minHedgeRatio"]), F(found["maxHedgeRatio"])), (sorted(hedges)[0], sorted(hedges)[-1]))
        self.assertAlmostEqual(found["meanHedgeRatio"], float(statistics.fmean(hedges)), places=12)
        self.assertAlmostEqual(found["hedgeRatioStd"], statistics.stdev(map(float, hedges)), places=12)
        self.assertEqual((spread_of([]), spread_of([F(1)]), spread_of([F(1), F(3)])), ((None, None), (1, None), (2, 2)))

    def test_exact_numbers(self):
        self.assertEqual((rounded_hedge({"cov": 1, "vx": 3}), rounded_hedge({"cov": -2, "vx": 3})), (F(333333333333, 10 ** 12), F(-666666666667, 10 ** 12)))
        self.assertEqual((text(F(1, 2 ** 70)), text(F(-3, 5 ** 30))), (f"0.{5 ** 70:070d}", f"-0.{3 * 2 ** 30:030d}"))
        with self.assertRaises(NumericalError):
            text(F(1, 3))
        self.assertEqual(math.copysign(1, signed_root(-1, F(0))), 1)
        pairs_financing(changed(self.BASE, ("signal.y.0", "0.000000000001")))

    def test_a_hedge_of_nothing_needs_no_loan(self):
        lend = {"borrowAvailable": [False] * 3, "borrowPerBar": [F(0)] * 3, "fundingPerBar": [F(0)] * 3}
        plan = {"decisionBar": 0, "entryBar": 1, "exitBar": 2, "sign": 1, "hedge": F(0), "exitReason": "exit"}
        trades, _ = finance({"y": [F(5), F(6), F(8)], "x": [F(1)] * 3}, [plan], {"y": lend, "x": lend}, 0, 3, F(0), F(0), F(100))
        self.assertEqual((trades[0]["status"], trades[0]["netPnl"]), ("simulated_closed", "2"))


if __name__ == "__main__":
    unittest.main()
