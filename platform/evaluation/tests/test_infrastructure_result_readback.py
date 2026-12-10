"""Reconcile the registered GF-M43 scenarios and the separate indexed worked case."""

from fractions import Fraction
import json
import unittest

import gfm_experiments as gfm
from gefi_quant.infrastructure_indexed_tariffs import infrastructure_indexed_tariffs


class InfrastructureResultReadbackTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        protocol, _ = gfm.load_protocol("GF-M43")
        spec = gfm.load_study(protocol)
        runner = gfm.Runner(spec)
        _, _, cls.results = gfm.check_agreement(spec, runner)
        cls.inputs = {case["id"]: case["input"] for case in spec["cases"]}
        frozen_count = len(spec["cases"])
        gfm.measure_for("GF-M43")(protocol, spec, runner, cls.results)
        for name, (config, output, _) in zip(
            ("maintenance-spike", "early-termination"), runner.calls[frozen_count:], strict=True,
        ):
            cls.inputs[name] = config
            cls.results[name] = json.loads(output)

    def assert_cash_flows(self, config, result, revenues, npv):
        self.assertEqual((result["model"], result["modelVersion"], result["experimentStatus"]),
                         ("GF-M43", "infrastructure-1.0.0", "not_run"))
        self.assertEqual((result["currency"], result["minorDigits"]), ("USD", 2))
        project = config["project"]
        finance = result["projectFinance"]
        cash = int(project["openingCashMinor"])
        project_cash = []
        end = config["terminationDate"] or config["concessionEndExclusive"]
        inputs = [period for period in project["periods"] if period["startDate"] < end]
        for source, timeline, row, revenue in zip(
            inputs, result["operatingTimeline"], finance["periods"], revenues, strict=True,
        ):
            with self.subTest(period=source["endExclusive"]):
                dates = source["startDate"], source["endExclusive"]
                self.assertEqual((timeline["startDate"], timeline["endExclusive"]), dates)
                self.assertEqual((row["startDate"], row["endExclusive"]), dates)
                compensation = int(config["terminationCompensationMinor"]) if dates[1] == end else 0
                handback = int(config["handbackCostMinor"]) if dates[1] == end else 0
                self.assertEqual(timeline["operatingRevenueMinor"], str(revenue))
                self.assertEqual(timeline["terminationCompensationMinor"], str(compensation))
                self.assertEqual(timeline["handbackCostMinor"], str(handback))
                expenses = sum(int(source[key]) for key in (
                    "cashOperatingCostMinor", "taxPaidMinor", "workingCapitalIncreaseMinor", "maintenanceCapexMinor",
                ))
                cfads = revenue + compensation - expenses - handback
                self.assertEqual(row["cfadsMinor"], str(cfads))
                unlevered = cfads - int(source["constructionCapexMinor"])
                project_cash.append({"date": dates[1], "amountMinor": str(unlevered)})

                facilities = row["debt"]["facilities"]
                drawn = sum(int(facility["drawMinor"]) for facility in facilities)
                paid = sum(int(facility[key]) for facility in facilities for key in (
                    "feesPaidMinor", "interestPaidMinor", "mandatoryPrincipalPaidMinor", "sweepPrincipalPaidMinor",
                ))
                cash += unlevered + int(source["equityContributionMinor"]) + drawn - paid - int(row["sponsorDistributionMinor"])
                self.assertEqual(row["closingCashMinor"], str(cash))

        self.assertEqual(finance["projectCashFlows"], project_cash)
        self.assertEqual(gfm.rational(result["projectNpvMinor"]), npv)

    def assert_distress(self, config, result, expected):
        finance = result["projectFinance"]
        project = config["project"]
        breaches = []
        actual = {}
        for row in finance["periods"]:
            date = row["endExclusive"]
            unpaid = sum(int(facility[f"{item}DueMinor"]) - int(facility[f"{item}PaidMinor"])
                         for facility in row["debt"]["facilities"]
                         for item in ("fees", "interest", "mandatoryPrincipal"))
            reserve = max(0, int(project["reserveCashMinor"]) - max(0, int(row["closingCashMinor"])))
            self.assertEqual(row["debt"]["unpaidMandatoryMinor"], str(unpaid))
            self.assertEqual(row["reserveShortfallMinor"], str(reserve))
            self.assertEqual(row["fundingShortfallMinor"], str(unpaid + reserve))
            failed = {
                ratio: gfm.rational(row[ratio]) for ratio in ("dscr", "llcr")
                if row["phase"] == "operation" and row[ratio]["status"] == "finite"
                and gfm.rational(row[ratio]) < Fraction(project[f"{ratio}MinimumPpm"], 1_000_000)
            }
            self.assertEqual(row["covenantStatus"] == "breach", bool(failed), date)
            if failed:
                breaches.append(date)
            if failed or unpaid or reserve:
                actual[date] = (failed, unpaid, reserve)
                self.assertTrue(row["cashTrap"], date)
                self.assertEqual(row["sponsorDistributionMinor"], "0", date)
        self.assertEqual(finance["breachDates"], breaches)
        self.assertEqual(actual, expected)

    def test_delayed_completion_uses_reserve_and_breaches_both_ratios(self):
        name = "mid-year-completion"
        config, result = self.inputs[name], self.results[name]
        self.assertEqual(result["operatingTimeline"][1]["activeDays"], 183)
        self.assert_cash_flows(config, result, [0, 30, 60], -20)
        self.assert_distress(config, result, {"2028-01-01": ({"dscr": Fraction(3, 4), "llcr": 1}, 0, 10)})

    def test_capped_tariffs_reduce_cash_without_creating_a_breach(self):
        for name, price, revenues, npv in (
            ("reference-capped-toll-handback", "2", [0, 60, 60], 10),
            ("tariff-cap-removed", "3", [0, 90, 90], 70),
        ):
            with self.subTest(case=name):
                config, result = self.inputs[name], self.results[name]
                self.assertEqual([row["appliedTariffMinorPerUnit"] for row in result["operatingTimeline"]], [price] * 3)
                self.assert_cash_flows(config, result, revenues, npv)
                self.assert_distress(config, result, {})

    def test_maintenance_spike_reduces_cfads_and_uses_reserve(self):
        name = "maintenance-spike"
        config, result = self.inputs[name], self.results[name]
        self.assertEqual(config["project"]["periods"][1]["maintenanceCapexMinor"], "30")
        self.assert_cash_flows(config, result, [0, 60, 60], -20)
        self.assert_distress(config, result, {"2028-01-01": ({"dscr": Fraction(3, 4), "llcr": 1}, 0, 10)})

    def test_termination_applies_compensation_handback_and_accelerated_principal(self):
        name = "early-termination"
        config, result = self.inputs[name], self.results[name]
        self.assert_cash_flows(config, result, [0, 60], -10)
        self.assert_distress(config, result, {"2028-01-01": ({"dscr": Fraction(9, 8)}, 0, 0)})
        finance = result["projectFinance"]
        self.assertEqual(finance["debtTailMinor"], "0")
        self.assertEqual(finance["periods"][-1]["llcr"], {
            "status": "unavailable", "reason": "incomplete_loan_life_cashflows",
        })

    def test_final_year_volume_loss_reports_unpaid_service_and_reserve_gap(self):
        name = "final-year-zero-utilisation"
        config, result = self.inputs[name], self.results[name]
        self.assert_cash_flows(config, result, [0, 60, 0], -50)
        self.assert_distress(config, result, {
            "2028-01-01": ({"llcr": Fraction(5, 8)}, 0, 0),
            "2028-12-31": ({"dscr": Fraction(-1, 4), "llcr": Fraction(-1, 4)}, 20, 10),
        })
        self.assertEqual(result["computationStatus"], "blocked_terminal_debt")
        self.assertEqual(result["projectFinance"]["debtTailMinor"], "20")

    def test_indexed_tariff_worked_artifact_remains_separate(self):
        receipt = gfm.STUDIES / "infrastructure-indexed-tariffs-2026-12-07-observed.json"
        retained = json.loads(receipt.read_bytes())
        config = retained["input"]
        result = infrastructure_indexed_tariffs(config)
        self.assertEqual(result, retained["observed"])
        self.assertEqual((result["modelVersion"], result["dataClass"], result["experimentStatus"]),
                         ("infrastructure-indexed-tariffs-1.0.0", "synthetic", "not_run"))
        self.assert_cash_flows(config["concession"], result["concession"], [0, 90, 90], 70)
        self.assert_distress(config["concession"], result["concession"], {})
