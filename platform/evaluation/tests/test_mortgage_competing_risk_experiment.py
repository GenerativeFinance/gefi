"""Bounded PR-tier checks of the GF-M08 mortgage competing-risk study (#121).

The full study is `mortgage_competing_risk_experiment.py --stage final`. These tests use a reduced population and the
development partitions only, so they never read a held-out servicer, a 2030-2031 vintage or a month after 2029-12.
"""
import json
import sys
import unittest
from fractions import Fraction as F
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "services" / "quant-engine"))

import mortgage_competing_risk_experiment as x  # noqa: E402
import synthetic_mortgage_dgp as dgp  # noqa: E402

PROTOCOL = json.loads(x.PROTOCOL.read_text())
SMALL = {**{f"dgp.servicers.{s}.monthlyVolume": 3 for s in PROTOCOL["dgp"]["servicers"]}, "bootstrap.replications": 20}


def small_run():
    if not hasattr(small_run, "cached"):
        small_run.cached = x.run(PROTOCOL, "development", overrides=SMALL)
    return small_run.cached


class ProducerDeclaration(unittest.TestCase):
    def test_request_response_and_required_proof(self):
        from jsonschema import Draft202012Validator
        from gefi_quant.mortgage_hazard import project_mortgage

        directory = Path(__file__).resolve().parents[2] / "services/quant-engine/declarations"
        declaration = json.loads((directory / "mortgage-hazard-1.0.0.json").read_bytes())
        example = json.loads((directory / "mortgage-hazard-1.0.0-example.json").read_bytes())
        for key in ("inputSchema", "outputSchema"):
            Draft202012Validator.check_schema(declaration[key])
        Draft202012Validator(declaration["inputSchema"]).validate(example["input"])
        output_validator = Draft202012Validator(declaration["outputSchema"])
        result = project_mortgage(example["input"])
        output_validator.validate(result)
        self.assertEqual(result, example["output"])
        blocked = project_mortgage({**example["input"], "requestedAssurance": "proof_required"})
        output_validator.validate(blocked)
        self.assertEqual((blocked["computationStatus"], blocked["code"]), ("blocked", "UNSUPPORTED_CAPABILITY"))

    def test_retained_attempts_and_protocol_identity(self):
        from hashlib import sha256

        platform = Path(__file__).resolve().parents[2]
        engine = platform / "services/quant-engine"
        declaration = json.loads((engine / "declarations/mortgage-hazard-1.0.0.json").read_bytes())
        evidence = declaration["evidence"]
        self.assertEqual((evidence["population"], evidence["productAvailability"]), ("synthetic", "planned"))
        protocol = evidence["protocol"]
        self.assertEqual(sha256((platform / protocol["path"]).read_bytes()).hexdigest(), protocol["sha256"])
        for stage in ("development", "final"):
            with self.subTest(stage=stage):
                record = evidence[stage + "Attempt"]
                data = (platform / record["path"]).read_bytes()
                self.assertEqual(sha256(data).hexdigest(), record["sha256"])
                attempt = json.loads(data)
                self.assertEqual((attempt["stage"], attempt["attempt"], attempt["treeDirty"]), (stage, 1, False))
                self.assertEqual(attempt["protocolSha256"], protocol["sha256"])
                self.assertEqual(attempt["producer"]["version"], declaration["producer"]["version"])
                for file, expected in attempt["producer"]["files"].items():
                    self.assertEqual(sha256((engine / file).read_bytes()).hexdigest(), expected, file)
                if stage == "final":
                    self.assertEqual(attempt["decision"]["status"], "failed")
                    contract = json.loads((platform / record["path"]).with_suffix(".contract.json").read_bytes())
                    self.assertEqual(contract["registeredStatus"], attempt["decision"]["status"])
                    self.assertEqual(contract["sourceReportSha256"], record["sha256"])
                    self.assertEqual(contract["sourceProtocolSha256"], protocol["sha256"])
                    for metric in contract["metrics"]:
                        observed = attempt["metrics"][metric["id"]]
                        interval = observed.get("interval")
                        self.assertEqual((metric["value"], metric["unit"]), (observed["value"], observed["unit"]))
                        self.assertEqual(metric["interval"], [interval["lower"], interval["upper"]] if interval else None)


