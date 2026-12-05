"""Bounded PR-tier checks of the GF-M06 credit calibration study (#119).

The full study is `credit_calibration_experiment.py --stage final`. These tests use a reduced population and the
development partitions only, so they never read a held-out lender or a later-origination loan.
"""
import json
import math
import sys
import unittest
from datetime import date
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "services" / "quant-engine"))

import credit_calibration_experiment as x  # noqa: E402
import synthetic_loan_dgp as dgp  # noqa: E402

PROTOCOL = json.loads(x.PROTOCOL.read_text())
SMALL = {**{f"dgp.lenders.{lender}.monthlyVolume": 6 for lender in PROTOCOL["dgp"]["lenders"]}, "bootstrap.replications": 40}


def small_run():
    if not hasattr(small_run, "cached"):
        small_run.cached = x.run(PROTOCOL, "development", overrides=SMALL)
    return small_run.cached


class ProducerDeclaration(unittest.TestCase):
    def test_request_response_and_required_proof(self):
        from jsonschema import Draft202012Validator
        from gefi_quant.credit_oracle import score_borrower

        directory = Path(__file__).resolve().parents[2] / "services/quant-engine/declarations"
        declaration = json.loads((directory / "credit-oracle-1.0.0.json").read_bytes())
        example = json.loads((directory / "credit-oracle-1.0.0-example.json").read_bytes())
        for key in ("inputSchema", "outputSchema"):
            Draft202012Validator.check_schema(declaration[key])
        Draft202012Validator(declaration["inputSchema"]).validate(example["input"])
        output_validator = Draft202012Validator(declaration["outputSchema"])
        result = score_borrower(example["input"])
        output_validator.validate(result)
        self.assertEqual(result, example["output"])
        blocked = score_borrower({**example["input"], "requestedAssurance": "proof_required"})
        output_validator.validate(blocked)
        self.assertEqual((blocked["computationStatus"], blocked["code"]), ("blocked", "UNSUPPORTED_CAPABILITY"))

    def test_retained_attempts_and_protocol_identity(self):
        from hashlib import sha256

        platform = Path(__file__).resolve().parents[2]
        engine = platform / "services/quant-engine"
        declaration = json.loads((engine / "declarations/credit-oracle-1.0.0.json").read_bytes())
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
                    self.assertEqual(attempt["decision"]["status"], "inconclusive")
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
    def test_average_precision_ties_and_order(self):
        # Scores .9(1) .8(0) .7(1): AP = 1/2*1 + 1/2*2/3.
        self.assertAlmostEqual(x.average_precision([(0.9, 1), (0.8, 0), (0.7, 1)]), 0.5 + 1 / 3)
        # A constant score is one threshold: AP = prevalence.
        self.assertAlmostEqual(x.average_precision([(0.1, 1), (0.1, 0), (0.1, 0), (0.1, 0)]), 0.25)
        self.assertIsNone(x.average_precision([(0.2, 0), (0.3, 0)]))

    def test_average_precision_matches_producer(self):
        from fractions import Fraction as F
        from gefi_quant.credit_oracle import average_precision
        pairs = [(0.31, 1), (0.12, 0), (0.12, 1), (0.05, 0), (0.44, 0), (0.02, 1), (0.31, 0)]
        self.assertAlmostEqual(x.average_precision(pairs), float(average_precision([(F(str(p)), y) for p, y in pairs])), places=12)

    def test_brier_and_wilson(self):
        self.assertAlmostEqual(x.brier([(0.2, 1), (0.2, 0)]), (0.64 + 0.04) / 2)
        lo, hi = x.wilson(10, 100)
        # Wilson 95% for 10/100: [0.05523, 0.17437] (standard table value).
        self.assertAlmostEqual(lo, 0.0552291, places=6)
        self.assertAlmostEqual(hi, 0.1743657, places=6)
        self.assertIsNone(x.wilson(0, 0))

    def test_decide_interval_rules(self):
        protocol = {"criteria": [
            {"id": "b", "metricId": "b", "operator": "interval_below_zero", "threshold": 0},
            {"id": "a", "metricId": "a", "operator": "interval_above_zero", "threshold": 0},
            {"id": "w", "metricId": "w", "operator": "interval_within", "threshold": [-0.03, 0.03]},
            {"id": "e", "metricId": "e", "operator": "eq", "threshold": 0}]}
        def metrics(b, a, w, e=0):
            return {"b": {"value": 0, "interval": dict(zip(("lower", "upper"), b))},
                    "a": {"value": 0, "interval": dict(zip(("lower", "upper"), a))},
                    "w": {"value": 0, "interval": dict(zip(("lower", "upper"), w))}, "e": {"value": e}}
        self.assertEqual(x.decide(protocol, metrics((-2, -1), (1, 2), (-0.01, 0.02)), "final")["status"], "passed")
        self.assertEqual(x.decide(protocol, metrics((-2, 1), (1, 2), (-0.01, 0.02)), "final")["status"], "inconclusive")
        self.assertEqual(x.decide(protocol, metrics((-2, -1), (1, 2), (-0.05, 0.02)), "final")["status"], "inconclusive")
        self.assertEqual(x.decide(protocol, metrics((-2, -1), (1, 2), (0.04, 0.05)), "final")["status"], "failed")
        self.assertEqual(x.decide(protocol, metrics((-2, -1), (-2, -1), (0, 0)), "final")["status"], "failed")
        self.assertEqual(x.decide(protocol, metrics((-2, -1), (1, 2), (0, 0), e=1), "final")["status"], "failed")
        missing = metrics((-2, -1), (1, 2), (0, 0)); missing["e"] = {"value": None}
        self.assertEqual(x.decide(protocol, missing, "final")["status"], "incomplete")