class KnownAnswers(unittest.TestCase):
    def test_aalen_johansen_without_censoring_is_empirical(self):
        rows = [(1, "default"), (2, "prepaid"), (2, "prepaid"), (3, None), (3, None)]
        aj = x.aalen_johansen(rows, 3)
        self.assertEqual([a["atRisk"] for a in aj], [5, 4, 2])
        self.assertAlmostEqual(aj[2]["cumulativeDefault"], 1 / 5)
        self.assertAlmostEqual(aj[2]["cumulativePrepay"], 2 / 5)
        self.assertAlmostEqual(aj[2]["survival"], 2 / 5)

    def test_aalen_johansen_with_censoring(self):
        # Month 1: 4 at risk, 1 default. One loan censored after month 1. Month 2: 2 at risk, 1 prepay.
        rows = [(1, "default"), (1, None), (2, "prepaid"), (2, None)]
        aj = x.aalen_johansen(rows, 2)
        self.assertAlmostEqual(aj[0]["cumulativeDefault"], 0.25)
        self.assertEqual(aj[1]["atRisk"], 2)
        self.assertAlmostEqual(aj[1]["cumulativePrepay"], 0.75 * 0.5)
        self.assertAlmostEqual(aj[1]["survival"], 0.375)
        for a in aj:
            self.assertAlmostEqual(a["survival"] + a["cumulativeDefault"] + a["cumulativePrepay"], 1)

    def test_censoring_survival(self):
        # Censored entering month 2: 1 of the 3 loans under observation then (two with X >= 2, plus it).
        rows = [(1, "default"), (1, None), (2, None), (2, "prepaid")]
        g = x.censoring_survival(rows, 2)
        self.assertEqual(g[1], 1.0)
        self.assertAlmostEqual(g[2], 2 / 3)
        # Reaching the horizon is not censoring.
        self.assertEqual(x.censoring_survival([(2, None)], 2), [1.0, 1.0, 1.0])

    def test_ipcw_brier_without_censoring_is_plain_brier(self):
        rows = [(1, "default"), (2, None)]
        pred = [[{"cumulativeDefault": 0.3, "cumulativePrepay": 0.1}, {"cumulativeDefault": 0.4, "cumulativePrepay": 0.2}]] * 2
        g = x.censoring_survival(rows, 2)
        c, months = x.ipcw_contributions(rows, pred, g, 2, 0.2, "default")
        self.assertEqual(months, [1, 2])
        self.assertAlmostEqual(c[0], ((1 - 0.3) ** 2 + (1 - 0.4) ** 2) / 2)
        self.assertAlmostEqual(c[1], (0.3 ** 2 + 0.4 ** 2) / 2)

    def test_outcome_reads_censoring_and_cutoff(self):
        loan = {"history": [{"period": "2027-01", "status": "current"}, {"period": "2027-02", "status": "current"},
                            {"period": "2027-03", "status": "censored"}]}
        start = dgp.month_index("2027-01")
        self.assertEqual(x.outcome(loan, start, 36, dgp.month_index("2033-12")), (1, None))
        loan["history"][2]["status"] = "default"
        self.assertEqual(x.outcome(loan, start, 36, dgp.month_index("2033-12")), (2, "default"))
        self.assertEqual(x.outcome(loan, start, 36, dgp.month_index("2027-02")), (1, None))
        self.assertEqual(x.outcome(loan, start, 1, dgp.month_index("2033-12")), (1, None))

    def test_decide(self):
        protocol = {"criteria": [{"id": "b", "metricId": "b", "operator": "interval_below_zero", "threshold": 0},
                                 {"id": "e", "metricId": "e", "operator": "eq", "threshold": 0}]}

        def m(lo, hi, e=0):
            return {"b": {"value": 0, "interval": {"lower": lo, "upper": hi}}, "e": {"value": e}}
        self.assertEqual(x.decide(protocol, m(-2, -1), "final")["status"], "passed")
        self.assertEqual(x.decide(protocol, m(-1, 1), "final")["status"], "inconclusive")
        self.assertEqual(x.decide(protocol, m(1, 2), "final")["status"], "failed")
        self.assertEqual(x.decide(protocol, m(-2, -1, e=1), "final")["status"], "failed")
        missing = {"b": {"value": None, "population": None}, "e": {"value": 0}}
        self.assertEqual(x.decide(protocol, missing, "final")["status"], "incomplete")
        self.assertEqual(x.decide(protocol, missing, "development")["criteria"]["b"], "not_evaluated_in_stage")


class Producer(unittest.TestCase):
    def test_reconcile_detects_broken_mass(self):
        loans, market, hpi = dgp.generate(x.apply_overrides(PROTOCOL, SMALL)["dgp"])
        loan = loans[0]
        member = {"loan": loan, "start": dgp.month_index(loan["originationPeriod"]), "age0": 0, "hpiRatio": 1.0}
        scen = {"id": "s", "marketRatePercent": "5.000", "rateShockBp": 0, "hpiShockPercent": "0",
                "hpiMonthlyChangePercent": "0.2", "lossSeverity": "0.35"}
        model = {"id": "m", "version": "v1", "default": {"intercept": "-6", "age": "0.01", "ltv": "1", "incentive": "0"},
                 "prepay": {"intercept": "-4", "age": "0.02", "ltv": "0", "incentive": "0.5"}}
        result = x.project_mortgage(x.project_config(PROTOCOL, member, model, scen))
        self.assertEqual(x.reconcile(result), 0)
        result["periods"][5]["cumulativeDefault"] = str(F(result["periods"][5]["cumulativeDefault"]) + F(1, 1000))
        self.assertGreater(x.reconcile(result), 0)


class GeneratedData(unittest.TestCase):
    def test_nothing_follows_a_terminal_record_and_digest_is_stable(self):
        params = x.apply_overrides(PROTOCOL, SMALL)["dgp"]
        loans, _, _ = dgp.generate(params)
        for loan in loans:
            statuses = [r["status"] for r in loan["history"]]
            self.assertTrue(all(s == "current" for s in statuses[:-1]), loan["loanId"])
            self.assertLessEqual(dgp.month_index(loan["history"][-1]["period"]), dgp.month_index(params["asOf"]))
        self.assertEqual(dgp.population_digest(loans), dgp.population_digest(dgp.generate(params)[0]))


class DevelopmentRun(unittest.TestCase):
    def test_integrity_criteria_hold(self):
        result = small_run()
        for metric in ("reconciliation-violation-count", "censoring-accounting-violation-count", "undetected-canary-count",
                       "split-violation-count", "reexecution-mismatch-count", "producer-cross-check-mismatch-count",
                       "fit-unavailable-count"):
            self.assertEqual(result["metrics"][metric]["value"], 0, metric)
        self.assertTrue(result["decision"]["status"].startswith("development_"))

    def test_development_reads_no_holdout(self):
        result = small_run()
        self.assertEqual(result["fit"]["servicers"], PROTOCOL["partitions"]["trainingServicers"])
        self.assertEqual(result["fit"]["vintages"], ["2027", "2028"])
        self.assertEqual(set(result["populations"]), {"validation"})
        for metric, value in result["metrics"].items():
            if metric.endswith(("held-out-servicers", "future-time")):
                self.assertIsNone(value["value"], metric)

    def test_reported_counts_add_up(self):
        pop = small_run()["populations"]["validation"]
        self.assertEqual(pop["loans"], pop["defaults"] + pop["prepays"] + pop["censoredBeforeHorizon"] + pop["survivedHorizon"])
        self.assertEqual(sum(v["loans"] for v in pop["byServicer"].values()), pop["loans"])
        self.assertEqual(pop["ajIdentityViolations"], 0)
        for h, row in pop["byHorizon"].items():
            for side in ("observed", "model", "baseline"):
                self.assertAlmostEqual(sum(row[side].values()), 1, places=9, msg=f"{h} {side}")


if __name__ == "__main__":
    unittest.main()