class Population(unittest.TestCase):
    def test_generator_is_deterministic_and_declared(self):
        params = json.loads(json.dumps(PROTOCOL["dgp"]))
        for lender in params["lenders"]:
            params["lenders"][lender]["monthlyVolume"] = 2
        a, b = dgp.generate(params), dgp.generate(params)
        self.assertEqual(dgp.population_digest(a), dgp.population_digest(b))
        self.assertEqual(len(a), 2 * 10 * 60)
        for loan in a:
            self.assertLessEqual(loan["featuresObservedBy"], loan["originationDate"])
            if loan["outcome"]["status"] == "defaulted":
                start = date.fromisoformat(loan["originationDate"])
                when = date.fromisoformat(loan["outcome"]["date"])
                self.assertTrue(start < when <= dgp.add_months(start, 12))

    def test_classification_rules(self):
        loan = {"termMonths": 24, "originationDate": "2028-03-10", "features": {f: 1 for f in PROTOCOL["features"]["model"]},
                "outcome": {"status": "repaid"}}
        self.assertEqual(x.classify(PROTOCOL, loan), ("evaluated", None))
        self.assertEqual(x.classify(PROTOCOL, {**loan, "termMonths": 6}), ("ineligible", "term_shorter_than_horizon"))
        self.assertEqual(x.classify(PROTOCOL, {**loan, "features": {**loan["features"], "utilization": None}}),
                         ("ineligible", "missing_required_feature"))
        self.assertEqual(x.classify(PROTOCOL, {**loan, "outcome": {"status": "censored"}}), ("censored", None))
        # The window must close by asOf (2032-06-30): 2031-06-30 + 12 months is mature, 2031-07-01 is not.
        self.assertEqual(x.classify(PROTOCOL, {**loan, "originationDate": "2031-06-30"})[0], "evaluated")
        self.assertEqual(x.classify(PROTOCOL, {**loan, "originationDate": "2031-07-01", "outcome": {"status": "defaulted"}}),
                         ("immature", None))

    def test_partitions_are_exclusive_and_cover_final(self):
        for lender in PROTOCOL["dgp"]["lenders"]:
            for day in ("2027-01-01", "2029-12-31", "2030-01-01", "2031-06-30", "2031-07-01", "2031-12-31"):
                part = x.partition_of(PROTOCOL, "final", {"loanId": "t", "lenderId": lender, "originationDate": day})
                self.assertIsNotNone(part)
        self.assertIsNone(x.partition_of(PROTOCOL, "development", {"loanId": "t", "lenderId": "lender-08", "originationDate": "2028-01-01"}))
        self.assertIsNone(x.partition_of(PROTOCOL, "development", {"loanId": "t", "lenderId": "lender-01", "originationDate": "2030-01-01"}))


class DevelopmentPipeline(unittest.TestCase):
    def test_invariants_hold_on_reduced_population(self):
        r = small_run()
        for metric in ("invalid-probability-count", "partition-violation-count", "denominator-identity-violation-count",
                       "score-trace-mismatch-count", "undetected-canary-count", "reexecution-mismatch-count", "fit-unavailable-count"):
            self.assertEqual(r["metrics"][metric]["value"], 0, metric)
        self.assertTrue(r["decision"]["status"].startswith("development_"))

    def test_development_never_reads_holdout(self):
        r = small_run()
        self.assertEqual(set(r["denominators"]), {"train", "validation"})
        self.assertEqual(set(r["fit"]["lenders"]), set(PROTOCOL["partitions"]["trainingLenders"]))
        self.assertEqual(set(r["populations"]), {"validation", "train (in-sample)"})
        for lender in r["populations"]["validation"]["byLender"]:
            self.assertIn(lender, PROTOCOL["partitions"]["trainingLenders"])

    def test_denominators_and_bands_reconcile(self):
        r = small_run()
        v, d = r["populations"]["validation"], r["denominators"]["validation"]
        self.assertEqual((v["loans"], v["defaults"], v["censored"]), (d["evaluated"], d["defaults"], d["censored"]))
        self.assertEqual(sum(b["count"] for b in v["calibration"]), v["loans"])
        self.assertEqual(sum(b["defaults"] for b in v["calibration"]), v["defaults"])
        self.assertAlmostEqual(sum(b["predictedDefaults"] for b in v["calibration"]), v["meanPredicted"] * v["loans"], places=6)
        self.assertEqual(r["baseline"]["pd"], r["baseline"]["trainingDefaults"] / r["baseline"]["trainingLoans"])
        self.assertAlmostEqual(v["prAuc"]["baseline"], v["defaultRate"], places=12)

    def test_worked_example_traces_to_inputs(self):
        ex = small_run()["workedExample"]
        self.assertIsNotNone(ex)
        self.assertEqual(ex["logOdds"]["recomputed"], ex["logOdds"]["producer"])
        self.assertEqual(ex["probabilityOfDefault"]["recomputed"], ex["probabilityOfDefault"]["producer"])
        self.assertEqual(ex["reasonCodes"]["recomputed"], ex["reasonCodes"]["producer"])
        z = float(ex["intercept"]) + sum(float(t["coefficient"]) * float(t["value"]) for t in ex["terms"])
        self.assertAlmostEqual(z, float(ex["logOdds"]["producer"]), places=9)
        self.assertAlmostEqual(1 / (1 + math.exp(-z)), float(ex["probabilityOfDefault"]["producer"]), places=9)
        self.assertTrue(0.08 <= float(ex["probabilityOfDefault"]["producer"]) < 0.12)


if __name__ == "__main__":
    unittest.main()
